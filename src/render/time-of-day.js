import * as T from 'three'
import { skyGrid, skyGridStart, skyGridStep, skyGridFinish, sunTransmittance, direction, AZ, EL } from './sky-model.js'

// Clock time drives the sun. Everything that reads the sun holds these shared
// objects by reference (uniform values, Colors), so moving the clock only
// mutates them in place; caches that bake the sun (shadow maps, the lighting
// probe, refraction offsets) subscribe with onSun().
//
// The look was tuned at 13:00 with the sun at (-.46, .86, .32). The solar path
// keeps that exact direction at 13:00: a mid-August declination, a latitude
// fitted so the 13:00 elevation matches (≈44.5°, a little higher than real
// Japan, which keeps the tuned noon), and the compass turned to the scene.
// Tints are relative to 13:00, so 13:00 renders exactly as before.

export const NOON_SUN = new T.Vector3(-.46, .86, .32).normalize()
export const sunDirection = NOON_SUN.clone()
export const START_HOURS = 13
// The clock runs the whole day, [0, 24): sunrise ≈ 5:00, sunset ≈ 19:00 on
// this solar path, the blue hour until ≈ 19:40, then night until the dawn
// twilight from ≈ 4:15. There is no date: past midnight it simply wraps.
export const DAY_HOURS = 24
export const wrapHours = h => ((h % DAY_HOURS) + DAY_HOURS) % DAY_HOURS
// Natural passage: one real minute is three minutes on the clock. Over a
// 15-minute walk the afternoon moves by 45 minutes: shadows visibly swing
// and the light warms, yet nothing changes within a glance. The sun moves
// .75° per real minute, so the wide shadow maps refresh about every 25 s.
export const CLOCK_RATE = 3

const DEG = Math.PI / 180
const DECLINATION = 14 * DEG
const SOLAR_NOON = 12

function local(hours, lat) {
  const H = (hours - SOLAR_NOON) * 15 * DEG
  const up = Math.sin(lat) * Math.sin(DECLINATION) + Math.cos(lat) * Math.cos(DECLINATION) * Math.cos(H)
  const east = -Math.cos(DECLINATION) * Math.sin(H)
  const north = Math.cos(lat) * Math.sin(DECLINATION) - Math.sin(lat) * Math.cos(DECLINATION) * Math.cos(H)
  return { east, north, up }
}

// Latitude whose 13:00 elevation matches the tuned sun (bisection).
const LATITUDE = (() => {
  let lo = 0, hi = 80 * DEG
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (local(START_HOURS, mid).up > NOON_SUN.y) lo = mid; else hi = mid
  }
  return (lo + hi) / 2
})()
// x east, z south before turning the compass to match the 13:00 azimuth.
const TURN = (() => {
  const s = local(START_HOURS, LATITUDE)
  return Math.atan2(NOON_SUN.z, NOON_SUN.x) - Math.atan2(-s.north, s.east)
})()

export function sunAt(hours, out = new T.Vector3()) {
  const s = local(hours, LATITUDE)
  const x = s.east, z = -s.north, c = Math.cos(TURN), n = Math.sin(TURN)
  return out.set(x * c - z * n, s.up, x * n + z * c).normalize()
}

// Kasten–Young relative air mass.
function airMass(sinEl) {
  const el = Math.asin(T.MathUtils.clamp(sinEl, -1, 1)) / DEG
  return 1 / (Math.max(sinEl, 0) + .50572 * Math.pow(Math.max(el, -3) + 6.07995, -1.6364))
}
// Hazy summer air: Rayleigh plus a fair amount of aerosol per channel.
const DEPTH = [.1, .17, .33]
const NOON_MASS = airMass(NOON_SUN.y)

// The tuned 13:00 clear sky without the sun's glow (cloud-glsl.js skyColor).
function tunedSky(y, out) {
  const e = Math.exp(-y * 5.55)
  out[0] = .027 + (.78 - .027) * e + .013 * (1 - y)
  out[1] = .162 + (1.06 - .162) * e + .056 * (1 - y)
  out[2] = .514 + (1.41 - .514) * e + .083 * (1 - y)
  return out
}
const lum = (r, g, b) => .2126 * r + .7152 * g + .0722 * b

