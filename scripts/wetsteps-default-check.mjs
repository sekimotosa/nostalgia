// Footprints on by default (src/wet-steps.js, ?wetsteps=0 to leave them out).
// Short low-quality capture runs, one page at a time:
//   A  default: start view, then out of the stream onto the lane (river),
//      then through the lane puddle south of the bridge (puddle)
//   B  default again: start and river, which must match A pixel for pixel
//   C  ?wetsteps=0: no footprint object; start must match A, river differs
//      from A only where the prints are
//   DIST=<build> OUT=<dir> node scripts/wetsteps-default-check.mjs
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { riverX, puddles, puddleDistance } from '../src/land.js'

const width = 960, height = 540
const dir = resolve(process.env.OUT || 'test-results/r6-merge-m/wetsteps')
const root = resolve(process.env.DIST || 'dist')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const errors = [], log = [], report = {}
const note = (...a) => { const line = a.map(v => typeof v === 'string' ? v : JSON.stringify(v)).join(' '); log.push(line); console.log(line) }

async function open(query) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  page.on('pageerror', e => { errors.push(String(e)); console.error(e) })
  page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.error(m.text().slice(0, 2000)) } })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
    if (!path.startsWith(root + '/') || url.host !== 'minase.test') return route.abort()
    await route.fulfill({ path })
  })
  const t = Date.now()
  await page.goto('http://minase.test/?capture&quality=low' + query, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.minase || document.querySelector('#error')?.textContent, null, { timeout: 900000, polling: 250 })
  assert.ok(await page.evaluate(() => !!window.minase), 'Scene did not initialise')
  note(`loaded ${query || '(default)'} in ${((Date.now() - t) / 1000).toFixed(0)} s`)
  return page
}

// Pixels of a shot as PNG (kept) and as raw RGBA (compared).
async function shot(page, name) {
  const stats = await page.evaluate(() => {
    const m = window.minase, w = m.ctx.wetSteps, s = m.draw()
    return { draws: s.draws, triangles: s.triangles, position: s.position.map(v => +v.toFixed(3)),
      prints: w ? w.trail.prints.map(p => ({ x: +p.x.toFixed(3), z: +p.z.toFixed(3), side: p.side, strength: +p.strength.toFixed(3) })) : null,
      visible: !!w?.mesh?.visible }
  })
  const png = await page.evaluate(() => window.minase.snapshot())
  await writeFile(resolve(dir, name + '.png'), Buffer.from(png.split(',')[1], 'base64'))
  const pixels = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2'), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
    const px = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
    let hash = 2166136261
    for (let i = 0; i < px.length; i++) hash = Math.imul(hash ^ px[i], 16777619) >>> 0
    return { hash, data: Array.from(px) }
  })
  note(name, { ...stats, hash: pixels.hash })
  return { stats, hash: pixels.hash, data: pixels.data }
}

function compare(a, b) {
  let changed = 0, se = 0
  for (let i = 0; i < a.length; i += 4) {
    let m = 0
    for (let k = 0; k < 3; k++) { const d = a[i + k] - b[i + k]; se += d * d; m = Math.max(m, Math.abs(d)) }
    if (m > 8) changed++
  }
  const mse = se / (a.length / 4 * 3)
  return { identical: mse === 0, psnr: mse ? +(10 * Math.log10(255 * 255 / mse)).toFixed(1) : Infinity, changed: +(100 * changed / (a.length / 4)).toFixed(3) + '%' }
}

// Walk in a straight line to (tx, tz) without drawing (one stride phase,
// see walk.place), then stand a moment.
async function walkTo(page, tx, tz) {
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
      if (d < .3) return { steps: k, x: +p.x.toFixed(3), z: +p.z.toFixed(3) }
      if (d < best - .01) { best = d; still = 0 } else if (++still > 60) break
    }
    return { steps: -1 }
  }, [tx, tz])
  await page.keyboard.up('w')
  assert.ok(walked.steps >= 0, 'walk got stuck')
  await page.evaluate(() => { for (let k = 0; k < 15; k++) window.minase.step(1 / 30) })
  return yaw
}

