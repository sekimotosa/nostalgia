// Minimal PNG codec for the development-time Tatami import (node only, no
// dependencies). Reads 8/16-bit grey, grey+alpha, RGB, RGBA and palette images
// without interlacing, and writes 8-bit RGBA. Samples are returned as floats in
// 0..1 so 16-bit height and roughness keep their precision until the end.
import { inflateSync, deflateSync } from 'node:zlib'

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

export function decodePNG(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8 || !buffer.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error('not a PNG file')
  }
  let pos = 8, header, palette, transparency
  const data = []
  const info = { gamma: null, srgb: null, iccp: false }
  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos)
    const type = buffer.toString('latin1', pos + 4, pos + 8)
    const body = buffer.subarray(pos + 8, pos + 8 + length)
    pos += 12 + length
    if (type === 'IHDR') {
      header = {
        width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8],
        colorType: body[9], interlace: body[12],
      }
    } else if (type === 'PLTE') palette = body
    else if (type === 'tRNS') transparency = body
    else if (type === 'IDAT') data.push(body)
    else if (type === 'gAMA') info.gamma = body.readUInt32BE(0) / 100000
    else if (type === 'sRGB') info.srgb = body[0]
    else if (type === 'iCCP') info.iccp = true
    else if (type === 'IEND') break
  }
  if (!header) throw new Error('PNG without IHDR')
  const { width, height, depth, colorType, interlace } = header
  if (interlace) throw new Error('interlaced PNG is not supported')
  const channels = CHANNELS[colorType]
  if (!channels) throw new Error('unknown PNG colour type ' + colorType)
  if (colorType === 3 ? ![1, 2, 4, 8].includes(depth) : ![8, 16].includes(depth)) {
    throw new Error(`unsupported PNG bit depth ${depth} for colour type ${colorType}`)
  }
  const raw = inflateSync(Buffer.concat(data))
  const bitsPerPixel = channels * depth
  const stride = Math.ceil(width * bitsPerPixel / 8)
  const bpp = Math.max(1, bitsPerPixel >> 3)
  if (raw.length < height * (stride + 1)) throw new Error('truncated PNG data')
  const rows = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const out = rows.subarray(y * stride, (y + 1) * stride)
    const up = y ? rows.subarray((y - 1) * stride, y * stride) : null
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[i - bpp] : 0
      const b = up ? up[i] : 0
      const c = up && i >= bpp ? up[i - bpp] : 0
      let v = src[i]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else if (filter !== 0) throw new Error('bad PNG filter ' + filter)
      out[i] = v & 255
    }
  }
  // Expand to RGBA floats.
  const pixels = new Float32Array(width * height * 4)
  const max = (1 << depth) - 1
  for (let y = 0; y < height; y++) {
    const row = rows.subarray(y * stride, (y + 1) * stride)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      const sample = k => {
        const index = x * channels + k
        if (depth === 16) return row.readUInt16BE(index * 2) / max
        if (depth === 8) return row[index] / max
        const bit = index * depth
        return (row[bit >> 3] >> (8 - depth - (bit & 7)) & max) / max
      }
      if (colorType === 3) {
        const index = Math.round(sample(0) * max)
        if (!palette || index * 3 + 2 >= palette.length) throw new Error('palette index out of range')
        pixels[o] = palette[index * 3] / 255
        pixels[o + 1] = palette[index * 3 + 1] / 255
        pixels[o + 2] = palette[index * 3 + 2] / 255
        pixels[o + 3] = transparency && index < transparency.length ? transparency[index] / 255 : 1
      } else if (channels <= 2) {
        const g = sample(0)
        pixels[o] = pixels[o + 1] = pixels[o + 2] = g
        pixels[o + 3] = channels === 2 ? sample(1) : 1
      } else {
        pixels[o] = sample(0)
        pixels[o + 1] = sample(1)
        pixels[o + 2] = sample(2)
        pixels[o + 3] = channels === 4 ? sample(3) : 1
      }
    }
  }
  return { width, height, depth, colorType, channels, pixels, ...info }
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
function crc32(buf) {
  let c = -1
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function chunk(type, body) {
  const out = Buffer.alloc(12 + body.length)
  out.writeUInt32BE(body.length, 0)
  out.write(type, 4, 'latin1')
  body.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length)
  return out
}

// rgba: Uint8Array/Uint8ClampedArray of width*height*4, or 16-bit grey when
// options.grey16 is a Uint16Array (used by tests to make realistic inputs).
export function encodePNG(width, height, rgba, { grey16 = null } = {}) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = grey16 ? 16 : 8
  ihdr[9] = grey16 ? 0 : 6
  const stride = grey16 ? width * 2 : width * 4
  const raw = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y++) {
    const row = raw.subarray(y * (stride + 1) + 1)
    if (grey16) for (let x = 0; x < width; x++) row.writeUInt16BE(grey16[y * width + x], x * 2)
    else Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(row)
  }
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
