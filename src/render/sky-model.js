// Single-scattering clear sky (Rayleigh, hazy summer aerosol, ozone) on a
// coarse grid of world directions. time-of-day.js turns it into tints of the
// hand-tuned 13:00 sky, so noon keeps its look exactly while dusk takes the
// physical changes: orange toward the low sun, pink and violet opposite it,
// a deep blue overhead after sunset (ozone), the earth's shadow rising in the
// east, and a forward aerosol glow around the setting sun.
//
// Directions: u = azimuth (atan2(z, x) / 2π + .5), v = sqrt(y) for y ≥ 0, so
// the horizon, where everything happens at dusk, gets most of the rows.

export const AZ = 48, EL = 24

const RE = 6360e3, RA = 6420e3, EYE = 150
const RAY = [5.802e-6, 13.558e-6, 33.1e-6], HR = 8000
// Summer haze: more aerosol than the standard atmosphere.
const MIE = 3.996e-6 * 1.4, MIE_EXT = 4.44e-6 * 1.4, HM = 1200, G = .76
// Ozone (Chappuis band) turns the twilight zenith deep blue; doubled to
// keep the blue hour blue without modelling every order of scattering.
const OZONE = [.65e-6 * 2.2, 1.881e-6 * 2.2, .085e-6 * 2.2]
const VIEW_STEPS = 28, SUN_STEPS = 10

// Optical depth (per channel) from a point toward the sun; Infinity if the
// earth is in the way. p is relative to the earth's centre.
function sunDepth(px, py, pz, s, out) {
  const b = px * s[0] + py * s[1] + pz * s[2]
  const c = px * px + py * py + pz * pz
  // Earth in the way (ray toward the sun dips below the ground).
  if (b < 0 && b * b - (c - RE * RE) > 0) { out[0] = out[1] = out[2] = Infinity; return out }
  const len = -b + Math.sqrt(Math.max(0, b * b - (c - RA * RA)))
  let r = 0, m = 0, o = 0, prev = 0
  for (let i = 1; i <= SUN_STEPS; i++) {
    const f = (i - .5) / SUN_STEPS, t = len * f * f
    const next = len * (i / SUN_STEPS) ** 2, ds = next - prev; prev = next
    const x = px + s[0] * t, y = py + s[1] * t, z = pz + s[2] * t
    const h = Math.sqrt(x * x + y * y + z * z) - RE
    r += Math.exp(-h / HR) * ds; m += Math.exp(-h / HM) * ds
    o += Math.max(0, 1 - Math.abs(h - 25e3) / 15e3) * ds
  }
  for (let k = 0; k < 3; k++) out[k] = RAY[k] * r + MIE_EXT * m + OZONE[k] * o
  return out
}

// Radiance (sun irradiance 1) along d seen from the eye, split into the part
// with an isotropic aerosol phase (iso) and the aerosol's forward excess (fwd).
// air: 1 - transmittance of the whole view ray (how much air it holds).
const tau = [0, 0, 0]
export function radiance(d, s, iso, fwd, air = [0, 0, 0], height = EYE) {
  const py = RE + height
  const b = py * d[1], c = py * py - RA * RA
  const len = -b + Math.sqrt(b * b - c)
  const mu = d[0] * s[0] + d[1] * s[1] + d[2] * s[2]
  const pr = 3 / (16 * Math.PI) * (1 + mu * mu)
  const hg = (1 - G * G) / (4 * Math.PI * Math.pow(1 + G * G - 2 * G * mu, 1.5))
  const pm = 1 / (4 * Math.PI)
  let dr = 0, dm = 0, dz = 0, prev = 0
  const R = [0, 0, 0], M = [0, 0, 0]
  for (let i = 1; i <= VIEW_STEPS; i++) {
    const next = len * (i / VIEW_STEPS) ** 2, ds = next - prev
    const t = prev + ds * .5; prev = next
    const x = d[0] * t, y = py + d[1] * t, z = d[2] * t
    const h = Math.sqrt(x * x + y * y + z * z) - RE
    const rr = Math.exp(-h / HR) * ds, mm = Math.exp(-h / HM) * ds
    const oo = Math.max(0, 1 - Math.abs(h - 25e3) / 15e3) * ds
    // Optical depth from the eye to the middle of this segment.
    dr += rr * .5; dm += mm * .5; dz += oo * .5
    sunDepth(x, y, z, s, tau)
    for (let k = 0; k < 3; k++) {
      const a = Math.exp(-(RAY[k] * dr + MIE_EXT * dm + OZONE[k] * dz) - tau[k])
      R[k] += a * RAY[k] * rr
      M[k] += a * MIE * mm
    }
    dr += rr * .5; dm += mm * .5; dz += oo * .5
  }
  for (let k = 0; k < 3; k++) {
    iso[k] = R[k] * pr + M[k] * pm
    fwd[k] = M[k] * Math.max(0, hg - pm)
    air[k] = 1 - Math.exp(-(RAY[k] * dr + MIE_EXT * dm + OZONE[k] * dz))
  }
}

