// Inspection and conversion of Comfy Tatami PBR maps for the farmhouse veranda
// boards (development time only; the game never generates or converts maps).
//
// Images are { width, height, pixels: Float32Array RGBA 0..1 } as returned by
// png.mjs. Conventions of the output, matching the existing farm maps
// (src/farm/bake.py) and what three.js expects:
//   basecolor  sRGB-encoded, resampled in linear light
//   normal     tangent space, OpenGL (+Y towards the top of the image), unit length
//   orm        linear data: R ambient occlusion, G roughness, B unused (0)
//   grain      along the image's vertical axis (v), like public/farm/sugi.webp

export const srgbToLinear = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
export const linearToSrgb = c => c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055
export const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

export function image(width, height, fill = [0, 0, 0, 1]) {
  const pixels = new Float32Array(width * height * 4)
  for (let i = 0; i < pixels.length; i += 4) pixels.set(fill, i)
  return { width, height, pixels }
}

const at = (img, x, y) => (((y + img.height) % img.height) * img.width + ((x + img.width) % img.width)) * 4

// Largest power of two not above the size or the cap (and at least 16).
export function potSize(n, cap) {
  let p = 16
  while (p * 2 <= Math.min(n, cap)) p *= 2
  return p
}

function stats(values) {
  let min = Infinity, max = -Infinity, sum = 0
  for (const v of values) { if (v < min) min = v; if (v > max) max = v; sum += v }
  return { min, max, mean: sum / values.length }
}

function channel(img, k) {
  const out = new Float32Array(img.width * img.height)
  for (let i = 0; i < out.length; i++) out[i] = img.pixels[i * 4 + k]
  return out
}

function grey(img) {
  const out = new Float32Array(img.width * img.height)
  let spread = 0
  for (let i = 0; i < out.length; i++) {
    const r = img.pixels[i * 4], g = img.pixels[i * 4 + 1], b = img.pixels[i * 4 + 2]
    out[i] = (r + g + b) / 3
    spread = Math.max(spread, Math.max(r, g, b) - Math.min(r, g, b))
  }
  return { values: out, spread }
}

// Step across the wrap-around edge, relative to the 99th percentile of the steps
// between neighbouring interior lines. About 1 or less for a seamless tile (also
// when the edge falls on a plank groove, since grooves recur inside the tile);
// well above 2 shows a visible seam.
export function seamRatio(values, width, height) {
  const ratio = (lines, length, value) => {
    const steps = []
    for (let a = 0; a < lines - 1; a++) {
      let s = 0
      for (let i = 0; i < length; i++) s += Math.abs(value(a + 1, i) - value(a, i))
      steps.push(s / length)
    }
    let edge = 0
    for (let i = 0; i < length; i++) edge += Math.abs(value(0, i) - value(lines - 1, i))
    steps.sort((p, q) => p - q)
    return edge / length / Math.max(steps[Math.floor(steps.length * 0.99)] ?? 0, 1e-6)
  }
  return {
    u: ratio(width, height, (x, y) => values[y * width + x]),
    v: ratio(height, width, (y, x) => values[y * width + x]),
  }
}

const correlation = (a, b) => {
  let ab = 0, aa = 0, bb = 0
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i] }
  return ab / Math.sqrt(aa * bb || 1)
}

// Height gradients with wrap-around: gx to the right, gr down the rows.
function gradients(h, width, height) {
  const gx = new Float32Array(h.length), gr = new Float32Array(h.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      gx[i] = h[y * width + (x + 1) % width] - h[y * width + (x + width - 1) % width]
      gr[i] = h[((y + 1) % height) * width + x] - h[((y + height - 1) % height) * width + x]
    }
  }
  return { gx, gr }
}

// Which way the normal map's green channel points, measured against the height
// map. With height h (bright = high), an OpenGL map has red ~ -dh/dx and green
// ~ +dh/d(row); DirectX negates green. The red correlation also tells whether
// the height map is inverted (a depth map), in which case both signs flip.
export function normalConvention(normal, height) {
  const h = grey(height).values
  const { gx, gr } = gradients(h, height.width, height.height)
  const nx = channel(normal, 0).map(v => v * 2 - 1)
  const ny = channel(normal, 1).map(v => v * 2 - 1)
  const red = correlation(nx, gx.map(v => -v))
  const green = correlation(ny, gr)
  const polarity = Math.sign(red) || 1
  const measured = green * polarity
  const confident = Math.abs(red) > 0.2 && Math.abs(green) > 0.2
  return {
    red, green, heightInverted: red < 0,
    convention: !confident ? 'unclear' : measured > 0 ? 'gl' : 'dx',
  }
}

// Wood grain: long features along v vary mostly across x. Uses the height map,
// or the basecolor luminance when the height is flat.
export function grainAxis(height, basecolor) {
  let source = grey(height).values
  if (stats(source).max - stats(source).min < 1e-3) {
    source = channel(basecolor, 1)
  }
  const { gx, gr } = gradients(source, height.width, height.height)
  let sx = 0, sy = 0
  for (let i = 0; i < gx.length; i++) { sx += gx[i] * gx[i]; sy += gr[i] * gr[i] }
  const ratio = Math.max(sx, sy) / Math.max(Math.min(sx, sy), 1e-12)
  return { axis: ratio < 1.15 ? 'none' : sx >= sy ? 'v' : 'u', anisotropy: ratio }
}

