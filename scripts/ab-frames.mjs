// Paired frame timing of two builds under the same machine load. Wall-clock
// times on SwiftShader swing with whatever else runs, so both builds are
// loaded at once (one browser each) and draw the same capture view in turn;
// the ratio of each pair cancels the shared load.
//
//   A=dist-a B=dist-b QUALITY=low ROUNDS=12 OUT=test-results/ab node scripts/ab-frames.mjs [view] [hours]
//
// view: a capture shot name (start, river, ...) or x,z,yaw,pitch. hours: clock.
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'

const views = { start: [0, 22, .06, .044], river: [3.27, 7, -.81, -.39], bridge: [6.7, .8, -2.97, -.19], reverse: [-.42, 7.7, 3.02, .045], mirror: [.5, 1.45, -.465, .266] }
const arg = process.argv[2] || 'start'
const view = views[arg] || arg.split(',').map(Number)
const hours = Number(process.argv[3] || 13)
const width = Number(process.env.WIDTH || 960), height = Number(process.env.HEIGHT || 540)
const quality = process.env.QUALITY || 'low', rounds = Number(process.env.ROUNDS || 12)
const builds = { A: resolve(process.env.A), B: resolve(process.env.B) }
const out = resolve(process.env.OUT || 'test-results/ab')

async function open(root) {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  page.setDefaultTimeout(900000)
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
    if (!path.startsWith(root + '/') || url.host !== 'minase.test') return route.abort()
    await route.fulfill({ path })
  })
  await page.goto('http://minase.test/?capture&quality=' + quality, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.minase || document.querySelector('#error')?.textContent, null, { timeout: 300000, polling: 250 })
  await page.evaluate(h => window.minase.setHours?.(h), hours)
  return { browser, page, errors }
}

// One timed frame: the view is redrawn at a fixed time, then a pixel read
// waits for the GPU (SwiftShader) to finish.
const frame = page => page.evaluate(v => {
  const gl = window.minase.ctx.renderer.getContext(), px = new Uint8Array(4)
  const t0 = performance.now()
  const stats = window.minase.view(...v)
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
  return { ms: performance.now() - t0, draws: stats.draws, triangles: stats.triangles }
}, view)

const a = await open(builds.A), b = await open(builds.B)
try {
  // Warm up: shader compiles and first-frame caches.
  for (let i = 0; i < 2; i++) { await frame(a.page); await frame(b.page) }
  const rows = []
  for (let i = 0; i < rounds; i++) {
    // Alternate who goes first.
    const [x, y] = i % 2 ? [b, a] : [a, b]
    const fx = await frame(x.page), fy = await frame(y.page)
    const ra = x === a ? fx : fy, rb = x === a ? fy : fx
    rows.push({ a: ra.ms, b: rb.ms, ratio: rb.ms / ra.ms, drawsA: ra.draws, drawsB: rb.draws, trisA: ra.triangles, trisB: rb.triangles })
  }
  const med = k => { const s = rows.map(r => r[k]).sort((p, q) => p - q); return s[Math.floor(s.length / 2)] }
  const summary = { view: arg, hours, quality, width, height, rounds, A: builds.A, B: builds.B, medianA: med('a'), medianB: med('b'), medianRatioBoverA: med('ratio'), draws: [rows[0].drawsA, rows[0].drawsB], triangles: [rows[0].trisA, rows[0].trisB] }
  console.log(JSON.stringify(summary))
  await mkdir(out, { recursive: true })
  await writeFile(resolve(out, `${arg.replace(/[^\w.-]/g, '_')}@${hours}.json`), JSON.stringify({ ...summary, rows }, null, 1))
  const errors = [...a.errors, ...b.errors]
  if (errors.length) { console.error(errors.join('\n').slice(0, 3000)); process.exitCode = 1 }
} finally {
  await a.browser.close(); await b.browser.close()
}
