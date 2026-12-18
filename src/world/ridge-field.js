// The village's mountain rings as a pure height field (no three), for world
// generation in node and workers. meshTierHeight / meshSurfaceHeight reproduce
// src/ridges.js tierHeight / surfaceHeight bit for bit (tests/world-height.test.js
// guards the copy). ridges.js itself is not changed.
//
// The mesh surface is discontinuous: each tier ends at its outer rim while
// still high, so the visible top drops by up to ~55 m within 1 m (measured,
// notes/HANDOFF.md 第9回 worldp0). ridgeBase() is the continuous version used
// for walking ground: near a tier's rim it blends into the surface of the
// other tiers, so the max of all tiers never jumps.
import { fractal, smooth, noise, clamp } from '../land.js'

// Copied from src/ridges.js (keep in sync; the test fails if they drift).
const SLICES = [663, 497, 381, 347], RINGS = [24, 18, 14, 12], RADIUS = [215, 355, 640, 1170]
const reach = (tier, sx, cz) => .046 * noise(5 * sx + 6, 5 * cz + 4)

function build(tier) {
  const slices = SLICES[tier], rings = RINGS[tier], r = RADIUS[tier]
  const verts = new Float32Array(slices * (rings + 1) * 3)
  let o = 0
  for (let j = 0; j <= rings; j++) {
    const v = j / rings
    for (let i = 0; i < slices; i++) {
      const az = Math.PI * 2 * i / slices
      const sx = Math.sin(az), cz = -Math.cos(az)
      const f = fractal(sx * 3.28 + 134 + tier * 87, cz * 3.28 - 5.2, 6, .582)
      const crest = .704 + .123 * noise(6.31 * sx + tier, 6.31 * cz)
      const side = Math.abs(Math.sin(az + .13 - tier * .13))
      const valley = smooth(.025, .926, side)
      const peak = [
        .088 + valley * .257 + f * .062,
        .178 + valley * .179 + f * .063,
        .237 + valley * .137 + f * .079,
        .306 + valley * .125 + f * .069
      ][tier]
      const k = .49 + v * .67 + reach(tier, sx, cz)
      const dist = r * k
      const x = dist * sx, z = dist * cz
      const slope = 1 - Math.abs(v - crest) / crest
      const rough = fractal(17.4 * x / r + 625, 15.5 * z / r - 88.61, 5, .64)
      const ravine = 1 - Math.abs(fractal(sx * 9.3 + v * .54 + tier, cz * 9.3 + v * .79 + 4.11, 4, .51))
      const gully = Math.abs(fractal(az * slices * .021 + tier * 13, v * 1.7 + tier, 3, .5))
      const cut = (1 - smooth(0, .22, gully)) * Math.sin(Math.PI * clamp(v / crest)) * .011
      const y = .605 * r * ((peak + rough * .021 + ravine * .023 - cut) * slope - .041 * (1 - slope)) - .8
      verts[o++] = x; verts[o++] = y; verts[o++] = z
    }
  }
  return { tier, slices, rings, r, verts }
}

let tiers
export const TIERS = 4
export function ridgeTierData() {
  return tiers ??= [0, 1, 2, 3].map(build)
}

// Ring coordinate of a point for one tier: v in [0,1) inside the ring.
export function tierV(t, x, z) {
  const { r } = ridgeTierData()[t]
  const d = Math.hypot(x, z)
  let az = Math.atan2(x, -z)
  if (az < 0) az += Math.PI * 2
  const sx = Math.sin(az), cz = -Math.cos(az)
  return (d / r - .49 - reach(t, sx, cz)) / .67
}

// Same arithmetic as ridges.js tierHeight (-Infinity outside the ring).
export function meshTierHeight(t, x, z) {
  const { slices, rings, r, verts } = ridgeTierData()[t]
  const d = Math.hypot(x, z)
  let az = Math.atan2(x, -z)
  if (az < 0) az += Math.PI * 2
  const sx = Math.sin(az), cz = -Math.cos(az)
  const v = (d / r - .49 - reach(t, sx, cz)) / .67
  if (v < 0 || v >= 1) return -Infinity
  const fi = az / (Math.PI * 2) * slices, fj = v * rings
  const i = Math.floor(fi) % slices, j = Math.min(rings - 1, Math.floor(fj))
  const u = fi - Math.floor(fi), w = fj - j
  const i1 = (i + 1) % slices
  const y = (a, b) => verts[((j + b) * slices + a) * 3 + 1]
  return u + w <= 1
    ? y(i, 0) + u * (y(i1, 0) - y(i, 0)) + w * (y(i, 1) - y(i, 0))
    : y(i1, 1) + (1 - u) * (y(i, 1) - y(i1, 1)) + (1 - w) * (y(i1, 0) - y(i1, 1))
}

// The tallest tier as drawn (ridges.js surfaceHeight without the village
// ground, which world/height.js handles itself).
export function meshRidgeHeight(x, z) {
  let y = -Infinity
  for (let t = 0; t < TIERS; t++) y = Math.max(y, meshTierHeight(t, x, z))
  return y
}

// Crest position (in v) of the outermost tier at this azimuth: the far
// terrain takes over only behind it, so the skyline seen from the village
// is kept.
export function outerCrest(x, z) {
  let az = Math.atan2(x, -z)
  if (az < 0) az += Math.PI * 2
  const sx = Math.sin(az), cz = -Math.cos(az)
  return .704 + .123 * noise(6.31 * sx + 3, 6.31 * cz)
}

// Rim fade width in v. Inside [RIM, 1-RIM] a tier keeps its mesh height.
export const RIM = .12

// Continuous mountains: max over tiers, where each tier near its rims slides
// down onto the tallest of the other tiers (so the max is continuous; the
// tier contributes exactly the others' height at its rim). Returns
// { y, tier, v, mesh } — mesh is the drawn height, for the difference.
// y is -Infinity only where no tier exists.
export function ridgeBase(x, z) {
  const raw = [0, 0, 0, 0], vs = [0, 0, 0, 0]
  let mesh = -Infinity
  for (let t = 0; t < TIERS; t++) {
    vs[t] = tierV(t, x, z)
    raw[t] = meshTierHeight(t, x, z)
    if (raw[t] > mesh) mesh = raw[t]
  }
  let y = -Infinity, tier = -1
  for (let t = 0; t < TIERS; t++) {
    if (raw[t] === -Infinity) continue
    let others = -Infinity
    for (let s = 0; s < TIERS; s++) if (s !== t && raw[s] > others) others = raw[s]
    const v = vs[t]
    const rim = Math.max(smooth(RIM, 0, v), smooth(1 - RIM, 1, v))
    // With no other tier underneath (outside every other ring) keep the raw
    // height; the caller blends to the far terrain there.
    const h = others === -Infinity || others >= raw[t] ? raw[t] : raw[t] + (others - raw[t]) * rim
    if (h > y) { y = h; tier = t }
  }
  return { y, tier, v: vs[3], mesh }
}