export function inspect(maps) {
  const report = { maps: {}, problems: [], warnings: [] }
  const { basecolor, normal, roughness, ao, height } = maps
  for (const [name, img] of Object.entries(maps)) {
    const alpha = stats(channel(img, 3))
    const g = grey(img)
    const entry = {
      size: [img.width, img.height], depth: img.depth, channels: img.channels,
      alphaMin: +alpha.min.toFixed(4),
      tileSeam: Object.fromEntries(Object.entries(seamRatio(g.values, img.width, img.height)).map(([k, v]) => [k, +v.toFixed(2)])),
      gamma: img.gamma ?? null, srgbChunk: img.srgb ?? null, iccProfile: !!img.iccp,
    }
    if (alpha.min < 0.999) report.warnings.push(`${name}: has transparency (alpha min ${alpha.min.toFixed(3)}); alpha is ignored`)
    if (['roughness', 'ao', 'height'].includes(name)) {
      entry.greySpread = +g.spread.toFixed(4)
      Object.assign(entry, Object.fromEntries(Object.entries(stats(g.values)).map(([k, v]) => [k, +v.toFixed(4)])))
      if (g.spread > 0.02) report.warnings.push(`${name}: colour image, the channel average is used`)
    }
    if (entry.tileSeam.u > 2.5 || entry.tileSeam.v > 2.5) {
      report.warnings.push(`${name}: not seamless (edge step ${entry.tileSeam.u}x across, ${entry.tileSeam.v}x down the typical step); seams will repeat along the boards`)
    }
    report.maps[name] = entry
  }
  const sizes = new Set(Object.values(maps).map(m => m.width + 'x' + m.height))
  if (sizes.size > 1) report.warnings.push('maps differ in size (' + [...sizes].join(', ') + '); all are resampled to the basecolor size')
  if (basecolor.width < 64 || basecolor.height < 64) report.problems.push('basecolor smaller than 64 px')
  // Tangent-space normals: unit length, facing out (blue well above the middle).
  let lengthError = 0, backward = 0
  for (let i = 0; i < normal.width * normal.height; i++) {
    const x = normal.pixels[i * 4] * 2 - 1, y = normal.pixels[i * 4 + 1] * 2 - 1, z = normal.pixels[i * 4 + 2] * 2 - 1
    lengthError += Math.abs(Math.hypot(x, y, z) - 1)
    if (z < 0.05) backward++
  }
  const count = normal.width * normal.height
  report.normal = { meanLengthError: +(lengthError / count).toFixed(4), facingBackRatio: +(backward / count).toFixed(5) }
  if (report.normal.facingBackRatio > 0.01) report.problems.push('normal: more than 1% of the texels do not face outwards (not a tangent-space normal map?)')
  if (report.normal.meanLengthError > 0.15) report.warnings.push('normal: vectors far from unit length; they are renormalised')
  report.normal.height = normalConvention(normal, sameSize(height, normal))
  report.grain = grainAxis(sameSize(height, basecolor), basecolor)
  // Mean albedo in linear light, for the brightness match at runtime.
  const mean = [0, 0, 0]
  for (let i = 0; i < basecolor.width * basecolor.height; i++) {
    for (let k = 0; k < 3; k++) mean[k] += srgbToLinear(basecolor.pixels[i * 4 + k])
  }
  report.albedoLinear = mean.map(v => +(v / (basecolor.width * basecolor.height)).toFixed(5))
  if (Math.max(...report.albedoLinear) > 0.9) report.warnings.push('basecolor: very bright for wood; is it a lit photograph rather than albedo?')
  return report
}

// Area-weighted resampling (exact box filter for downscaling, linear blend for
// upscaling). Separable, wrap-around so tiles stay seamless.
function resample1D(src, srcW, rows, dstW, stride = 4) {
  const out = new Float32Array(dstW * rows * stride)
  const scale = srcW / dstW
  for (let x = 0; x < dstW; x++) {
    const a = x * scale, b = (x + 1) * scale
    const taps = []
    if (scale <= 1) {
      const c = (x + 0.5) * scale - 0.5, i = Math.floor(c), f = c - i
      taps.push([i, 1 - f], [i + 1, f])
    } else {
      for (let i = Math.floor(a); i < Math.ceil(b); i++) {
        const w = Math.min(b, i + 1) - Math.max(a, i)
        if (w > 0) taps.push([i, w / scale])
      }
    }
    for (let r = 0; r < rows; r++) {
      for (const [i, w] of taps) {
        const s = (r * srcW + ((i % srcW) + srcW) % srcW) * stride
        const d = (r * dstW + x) * stride
        for (let k = 0; k < stride; k++) out[d + k] += src[s + k] * w
      }
    }
  }
  return out
}

