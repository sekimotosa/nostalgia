// Chunk streaming (src/world/stream.js, mask.js, chunk-terrain.js). node only:
// no three, no browser. Covers WORLD_PLAN 8章 / 9章: revisits, negative
// coordinates, continuous walking, teleports, leaks and the load budget.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createChunkStream, outsideHome, villageWalk, p1aRegion, P1A, STREAM_DEFAULTS } from '../src/world/stream.js'
import { createCoverageMask } from '../src/world/mask.js'
import { chunkTerrain, heightIn, SKIRT } from '../src/world/chunk-terrain.js'
import { chunksWithin, CHUNK } from '../src/world/chunk.js'
import { worldHeight } from '../src/world/height.js'
import { riverCourse, pathCourse } from '../src/world/course.js'

const fnv = arrays => {
  let h = 0x811c9dc5
  for (const a of arrays) {
    const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193)
  }
  return (h >>> 0).toString(16)
}
const terrainHash = t => fnv([t.position, t.normal, t.index, t.carve])

// A cheap generator for scheduling tests: content is a pure function of the key.
const fakeBuild = (cx, cz) => ({ cx, cz, bytes: 1000 + ((cx * 31 + cz * 17) & 255), sig: `${cx}|${cz}` })

// Records renderer calls so we can check they balance.
function recorder() {
  const live = new Set(), log = { shows: 0, hides: 0, disposals: 0, doubleDispose: 0 }
  const disposed = new WeakSet()
  return {
    log, live,
    onShow: p => { assert.ok(!disposed.has(p), 'show after dispose'); live.add(p); log.shows++ },
    onHide: p => { assert.ok(live.delete(p), 'hide of a chunk not shown'); log.hides++ },
    onDispose: p => { if (disposed.has(p)) log.doubleDispose++; disposed.add(p); assert.ok(!live.has(p), 'disposed while shown'); log.disposals++ }
  }
}

// Walk along the downstream lane, one step per update.
const lane = z => ({ x: pathCourse(z), z })

test('coverage mask: one texel per chunk, negative chunks, outside is counted not wrapped', () => {
  const m = createCoverageMask(128)
  assert.equal(m.extent, 8192); assert.equal(m.origin, -4096)
  assert.ok(m.set(-1, -1)); assert.ok(m.covers(-.5, -.5)); assert.ok(!m.covers(.5, -.5))
  assert.equal(m.data[63 * 128 + 63], 255)
  assert.ok(!m.set(-1, -1), 'idempotent'); assert.equal(m.count, 1)
  const v = m.version
  assert.ok(!m.set(64, 0)); assert.equal(m.outside, 1); assert.equal(m.version, v)
  assert.ok(!m.has(-64, 0)); assert.ok(!m.set(-65, 0)); m.clear(-65, 0) // chunk -64 is texel 0; -65 is outside
  m.set(-64, 63); assert.equal(m.data[127 * 128], 255)
  m.clear(64, 0); assert.equal(m.outside, 0)
  m.clear(-1, -1); m.clear(-64, 63); assert.equal(m.count, 0)
  assert.ok(m.data.every(b => b === 0))
})

