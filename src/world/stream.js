// Chunk streaming: which generated chunks exist, in which state, and when
// they are built, shown, hidden and freed (WORLD_PLAN 8章). Pure scheduling:
// no three, no DOM, no Math.random, no timers. The renderer plugs in through
// callbacks (onShow / onHide / onDispose), the generator through `build`
// (sync or a Promise from worker-stream.js). Nothing here is imported by the
// village yet; the integration steps are in notes/HANDOFF.md (第9回 stream).
//
// States: (none) → queued → building → ready → shown → (released)
//   released ready/shown payloads go to a byte-limited LRU cache; a revisit
//   takes them back without rebuilding. Correctness never depends on the
//   cache: a payload is a function of (seed, cx, cz, step) only.
//
// Contract (tests/world-stream.test.js):
//  - Load when the chunk square is within loadRadius of the player, release
//    beyond unloadRadius (hysteresis). In the quiet area (the village walk
//    range) there is no hysteresis, so the village has zero chunks.
//  - At most maxChunks live entries and maxBytes of live payloads; at most
//    buildsPerTick builds and showsPerTick shows per update, except chunks
//    within criticalRadius (the ground under the feet after a teleport).
//  - The coverage mask changes in the same update as onShow / onHide.
//  - Every payload that was built is disposed exactly once (onDispose) by the
//    time it leaves the cache or after dispose(); late async results of
//    released chunks are disposed on arrival.
//  - allow and quiet are pure. An update at the same place and view after an
//    update that changed nothing, with no async result or retry since, is
//    skipped: it would repeat the same decisions (and allocate per frame).
import { CHUNK, chunkOf, chunkKey, chunksWithin } from './chunk.js'
import { chunkTerrain, heightIn } from './chunk-terrain.js'
import { createCoverageMask } from './mask.js'
import { riverCourse } from './course.js'
import { WORLD_SEED } from './seed.js'

// Chunks [-3, 2]² cover the village terrain mesh and its seam band (HOME
// −151..152 plus 41 m to ±192); they are never generated as chunks.
export const HOME_CHUNKS = Object.freeze({ c0: -3, c1: 2 })
export const outsideHome = (cx, cz) => cx < HOME_CHUNKS.c0 || cx > HOME_CHUNKS.c1 || cz < HOME_CHUNKS.c0 || cz > HOME_CHUNKS.c1
// The village walk range (walk.js clearPoint): no chunks while inside it.
export const villageWalk = (x, z) => Math.abs(x) <= 55 && Math.abs(z) <= 65

// P1a strip (WORLD_PLAN 10章): downstream (south) ~600 m past the exit,
// ±250 m of the river. Chunk rows cz 3..12 (z 192..832).
export const P1A = Object.freeze({ cz0: 3, cz1: 12, halfWidth: 250 })
export function p1aRegion(cx, cz, seed = WORLD_SEED) {
  if (cz < P1A.cz0 || cz > P1A.cz1) return false
  const zc = (cz + .5) * CHUNK, xc = (cx + .5) * CHUNK
  return Math.abs(xc - riverCourse(zc, seed)) <= P1A.halfWidth + CHUNK / 2
}

// Defaults (WORLD_PLAN 8.1). Mobile: loadRadius 64, step 2, maxBytes 16 MB.
export const STREAM_DEFAULTS = Object.freeze({
  seed: WORLD_SEED, step: 1, loadRadius: 80, unloadRadius: 144, criticalRadius: 16,
  maxChunks: 32, maxBytes: 64 << 20, cacheBytes: 16 << 20,
  maxPending: 32, buildsPerTick: 1, showsPerTick: 2, budgetMs: Infinity, retryTicks: 30, backBias: 24
})

const boxDistance = (cx, cz, x, z) => Math.hypot(
  Math.max(cx * CHUNK - x, 0, x - (cx + 1) * CHUNK),
  Math.max(cz * CHUNK - z, 0, z - (cz + 1) * CHUNK))

