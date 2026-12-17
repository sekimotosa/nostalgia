// Prototype check for the wet footprints (?wetsteps=1, src/wet-steps.js).
// One short, low-quality browser run: wade by the bank near the bridge, walk
// out onto the lane, turn round and look back, then let the prints dry.
// Steps the walk without drawing (CPU only) and draws only the shots.
//   DIST=<build> OUT=<dir> node scripts/wetsteps-check.mjs [hours]
// SHADE=1 instead checks shade against sun with a row of prints (use 9.5).
// CONTROL=1 also loads the usual start (no parameter) and checks that the
// footprint chunk is never requested.
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { riverX } from '../src/land.js'

const width = Number(process.env.WIDTH || 960), height = Number(process.env.HEIGHT || 540)
const dir = resolve(process.env.OUT || 'test-results/r6-wetsteps-j/run')
const root = resolve(process.env.DIST || 'dist')
const hours = Number(process.argv[2] || 13)
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = [], log = []
const note = (...a) => { const line = a.map(v => typeof v === 'string' ? v : JSON.stringify(v)).join(' '); log.push(line); console.log(line) }

async function open(query) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const requested = []
  page.on('pageerror', e => { errors.push(String(e)); console.error(e) })
  page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.error(m.text().slice(0, 2000)) } })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
    if (!path.startsWith(root + '/') || url.host !== 'minase.test') return route.abort()
    requested.push(url.pathname)
    await route.fulfill({ path })
  })
  await page.goto('http://minase.test/?capture&quality=low' + query, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.minase || document.querySelector('#error')?.textContent, null, { timeout: 900000, polling: 250 })
  assert.ok(await page.evaluate(() => !!window.minase), 'Scene did not initialise')
  return { page, requested }
}