test('chunk terrain: exact world vertices, shared edges, skirt and interpolation', () => {
  for (const [cx, cz] of [[0, 4], [-1, 4], [-5, -9], [7, -2]]) {
    const step = 4, t = chunkTerrain(cx, cz, { step }), e = chunkTerrain(cx + 1, cz, { step }), s = chunkTerrain(cx, cz + 1, { step: 8 })
    assert.equal(t.position.length / 3, t.n * t.n + 4 * t.n)
    for (const i of t.index) assert.ok(i < t.position.length / 3)
    for (let j = 0; j < t.n; j++) {
      // East neighbour (same LOD): world positions and normals identical.
      const a = j * t.n + t.n - 1, b = j * e.n
      assert.equal(t.position[3 * a] + t.origin.x, e.position[3 * b] + e.origin.x)
      assert.ok(Object.is(t.position[3 * a + 1], e.position[3 * b + 1]))
      for (let q = 0; q < 3; q++) assert.ok(Object.is(t.normal[3 * a + q], e.normal[3 * b + q]))
    }
    for (let i = 0; i < s.n; i++) {
      // South neighbour at a coarser LOD: every coarse vertex sits on a fine one.
      const a = (t.n - 1) * t.n + i * 2, b = i
      assert.ok(Object.is(t.position[3 * a + 1], s.position[3 * b + 1]))
    }
    // Grid heights are worldHeight (float32), skirt hangs SKIRT below.
    for (const k of [0, 5, t.n * t.n - 1]) {
      const x = t.origin.x + t.position[3 * k], z = t.origin.z + t.position[3 * k + 2]
      assert.equal(t.position[3 * k + 1], Math.fround(worldHeight(x, z)))
      assert.ok(Math.abs(heightIn(t, x, z) - t.position[3 * k + 1]) < 1e-9)
    }
    const g = t.n * t.n
    assert.ok(Math.abs(t.position[3 * g + 1] - (t.position[1] - SKIRT)) < 1e-4)
    // Upward triangles (counter-clockwise from above).
    const [a, c, b] = t.index
    const P = k => [t.position[3 * k], t.position[3 * k + 1], t.position[3 * k + 2]]
    const pa = P(a), pb = P(b), pc = P(c)
    const u = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]], w = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]]
    assert.ok(u[2] * w[0] - u[0] * w[2] > 0)
    // Interpolation is continuous across the chunk boundary.
    const xb = (cx + 1) * CHUNK
    for (const z of [cz * CHUNK + 1.3, cz * CHUNK + 33.7]) assert.ok(Math.abs(heightIn(t, xb, z) - heightIn(e, xb, z)) < 1e-4)
    assert.ok(Number.isNaN(heightIn(t, xb + .01, cz * CHUNK + 1)))
  }
})

test('village: zero chunks anywhere in the walk range, even coming back from outside', () => {
  const s = createChunkStream({ build: fakeBuild, step: 8 })
  for (let x = -55; x <= 55; x += 11) for (let z = -65; z <= 65; z += 13) {
    s.update(x, z); assert.equal(s.size, 0, `${x},${z}`)
  }
  // Out through the south exit, then back in: hysteresis is off in the village.
  for (let z = 60; z <= 300; z += 2) s.update(lane(z).x, z)
  assert.ok(s.size > 0)
  for (let z = 300; z >= 60; z -= 2) s.update(lane(z).x, z)
  assert.ok(villageWalk(lane(60).x, 60))
  assert.equal(s.size, 0); assert.equal(s.mask.count, 0)
  assert.ok(s.audit().ok, s.audit().problems.join('; '))
  for (let cx = -3; cx <= 2; cx++) for (let cz = -3; cz <= 2; cz++) assert.ok(!outsideHome(cx, cz))
})

test('revisit: out 700 m and back, every chunk is byte-identical to a fresh build (cache and rebuild)', () => {
  for (const cacheBytes of [16 << 20, 0]) {
    const seen = new Map(), mismatches = []
    const s = createChunkStream({
      step: 8, cacheBytes, buildsPerTick: 2,
      onShow: (p, e) => {
        const h = terrainHash(p)
        if (!seen.has(e.key)) seen.set(e.key, h)
        else if (seen.get(e.key) !== h) mismatches.push(e.key)
      }
    })
    for (let z = 66; z <= 900; z += 1.5) s.update(lane(z).x, z, { dirZ: 1 })
    for (let z = 900; z >= 66; z -= 1.5) s.update(lane(z).x, z, { dirZ: -1 })
    assert.deepEqual(mismatches, [])
    assert.ok(s.stats.shows > seen.size, 'chunks were shown again on the way back')
    if (cacheBytes) assert.ok(s.stats.cacheHits > 0); else assert.equal(s.stats.cacheHits, 0)
    for (const [key, h] of [...seen].filter((_, i) => i % 5 === 0)) {
      const [cx, cz] = key.split(',').map(Number)
      assert.equal(terrainHash(chunkTerrain(cx, cz, { step: 8 })), h, key)
    }
    s.dispose()
    const a = s.audit(); assert.equal(a.alive, 0); assert.ok(a.ok, a.problems.join('; '))
  }
})

