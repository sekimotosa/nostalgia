// Real-browser check of the terrain worker stream (src/world/worker-stream.js):
// continuous walking, sudden jumps and release/dispose, in headless Chromium.
//
//   node scripts/world-worker-check.mjs [--out dir] [--profile high|low|all] [--quick]
//
// Builds worker-stream.js (and its terrain worker) with vite into <out>/build,
// serves it through page.route and drives createWorkerStream from rAF frames.
// Writes <out>/result.json and prints a summary; exits 1 when a check fails.
import { build } from 'vite'
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const out = resolve(arg('out', 'test-results/world-worker-check'))
const quick = process.argv.includes('--quick')
const PROFILES = {
  // STREAM_DEFAULTS (desktop) and WORLD_PLAN 8.1 mobile settings.
  high: {},
  low: { step: 2, loadRadius: 64, maxBytes: 16 << 20 }
}
const profile = arg('profile', 'all')
const profiles = profile === 'all' ? Object.keys(PROFILES) : [profile]

const root = resolve(out, 'build')
await mkdir(root, { recursive: true })
await build({
  configFile: false, base: './', logLevel: 'warn',
  build: {
    outDir: root, emptyOutDir: true, minify: false,
    lib: {
      entry: { stream: 'src/world/worker-stream.js', terrain: 'src/world/chunk-terrain.js', course: 'src/world/course.js' },
      formats: ['es']
    }
  }
})

