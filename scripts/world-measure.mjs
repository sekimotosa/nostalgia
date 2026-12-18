// Node-only measurements for the world terrain foundation (P0). No browser,
// no build. Usage: node scripts/world-measure.mjs [seed] > out.json
import { ground } from '../src/land.js'
import { meshRidgeHeight, ridgeBase } from '../src/world/ridge-field.js'
import { riverCourse, pathCourse, waterLevel, floodLevel, routeTable, valleyHalfWidth } from '../src/world/course.js'
import { worldHeight, baseHeight, mountainHeight, carveDepth, homeDistance } from '../src/world/height.js'
import { biomeAt, BIOMES } from '../src/world/biome.js'
import { sampleChunk, chunkHash, CHUNK } from '../src/world/chunk.js'
import { WORLD_SEED } from '../src/world/seed.js'

const seed = process.argv[2] ? Number(process.argv[2]) : WORLD_SEED
const out = { seed }
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))] }

// 1. Radial jumps: drawn mesh vs continuous mountains (1 m steps, 151..1500 m, every 1°).
function radial(f) {
  const worst = []
  for (let a = 0; a < 360; a++) {
    const az = a * Math.PI / 180, sx = Math.sin(az), cz = -Math.cos(az)
    let prev = f(151 * sx, 151 * cz), mj = 0, at = 0
    for (let d = 152; d <= 1500; d++) {
      const y = f(d * sx, d * cz)
      if (Number.isFinite(y) && Number.isFinite(prev) && Math.abs(y - prev) > mj) { mj = Math.abs(y - prev); at = d }
      prev = y
    }
    worst.push({ az: a, jump: mj, at })
  }
  worst.sort((p, q) => q.jump - p.jump)
  return { max: r1(worst[0].jump), maxAt: { az: worst[0].az, r: worst[0].at }, median: r1(worst[180].jump), p90: r1(worst[36].jump) }
}
out.radialJump1m = {
  mesh: radial((x, z) => meshRidgeHeight(x, z)),
  ridgeBase: radial((x, z) => ridgeBase(x, z).y),
  mountain: radial((x, z) => mountainHeight(x, z, seed)),
  world: radial((x, z) => worldHeight(x, z, seed))
}

// 2. Continuous base vs drawn mesh, uncarved, inside the rings (r 200..1250).
{
  const diffs = []; let same = 0, n = 0
  for (let a = 0; a < 720; a++) for (let d = 200; d <= 1250; d += 5) {
    const az = a * Math.PI / 360, x = d * Math.sin(az), z = -d * Math.cos(az)
    const m = meshRidgeHeight(x, z), c = mountainHeight(x, z, seed)
    if (!Number.isFinite(m)) continue
    const e = Math.abs(c - m); diffs.push(e); n++; if (e < .001) same++
  }
  out.meshVsContinuous = { samples: n, within1mm: r3(same / n), p50: r3(pct(diffs, .5)), p90: r1(pct(diffs, .9)), p99: r1(pct(diffs, .99)), max: r1(diffs.reduce((a, b) => Math.max(a, b), 0)) }
}

// 3. Height difference between the mountains and the valley floor along the
//    river (what the carve removes), every 100 m; and the same for a straight
//    course at x = 0 (what the route search saves).
function along(sign) {
  const rows = []
  for (let a = 100; a <= 2000; a += 100) {
    const z = sign * a, x = riverCourse(z, seed)
    const floor = worldHeight(x, z, seed)
    const mesh = meshRidgeHeight(x, z), straight = meshRidgeHeight(0, z)
    rows.push({ z, riverX: r1(x), laneX: r1(pathCourse(z, seed)), halfWidth: r1(valleyHalfWidth(z, seed)), water: r3(waterLevel(z)), floor: r3(floor),
      base: r1(baseHeight(x, z, seed)), meshAbove: Number.isFinite(mesh) ? r1(mesh - floor) : null,
      straightMeshAbove: Number.isFinite(straight) ? r1(straight - floodLevel(z)) : null })
  }
  return rows
}
out.south = along(1)
out.north = along(-1)

// 4. Continuity of worldHeight: 0.25 m steps along lines, outside and across HOME.
function lineJump(x0, z0, x1, z1) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / .25)
  let prev = worldHeight(x0, z0, seed), mj = 0, at = null
  for (let i = 1; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n, y = worldHeight(x, z, seed)
    if (Math.abs(y - prev) > mj) { mj = Math.abs(y - prev); at = [r1(x), r1(z)] }
    prev = y
  }
  return { jump: r3(mj), at }
}
out.lineJump025 = {
  acrossSouthExit: lineJump(-300, 140, 300, 140),
  southSeamBand: lineJump(-300, 175, 300, 175),
  downstreamAxis: lineJump(riverCourse(80, seed) + 20, 60, riverCourse(2000, seed) + 20, 2000),
  negativeQuadrant: lineJump(-1800, -200, -200, -1800),
  outOfRing: lineJump(0, -1100, 0, -1700)
}