test('settled set depends on the place, not on the way there (wanted ⊆ shown ⊆ unload radius)', () => {
  const P = { x: -320, z: 540 }
  const settle = s => { for (let k = 0; k < 40; k++) s.update(P.x, P.z) }
  const from = (x, z) => {
    const s = createChunkStream({ build: fakeBuild })
    for (let k = 0; k <= 60; k++) s.update(x + (P.x - x) * k / 60, z + (P.z - z) * k / 60)
    settle(s)
    return new Set(s.shown().map(c => `${c.cx},${c.cz}`))
  }
  const want = chunksWithin(P.x, P.z, STREAM_DEFAULTS.loadRadius).filter(c => outsideHome(c.cx, c.cz)).map(c => `${c.cx},${c.cz}`)
  for (const shown of [from(-320, 200), from(200, 540), from(-900, 900)]) {
    for (const k of want) assert.ok(shown.has(k), k)
    for (const k of shown) {
      const [cx, cz] = k.split(',').map(Number)
      assert.ok(chunksWithin(P.x, P.z, STREAM_DEFAULTS.unloadRadius).some(c => c.cx === cx && c.cz === cz))
    }
  }
})

test('negative coordinates: every quadrant and across zero, mask and heights agree', () => {
  const s = createChunkStream({ step: 8, buildsPerTick: 4 })
  for (const [x, z] of [[-5000, -3000], [-200.5, -0.5], [-0, -700], [3000, -2500], [-64, -192.001], [-4100, 50]]) {
    for (let k = 0; k < 12; k++) s.update(x, z)
    assert.equal(s.coverage(x, z), outsideHome(Math.floor(x / 64), Math.floor(z / 64)) ? 'shown' : 'home', `${x},${z}`)
    if (s.coverage(x, z) === 'shown') {
      assert.ok(Math.abs(s.heightAt(x, z) - worldHeight(x, z)) < 8, 'interpolated close to the field (8 m grid)')
      const cx = Math.floor(x / 64), cz = Math.floor(z / 64)
      const inMask = cx >= -64 && cx < 64 && cz >= -64 && cz < 64
      assert.equal(s.mask.covers(x, z), inMask)
    }
    for (const c of s.shown()) assert.ok(outsideHome(c.cx, c.cz))
    assert.ok(s.audit().ok, s.audit().problems.join('; '))
  }
  s.dispose(); assert.equal(s.audit().alive, 0)
})

test('continuous walking: the ground ahead is ready before the feet reach it', () => {
  const rec = recorder()
  const s = createChunkStream({ step: 8, buildsPerTick: 1, showsPerTick: 1, ...rec })
  // Start outside the village at rest, let it settle, then walk at 1.4 m/s (60 fps) and run at 6 m/s.
  const start = lane(200)
  for (let k = 0; k < 40; k++) s.update(start.x, start.z, { dirZ: 1 })
  const critical0 = s.stats.criticalBuilds
  let z = 200
  for (const speed of [1.4, 6]) for (let k = 0; k < 60 * 60; k++) {
    z += speed / 60
    const p = lane(z), dz = 1, dx = (lane(z + 1).x - p.x)
    const r = s.update(p.x, p.z, { dirX: dx, dirZ: dz })
    assert.equal(s.coverage(p.x, p.z), 'shown', `z=${z.toFixed(1)}`)
    assert.ok(r.builds <= 1 && r.shows <= 1)
  }
  assert.equal(s.stats.criticalBuilds, critical0, 'no emergency builds while walking')
  assert.ok(s.stats.peakLive <= STREAM_DEFAULTS.maxChunks)
  s.dispose()
  assert.equal(rec.live.size, 0); assert.equal(rec.log.doubleDispose, 0)
  assert.equal(rec.log.shows, rec.log.hides)
})

