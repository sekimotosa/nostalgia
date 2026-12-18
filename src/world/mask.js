// Coverage mask: which 64 m chunks are drawn by the generated world. Pure
// (no three, no DOM). WORLD_PLAN 4.5: a 128² R8 texture, one texel per chunk,
// centred on the origin (8192 m square). The far scenery (ridges.js, the
// forest impostors) will discard fragments where the mask is 1, so the
// mountains and forest stay visible everywhere else — nothing far is removed,
// only the ground the player actually walks on replaces the coarse mesh.
//
// Contract (tests/world-stream.test.js):
//  - texel (i, j) covers chunk (cx, cz) = (i - size/2, j - size/2); the data
//    is row-major by z (j) then x (i), ready for a DataTexture(RedFormat).
//  - set/clear outside the square are ignored and counted (outside), never
//    wrap; the caller learns that a far chunk is not masked.
//  - version increases on every change, so the renderer re-uploads only
//    when needed, in the same frame the chunk is shown or hidden.
import { CHUNK } from './chunk.js'

export function createCoverageMask(size = 128) {
  if (!Number.isInteger(size) || size < 2 || size % 2) throw new RangeError('size must be an even integer')
  const half = size / 2
  const data = new Uint8Array(size * size)
  let count = 0, outside = 0, version = 0
  const index = (cx, cz) => {
    const i = cx + half, j = cz + half
    return i < 0 || j < 0 || i >= size || j >= size ? -1 : j * size + i
  }
  const write = (cx, cz, v) => {
    const k = index(cx, cz)
    if (k < 0) { outside += v ? 1 : -1; return false }
    if (data[k] === v) return false
    data[k] = v; count += v ? 1 : -1; version++
    return true
  }
  return {
    size, data, texel: CHUNK, extent: size * CHUNK,
    // World origin of texel (0, 0): uv = (xz - origin) / extent.
    origin: -half * CHUNK,
    set: (cx, cz) => write(cx, cz, 255),
    clear: (cx, cz) => write(cx, cz, 0),
    has: (cx, cz) => { const k = index(cx, cz); return k >= 0 && data[k] !== 0 },
    // Point query, as the shaders will do it: floor(xz / 64).
    covers: (x, z) => { const k = index(Math.floor(x / CHUNK), Math.floor(z / CHUNK)); return k >= 0 && data[k] !== 0 },
    get count() { return count },
    get outside() { return outside },
    get version() { return version }
  }
}