try {
  await mkdir(dir, { recursive: true })
  console.time('load')
  const { page } = await open('&wetsteps=1')
  console.timeEnd('load')
  await page.waitForFunction(() => window.minase.ctx.wetSteps, null, { timeout: 60000 })
  if (hours !== 13) await page.evaluate(h => window.minase.setHours(h), hours)
  const suffix = hours === 13 ? '' : '@' + hours
  async function shot(name) {
    const stats = await page.evaluate(() => {
      const m = window.minase, w = m.ctx.wetSteps
      const s = m.draw()
      return { draws: s.draws, triangles: s.triangles, position: s.position.map(v => +v.toFixed(3)), yaw: +s.yaw.toFixed(3),
        time: +w.trail.time.toFixed(2), dose: +w.trail.dose.toFixed(2), soak: w.trail.soak.map(v => +v.toFixed(3)),
        visible: !!w.mesh?.visible,
        prints: w.trail.prints.map(p => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2), side: p.side, born: +p.born.toFixed(1), strength: +p.strength.toFixed(2) })) }
    })
    const data = await page.evaluate(() => window.minase.snapshot())
    await writeFile(resolve(dir, name + suffix + '.png'), Buffer.from(data.split(',')[1], 'base64'))
    note(name + suffix, stats)
    return stats
  }
  // SHADE=1: shade versus sun only. A row of prints across the lane where a
  // bridge post's shadow falls in the morning, dried with full sun fed to
  // the trail (the eye's cloud cover would otherwise decide), so only the
  // per-pixel shadow lookup can keep some of them.
  if (process.env.SHADE === '1') {
    await page.evaluate(() => {
      const m = window.minase, w = m.ctx.wetSteps, legs = [{ x: 0, z: 0, depth: -1 }, { x: 0, z: 0, depth: -1 }]
      w.trail.clear()
      for (let k = 0; k < 8; k++) {
        const x = 1.05 + k * .24, z = 1.28 + (k & 1) * .14
        Object.assign(legs[k & 1], { x, z })
        w.trail.soak[k & 1] = 1
        w.step(1 / 30, legs, k & 1, Math.PI, m.ctx.streamLife?.field)
      }
    })
    const look = Math.atan2(-.95, -1.3)
    // Clouds drift with the scene time: find a moment with the sun out.
    const clear = await page.evaluate(([y]) => {
      for (let t = 0; t < 3000; t += 150) if (window.minase.view(1.1, -.15, y, -.55, t).sunlight > .9) return t
      return -1
    }, [look])
    note('sun out at scene time', clear)
    assert.ok(clear >= 0, 'no clear sun found')
    for (const [name, seconds] of [['s1-fresh', 0], ['s2-sun35s', 35], ['s3-sun60s', 25], ['s4-sun90s', 30]]) {
      await page.evaluate(s => {
        const w = window.minase.ctx.wetSteps, dry = [{ depth: -1 }, { depth: -1 }]
        for (let k = 0; k < s; k++) w.trail.tick(1, 1, dry)
        w.step(0, [{ x: 0, z: 0, depth: -1 }, { x: 0, z: 0, depth: -1 }], -1, 0, null)
      }, seconds)
      await shot(name)
    }
  } else {
  // In the stream beside the lane, north of the bridge abutment (the deck
  // counts as the footing over the whole bridge, so walk round it): up the
  // bank and the verge in one straight line (a turn would restart the
  // stride, see walk.place), onto the lane by the bridge.
  const z0 = 3.3, x0 = riverX(z0) - 1.6, route = [[-1.5, -.2]]
  async function walkTo([tx, tz]) {
    const yaw = await page.evaluate(([tx, tz]) => {
      const m = window.minase, p = m.walk.pos, y = Math.atan2(-(tx - p.x), -(tz - p.z))
      m.walk.place(p.x, p.z, y, -.25)
      return y
    }, [tx, tz])
    await page.keyboard.down('w')
    const walked = await page.evaluate(([tx, tz]) => {
      const m = window.minase
      let best = Infinity, still = 0
      for (let k = 0; k < 900; k++) {
        m.step(1 / 30)
        const p = m.walk.pos, d = Math.hypot(p.x - tx, p.z - tz)
        if (d < .3) return { steps: k, x: p.x, z: p.z }
        if (d < best - .01) { best = d; still = 0 } else if (++still > 60) break
      }
      return { steps: -1, x: m.walk.pos.x, z: m.walk.pos.z }
    }, [tx, tz])
    await page.keyboard.up('w')
    note('walked', walked)
    assert.ok(walked.steps >= 0, 'walk got stuck')
    return yaw
  }
  await page.evaluate(([x, z]) => window.minase.view(x, z, Math.PI / 2, -.25), [x0, z0])
  // Wade a moment (feet soak), then walk out.
  await page.evaluate(() => { for (let k = 0; k < 60; k++) window.minase.step(1 / 30) })
  const yaw = await walkTo(route[0])
  await page.evaluate(() => { for (let k = 0; k < 15; k++) window.minase.step(1 / 30) })
  // Turn round and look back down at the trail.
  const here = await page.evaluate(() => [window.minase.walk.pos.x, window.minase.walk.pos.z])
  const back = yaw + Math.PI
  await page.evaluate(([x, z, y]) => window.minase.view(x, z, y, -.42), [here[0], here[1], back])
  const first = await shot('01-lookback')
  assert.ok(first.prints.length > 0, 'no prints were left')
  // Standing still: no new prints, they only dry.
  for (const [name, seconds] of [['02-after10s', 10], ['03-after25s', 15], ['04-after50s', 25], ['05-after100s', 50]]) {
    await page.evaluate(s => { for (let k = 0; k < s * 30; k++) window.minase.step(1 / 30) }, seconds)
    const s = await shot(name)
    assert.ok(s.prints.length <= first.prints.length, 'standing still added a print')
  }
  // Close, steep view of the freshest prints for shape, left/right and heading.
  await page.evaluate(() => window.minase.ctx.wetSteps.trail.clear())
  await page.evaluate(([x, z]) => window.minase.view(x, z, Math.PI / 2, -.25), [x0, z0])
  await page.evaluate(() => { for (let k = 0; k < 60; k++) window.minase.step(1 / 30) })
  await walkTo(route[0])
  await page.evaluate(() => { for (let k = 0; k < 15; k++) window.minase.step(1 / 30) })
  const prints = await page.evaluate(() => window.minase.ctx.wetSteps.trail.prints.map(p => [p.x, p.z]))
  if (prints.length) {
    const [px, pz] = prints[prints.length - 1]
    // Stand 1.1 m past the newest print on the walking line, looking back down.
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw)
    await page.evaluate(([x, z, y]) => window.minase.view(x, z, y, -1.05), [px + fx * .25, pz + fz * .25, back])
    await shot('06-close')
    // The footprints cost one draw call: the same frame without them.
    const cost = await page.evaluate(() => {
      const m = window.minase, mesh = m.ctx.wetSteps.mesh
      const on = m.draw().draws
      mesh.visible = false
      const off = m.draw().draws
      mesh.visible = true
      return { on, off }
    })
    note('draws with/without footprints', cost)
    assert.equal(cost.on - cost.off, 1)
    // From the side, 0.9 m off the walking line, looking across two lane prints.
    if (prints.length >= 3) {
      const [a, c] = [prints[prints.length - 3], prints[prints.length - 2]]
      const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, rx = Math.cos(yaw), rz = -Math.sin(yaw)
      await page.evaluate(([x, z, y]) => window.minase.view(x, z, y, -1.0), [mx + rx * .9, mz + rz * .9, yaw + Math.PI / 2])
      await shot('07-side')
    }
  }
  }
  if (process.env.CONTROL === '1') {
    const control = await open('')
    const loaded = control.requested.filter(p => /wet-steps/.test(p))
    note('control (no parameter) requested footprint chunk:', loaded)
    assert.equal(loaded.length, 0)
    note('control has ctx.wetSteps:', await control.page.evaluate(() => !!window.minase.ctx.wetSteps))
  }
} finally {
  note('errors', errors)
  await writeFile(resolve(dir, 'run.log'), log.join('\n') + '\n')
  await browser.close()
}
if (errors.length) process.exitCode = 1