test('teleport: old chunks go in the same update, the ground under the feet appears at once', () => {
  const rec = recorder()
  const s = createChunkStream({ build: fakeBuild, ...rec })
  for (let k = 0; k < 30; k++) s.update(400, 600)
  const before = new Set(s.shown().map(c => `${c.cx},${c.cz}`))
  assert.ok(before.size > 4)
  const hides = rec.log.hides
  s.update(-2600, -3100)
  assert.equal(s.stats.jumps, 1)
  assert.equal(rec.log.hides - hides, before.size, 'all old chunks hidden in the teleport update')
  assert.equal(s.coverage(-2600, -3100), 'shown')
  for (const c of s.shown()) assert.ok(!before.has(`${c.cx},${c.cz}`))
  assert.equal(s.mask.count, s.shown().length)
  for (let k = 0; k < 30; k++) s.update(-2600, -3100)
  assert.equal(s.shown().length, chunksWithin(-2600, -3100, 80).length)
  // Teleport back: the cache serves the old place without building.
  const builds = s.stats.builds
  for (let k = 0; k < 30; k++) s.update(400, 600)
  assert.equal(s.stats.builds, builds)
  assert.ok(s.audit().ok, s.audit().problems.join('; '))
})

test('no leaks: async builds released mid-flight, random walk and teleports, then dispose', async () => {
  const rec = recorder(), pending = []
  let seed = 7
  const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0) >>> 0) / 4294967296
  const build = (cx, cz) => new Promise(resolve => pending.push(() => resolve(fakeBuild(cx, cz))))
  const s = createChunkStream({ build, buildsPerTick: 3, cacheBytes: 20000, ...rec })
  // Results arrive late and out of order (a worker pool).
  const flush = async n => {
    for (let i = 0; i < n && pending.length; i++) pending.splice(Math.floor(rnd() * pending.length), 1)[0]()
    await Promise.resolve(); await Promise.resolve()
  }
  // Force one teleport before any completion; queue ordering must not
  // determine whether this test exercises the late-result path.
  s.update(-3000, -3000)
  s.update(300, 300)
  await flush(pending.length)
  let x = 300, z = 300
  for (let k = 0; k < 3000; k++) {
    if (k % 400 === 399) { x = (rnd() - .5) * 8000; z = (rnd() - .5) * 8000 }
    x += (rnd() - .45) * 12; z += (rnd() - .5) * 12
    s.update(x, z, { dirX: 1 })
    await flush(rnd() < .35 ? Math.floor(rnd() * 6) : 0)
    if (k % 100 === 0) assert.ok(s.audit().ok, s.audit().problems.join('; '))
  }
  assert.ok(s.stats.discarded > 0, 'some builds finished after their chunk was released')
  assert.ok(s.stats.peakCacheBytes <= 20000)
  s.dispose()
  await flush(pending.length)
  const a = s.audit()
  assert.equal(s.stats.pending, 0); assert.equal(a.alive, 0); assert.ok(a.ok, a.problems.join('; '))
  assert.equal(rec.live.size, 0); assert.equal(rec.log.doubleDispose, 0)
  assert.equal(rec.log.shows, rec.log.hides)
  assert.throws(() => s.update(0, 0), /disposed/)
})

test('load limits: chunks, bytes, builds and shows per update are never exceeded', () => {
  const limits = { maxChunks: 9, maxBytes: 9 * 1300, cacheBytes: 5000, buildsPerTick: 2, showsPerTick: 1, criticalRadius: 0 }
  const s = createChunkStream({ build: fakeBuild, ...limits })
  for (let k = 0; k < 2000; k++) {
    const t = k / 2000
    s.update(-3000 + 6000 * t, 900 * Math.sin(t * 9) + 400)
    assert.ok(s.size <= limits.maxChunks)
    assert.ok(s.liveBytes <= limits.maxBytes)
    assert.ok(s.cacheBytes <= limits.cacheBytes)
  }
  assert.ok(s.stats.peakBuildsInTick <= 2); assert.ok(s.stats.peakShowsInTick <= 1)
  assert.ok(s.audit().ok, s.audit().problems.join('; '))
  // A time budget stops building once spent (injected clock).
  let clock = 0
  const timed = createChunkStream({ build: (cx, cz) => { clock += 5; return fakeBuild(cx, cz) }, now: () => clock, budgetMs: 8, buildsPerTick: 99, criticalRadius: 0 })
  timed.update(1000, 1000)
  assert.equal(timed.stats.builds, 2)
})

