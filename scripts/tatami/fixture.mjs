// Synthetic Tatami-like maps for tests and the dedicated test build ONLY.
// They are never imported into src/ (the importer refuses a FIXTURE directory
// outside test-results/). Seamless planks whose grain runs across the image
// (u) by default, so the importer's rotation path is exercised too.
import { encodePNG } from './png.mjs'

const TAU = Math.PI * 2

export function woodHeight(width, height, { grain = 'u', planks = 4, seed = 1 } = {}) {
  const h = new Float32Array(width * height)
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      // a: along the grain, b: across it, both 0..1 and periodic.
      const a = grain === 'u' ? c / width : r / height
      const b = grain === 'u' ? r / height : c / width
      const warp = 0.012 * Math.sin(TAU * (2 * a + seed * 0.37)) + 0.006 * Math.sin(TAU * (5 * a + 3 * b + seed))
      const ring = 0.5 + 0.5 * Math.sin(TAU * (planks * 7 * (b + warp)) + 3 * Math.sin(TAU * a * 3))
      const fine = 0.5 + 0.5 * Math.sin(TAU * (planks * 31 * (b + 0.4 * warp)))
      const across = (b * planks) % 1
      const groove = Math.min(1, Math.min(across, 1 - across) / 0.025)
      const knot = Math.exp(-(((a - 0.6) * 9) ** 2 + ((b - 0.37) * 30) ** 2))
      h[r * width + c] = Math.min(1, Math.max(0, (0.55 + 0.2 * ring + 0.06 * fine - 0.25 * knot) * (0.35 + 0.65 * groove)))
    }
  }
  return h
}

// Tangent-space normal of a height field. Green follows the convention:
// 'gl' up the image, 'dx' down the image.
export function normalFromHeight(h, width, height, convention = 'dx', strength = 6) {
  const out = new Uint8ClampedArray(width * height * 4)
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const H = (x, y) => h[((y + height) % height) * width + (x + width) % width]
      const nx = -(H(c + 1, r) - H(c - 1, r)) * strength
      let ny = (H(c, r + 1) - H(c, r - 1)) * strength
      if (convention === 'dx') ny = -ny
      const l = Math.hypot(nx, ny, 1)
      const o = (r * width + c) * 4
      out[o] = Math.round((nx / l * 0.5 + 0.5) * 255)
      out[o + 1] = Math.round((ny / l * 0.5 + 0.5) * 255)
      out[o + 2] = Math.round((1 / l * 0.5 + 0.5) * 255)
      out[o + 3] = 255
    }
  }
  return out
}

export function fixtureMaps(width = 600, height = 600, { grain = 'u', normal = 'dx' } = {}) {
  const h = woodHeight(width, height, { grain })
  const base = new Uint8ClampedArray(width * height * 4)
  const rough = new Uint8ClampedArray(width * height * 4)
  const ao = new Uint8ClampedArray(width * height * 4)
  const h16 = new Uint16Array(width * height)
  for (let i = 0; i < h.length; i++) {
    const v = h[i]
    // Weathered grey-brown wood, sRGB-encoded.
    base.set([Math.round(95 + 90 * v), Math.round(72 + 70 * v), Math.round(50 + 48 * v), 255], i * 4)
    const r = Math.round(255 * (0.5 + 0.35 * (1 - v)))
    rough.set([r, r, r, 255], i * 4)
    const a = Math.round(255 * Math.min(1, 0.45 + 0.7 * v))
    ao.set([a, a, a, 255], i * 4)
    h16[i] = Math.round(v * 65535)
  }
  return {
    'basecolor.png': encodePNG(width, height, base),
    'normal.png': encodePNG(width, height, normalFromHeight(h, width, height, normal)),
    'roughness.png': encodePNG(width, height, rough),
    'ao.png': encodePNG(width, height, ao),
    'height.png': encodePNG(width, height, null, { grey16: h16 }),
  }
}
