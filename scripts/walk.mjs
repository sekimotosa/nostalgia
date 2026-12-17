// Real walk in the normal page (not ?capture): the page runs its own frame
// loop, keys are held for a number of frames, screenshots include the UI.
// Frame times are recorded (SwiftShader: compare builds, not GPUs).
//
//   DIST=dist OUT=test-results/walk QUALITY=low node scripts/walk.mjs [plan]
//
// plan: comma separated steps
//   w12 / a6 / s4 / d6   hold the key for 12 frames
//   look-300             drag the view 300 px (negative: left)
//   shot:name            page screenshot to OUT/name.png
//   wait8                let 8 frames pass
//   watch@18.5           open the watch (T), set the time with the arrow keys,
//                        screenshot the watch, confirm (new builds only)
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'

const plan = (process.argv[2] || 'shot:00-start,w10,shot:01-walk,w10,shot:02-walk,look-260,w8,shot:03-turn,d6,w8,shot:04-side,look420,s6,shot:05-back,watch@18.5,wait3,shot:06-dusk,w10,shot:07-dusk-walk').split(',')
const width = Number(process.env.WIDTH || 960), height = Number(process.env.HEIGHT || 540)
const dir = resolve(process.env.OUT || 'test-results/walk')
const quality = process.env.QUALITY || 'low'
const hour = process.env.HOUR ? '&hour=' + process.env.HOUR : ''
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  // Software rendering takes seconds per frame and holds the page's thread.
  page.setDefaultTimeout(900000)
  page.on('pageerror', e => { errors.push(e); console.error(e) })
  page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.error(m.text().slice(0, 2000)) } })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    const root = resolve(process.env.DIST || 'dist')
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
    if (!path.startsWith(root + '/') || url.host !== 'minase.test') return route.abort()
    try { await route.fulfill({ path }) } catch (err) { errors.push(err); await route.abort() }
  })
  // Count frames and their wall-clock duration.
  await page.addInitScript(() => {
    window.__frames = 0; window.__times = []
    const raf = window.requestAnimationFrame.bind(window)
    let last = 0
    window.requestAnimationFrame = fn => raf(now => {
      window.__frames++
      if (last) window.__times.push(now - last)
      last = now
      fn(now)
    })
  })
  await mkdir(dir, { recursive: true })
  console.time('load')
  await page.goto('http://minase.test/?quality=' + quality + hour, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.__frames > 3 || document.querySelector('#error')?.textContent, null, { timeout: 900000, polling: 250 })
  if (await page.evaluate(() => document.querySelector('#error')?.textContent)) throw new Error('Scene failed to load')
  console.timeEnd('load')
  await page.evaluate(() => { window.__times.length = 0 })
  const frames = n => page.evaluate(async n => {
    const goal = window.__frames + n
    while (window.__frames < goal) await new Promise(r => setTimeout(r, 30))
  }, n)
  await page.evaluate(() => document.querySelector('canvas').focus())
  for (const step of plan) {
    let m
    if ((m = step.match(/^([wasd])(\d+)$/))) {
      await page.keyboard.down('Key' + m[1].toUpperCase())
      await frames(Number(m[2]))
      await page.keyboard.up('Key' + m[1].toUpperCase())
    } else if ((m = step.match(/^look(-?\d+)$/))) {
      // Drag without pointer lock: a real mouse press asks for the lock even
      // headless, and the first locked movement throws the view up. A pen
      // drag goes through the walker's drag path (clientX deltas) instead.
      const x = width / 2, y = height / 2
      const pen = (type, cx) => page.evaluate(([type, cx, cy]) => {
        const target = type === 'pointerdown' ? document.querySelector('canvas') : window
        target.dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: cx, clientY: cy, bubbles: true }))
      }, [type, cx, y])
      await pen('pointerdown', x)
      for (let i = 1; i <= 6; i++) { await pen('pointermove', x + Number(m[1]) * i / 6); await frames(1) }
      await pen('pointerup', x + Number(m[1]))
    } else if ((m = step.match(/^wait(\d+)$/))) {
      await frames(Number(m[1]))
    } else if ((m = step.match(/^shot:(.+)$/))) {
      await frames(1)
      await page.screenshot({ path: resolve(dir, m[1] + '.png') })
      console.log('shot', m[1])
    } else if ((m = step.match(/^watch@([\d.]+)$/))) {
      if (!(await page.locator('#clock-button').count())) { console.log('no watch in this build'); continue }
      await page.locator('#clock-button').screenshot({ path: resolve(dir, 'watch-button.png') })
      await page.keyboard.press('KeyT')
      await page.waitForSelector('#watch.open')
      // Arrow keys move the watch 5 minutes; from the current reading.
      const label = await page.locator('#watch .time').textContent()
      const parsed = label.match(/(午前|午後)\s*(\d+)時(?:\s*(\d+)分)?/) || []
      const current = label === '正午' ? 12 : (Number(parsed[2]) % 12) + (parsed[1] === '午後' ? 12 : 0) + Number(parsed[3] || 0) / 60
      const steps = Math.round((Number(m[1]) - current) * 12)
      // All presses in one task: on SwiftShader each separate press waits for
      // a frame of several seconds.
      await page.evaluate(([n, key]) => {
        const root = document.querySelector('#watch')
        for (let i = 0; i < n; i++) root.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      }, [Math.abs(steps), steps > 0 ? 'ArrowRight' : 'ArrowLeft'])
      await page.screenshot({ path: resolve(dir, 'watch-open.png') })
      console.log('watch', label, '->', await page.locator('#watch .time').textContent())
      await page.locator('#watch .ok').click()
      await page.waitForSelector('#watch.open', { state: 'detached' }).catch(() => {})
      await page.waitForFunction(() => !document.querySelector('#watch.open'))
    } else throw new Error('Unknown step ' + step)
  }
  const times = await page.evaluate(() => window.__times)
  const order = times.slice().sort((a, b) => a - b)
  const pick = q => order[Math.min(order.length - 1, Math.floor(q * order.length))]
  // rAF intervals come in two groups on SwiftShader (commands queue up in the
  // GPU process, then a frame waits for them): compare builds by the mean.
  const total = times.reduce((a, b) => a + b, 0)
  const summary = { frames: times.length, meanMs: total / times.length, totalMs: total, medianMs: pick(.5), p90Ms: pick(.9), maxMs: order.at(-1) }
  console.log('frames', JSON.stringify(summary))
  await writeFile(resolve(dir, 'frames.json'), JSON.stringify({ plan, quality, width, height, ...summary, times }, null, 1))
  if (errors.length) throw new Error(errors.length + ' errors were logged by Chromium')
} finally {
  await browser.close()
}