test('failures are retried later and leak nothing; the view direction orders the queue', () => {
  let failing = true
  const s = createChunkStream({
    build: (cx, cz) => { if (failing && cx === 10 && cz === 10) throw new Error('boom'); return fakeBuild(cx, cz) },
    retryTicks: 5, buildsPerTick: 30, onError: () => {}
  })
  s.update(10 * 64 + 32, 10 * 64 + 32)
  assert.equal(s.stats.failures, 1); assert.equal(s.coverage(672, 672), 'none')
  failing = false
  for (let k = 0; k < 3; k++) s.update(672, 672)
  assert.equal(s.coverage(672, 672), 'none', 'waits for the retry')
  for (let k = 0; k < 5; k++) s.update(672, 672)
  assert.equal(s.coverage(672, 672), 'shown')
  assert.ok(s.audit().ok)

  const order = []
  const f = createChunkStream({ build: (cx, cz) => { order.push(cz); return fakeBuild(cx, cz) }, buildsPerTick: 1, criticalRadius: 0 })
  f.update(32, 1000, { dirZ: 1 })
  f.update(32, 1000, { dirZ: 1 })
  assert.ok(order.every(cz => cz >= 15), `ahead first: ${order}`)
})

test('P1a strip: walking the lane south loads only strip chunks, the lane is always covered', () => {
  const s = createChunkStream({ build: fakeBuild, allow: (cx, cz) => outsideHome(cx, cz) && p1aRegion(cx, cz), buildsPerTick: 2 })
  for (let z = 150; z <= (P1A.cz1 + 1) * 64 - 1; z += 1) {
    const p = lane(z)
    s.update(p.x, p.z, { dirZ: 1 })
    for (const c of s.shown()) assert.ok(p1aRegion(c.cx, c.cz) && outsideHome(c.cx, c.cz))
    if (z >= 192) assert.equal(s.coverage(p.x, p.z), 'shown', `lane z=${z}`)
    const r = riverCourse(z)
    if (z >= 192) assert.equal(s.coverage(r, z), 'shown', `river z=${z}`)
  }
  assert.ok(!p1aRegion(0, P1A.cz1 + 1) && !p1aRegion(0, 2) && !p1aRegion(20, 6))
})

test('the stream never calls Math.random', () => {
  const original = Math.random
  Math.random = () => { throw new Error('Math.random used') }
  try {
    const s = createChunkStream({ step: 8 })
    for (let z = 190; z < 400; z += 7) s.update(-z, z, { dirX: -1, dirZ: 1 })
    s.dispose()
  } finally { Math.random = original }
})

test('concurrent results and unexpectedly large chunks respect the live byte limit', async () => {
  const s = createChunkStream({
    maxBytes: 100, buildsPerTick: 12, cacheBytes: 0,
    build: async () => ({ bytes: 60 })
  })
  s.update(672, 672)
  assert.ok(s.stats.pending > 1)
  await Promise.resolve()
  assert.equal(s.liveBytes, 60)
  assert.ok(s.audit().ok)
  s.update(672, 672)
  assert.equal(s.coverage(672, 672), 'shown')
  s.dispose()
  assert.equal(s.audit().alive, 0)

  const large = createChunkStream({ maxBytes: 100, build: () => ({ bytes: 101 }) })
  large.update(672, 672)
  assert.equal(large.stats.peakBytes, 0)
  assert.equal(large.audit().alive, 0)
})

test('a one-chunk byte budget follows the player within the load radius', () => {
  const s = createChunkStream({ loadRadius: 64, maxBytes: 60, build: () => ({ bytes: 60 }) })
  for (const x of [672, 736, 672, 736]) {
    s.update(x, 672)
    assert.equal(s.coverage(x, 672), 'shown')
    assert.equal(s.liveBytes, 60)
    assert.deepEqual(s.audit().problems, [])
  }
  assert.equal(s.stats.builds, 2)
  s.dispose()
  assert.equal(s.audit().alive, 0)
})

