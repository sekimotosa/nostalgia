// The paddy wind (稲波) on the CPU. field/glsl.js gust() bends the rice, the
// canopy and the verge grass; this evaluates the very same field at a handful
// of points, so a sound or a hanging thing can react to the wave the eye sees
// crossing the paddy. No readback and nothing per pixel: one call reads 8
// texels of ctx.noiseTexture's CPU copy (level 0, bilinear, repeat — what the
// near blades sample; far blades read blurrier mips of the same field).
//
// The field is a pure function of (x, z, time): fronts travel downwind at
// 3.4 m/s, so a value a few seconds ahead is as exact as the present one.
import { WIND } from './field/glsl.js'

export const WIND_SPEED = 3.4
const N = 256

const fields = new WeakMap()

// noise: ctx.noiseTexture (a 256² RGBA8 DataTexture, RepeatWrapping).
export function windField(noise) {
  let field = fields.get(noise)
  if (!field) fields.set(noise, field = makeField(noise.image.data))
  return field
}

export function makeField(data) {
  // Bilinear fetch of two channels at uv, as texture() does with LinearFilter.
  const fetch = (u, v, ca, cb, out) => {
    const x = u * N - .5, y = v * N - .5
    const fx = Math.floor(x), fy = Math.floor(y), tx = x - fx, ty = y - fy
    const i0 = ((fx % N) + N) % N, j0 = ((fy % N) + N) % N
    const i1 = (i0 + 1) & (N - 1), j1 = (j0 + 1) & (N - 1)
    const p00 = (j0 * N + i0) * 4, p10 = (j0 * N + i1) * 4, p01 = (j1 * N + i0) * 4, p11 = (j1 * N + i1) * 4
    const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty
    out[0] = (data[p00 + ca] * w00 + data[p10 + ca] * w10 + data[p01 + ca] * w01 + data[p11 + ca] * w11) / 255
    out[1] = (data[p00 + cb] * w00 + data[p10 + cb] * w10 + data[p01 + cb] * w01 + data[p11 + cb] * w11) / 255
  }
  const A = [0, 0], B = [0, 0]
  const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

  // Mirrors gust(p) with summer = time. Fills out with the bend (x, z), the
  // strength s (.1 calm … 1 crest), the group envelope zone (0..1, without
  // the 8 m crests) and the crest phase (0..1). squall: the strong wind
  // (ctx.weather.wind, 0..1) as the shader's uniform; 0 gives the calm-day
  // field (audio/scape.js lifts it itself, in step with the eased weather).
  function gust(x, z, time, out = {}, squall = 0) {
    const qx = x - WIND.x * time * WIND_SPEED, qz = z - WIND.y * time * WIND_SPEED
    fetch(qx / 2304, qz / 2304, 0, 2, A)                                   // a.r, a.b
    fetch(qx / 768 + .37 + time * .0004, qz / 768 + .71 + time * .0004, 1, 1, B) // b.g
    const e = .62 * A[0] + .38 * B[0]
    const zone = smoothstep(.34, .78, e)
    const crest = .5 + .5 * Math.sin((qx * WIND.x + qz * WIND.y) * .78 + e * 5)
    const s = .1 + .9 * zone * crest * crest
    const side = (A[1] - .5) * .9
    const bend = s + squall * (.46 + .23 * crest)
    out.x = (WIND.x - WIND.y * side) * bend
    out.z = (WIND.y + WIND.x * side) * bend
    out.s = s + (1 - s) * .5 * squall; out.zone = zone; out.crest = crest
    return out
  }
  return { gust }
}
