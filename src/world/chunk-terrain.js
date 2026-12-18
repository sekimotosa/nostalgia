// Chunk terrain arrays: the vertex data a renderer needs for one chunk,
// built from sampleChunk (chunk.js). Pure: typed arrays only, no three, so it
// runs in node and, later, in a module worker (transferable buffers).
//
// Contract (tests/world-stream.test.js):
//  - position is local to the chunk origin (x = i*step, z = j*step), so a
//    mesh placed at chunkOrigin keeps float32 precision far from the origin;
//    the world position of every grid vertex is exact (integers).
//  - normal comes from worldNormal (height differences), not from the
//    triangles, so shading matches across chunk edges and LODs.
//  - triangles split each quad along the (i+1, j)–(i, j+1) diagonal, counter-
//    clockwise seen from above (+y). heightIn interpolates exactly these
//    triangles, so walking on the data matches the drawn surface.
//  - a skirt (border vertices dropped by `skirt` m, facing out) hides the
//    LOD T-joint gaps (worldp0: up to 1.58 m between 1 m and 8 m edges).
//  - index is Uint16 (at most 65² + 4·65 vertices).
import { sampleChunk, chunkOrigin, CHUNK } from './chunk.js'
import { WORLD_SEED } from './seed.js'

export const SKIRT = 2

export function chunkTerrain(cx, cz, { step = 1, seed = WORLD_SEED, skirt = SKIRT } = {}) {
  const s = sampleChunk(cx, cz, { step, seed, normals: true })
  const n = s.n, grid = n * n, edge = skirt > 0 ? 4 * n : 0
  const position = new Float32Array((grid + edge) * 3)
  const normal = new Float32Array((grid + edge) * 3)
  normal.set(s.normal)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i
    position[3 * k] = i * step; position[3 * k + 1] = s.heights[k]; position[3 * k + 2] = j * step
  }
  const quads = (n - 1) * (n - 1), skirtQuads = skirt > 0 ? 4 * (n - 1) : 0
  const index = new Uint16Array(6 * (quads + skirtQuads))
  let w = 0
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1
    index[w++] = a; index[w++] = c; index[w++] = b
    index[w++] = b; index[w++] = c; index[w++] = d
  }
  if (skirt > 0) {
    // Edges: top vertex index along increasing i or j; flip so faces look out.
    const edges = [
      { at: t => t, flip: false },                 // j = 0     (-z)
      { at: t => (n - 1) * n + t, flip: true },    // j = n-1   (+z)
      { at: t => t * n + n - 1, flip: false },     // i = n-1   (+x)
      { at: t => t * n, flip: true }               // i = 0     (-x)
    ]
    let v = grid
    for (const e of edges) {
      const base = v
      for (let t = 0; t < n; t++, v++) {
        const top = e.at(t)
        position[3 * v] = position[3 * top]
        position[3 * v + 1] = position[3 * top + 1] - skirt
        position[3 * v + 2] = position[3 * top + 2]
        normal.copyWithin(3 * v, 3 * top, 3 * top + 3)
      }
      for (let t = 0; t < n - 1; t++) {
        const p0 = e.at(t), p1 = e.at(t + 1), q0 = base + t, q1 = base + t + 1
        if (!e.flip) { index[w++] = p0; index[w++] = p1; index[w++] = q0; index[w++] = p1; index[w++] = q1; index[w++] = q0 }
        else { index[w++] = p0; index[w++] = q0; index[w++] = p1; index[w++] = p1; index[w++] = q0; index[w++] = q1 }
      }
    }
  }
  const origin = chunkOrigin(cx, cz)
  return {
    cx, cz, step, n, seed, version: s.version, origin, skirt,
    heights: s.heights, carve: s.carve, position, normal, index,
    bytes: s.heights.byteLength + s.carve.byteLength + position.byteLength + normal.byteLength + index.byteLength
  }
}

// Height of the drawn triangles at world (x, z), or NaN outside the chunk.
export function heightIn(t, x, z) {
  const lx = (x - t.origin.x) / t.step, lz = (z - t.origin.z) / t.step, last = t.n - 1
  if (!(lx >= 0 && lz >= 0 && lx <= last && lz <= last)) return NaN
  const i = Math.min(Math.floor(lx), last - 1), j = Math.min(Math.floor(lz), last - 1)
  const fx = lx - i, fz = lz - j, h = t.heights, n = t.n
  const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1]
  return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz)
}

// Typed arrays to transfer from a worker (postMessage(t, transferList(t))).
export const transferList = t => [t.heights, t.carve, t.position, t.normal, t.index].map(a => a.buffer)

export { CHUNK }