// Runs inside the page. Everything it needs comes in through `cfg`.
async function scenario(cfg) {
  const { createWorkerStream } = await import('/stream.js')
  const { chunkTerrain, heightIn } = await import('/terrain.js')
  const { riverCourse } = await import('/course.js')
  const CHUNK = 64
  const frame = () => new Promise(r => requestAnimationFrame(r))
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const workers = { spawned: 0, terminated: 0, lateMessages: 0, posted: 0 }
  const spawn = () => {
    const w = new Worker(new URL('/' + cfg.workerFile, location.href), { type: 'module' })
    workers.spawned++
    let dead = false
    const post = w.postMessage.bind(w), terminate = w.terminate.bind(w)
    w.postMessage = (...a) => { workers.posted++; return post(...a) }
    w.terminate = () => { dead = true; workers.terminated++; terminate() }
    w.addEventListener('message', () => { if (dead) workers.lateMessages++ })
    return w
  }
  const errors = []
  const disposed = new Set()
  let doubleDispose = 0
  const s = createWorkerStream({
    ...cfg.options,
    onError: e => errors.push(String(e?.message ?? e)),
    onDispose: p => { if (disposed.has(p)) doubleDispose++; disposed.add(p) }
  }, spawn)
  const problems = []
  const check = (ok, msg) => { if (!ok) problems.push(msg) }

  // Compare what the worker built with the same chunk built here.
  const reference = new Map()
  let mismatches = 0, compared = 0
  function verifyUnderfoot(x, z) {
    const h = s.heightAt(x, z)
    if (!Number.isFinite(h)) return h
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), key = cx + ',' + cz
    if (!reference.has(key)) reference.set(key, chunkTerrain(cx, cz, { step: s.options.step, seed: s.options.seed }))
    compared++
    if (Math.abs(heightIn(reference.get(key), x, z) - h) > 1e-6) mismatches++
    return h
  }
  // Shown neighbours must agree on their shared edge (no cracks).
  function seams() {
    const shown = new Map(s.shown().map(c => [c.cx + ',' + c.cz, c.payload]))
    let worst = 0, edges = 0
    for (const [key, p] of shown) {
      const [cx, cz] = key.split(',').map(Number)
      for (const [nx, nz] of [[cx + 1, cz], [cx, cz + 1]]) {
        const q = shown.get(nx + ',' + nz)
        if (!q) continue
        edges++
        for (let t = 0; t <= CHUNK; t += 4) {
          const x = nx > cx ? nx * CHUNK : cx * CHUNK + t, z = nz > cz ? nz * CHUNK : cz * CHUNK + t
          worst = Math.max(worst, Math.abs(heightIn(p, x, z) - heightIn(q, x, z)))
        }
      }
    }
    return { edges, worst }
  }

  // Drive the stream one frame at a time along a path; record holes underfoot.
  async function walk(name, path, speed, { settle = true } = {}) {
    const rec = { name, speed, frames: 0, meters: 0, holes: 0, longestHole: 0, nanHeights: 0,
      maxUpdateMs: 0, sumUpdateMs: 0, maxFrameGapMs: 0, maxHeightStep: 0, ms: 0 }
    let [x, z] = path[0], hole = 0, lastH = NaN, lastT = performance.now()
    const t0 = lastT
    // Start on shown ground: the first chunk is a cold start, not a hole.
    if (settle) rec.settleMs = await waitShown(x, z)
    for (let k = 1; k < path.length; k++) {
      const [tx, tz] = path[k]
      for (;;) {
        await frame()
        const now = performance.now(), dt = Math.min(now - lastT, 100) / 1000
        rec.maxFrameGapMs = Math.max(rec.maxFrameGapMs, now - lastT); lastT = now
        const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz), m = Math.min(d, speed * dt)
        if (d > 0) { x += dx / d * m; z += dz / d * m; rec.meters += m }
        const u0 = performance.now()
        s.update(x, z, { dirX: dx, dirZ: dz })
        const u = performance.now() - u0
        rec.maxUpdateMs = Math.max(rec.maxUpdateMs, u); rec.sumUpdateMs += u; rec.frames++
        const cov = s.coverage(x, z)
        if (cov !== 'shown' && cov !== 'home') { rec.holes++; hole++; rec.longestHole = Math.max(rec.longestHole, hole) } else hole = 0
        if (cov === 'shown') {
          const h = verifyUnderfoot(x, z)
          if (!Number.isFinite(h)) rec.nanHeights++
          else if (Number.isFinite(lastH)) rec.maxHeightStep = Math.max(rec.maxHeightStep, Math.abs(h - lastH) / Math.max(m, 1e-3))
          lastH = h
        } else lastH = NaN
        if (d <= m) break
      }
    }
    rec.ms = performance.now() - t0
    rec.meanUpdateMs = rec.sumUpdateMs / Math.max(rec.frames, 1); delete rec.sumUpdateMs
    rec.audit = s.audit(); rec.size = s.size; rec.liveBytes = s.liveBytes
    check(rec.audit.ok, `${name}: audit ${rec.audit.problems.join('; ')}`)
    return rec
  }
  async function waitShown(x, z, limitMs = 5000) {
    const t0 = performance.now()
    while (performance.now() - t0 < limitMs) {
      s.update(x, z)
      if (s.coverage(x, z) === 'shown' || s.coverage(x, z) === 'home') return performance.now() - t0
      await frame()
    }
    return Infinity
  }
  const river = (z, dx = 0) => [riverCourse(z) + dx, z]
  const line = (z0, z1, n, dx = 0) => Array.from({ length: n + 1 }, (_, i) => river(z0 + (z1 - z0) * i / n, dx))

  const result = { walks: [], jumps: [], release: {} }
  const walkLen = cfg.quick ? 200 : 600

  // 1. Continuous: along the P1a river strip, then back up a parallel line.
  result.walks.push(await walk('walk 6 m/s', line(200, 200 + walkLen / 3, 8, 20), 6))
  result.walks.push(await walk('run 30 m/s', line(200 + walkLen / 3, 200 + walkLen, 12, -40), 30))
  result.walks.push(await walk('dash 120 m/s', line(200 + walkLen, 220, 12, 120), 120))
  result.seams = seams()

  // 2. Sudden moves: single teleports, then jitter before anything arrives.
  const spots = [[0, 720], [-640, 420], [700, 980], [riverCourse(400), 400], [-300, -700]]
  for (const [x, z] of spots) {
    const before = { discarded: s.stats.discarded, jumps: s.stats.jumps }
    const ms = await waitShown(x, z)
    result.jumps.push({ x: Math.round(x), z: Math.round(z), ms, h: verifyUnderfoot(x, z),
      discarded: s.stats.discarded - before.discarded, jumps: s.stats.jumps - before.jumps })
    check(ms < 5000, `jump to ${x},${z}: no ground after 5 s`)
  }
  const jitter = { frames: cfg.quick ? 30 : 90 }
  for (let i = 0; i < jitter.frames; i++) {
    const [x, z] = spots[i % spots.length]
    s.update(x + i, z - i)
    await (i % 3 ? frame() : Promise.resolve())
  }
  const last = spots[(jitter.frames - 1) % spots.length]
  jitter.settleMs = await waitShown(last[0] + jitter.frames - 1, last[1] - jitter.frames + 1)
  jitter.pendingAfter = s.stats.pending
  jitter.audit = s.audit()
  result.jitter = jitter
  check(jitter.settleMs < 5000, 'jitter: final spot never shown')
  check(jitter.audit.ok, `jitter: audit ${jitter.audit.problems.join('; ')}`)

  // 3. Release: walk back into the village (quiet area keeps nothing).
  await waitShown(...river(260))
  const homeWalk = await walk('walk home 30 m/s', [river(260), river(120), [0, 30]], 30, { settle: false })
  for (let i = 0; i < 10; i++) { s.update(0, 30); await frame() }
  await sleep(200); s.update(0, 30)
  const audit = s.audit()
  result.release.home = { size: s.size, liveBytes: s.liveBytes, shown: audit.shown, mask: s.mask.count + s.mask.outside,
    cached: audit.cached, cacheBytes: s.cacheBytes, pending: s.stats.pending, homeWalk }
  check(s.size === 0 && s.liveBytes === 0 && audit.shown === 0, 'home: chunks still live in the village')
  check(s.mask.count + s.mask.outside === 0, 'home: coverage mask not cleared')
  check(audit.ok, `home: audit ${audit.problems.join('; ')}`)

  // Revisit hits the cache, then dispose with a build in flight.
  const hits = s.stats.cacheHits
  await waitShown(...river(260))
  result.release.revisitCacheHits = s.stats.cacheHits - hits
  s.update(-900, 1500)   // far jump: the next build starts and is in flight
  result.release.inFlightAtDispose = s.stats.pending
  s.dispose()
  await sleep(500)
  const final = s.audit()
  result.release.disposed = { alive: final.alive, pending: s.stats.pending, size: s.size, liveBytes: s.liveBytes,
    cacheBytes: s.cacheBytes, mask: s.mask.count + s.mask.outside, audit: final }
  check(final.alive === 0, `dispose: ${final.alive} payloads not disposed`)
  check(s.stats.pending === 0, 'dispose: a job is still pending')
  check(s.size === 0 && s.cacheBytes === 0, 'dispose: entries or cache left')
  let threw = false
  try { s.update(0, 0) } catch { threw = true }
  check(threw, 'dispose: update after dispose did not throw')

  for (const w of result.walks) {
    check(w.nanHeights === 0, `${w.name}: NaN height on shown ground`)
  }
  check(result.walks[0].holes === 0, `walk 6 m/s: ${result.walks[0].holes} frames without ground`)
  check(mismatches === 0, `${mismatches}/${compared} heights differ from a main-thread build`)
  check(result.seams.worst < 1e-4, `seam gap ${result.seams.worst} m`)
  check(workers.spawned === workers.terminated, `workers spawned ${workers.spawned}, terminated ${workers.terminated}`)
  check(workers.lateMessages === 0, `${workers.lateMessages} messages after terminate`)
  check(doubleDispose === 0, `${doubleDispose} payloads disposed twice`)
  check(errors.length === 0, `errors: ${errors.join('; ')}`)
  Object.assign(result, { workers, errors, compared, mismatches, doubleDispose, stats: { ...s.stats }, problems })
  return result
}