// Sky tints (render/sky-model.js): rows [0, EL) multiply the tuned sky per
// direction, rows [EL, 2EL) add the aerosol glow around a low sun, already
// in the tuned sky's units. Both are exactly 1 and 0 at 13:00.
const lutData = new Uint16Array(AZ * EL * 2 * 4)
export const skyLut = new T.DataTexture(lutData, AZ, EL * 2, T.RGBAFormat, T.HalfFloatType)
skyLut.wrapS = T.RepeatWrapping
skyLut.wrapT = T.ClampToEdgeWrapping
skyLut.minFilter = skyLut.magFilter = T.LinearFilter
skyLut.generateMipmaps = false
// Until the first bake: the tuned sky as it is.
for (let n = 0; n < AZ * EL * 2; n++) for (let k = 0; k < 4; k++) lutData[n * 4 + k] = T.DataUtils.toHalfFloat(n < AZ * EL || k === 3 ? 1 : 0)
skyLut.needsUpdate = true
export const SKY_LUT_GLSL = /*glsl*/`
  uniform sampler2D skyLut;
  // xyz: tint of the tuned sky; the second half: added glow.
  void skyTint(vec3 r, out vec3 tint, out vec3 glow){
    float u=atan(r.z,r.x)*.15915494+.5;
    float v=clamp(sqrt(max(r.y,0.))*${EL}.,.5,${EL}.-.5)/${2 * EL}.;
    tint=texture2D(skyLut,vec2(u,v)).rgb;
    glow=texture2D(skyLut,vec2(u,v+.5)).rgb;
  }
`

// Shared values. daySun: sun radiance relative to 13:00 (linear RGB).
// daySky: light from the whole sky relative to 13:00 (rgb) and the sunset
// glow (w). dayCloud: sunlight on the clouds, which see the sun a little
// longer than the ground. dayHaze: the air near the horizon.
// gain: after sunset the lighting is lifted (as a longer exposure would) so
// the blue hour stays readable; the lamps (gain-free) then glow.
export const dayUniforms = {
  daySun: { value: new T.Vector3(1, 1, 1) },
  daySky: { value: new T.Vector4(1, 1, 1, 0) },
  dayCloud: { value: new T.Vector3(1, 1, 1) },
  dayHaze: { value: new T.Vector3(1, 1, 1) },
  skyLut: { value: skyLut }
}
export const day = {
  hours: START_HOURS, sunColor: new T.Color(1, 1, 1), skyTint: new T.Color(1, 1, 1), hazeTint: new T.Color(1, 1, 1),
  skyLevel: 1, ground: 1, glow: 0, gain: 1, dusk: 0
}

const listeners = []
export function onSun(fn) { listeners.push(fn) }

let noon = null, noonCloud = null
const baked = new T.Vector3(0, -2, 0), notified = new T.Vector3(0, -2, 0)
const CLOUD_HEIGHTS = [1500, 3500, 7000]
function cloudLight(s) {
  const sum = [0, 0, 0], t = [0, 0, 0]
  for (const h of CLOUD_HEIGHTS) { sunTransmittance(s, h, t); for (let k = 0; k < 3; k++) sum[k] += t[k] }
  return sum
}

