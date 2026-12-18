// worldHeight(x, z, seed): the ground of the endless world, in metres. Pure.
//
// Contract (tests/world-height.test.js, measured in notes/HANDOFF.md 第9回 worldp0):
//  - Inside the village rectangle HOME and |z| <= CARVE[0]: exactly ground(x,z).
//  - Inside HOME with |z| > CARVE[0]: ground, carved only along the river
//    corridor (the exit). Elsewhere in HOME (hills off the corridor) = ground.
//  - Seam band (HOME edge .. +SEAM): mix(ground, outer, smooth). Continuous.
//  - Mountain rings: the drawn ridges (ridge-field.js ridgeBase, continuous
//    version of the mesh), carved by the river valley.
//  - Beyond the outermost crest: seeded far terrain (relief), carved likewise.
//  - Defined and finite for every finite (x, z), negative coordinates included.
//  - Deterministic: depends only on (seed, x, z). No caches that change values.
import { ground, noise, smooth, mix, clamp, riverRadius } from '../land.js'
import { fbm2, WORLD_SEED, SALT } from './seed.js'
import { ridgeBase, outerCrest } from './ridge-field.js'
import { riverCourse, waterLevel, floodLevel, valleyHalfWidth } from './course.js'

// The village terrain mesh (terrain.js) covers this rectangle.
export const HOME = Object.freeze({ x0: -151, x1: 151, z0: -151, z1: 152 })
export const SEAM = 41            // HOME edge -> 192 m (chunk boundary at ±3·64)
export const CARVE = [68, 76]     // the valley exit opens over this |z| span
export const WALL_SLOPE = [.38, .62]
export const EXIT_WALL = 1

// Chebyshev distance outside HOME (<= 0 inside).
export function homeDistance(x, z) {
  return Math.max(Math.abs(x) - HOME.x1, z > 0 ? z - HOME.z1 : HOME.z0 - z)
}

// Seeded relief beyond the rings: always at least 8 m above the flood datum,
// up to ~330 m. e (0..1) is the "relief" parameter shared with biome.js.
export function relief(x, z, seed = WORLD_SEED) {
  return clamp(.5 + .75 * fbm2(seed, SALT.relief, x / 1500, z / 1500, 3))
}
export function farHeight(x, z, seed = WORLD_SEED) {
  const e = relief(x, z, seed)
  const hills = .5 + .5 * fbm2(seed, SALT.detail, x / 300, z / 300, 4)
  const grain = .5 + .5 * fbm2(seed, SALT.detail + 1, x / 60, z / 60, 3)
  return floodLevel(z) + 8 + 250 * e * e + 35 * hills * (.3 + e) + 6 * grain
}

// Uncarved terrain outside the village: ridges, then the far relief behind
// the outermost crest.
export function mountainHeight(x, z, seed = WORLD_SEED) {
  const r = ridgeBase(x, z)
  const crest = outerCrest(x, z)
  // Over the whole back slope of the outermost ring (hidden from the village).
  const toFar = Number.isFinite(r.v) ? smooth(crest + .02, 1, r.v) : 1
  const beyond = r.v >= 1 || Math.hypot(x, z) > 1500
  if (beyond) return farHeight(x, z, seed)
  // Inside the innermost ring (only reachable in the seam band): valley floor.
  const ridge = Number.isFinite(r.y) ? r.y : 0
  return toFar > 0 ? mix(ridge, farHeight(x, z, seed), toFar) : ridge
}

// Uncarved height everywhere: ground in HOME, blended over the seam band.
export function baseHeight(x, z, seed = WORLD_SEED) {
  const d = homeDistance(x, z)
  if (d <= 0) return ground(x, z)
  if (d >= SEAM) return mountainHeight(x, z, seed)
  return mix(ground(x, z), mountainHeight(x, z, seed), smooth(0, SEAM, d))
}

// Valley cross-section around the river: the bed and banks (same formula as
// ground()'s channel, so the exit matches the village), the floodplain, then
// walls rising at WALL_SLOPE. Unbounded above; the carve takes min with base.
export function valleyProfile(x, z, seed = WORLD_SEED) {
  const centre = riverCourse(z, seed)
  const side = Math.abs(x - centre), w = waterLevel(z), fp = floodLevel(z)
  const channel = side - riverRadius(z)
  if (channel < 0) {
    const bed = .31 + .07 * Math.sin(z * 1.05 - x * .74) + .092 * noise(x * 2, z * 1.34) + .031 * noise(x * 8, z * 8)
    return w - bed * smooth(0, -.64, channel)
  }
  const top = fp - .027 + .073 * noise(.8 * x, z * .7) + .03 * noise(5 * x, z * 6)
  if (channel < 1.15) return mix(w, top, smooth(-.065, 1.135, channel))
  const s = side - valleyHalfWidth(z, seed)
  if (s <= 0) return top
  // Steep (45°) through the exit so the cut stays narrow in the village
  // rectangle; seeded gentler slopes beyond.
  const seeded = mix(WALL_SLOPE[0], WALL_SLOPE[1], .5 + .5 * fbm2(seed, SALT.wall, z / 400, x > centre ? 1 : 0, 2))
  const k = mix(EXIT_WALL, seeded, smooth(HOME.z1, 320, Math.abs(z)))
  const R = 24 // rounded toe
  const rise = s < R ? k * s * s / (2 * R) : k * (s - R / 2)
  const rough = smooth(0, 40, s) * 4 * fbm2(seed, SALT.wall + 1, x / 50, z / 50, 3)
  return top + rise + rough
}

// How far the exit corridor is carved at this |z| (0 in the village).
export const carveWeight = z => smooth(CARVE[0], CARVE[1], Math.abs(z))

export function worldHeight(x, z, seed = WORLD_SEED) {
  const base = baseHeight(x, z, seed)
  const c = carveWeight(z)
  if (c === 0) return base
  const p = valleyProfile(x, z, seed)
  return p >= base ? base : mix(base, p, c)
}

// Metres removed by the valley (0 where untouched). Layers that place trees
// or mask the ridge mesh read this; they must not hide what the village sees.
export function carveDepth(x, z, seed = WORLD_SEED) {
  return baseHeight(x, z, seed) - worldHeight(x, z, seed)
}

// Gradient-based normal, central differences with a fixed eps (independent
// of the mesh resolution, so chunk edges and LOD neighbours agree exactly).
export const NORMAL_EPS = .5
export function worldNormal(x, z, seed = WORLD_SEED) {
  const e = NORMAL_EPS
  const gx = (worldHeight(x + e, z, seed) - worldHeight(x - e, z, seed)) / (2 * e)
  const gz = (worldHeight(x, z + e, seed) - worldHeight(x, z - e, seed)) / (2 * e)
  const l = Math.hypot(gx, 1, gz)
  return [-gx / l, 1 / l, -gz / l]
}