function transpose(pixels, w, h) {
  const out = new Float32Array(pixels.length)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(pixels.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (x * h + y) * 4)
  return out
}

// mode: 'srgb' (resample in linear light), 'normal' (renormalise), 'linear'.
export function resize(img, width, height, mode = 'linear') {
  if (img.width === width && img.height === height && mode !== 'normal') return img
  let p = img.pixels
  if (mode === 'srgb') p = p.map((v, i) => (i & 3) === 3 ? v : srgbToLinear(v))
  if (mode === 'normal') p = p.map((v, i) => (i & 3) === 3 ? v : v * 2 - 1)
  p = resample1D(p, img.width, img.height, width)
  p = transpose(p, width, img.height)
  p = resample1D(p, img.height, width, height)
  p = transpose(p, height, width)
  if (mode === 'srgb') p = p.map((v, i) => (i & 3) === 3 ? v : linearToSrgb(Math.max(0, v)))
  if (mode === 'normal') {
    for (let i = 0; i < p.length; i += 4) {
      const l = Math.hypot(p[i], p[i + 1], p[i + 2]) || 1
      p[i] = p[i] / l * 0.5 + 0.5; p[i + 1] = p[i + 1] / l * 0.5 + 0.5; p[i + 2] = p[i + 2] / l * 0.5 + 0.5
    }
  }
  return { width, height, pixels: p }
}

export const sameSize = (img, like) => resize(img, like.width, like.height, 'linear')

// DirectX (green = down the image) to OpenGL (green = up), renormalised.
export function normalToGL(normal, convention) {
  const p = new Float32Array(normal.pixels)
  for (let i = 0; i < p.length; i += 4) {
    let x = p[i] * 2 - 1, y = p[i + 1] * 2 - 1, z = Math.max(p[i + 2] * 2 - 1, 0)
    if (convention === 'dx') y = -y
    const l = Math.hypot(x, y, z) || 1
    p[i] = x / l * 0.5 + 0.5; p[i + 1] = y / l * 0.5 + 0.5; p[i + 2] = z / l * 0.5 + 0.5; p[i + 3] = 1
  }
  return { width: normal.width, height: normal.height, pixels: p }
}

// Quarter turn counter-clockwise as seen on screen. For an OpenGL normal map the
// tangent part of every vector turns with the picture: (x, y) -> (-y, x).
export function rotateCCW(img, isNormal = false) {
  const { width: w, height: h } = img
  const out = new Float32Array(img.pixels.length)
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      // Source (c, r) lands at column r, row (w - 1 - c) of the h-wide image.
      const s = (r * w + c) * 4, d = ((w - 1 - c) * h + r) * 4
      out.set(img.pixels.subarray(s, s + 4), d)
      if (isNormal) {
        const x = img.pixels[s] * 2 - 1, y = img.pixels[s + 1] * 2 - 1
        out[d] = -y * 0.5 + 0.5
        out[d + 1] = x * 0.5 + 0.5
      }
    }
  }
  return { width: h, height: w, pixels: out }
}

export function packORM(ao, roughness) {
  const out = image(ao.width, ao.height)
  const a = grey(ao).values, r = grey(sameSize(roughness, ao)).values
  for (let i = 0; i < a.length; i++) {
    out.pixels[i * 4] = a[i]
    out.pixels[i * 4 + 1] = r[i]
    out.pixels[i * 4 + 2] = 0
  }
  return out
}

export function toBytes(img) {
  const out = new Uint8ClampedArray(img.width * img.height * 4)
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.min(1, Math.max(0, img.pixels[i])) * 255)
  for (let i = 3; i < out.length; i += 4) out[i] = 255
  return out
}

// Mean and 99th percentile angle (degrees) between two OpenGL normal maps given
// as RGBA bytes, to decide whether lossy compression is acceptable.
export function normalError(a, b) {
  const angles = new Float32Array(a.length / 4)
  for (let i = 0; i < angles.length; i++) {
    const v = k => [a[i * 4 + k] / 127.5 - 1, b[i * 4 + k] / 127.5 - 1]
    const [ax, bx] = v(0), [ay, by] = v(1), [az, bz] = v(2)
    const la = Math.hypot(ax, ay, az) || 1, lb = Math.hypot(bx, by, bz) || 1
    angles[i] = Math.acos(Math.min(1, (ax * bx + ay * by + az * bz) / (la * lb))) * 180 / Math.PI
  }
  const sorted = Float32Array.from(angles).sort()
  return { mean: angles.reduce((s, v) => s + v, 0) / angles.length, p99: sorted[Math.floor(sorted.length * 0.99)] }
}

// Runtime brightness match: keep the veranda as bright as the approved look
// (the old sugi board), take hue and detail from the Tatami map.
export function albedoGain(albedoLinear, targetLuminance, [low, high] = [0.5, 2]) {
  const raw = targetLuminance / Math.max(luminance(albedoLinear), 1e-4)
  return { raw, gain: Math.min(high, Math.max(low, raw)) }
}