// Direct sunlight transmittance at a height (0 when the earth hides the sun).
export function sunTransmittance(s, height, out = [0, 0, 0]) {
  sunDepth(0, RE + height, 0, s, tau)
  for (let k = 0; k < 3; k++) out[k] = Math.exp(-tau[k])
  return out
}

export function direction(i, j, out = [0, 0, 0]) {
  const v = (j + .5) / EL, y = v * v, a = ((i + .5) / AZ - .5) * 2 * Math.PI
  const c = Math.sqrt(1 - y * y)
  out[0] = Math.cos(a) * c; out[1] = y; out[2] = Math.sin(a) * c
  return out
}

// Higher orders of scattering, roughly: the mean sky lights the air along
// each view ray. Without it the earth's shadow after sunset would be black.
const MULTIPLE = .45
// The night sky: starlight, airglow and the faint glow of distant towns,
// bluish and a little brighter low down (more air along the ray). In the
// grid's units (sun irradiance 1); the noon sky averages ≈ .022 (grey). It
// only matters once twilight has gone: it keeps the night sky from going
// to zero, so time-of-day.js lifts it to a readable deep blue, not black.
export const NIGHT = 2e-5
const NIGHT_HUE = [.62, .86, 1.55]

// The whole grid: iso and fwd radiance, AZ*EL*3 each, and the mean of iso
// over the upper hemisphere (equal solid angle). The work goes row by row so
// a creeping clock can spread it over frames (skyGridStart/Step/Finish).
export function skyGridStart(s) {
  const n = AZ * EL * 3
  return { sun: [s[0], s[1], s[2]], row: 0, iso: new Float32Array(n), fwd: new Float32Array(n), air: new Float32Array(n), mean: [0, 0, 0], weight: 0 }
}
// Advances up to `rows` rows; true once the grid is complete.
export function skyGridStep(job, rows = EL) {
  const d = [0, 0, 0], a = [0, 0, 0], f = [0, 0, 0], h = [0, 0, 0]
  for (const end = Math.min(EL, job.row + rows); job.row < end; job.row++) {
    const j = job.row
    // v = sqrt(y): dy = 2v dv, so a row holds solid angle ∝ v.
    const w = (j + .5) / EL
    for (let i = 0; i < AZ; i++) {
      direction(i, j, d)
      radiance(d, job.sun, a, f, h)
      const n = (j * AZ + i) * 3
      for (let k = 0; k < 3; k++) { job.iso[n + k] = a[k]; job.fwd[n + k] = f[k]; job.air[n + k] = h[k]; job.mean[k] += a[k] * w }
      job.weight += w
    }
  }
  return job.row === EL
}
export function skyGridFinish({ iso, fwd, air, mean, weight }) {
  for (let k = 0; k < 3; k++) mean[k] /= weight
  // Light scattered many times has passed through Rayleigh scattering again
  // and again: bluish, whatever the colour of the low sun. The air along the
  // view ray sets how much of it a direction holds.
  const grey = .2126 * mean[0] + .7152 * mean[1] + .0722 * mean[2]
  const blue = RAY.map(b => Math.pow(b / RAY[1], .6))
  for (let n = 0; n < iso.length; n++) iso[n] += MULTIPLE * grey * blue[n % 3] * air[n] + NIGHT * NIGHT_HUE[n % 3] * (.3 + .9 * air[n])
  // The mean of the added night glow, with air ≈ 1/2 over the hemisphere.
  for (let k = 0; k < 3; k++) mean[k] = mean[k] * (1 + MULTIPLE * .5) + NIGHT * NIGHT_HUE[k] * .75
  return { iso, fwd, mean }
}
export function skyGrid(s) {
  const job = skyGridStart(s)
  skyGridStep(job)
  return skyGridFinish(job)
}