// 5. Exit corridor inside HOME: x-extent where the valley carves (>1 cm).
out.corridor = []
for (const z of [-150, -110, -76, 70, 72, 76, 90, 110, 130, 150, 175, 191]) {
  let lo = Infinity, hi = -Infinity, deepest = 0
  for (let x = -191; x <= 191; x += .5) {
    const c = carveDepth(x, z, seed)
    if (c > .01) { lo = Math.min(lo, x); hi = Math.max(hi, x) }
    deepest = Math.max(deepest, c)
  }
  out.corridor.push({ z, carvedX: lo <= hi ? [lo, hi] : null, deepest: r1(deepest) })
}
// Village untouched: |z| <= 68 inside HOME equals ground exactly.
{
  let diff = 0, n = 0, north = 0, south = 0
  for (let z = -151; z <= 152; z += .37) for (let x = -151; x <= 151; x += .41) {
    const same = Object.is(worldHeight(x, z, seed), ground(x, z))
    if (Math.abs(z) <= 68) { n++; if (!same) diff++ } else if (!same) z < 0 ? north++ : south++
  }
  out.village = { samplesAbsZ68: n, different: diff, corridorSamplesCarvedNorth: north, corridorSamplesCarvedSouth: south }
}

// 6. Chunks: time, seams (bitwise), LOD T-junction error, revisit fingerprint.
{
  const t0 = performance.now(); const c = sampleChunk(1, 9, { seed }); const ms = performance.now() - t0
  const t1 = performance.now(); sampleChunk(1, 9, { seed, normals: false }); const msNoNormals = performance.now() - t1
  let seamDiff = 0, pairs = 0, tj = 0
  for (const [cx, cz] of [[-1, -1], [-3, 2], [1, 3], [5, 12], [-20, -7], [0, -2]]) {
    const a = sampleChunk(cx, cz, { seed }), b = sampleChunk(cx + 1, cz, { seed }), d = sampleChunk(cx, cz + 1, { seed })
    const n = a.n
    for (let j = 0; j < n; j++) {
      if (!Object.is(a.heights[j * n + n - 1], b.heights[j * n])) seamDiff++
      for (let q = 0; q < 3; q++) if (!Object.is(a.normal[3 * (j * n + n - 1) + q], b.normal[3 * (j * n) + q])) seamDiff++
    }
    for (let i = 0; i < n; i++) if (!Object.is(a.heights[(n - 1) * n + i], d.heights[i])) seamDiff++
    pairs += 2
    // Fine (1 m) edge vs coarse (8 m) edge drawn as straight segments.
    const coarse = sampleChunk(cx + 1, cz, { seed, step: 8, normals: false })
    for (let j = 0; j < n - 1; j++) {
      const k = Math.floor(j / 8), t = (j % 8) / 8
      const lin = coarse.heights[k * coarse.n] * (1 - t) + coarse.heights[(k + 1) * coarse.n] * t
      tj = Math.max(tj, Math.abs(a.heights[j * n + n - 1] - lin))
    }
  }
  const alone = chunkHash(sampleChunk(3, 7, { seed }))
  for (let k = 0; k < 50; k++) sampleChunk(-k, k * 3 - 40, { seed, normals: false })
  const after = chunkHash(sampleChunk(3, 7, { seed }))
  out.chunks = { msWithNormals: Math.round(ms), msHeightsOnly: Math.round(msNoNormals), seamPairs: pairs, seamBitDifferences: seamDiff,
    lodT_junctionMax_m: r3(tj), revisit: { alone, after50Others: after, same: alone === after } }
}

// 7. Biomes over the first 2 km downstream (both banks, ±600 m), and the far field.
function census(x0, x1, z0, z1, step) {
  const count = Object.fromEntries(BIOMES.map(b => [b.id, 0])); let n = 0
  for (let z = z0; z <= z1; z += step) for (let x = x0; x <= x1; x += step) { count[biomeAt(x, z, seed).id]++; n++ }
  return Object.fromEntries(Object.entries(count).map(([k, v]) => [k, r3(v / n)]))
}
out.biomes = { southValley: census(-600, 600, 200, 2000, 25), farNW: census(-6000, -3000, -6000, -3000, 100) }

// 8. Water: the bed is under the water and the banks above it.
{
  let wet = Infinity, dry = Infinity
  for (let z = 80; z <= 5000; z += 7) {
    const x = riverCourse(z, seed)
    wet = Math.min(wet, waterLevel(z) - worldHeight(x, z, seed))
    dry = Math.min(dry, worldHeight(x + 8, z, seed) - waterLevel(z), worldHeight(x - 8, z, seed) - waterLevel(z))
  }
  out.water = { minDepthAtCentre: r3(wet), minBankAboveWater8m: r3(dry) }
}

// Routes (fixed, seed-independent) for the record.
out.route = { step: 25, south: Array.from(routeTable().south, r1), north: Array.from(routeTable().north, r1) }
out.chunkSize = CHUNK
console.log(JSON.stringify(out, null, 1))