export function createChunkStream(options = {}) {
  const o = { ...STREAM_DEFAULTS, ...options }
  if (!(o.unloadRadius >= o.loadRadius)) throw new RangeError('unloadRadius must be >= loadRadius')
  const allow = o.allow ?? ((cx, cz) => outsideHome(cx, cz))
  const quiet = o.quiet ?? villageWalk
  const build = o.build ?? ((cx, cz, b) => chunkTerrain(cx, cz, b))
  const bytesOf = o.bytesOf ?? (p => p?.bytes ?? 0)
  const now = o.now ?? (() => 0)
  const onShow = o.onShow ?? (() => {}), onHide = o.onHide ?? (() => {}), onDispose = o.onDispose ?? (() => {})
  const mask = o.mask ?? createCoverageMask()

  const entries = new Map()   // key -> entry (queued | building | ready | shown)
  const cache = new Map()     // key -> { payload, bytes }, insertion order = LRU
  const failedUntil = new Map()
  let tick = 0, liveBytes = 0, cacheBytes = 0, estimate = 0, disposed = false
  let hasLast = false, lastX = 0, lastZ = 0, shownCount = 0
  // The last update changed nothing at (idleX, idleZ, idleVX, idleVZ);
  // `changed` marks async results and failures since.
  let idle = false, changed = false, idleX = 0, idleZ = 0, idleVX = 0, idleVZ = 0, idleWanted = 0
  // Reused per update so a frame allocates little.
  const wantedKeys = new Set(), wantedList = [], queued = [], ready = []
  let footKey = ''
  const stats = {
    ticks: 0, builds: 0, cacheHits: 0, shows: 0, hides: 0, disposals: 0, discarded: 0,
    failures: 0, released: 0, jumps: 0, overBudget: 0, criticalBuilds: 0,
    peakLive: 0, peakShown: 0, peakBytes: 0, peakCacheBytes: 0, peakBuildsInTick: 0, peakShowsInTick: 0,
    pending: 0
  }
  let created = 0

  const dispose1 = payload => { stats.disposals++; onDispose(payload) }
  const cachePut = (key, payload, bytes) => {
    if (bytes > o.cacheBytes) { dispose1(payload); return }
    cache.set(key, { payload, bytes }); cacheBytes += bytes
    for (const [k, c] of cache) {
      if (cacheBytes <= o.cacheBytes) break
      cache.delete(k); cacheBytes -= c.bytes; dispose1(c.payload)
    }
    stats.peakCacheBytes = Math.max(stats.peakCacheBytes, cacheBytes)
  }

  function release(e) {
    entries.delete(e.key); stats.released++
    if (e.state === 'building') { e.token = null; return }   // disposed on arrival
    if (e.state === 'queued') return
    if (e.state === 'shown') { onHide(e.payload, e); stats.hides++; shownCount--; mask.clear(e.cx, e.cz) }
    liveBytes -= e.bytes
    cachePut(e.key, e.payload, e.bytes)
  }

  function arrive(e, payload) {
    created++
    // Other builds can finish while this one is in flight. Check actual
    // bytes before taking ownership, even on the first (unestimated) build.
    e.bytes = bytesOf(payload)
    if (liveBytes + e.bytes > o.maxBytes) {
      stats.overBudget++; stats.discarded++
      e.state = 'queued'
      dispose1(payload)
      return
    }
    e.payload = payload; e.state = 'ready'
    liveBytes += e.bytes; estimate = Math.max(estimate, e.bytes)
    stats.peakBytes = Math.max(stats.peakBytes, liveBytes)
  }

  function startBuild(e) {
    const hit = cache.get(e.key)
    if (hit) {
      cache.delete(e.key); cacheBytes -= hit.bytes; stats.cacheHits++
      e.payload = hit.payload; e.bytes = hit.bytes; e.state = 'ready'
      liveBytes += e.bytes; stats.peakBytes = Math.max(stats.peakBytes, liveBytes)
      return false
    }
    stats.builds++
    let result
    try { result = build(e.cx, e.cz, { step: o.step, seed: o.seed }) }
    catch (err) { fail(e, err); return true }
    if (result && typeof result.then === 'function') {
      const token = e.token = {}
      e.state = 'building'; stats.pending++
      result.then(p => {
        stats.pending--; changed = true
        if (e.token !== token || entries.get(e.key) !== e) { created++; stats.discarded++; dispose1(p); return }
        e.token = null; arrive(e, p)
      }, err => {
        stats.pending--; changed = true
        if (e.token === token && entries.get(e.key) === e) fail(e, err)
      })
    } else arrive(e, result)
    return true
  }

  function fail(e, err) {
    entries.delete(e.key); stats.failures++
    failedUntil.set(e.key, tick + o.retryTicks)
    o.onError?.(err, e)
  }

  // Entries are already queued. Release only the excess, farthest first.
  function makeRoom(wantedKeys, need) {
    const spare = [...entries.values()].filter(e => !wantedKeys.has(e.key)).sort((a, b) => b.d - a.d)
    for (const e of spare) {
      if (entries.size <= o.maxChunks && liveBytes + need <= o.maxBytes) break
      release(e)
    }
    return entries.size <= o.maxChunks && liveBytes + need <= o.maxBytes
  }

  function update(x, z, view = {}) {
    if (disposed) throw new Error('chunk stream disposed')
    tick++; stats.ticks++
    let expired = false
    if (failedUntil.size) for (const [key, until] of failedUntil) if (until <= tick) { failedUntil.delete(key); expired = true }
    const vx = Number.isFinite(view.dirX) ? view.dirX : 0, vz = Number.isFinite(view.dirZ) ? view.dirZ : 0
    // Standing still on settled ground: nothing to decide again.
    if (idle && !changed && !expired && x === idleX && z === idleZ && vx === idleVX && vz === idleVZ) return { wanted: idleWanted, builds: 0, shows: 0 }
    changed = false
    const work0 = stats.released + stats.builds + stats.cacheHits + stats.shows + stats.overBudget + stats.failures
    let added = 0, deferred = false
    const t0 = now()
    if (hasLast && Math.hypot(x - lastX, z - lastZ) > o.unloadRadius - o.loadRadius) stats.jumps++
    hasLast = true; lastX = x; lastZ = z

    // 1. What should exist: nearest first, capped.
    const dirLen = Math.hypot(vx, vz)
    const dx = dirLen ? vx / dirLen : 0, dz = dirLen ? vz / dirLen : 0
    const { cx, cz } = chunkOf(x, z)
    footKey = chunkKey(cx, cz)
    const wanted = chunksWithin(x, z, o.loadRadius)
    // On grid lines up to four tiles tie at distance zero. Keep the one
    // used by heightAt even if maxChunks cuts through that tie.
    let n = 0, index = -1
    for (const c of wanted) if (allow(c.cx, c.cz)) { if (c.cx === cx && c.cz === cz) index = n; wanted[n++] = c }
    wanted.length = n
    if (index > 0) wanted.unshift(...wanted.splice(index, 1))
    if (wanted.length > o.maxChunks) wanted.length = o.maxChunks
    wantedKeys.clear(); wantedList.length = wanted.length
    for (let i = 0; i < wanted.length; i++) wantedKeys.add(wantedList[i] = chunkKey(wanted[i].cx, wanted[i].cz))
    const keep = quiet(x, z) ? 0 : o.unloadRadius

    // 2. Release what is too far (or no longer allowed). Deleting the
    // current entry while iterating a Map is safe.
    for (const e of entries.values()) {
      e.d = boxDistance(e.cx, e.cz, x, z)
      if (!wantedKeys.has(e.key) && (e.state === 'queued' || e.d > keep || !allow(e.cx, e.cz))) release(e)
    }

    // 3. Queue the new ones; priority favours the view direction.
    for (let i = 0; i < wanted.length; i++) {
      const c = wanted[i], key = wantedList[i]
      if (entries.has(key) || (failedUntil.get(key) ?? -1) > tick) continue
      entries.set(key, { key, cx: c.cx, cz: c.cz, state: 'queued', payload: null, bytes: 0, token: null, d: c.d, p: 0 })
      added++
    }
    for (const e of entries.values()) {
      if (e.state !== 'queued') continue
      const ox = (e.cx + .5) * CHUNK - x, oz = (e.cz + .5) * CHUNK - z, ol = Math.hypot(ox, oz) || 1
      e.p = e.d + (dirLen && e.d > o.criticalRadius ? o.backBias * (1 - (ox * dx + oz * dz) / ol) / 2 : 0)
    }
    if (entries.size > o.maxChunks) makeRoom(wantedKeys, 0)

    // 4. Build ground underfoot first. Async work also respects maxPending.
    queued.length = 0
    for (const e of entries.values()) if (e.state === 'queued') queued.push(e)
    queued.sort(byQueue)
    let builds = 0
    for (const e of queued) {
      const critical = e.d <= o.criticalRadius
      const cached = cache.has(e.key)
      if (!cached && stats.pending >= o.maxPending) continue
      if (!critical && !cached && (builds >= o.buildsPerTick || now() - t0 >= o.budgetMs)) { deferred = true; continue }
      const need = cached ? cache.get(e.key).bytes : (e.bytes || estimate)
      if (need > o.maxBytes) { stats.overBudget++; continue }
      if (liveBytes + need > o.maxBytes && !makeRoom(wantedKeys, need)) {
        // With a tight byte limit even wanted neighbours can block the
        // player's own tile indefinitely. Only that tile may displace them.
        if (e.key !== footKey) { stats.overBudget++; continue }
        const neighbours = [...entries.values()].filter(n => n.payload).sort((a, b) => b.d - a.d)
        for (const n of neighbours) {
          release(n)
          if (liveBytes + need <= o.maxBytes) break
        }
      }
      if (!entries.has(e.key)) continue  // makeRoom may have released this queued entry
      if (startBuild(e)) { builds++; if (critical) stats.criticalBuilds++ }
    }
    queued.length = 0
    stats.peakBuildsInTick = Math.max(stats.peakBuildsInTick, builds)

    // 5. Show ready chunks (and update the mask in the same update).
    ready.length = 0
    for (const e of entries.values()) if (e.state === 'ready') ready.push(e)
    ready.sort(byDistance)
    let shows = 0
    for (const e of ready) {
      if (shows >= o.showsPerTick && e.d > o.criticalRadius) { deferred = true; continue }
      e.state = 'shown'; mask.set(e.cx, e.cz); onShow(e.payload, e); stats.shows++; shows++; shownCount++
    }
    ready.length = 0
    stats.peakShowsInTick = Math.max(stats.peakShowsInTick, shows)
    stats.peakLive = Math.max(stats.peakLive, entries.size)
    stats.peakShown = Math.max(stats.peakShown, shownCount)
    // Nothing happened and nothing waits for a later tick: the same call
    // again would only repeat this one.
    const work = stats.released + stats.builds + stats.cacheHits + stats.shows + stats.overBudget + stats.failures
    idle = !changed && !deferred && added === 0 && work === work0
    idleX = x; idleZ = z; idleVX = vx; idleVZ = vz; idleWanted = wanted.length
    return { wanted: wanted.length, builds, shows }
  }
  const byQueue = (a, b) => Number(b.key === footKey) - Number(a.key === footKey) || a.p - b.p || a.cz - b.cz || a.cx - b.cx
  const byDistance = (a, b) => a.d - b.d || a.cz - b.cz || a.cx - b.cx

  const countState = s => { let n = 0; for (const e of entries.values()) if (e.state === s) n++; return n }

  // Is (x, z) on generated ground that is drawn now? 'home' for the village.
  function coverage(x, z) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK)
    if (!allow(cx, cz)) return 'home'
    const e = entries.get(chunkKey(cx, cz))
    return e?.state === 'shown' ? 'shown' : e ? 'pending' : 'none'
  }
  function heightAt(x, z) {
    const e = entries.get(chunkKey(Math.floor(x / CHUNK), Math.floor(z / CHUNK)))
    return e?.state === 'shown' && e.payload?.heights ? heightIn(e.payload, x, z) : NaN
  }

  // Leak and budget checks: every built payload is live, cached or disposed.
  function audit() {
    const problems = []
    const live = [...entries.values()].filter(e => e.state === 'ready' || e.state === 'shown')
    const sum = live.reduce((s, e) => s + e.bytes, 0), csum = [...cache.values()].reduce((s, c) => s + c.bytes, 0)
    const shown = countState('shown')
    if (sum !== liveBytes) problems.push(`liveBytes ${liveBytes} != ${sum}`)
    if (csum !== cacheBytes) problems.push(`cacheBytes ${cacheBytes} != ${csum}`)
    if (created - stats.disposals !== live.length + cache.size) problems.push(`payloads alive ${created - stats.disposals} != live ${live.length} + cached ${cache.size}`)
    if (stats.shows - stats.hides !== shown) problems.push(`shows-hides ${stats.shows - stats.hides} != shown ${shown}`)
    if (mask.count + mask.outside !== shown) problems.push(`mask ${mask.count}+${mask.outside} != shown ${shown}`)
    if (entries.size > o.maxChunks) problems.push(`entries ${entries.size} > maxChunks`)
    if (liveBytes > o.maxBytes) problems.push(`liveBytes > maxBytes`)
    if (cacheBytes > o.cacheBytes) problems.push(`cacheBytes > cacheBytes limit`)
    for (const k of cache.keys()) if (entries.has(k) && entries.get(k).state !== 'queued') problems.push(`${k} both live and cached`)
    return { ok: problems.length === 0, problems, created, alive: created - stats.disposals, shown, cached: cache.size }
  }

  function dispose() {
    for (const e of [...entries.values()]) release(e)
    for (const c of cache.values()) dispose1(c.payload)
    failedUntil.clear(); cache.clear(); cacheBytes = 0; disposed = true
  }

  return {
    options: Object.freeze(o), mask, stats, update, coverage, heightAt, audit, dispose,
    state: (cx, cz) => entries.get(chunkKey(cx, cz))?.state ?? (cache.has(chunkKey(cx, cz)) ? 'cached' : 'none'),
    payload: (cx, cz) => entries.get(chunkKey(cx, cz))?.payload ?? null,
    shown: () => [...entries.values()].filter(e => e.state === 'shown').map(e => ({ cx: e.cx, cz: e.cz, payload: e.payload })),
    get liveBytes() { return liveBytes },
    get cacheBytes() { return cacheBytes },
    get size() { return entries.size }
  }
}