test('the chunk cap keeps the tile owning an exact grid corner', () => {
  const s = createChunkStream({ maxChunks: 1, build: () => ({ bytes: 1 }) })
  for (const x of [640, -640, -576, 640]) {
    s.update(x, 640)
    assert.equal(s.coverage(x, 640), 'shown')
    assert.equal(s.size, 1)
    assert.deepEqual(s.audit().problems, [])
  }
  s.dispose()
})

test('the unload margin retains built terrain without starting obsolete work', () => {
  const s = createChunkStream({ loadRadius: 64, unloadRadius: 144, buildsPerTick: 1,
    build: () => ({ bytes: 1 }) })
  s.update(672, 672)
  for (let i = 0; i < 20; i++) s.update(736, 672)
  assert.equal(s.coverage(672, 672), 'shown')
  assert.equal(s.coverage(608, 672), 'none')
  assert.equal(s.stats.builds, 9)
  s.dispose()
})

test('standing still repeats no work, yet async results, retries, deferred builds and moves are not missed', async () => {
  let allowCalls = 0
  const pending = []
  const s = createChunkStream({
    maxPending: 1, buildsPerTick: 1,
    allow: (cx, cz) => { allowCalls++; return outsideHome(cx, cz) },
    build: (cx, cz) => new Promise(resolve => pending.push(() => resolve(fakeBuild(cx, cz))))
  })
  const flush = async () => { pending.shift()?.(); await Promise.resolve(); await Promise.resolve() }
  // Worker-like: one job at a time, each result shown on the next update.
  let guard = 0
  for (;;) {
    const r = s.update(700, 900, { dirZ: 1 })
    if (!pending.length && s.shown().length === r.wanted) break
    await flush()
    assert.ok(++guard < 200, 'settles')
  }
  const wanted = chunksWithin(700, 900, 80).length
  assert.equal(s.shown().length, wanted)
  // Settled: the same call again decides nothing (allow is not even asked).
  s.update(700, 900, { dirZ: 1 })
  allowCalls = 0
  const ticks = s.stats.ticks
  for (let k = 0; k < 50; k++) assert.deepEqual(s.update(700, 900, { dirZ: 1 }), { wanted, builds: 0, shows: 0 })
  assert.equal(allowCalls, 0)
  assert.equal(s.stats.ticks, ticks + 50)
  // A new view or a 1 mm step is a new decision.
  s.update(700, 900, { dirX: 1 }); assert.ok(allowCalls > 0)
  allowCalls = 0; s.update(700.001, 900, { dirX: 1 }); assert.ok(allowCalls > 0)
  // Step to where one new tile is wanted, then stand still: the build
  // starts, and its result (arriving between frames) is shown next update.
  const x = 700 + 40
  const need = chunksWithin(x, 900, 80).filter(c => s.state(c.cx, c.cz) === 'none')
  assert.ok(need.length > 0)
  for (let k = 0; k < 3; k++) s.update(x, 900)
  assert.equal(pending.length, 1)
  for (let k = 0; k < 40 && pending.length; k++) { await flush(); s.update(x, 900); s.update(x, 900) }
  for (const c of need) assert.equal(s.state(c.cx, c.cz), 'shown')
  assert.ok(s.audit().ok, s.audit().problems.join('; '))
  s.dispose()
  assert.equal(s.audit().alive, 0)

  // A build that fails while the player stands still is retried after retryTicks.
  let failing = true
  const f = createChunkStream({ retryTicks: 4, onError: () => {},
    build: (cx, cz) => { if (failing) throw new Error('boom'); return fakeBuild(cx, cz) } })
  f.update(672, 672)
  failing = false
  for (let k = 0; k < 3; k++) f.update(672, 672)
  assert.equal(f.coverage(672, 672), 'none')
  for (let k = 0; k < 3; k++) f.update(672, 672)
  assert.equal(f.coverage(672, 672), 'shown')
})
