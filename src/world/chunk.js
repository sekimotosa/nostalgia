// Chunks: 64 m squares (the same size as the forest's near grid,
// grove/woodland.js GEOMETRY). Pure: sampling returns typed arrays only.
//
// Contract (tests/world-chunks.test.js):
//  - chunkOf uses floor, so x = -0.5 is in chunk -1 and -0 is in chunk 0.
//  - Vertex (i, j) of chunk (cx, cz) at step s lies at x = cx*64 + i*s,
//    z = cz*64 + j*s, computed from integers (exact in float64), so the
//    shared edge of two neighbours evaluates the same (x, z) and the heights
//    and normals are bit-identical — for every pair of steps that divide 64.
//  - A chunk depends only on (seed, cx, cz, step): building it alone, after
//    other chunks, or again after being discarded gives the same bytes.
import { worldHeight, worldNormal, carveDepth } from './height.js'
import { WORLD_SEED, GEN_VERSION } from './seed.js'

export const CHUNK = 64
export const STEPS = Object.freeze([1, 2, 4, 8])

export function chunkOf(x, z) {
  return { cx: Math.floor(x / CHUNK) + 0, cz: Math.floor(z / CHUNK) + 0 }
}
export const chunkKey = (cx, cz) => `${cx},${cz}`
export const chunkOrigin = (cx, cz) => ({ x: cx * CHUNK, z: cz * CHUNK })

// Chunks whose square lies within radius of (x, z), nearest first.
export function chunksWithin(x, z, radius) {
  const out = []
  const c0 = Math.floor((x - radius) / CHUNK), c1 = Math.floor((x + radius) / CHUNK)
  const d0 = Math.floor((z - radius) / CHUNK), d1 = Math.floor((z + radius) / CHUNK)
  for (let cz = d0; cz <= d1; cz++) for (let cx = c0; cx <= c1; cx++) {
    const dx = Math.max(cx * CHUNK - x, 0, x - (cx + 1) * CHUNK)
    const dz = Math.max(cz * CHUNK - z, 0, z - (cz + 1) * CHUNK)
    const d = Math.hypot(dx, dz)
    if (d <= radius) out.push({ cx, cz, d })
  }
  return out.sort((a, b) => a.d - b.d || a.cz - b.cz || a.cx - b.cx)
}

// Heights (n×n, row-major by z then x), normals (n×n×3), carve depth (n×n).
export function sampleChunk(cx, cz, { step = 1, seed = WORLD_SEED, normals = true } = {}) {
  if (!STEPS.includes(step)) throw new RangeError(`step must be one of ${STEPS}`)
  const n = CHUNK / step + 1
  const heights = new Float32Array(n * n), carve = new Float32Array(n * n)
  const normal = normals ? new Float32Array(n * n * 3) : null
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx * CHUNK + i * step, z = cz * CHUNK + j * step, k = j * n + i
    heights[k] = worldHeight(x, z, seed)
    carve[k] = carveDepth(x, z, seed)
    if (normal) normal.set(worldNormal(x, z, seed), 3 * k)
  }
  return { cx, cz, step, n, seed, version: GEN_VERSION, heights, normal, carve }
}

// FNV-1a over the bytes of the chunk's arrays: a revisit fingerprint.
export function chunkHash(chunk) {
  let h = 0x811c9dc5
  for (const a of [chunk.heights, chunk.normal, chunk.carve]) {
    if (!a) continue
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}
