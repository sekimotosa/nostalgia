// World generation: seeds, hashing and seeded noise. Pure: no three, no DOM,
// no Math.random. Every value is a function of (seed, integers/coordinates).
import { random, smooth, mix } from '../land.js'

// The default world. Everyone who plays without ?seed= sees the same world.
export const WORLD_SEED = 0x6d696e61 // 'mina'
// Bump when a generation rule changes (saved places stay, the scenery moves).
export const GEN_VERSION = 1

// Fixed salts, one stream per purpose so adding houses never moves trees.
export const SALT = Object.freeze({
  course: 11, valley: 12, relief: 13, detail: 14, settle: 15, water: 16, wall: 17,
  houses: 101, jizo: 102, trees: 103, grass: 104
})

// 32-bit hash of any number of integers (murmur3 finaliser per word).
// Non-integers are truncated with |0, so pass integers (chunk / lattice ids).
export function hash32(...ints) {
  let h = 0x811c9dc5 ^ ints.length
  for (const v of ints) {
    let k = Math.imul(v | 0, 0xcc9e2d51)
    k = Math.imul((k << 15) | (k >>> 17), 0x1b873593)
    h ^= k
    h = Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64 | 0
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

// Uniform in [-1, 1) for a lattice point.
export const lattice = (...ints) => hash32(...ints) / 2147483648 - 1

// Random stream for one purpose in one chunk: rngFor(seed, SALT.jizo, cx, cz).
export const rngFor = (seed, salt, ...ints) => random(hash32(seed, salt, GEN_VERSION, ...ints))

// Quintic fade: C² so derivatives (normals) are continuous across cells.
const fade = t => t * t * t * (t * (t * 6 - 15) + 10)

// Seeded 1-D value noise in [-1, 1].
export function noise1(seed, salt, t) {
  const i = Math.floor(t), f = fade(t - i)
  return mix(lattice(seed, salt, i), lattice(seed, salt, i + 1), f)
}

// Seeded 2-D value noise in [-1, 1]. Negative coordinates use floor, so the
// lattice is continuous across zero (no mirrored cell at the origin).
export function noise2(seed, salt, x, z) {
  const i = Math.floor(x), j = Math.floor(z)
  const s = fade(x - i), t = fade(z - j)
  return mix(mix(lattice(seed, salt, i, j), lattice(seed, salt, i + 1, j), s),
             mix(lattice(seed, salt, i, j + 1), lattice(seed, salt, i + 1, j + 1), s), t)
}

// Fractal sum of noise2, normalised to [-1, 1].
export function fbm2(seed, salt, x, z, octaves = 4, persistence = .5) {
  let f = 0, a = 1, total = 0
  for (let k = 0; k < octaves; k++) {
    f += a * noise2(seed, salt + 7919 * k, x, z)
    total += a
    // Rotate between octaves so lattice axes do not line up.
    const u = x * 1.6 + z * 1.2, w = z * 1.6 - x * 1.2
    x = u + 31.7; z = w - 17.3
    a *= persistence
  }
  return f / total
}

export { smooth, mix }
