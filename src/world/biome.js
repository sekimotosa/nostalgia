// Biomes by the multi-noise idea (general knowledge of Minecraft 1.18+; the two
// articles in docs/REF_INFO5.md are not yet checked): a few smooth parameters
// per point, and the biome whose representative point is nearest in that
// parameter space. Summer only, so no temperature. Pure.
//
// Parameters (all 0..1):
//  E elevation above the flood datum (from the carved worldHeight)
//  W water: closeness to the main river, roughened by noise
//  S settlement: high around the village (r < 600 m), seeded beyond
//
// Contract: biomeAt is a function of (seed, x, z) only; weights sum to 1;
// the id is the argmax of weights. Objects pick the id at their own position
// (shapes are never blended across a border); ground colour may use weights.
import { clamp, smooth } from '../land.js'
import { fbm2, WORLD_SEED, SALT } from './seed.js'
import { worldHeight } from './height.js'
import { riverCourse, floodLevel } from './course.js'

export const BIOMES = Object.freeze([
  { id: 'paddy',  name: '田園',       at: [.02, .7, .75] },
  { id: 'kawara', name: '河原',       at: [.0, 1.0, .25] },
  { id: 'yato',   name: '谷戸・棚田', at: [.14, .45, .5] },
  { id: 'zoki',   name: '雑木林・竹林', at: [.4, .2, .45] },
  { id: 'sugi',   name: '杉の山',     at: [.75, .1, .2] }
])
const SIGMA = .18

export function biomeParams(x, z, seed = WORLD_SEED, height = worldHeight(x, z, seed)) {
  const E = clamp((height - floodLevel(z)) / 220)
  const d = Math.abs(x - riverCourse(z, seed))
  const W = clamp(Math.exp(-d / 110) + .15 * fbm2(seed, SALT.water, x / 600, z / 600, 2))
  const r = Math.hypot(x, z)
  const S = clamp(smooth(1200, 600, r) + (1 - smooth(1200, 600, r)) * (.5 + .6 * fbm2(seed, SALT.settle, x / 2000, z / 2000, 3)))
  return [E, W, S]
}

export function biomeAt(x, z, seed = WORLD_SEED, height) {
  const p = biomeParams(x, z, seed, height)
  const weights = new Array(BIOMES.length)
  let total = 0, best = 0
  for (let i = 0; i < BIOMES.length; i++) {
    const q = BIOMES[i].at
    // Elevation counts double: it is what the eye reads first.
    const d2 = 4 * (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2
    weights[i] = Math.exp(-d2 / (SIGMA * SIGMA))
    total += weights[i]
    if (weights[i] > weights[best]) best = i
  }
  // Far from every representative all weights underflow: fall back to nearest.
  if (!(total > 0)) {
    let bestD = Infinity
    for (let i = 0; i < BIOMES.length; i++) {
      const q = BIOMES[i].at
      const d2 = 4 * (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2
      if (d2 < bestD) { bestD = d2; best = i }
    }
    weights.fill(0); weights[best] = 1; total = 1
  }
  for (let i = 0; i < weights.length; i++) weights[i] /= total
  return { id: BIOMES[best].id, index: best, weights, params: p }
}