// The physical sky for a sun: tints for the shader and the averages the
// lights need. The grid is heavy (≈13–20 ms): only when the sun has moved,
// and spread over frames while the clock creeps (see setHours).
function bakeSky(sun, g = skyGrid(sun.toArray())) {
  const s = sun.toArray()
  if (!noon) { noon = skyGrid(NOON_SUN.toArray()); noonCloud = cloudLight(NOON_SUN.toArray()) }
  // Below ~1/7 of the noon sky, lift everything (see dayUniforms).
  const level = lum(...g.mean) / lum(...noon.mean)
  const gain = level < .15 ? Math.pow(level / .15, -.6) : 1
  day.gain = gain
  // Aerosol glow in tuned units, faded in as the sun lowers (at noon the
  // tuned sky already has its own aureole).
  const scale = lum(...tunedSky(1, [0, 0, 0])) / lum(noon.iso[(EL - 1) * AZ * 3], noon.iso[(EL - 1) * AZ * 3 + 1], noon.iso[(EL - 1) * AZ * 3 + 2])
  const fwd = (1 - T.MathUtils.smoothstep(sun.y, .3, .6)) * scale
  const base = [0, 0, 0], sky = [0, 0, 0], sum = [0, 0, 0], ref = [0, 0, 0], haze = [0, 0, 0], hazeRef = [0, 0, 0]
  // After sunset the upper sky turns from violet to a deep blue (the higher
  // orders of scattering the model leaves out); the horizon keeps its glow.
  const cold = T.MathUtils.smoothstep(-sun.y, -.035, .05)
  const deep = tunedSky(1, [0, 0, 0]), deepLum = lum(...deep)
  const tint = [0, 0, 0], d = [0, 0, 0]
  // Golden hour, graded a little past nature (the memory of a summer
  // evening, not a measurement): from about 15° down to just after sunset
  // the low sky and the air warm to amber toward the sun and to rose
  // opposite it, and the upper sky deepens. Zero at 13:00.
  const golden = (1 - T.MathUtils.smoothstep(sun.y, .08, .26)) * T.MathUtils.smoothstep(sun.y, -.07, -.01)
  const sh = Math.hypot(sun.x, sun.z) || 1
  let n = 0
  for (let j = 0; j < EL; j++) {
    const v = (j + .5) / EL, y = v * v
    tunedSky(y, base)
    const blue = cold * .7 * T.MathUtils.smoothstep(y, .04, .45)
    const low = golden * (1 - T.MathUtils.smoothstep(y, 0, .5)), high = golden * T.MathUtils.smoothstep(y, .2, .7)
    // Cosine-weighted irradiance (dΩ ∝ v dv) and the air low over the land.
    const w = y * v, wh = j < EL * .3 ? v : 0
    for (let i = 0; i < AZ; i++, n++) {
      const a = n * 4, b = (n + AZ * EL) * 4
      for (let k = 0; k < 3; k++) tint[k] = g.iso[n * 3 + k] / noon.iso[n * 3 + k] * gain
      if (golden > 0) {
        direction(i, j, d)
        const toward = .5 + .5 * (d[0] * sun.x + d[2] * sun.z) / ((Math.hypot(d[0], d[2]) || 1) * sh)
        for (let k = 0; k < 3; k++)
          tint[k] *= (1 + low * (ROSE[k] + (AMBER[k] - ROSE[k]) * toward - 1)) * (1 + high * (DEEPEN[k] - 1))
      }
      if (blue > 0) {
        // Same luminance, the hue of the tuned zenith.
        const l = lum(base[0] * tint[0], base[1] * tint[1], base[2] * tint[2]) / deepLum
        for (let k = 0; k < 3; k++) tint[k] += (deep[k] * l / base[k] - tint[k]) * blue
      }
      for (let k = 0; k < 3; k++) {
        const glow = g.fwd[n * 3 + k] * fwd * gain
        lutData[a + k] = T.DataUtils.toHalfFloat(tint[k])
        lutData[b + k] = T.DataUtils.toHalfFloat(glow)
        sky[k] = base[k] * tint[k] + glow
        sum[k] += sky[k] * w; ref[k] += base[k] * w
        haze[k] += sky[k] * wh; hazeRef[k] += base[k] * wh
      }
      lutData[a + 3] = lutData[b + 3] = T.DataUtils.toHalfFloat(1)
    }
  }
  skyLut.needsUpdate = true
  day.skyTint.setRGB(sum[0] / ref[0], sum[1] / ref[1], sum[2] / ref[2])
  day.hazeTint.setRGB(haze[0] / hazeRef[0], haze[1] / hazeRef[1], haze[2] / hazeRef[2])
  // Once the sun is down, the light from the sky as a whole reads cold: the
  // single-scattering model leaves it red-brown (it underplays the bluish
  // higher orders), and the blue against the lamps is the look we want.
  cool(day.skyTint, .75 * cold)
  cool(day.hazeTint, .6 * cold)
  // After sunset: a little more light on the land than the sky alone gives
  // (a summer moon now and then, eyes used to the dark), so the paddies,
  // the road and the ridges stay readable against the sky. The sky itself
  // (skyLut) is not lifted. It grows from sunset so the land only darkens.
  const night = NIGHT_LIFT * T.MathUtils.smoothstep(-sun.y, 0, .12)
  day.skyTint.multiplyScalar(1 + night)
  const c = cloudLight(s)
  dayUniforms.dayCloud.value.set(c[0] / noonCloud[0] * gain, c[1] / noonCloud[1] * gain, c[2] / noonCloud[2] * gain)
  dayUniforms.dayHaze.value.set(day.hazeTint.r, day.hazeTint.g, day.hazeTint.b)
}