// Out of the stream north of the bridge abutment, up the bank onto the lane.
async function river(page, name) {
  const z0 = 3.3, x0 = riverX(z0) - 1.6
  await page.evaluate(([x, z]) => window.minase.view(x, z, Math.PI / 2, -.25), [x0, z0])
  await page.evaluate(() => { for (let k = 0; k < 60; k++) window.minase.step(1 / 30) })
  const yaw = await walkTo(page, -1.5, -.2)
  const here = await page.evaluate(() => [window.minase.walk.pos.x, window.minase.walk.pos.z])
  await page.evaluate(([x, z, y]) => window.minase.view(x, z, y, -.42), [...here, yaw + Math.PI])
  return shot(page, name)
}

async function start(page, label) {
  await page.evaluate(() => window.minase.view(0, 22, .06, .044))
  return shot(page, label + '-start')
}

try {
  await mkdir(dir, { recursive: true })
  // A
  const a = await open('')
  report.defaultBuilt = await a.evaluate(() => ({ on: !!window.minase.ctx.wetSteps, mesh: !!window.minase.ctx.wetSteps?.mesh }))
  assert.ok(report.defaultBuilt.on && !report.defaultBuilt.mesh, 'on by default, nothing built before the feet get wet')
  const aStart = await start(a, 'A')
  assert.equal(aStart.stats.prints.length, 0)
  const aRiver = await river(a, 'A-river')
  assert.ok(aRiver.stats.prints.length > 0, 'no prints after the stream')
  // Through the puddle (1.44, -3.55) heading north, then a few dry steps.
  const p = puddles[3]
  await a.evaluate(() => window.minase.ctx.wetSteps.trail.clear())
  await a.evaluate(([x, z]) => window.minase.view(x, z, Math.PI, -.25), [p[0], p[1] - 2.6])
  const soakBefore = await a.evaluate(() => window.minase.ctx.wetSteps.trail.soak.slice())
  const yaw = await walkTo(a, p[0], 2.2)
  const here = await a.evaluate(() => [window.minase.walk.pos.x, window.minase.walk.pos.z])
  await a.evaluate(([x, z, y]) => window.minase.view(x, z, y, -.38), [...here, yaw + Math.PI])
  const aPuddle = await shot(a, 'A-puddle')
  report.puddle = { soakBefore, prints: aPuddle.stats.prints.length }
  assert.deepEqual(soakBefore, [0, 0], 'dry before the puddle')
  assert.ok(aPuddle.stats.prints.length > 0, 'no prints after the puddle')
  for (const q of aPuddle.stats.prints) for (const r of puddles) assert.ok(puddleDistance(q.x, q.z, r) >= 1.5, 'print in a puddle')
  // B: the same history again in a fresh page.
  const b = await open('')
  const bStart = await start(b, 'B'), bRiver = await river(b, 'B-river')
  report.determinism = { start: compare(aStart.data, bStart.data), river: compare(aRiver.data, bRiver.data),
    samePrints: JSON.stringify(aRiver.stats.prints) === JSON.stringify(bRiver.stats.prints) }
  note('A vs B', report.determinism)
  // C: left out.
  const c = await open('&wetsteps=0')
  report.off = await c.evaluate(() => window.minase.ctx.wetSteps)
  assert.equal(report.off, null)
  const cStart = await start(c, 'C'), cRiver = await river(c, 'C-river')
  report.withoutPrints = { start: compare(aStart.data, cStart.data), river: compare(aRiver.data, cRiver.data),
    draws: { A: aRiver.stats.draws, C: cRiver.stats.draws } }
  note('A vs C (?wetsteps=0)', report.withoutPrints)
  assert.ok(report.determinism.start.identical && report.determinism.river.identical, 'capture not deterministic')
  assert.ok(report.withoutPrints.start.identical, 'footprints changed a frame without prints')
} finally {
  note('errors', errors)
  report.errors = errors
  await writeFile(resolve(dir, 'run.log'), log.join('\n') + '\n')
  await writeFile(resolve(dir, 'report.json'), JSON.stringify(report, null, 1) + '\n')
  await browser.close()
}
if (errors.length) process.exitCode = 1