const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] })
const report = { date: new Date().toISOString(), quick, profiles: {} }
let failed = false
try {
  const { readdir } = await import('node:fs/promises')
  const workerFile = 'assets/' + (await readdir(resolve(root, 'assets'))).find(f => f.startsWith('terrain-worker'))
  for (const name of profiles) {
    const page = await browser.newPage()
    const logs = []
    page.on('console', m => logs.push(`${m.type()}: ${m.text()}`))
    page.on('pageerror', e => logs.push(`pageerror: ${e.message}`))
    await page.route('**/*', r => {
      const path = new URL(r.request().url()).pathname
      return path === '/' ? r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>worker</title>' })
        : r.fulfill({ path: resolve(root, '.' + path) })
    })
    await page.goto('http://localhost/')
    const t0 = Date.now()
    const result = await page.evaluate(scenario, { options: PROFILES[name], quick, workerFile })
    result.wallMs = Date.now() - t0
    result.heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null)
    result.logs = logs
    report.profiles[name] = result
    await page.close()

    console.log(`\n[${name}] ${JSON.stringify(PROFILES[name])}  ${result.wallMs} ms`)
    for (const w of result.walks) console.log(`  ${w.name.padEnd(18)} ${w.meters.toFixed(0)} m ${w.frames} frames  holes ${w.holes} (longest ${w.longestHole})  update max ${w.maxUpdateMs.toFixed(2)} ms mean ${w.meanUpdateMs.toFixed(3)} ms  frame gap max ${w.maxFrameGapMs.toFixed(0)} ms  live ${w.size}/${(w.liveBytes / 1e6).toFixed(1)} MB`)
    console.log(`  seams ${result.seams.edges} edges, worst ${result.seams.worst}`)
    for (const j of result.jumps) console.log(`  jump ${j.x},${j.z}: ground in ${j.ms.toFixed(0)} ms, discarded ${j.discarded}`)
    console.log(`  jitter ${result.jitter.frames} frames: settled in ${result.jitter.settleMs.toFixed(0)} ms`)
    console.log(`  home: ${JSON.stringify(result.release.home, (k, v) => k === 'homeWalk' ? undefined : v)}`)
    console.log(`  revisit cache hits ${result.release.revisitCacheHits}, in flight at dispose ${result.release.inFlightAtDispose}`)
    console.log(`  disposed: ${JSON.stringify(result.release.disposed, (k, v) => k === 'audit' ? undefined : v)}`)
    console.log(`  workers ${JSON.stringify(result.workers)}  heights compared ${result.compared}, mismatches ${result.mismatches}`)
    console.log(`  stats ${JSON.stringify(result.stats)}`)
    if (logs.length) console.log(`  console:\n    ${logs.join('\n    ')}`)
    if (result.problems.length) { failed = true; console.log(`  FAIL:\n    ${result.problems.join('\n    ')}`) }
    else console.log('  OK')
  }
} finally {
  await browser.close()
}
await writeFile(resolve(out, 'result.json'), JSON.stringify(report, null, 2))
console.log(`\n${failed ? 'FAIL' : 'PASS'}  ${resolve(out, 'result.json')}`)
process.exitCode = failed ? 1 : 0