const NIGHT_LIFT = .6
const AMBER = [1.5, 1.08, .62], ROSE = [1.28, .94, 1.1], DEEPEN = [.78, .88, 1.06]

// Move a tint's hue toward the blue hour, keeping its luminance.
const BLUE_HOUR = [.62, .92, 1.6]
function cool(c, k) {
  const l = lum(c.r, c.g, c.b), b = lum(...BLUE_HOUR)
  c.setRGB(l * (c.r / l + (BLUE_HOUR[0] / b - c.r / l) * k), l * (c.g / l + (BLUE_HOUR[1] / b - c.g / l) * k), l * (c.b / l + (BLUE_HOUR[2] / b - c.b / l) * k))
}

// force: the watch was set (bake now). Otherwise the clock creeps: after
// ~.1° of sun travel the sky is rebaked, SKY_ROWS rows of the grid per call
// (one call per frame), and listeners hear of the sun after ~.03°.
const SKY_ROWS = 3
// Below this (≈ -17.5°, the end of twilight) the sky is the night floor
// alone and the same for every sun: a creeping clock stops rebaking it.
export const DEEP_NIGHT = -.3
let job = null
export function setHours(hours, force = true) {
  hours = wrapHours(Number.isFinite(hours) ? hours : START_HOURS)
  day.hours = hours
  sunAt(hours, sunDirection)
  if (force) { job = null; baked.copy(sunDirection); bakeSky(baked) }
  else if (job) { if (skyGridStep(job, SKY_ROWS)) { bakeSky(baked, skyGridFinish(job)); job = null } }
  else if (1 - baked.dot(sunDirection) > 2e-6 && !(baked.y < DEEP_NIGHT && sunDirection.y < DEEP_NIGHT)) { baked.copy(sunDirection); job = skyGridStart(baked.toArray()); skyGridStep(job, SKY_ROWS) }
  const m = airMass(sunDirection.y) - NOON_MASS
  const rgb = DEPTH.map(k => Math.exp(-k * m))
  // Below ~3° the disc sinks into the haze altogether.
  const fade = T.MathUtils.smoothstep(sunDirection.y, -.01, .06) * day.gain
  day.sunColor.setRGB(rgb[0] * fade, rgb[1] * fade, rgb[2] * fade)
  dayUniforms.daySun.value.set(day.sunColor.r, day.sunColor.g, day.sunColor.b)
  day.glow = T.MathUtils.smoothstep(1 - sunDirection.y, .7, .97)
  // 0 by day, 1 once the sun is well down: the lamps come on.
  day.dusk = 1 - T.MathUtils.smoothstep(sunDirection.y, -.03, .07)
  const t = day.skyTint
  day.skyLevel = lum(t.r, t.g, t.b)
  // Sunlit ground bouncing back up, relative to 13:00.
  day.ground = .5 * day.skyLevel + .5 * lum(day.sunColor.r, day.sunColor.g, day.sunColor.b) * Math.max(0, sunDirection.y) / NOON_SUN.y
  dayUniforms.daySky.value.set(t.r, t.g, t.b, day.glow)
  if (!force && 1 - notified.dot(sunDirection) < 1.5e-7) return
  notified.copy(sunDirection)
  for (const fn of listeners) fn(day)
}

export function hoursLabel(hours) {
  const total = Math.round(wrapHours(hours) * 60) % (DAY_HOURS * 60)
  const h = Math.floor(total / 60), m = total % 60
  if (h === 12 && !m) return '正午'
  if (h === 0 && !m) return '午前 0時'
  const half = h < 12 ? '午前' : '午後'
  return `${half} ${h % 12}時${m ? ` ${m}分` : ''}`
}
