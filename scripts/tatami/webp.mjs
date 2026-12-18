// WebP container helpers for the Tatami import (node only).
// Chromium wraps every WebP in VP8X with an sRGB ICC profile. The maps are
// opaque and three uploads them without colour conversion, so keep only the
// image chunk: a plain, untagged WebP like the existing farm maps.
export function plainWebP(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') throw new Error('not a WebP file')
  let image = null, alpha = false
  for (let p = 12; p + 8 <= buf.length;) {
    const type = buf.toString('latin1', p, p + 4), size = buf.readUInt32LE(p + 4)
    if (type === 'VP8 ' || type === 'VP8L') image = buf.subarray(p, p + 8 + size + (size & 1))
    if (type === 'ALPH' || type === 'ANIM') alpha = true
    p += 8 + size + (size & 1)
  }
  if (!image) throw new Error('WebP without an image chunk')
  const lossless = image.toString('latin1', 0, 4) === 'VP8L'
  if (alpha) return { webp: buf, lossless }
  const head = Buffer.alloc(12)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(4 + image.length, 4)
  head.write('WEBP', 8, 'latin1')
  return { webp: Buffer.concat([head, image]), lossless }
}
