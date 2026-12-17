import { CELL, NOISE, SHAPES, makeShape, makeNoise } from './cloud-shapes.js'

const plane = CELL * CELL
const atlasBytes = plane * CELL * SHAPES
export const volumeBytes = atlasBytes + NOISE ** 3 * 4

// Adjacent depth slices of the distance field are very similar. Store the
// byte differences before gzip, and likewise along X for the RGBA noise.
// Addition in the Uint8Array wraps, recovering every byte exactly.
export function bakeVolumes() {
  const bytes = new Uint8Array(volumeBytes)
  for (let i = 0; i < SHAPES; i++) bytes.set(makeShape(i), i * CELL ** 3)
  bytes.set(makeNoise(), atlasBytes)
  for (let i = atlasBytes - 1; i >= plane; i--) bytes[i] -= bytes[i - plane]
  for (let i = volumeBytes - 1; i >= atlasBytes + 4; i--) bytes[i] -= bytes[i - 4]
  return bytes
}

export function restoreVolumes(buffer) {
  const atlas = new Uint8Array(buffer, 0, atlasBytes)
  const noise = new Uint8Array(buffer, atlasBytes)
  for (let i = plane; i < atlas.length; i++) atlas[i] += atlas[i - plane]
  for (let i = 4; i < noise.length; i++) noise[i] += noise[i - 4]
  return [atlas, noise]
}
