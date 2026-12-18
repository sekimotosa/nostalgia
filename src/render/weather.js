import { addRain } from './rain.js'

// Weather (REF_INFO3 天気): sunny / cloudy / rainy plus an independent strong
// wind. One shared state, read by the sky, the clouds, the rain and (through
// ctx.weather.overcast) daylight.js:
//
//   weatherUniforms.rain / overcast / wind .value — 0..1, eased toward the
//   target so a change of weather drifts in instead of popping.
//   ctx.weather = { ...weatherUniforms, mode, strong, set(mode), setStrong(on) }
//
// ?weather=sunny|cloudy|rainy&wind=1 picks the start; a capture starts already
// settled (no easing, no UI) so shots stay deterministic.

export const MODES = ['sunny', 'cloudy', 'rainy']

export const weatherUniforms = {
  rain: { value: 0 },
  overcast: { value: 0 },
  wind: { value: 0 },
  // What the rain leaves behind (REF_INFO4 雨のエフェクト), 0..1, slow:
  // soak — how wet the ground, walls and roofs are: the first drops spot the
  // dust within seconds, everything is dark and glossy after a couple of
  // minutes, and it dries over several minutes once the rain stops (faster
  // in sunshine). pond — standing water: puddles spread and new ones fill
  // the ruts, the stream and the paddies rise; slower both ways.
  soak: { value: 0 },
  pond: { value: 0 }
}

// Seconds. Rain wets at a rate proportional to its strength.
export const SOAK = { wet: 50, dry: 260, dryOvercast: 900, fill: 170, drain: 520 }

// One step of the ground's wetting/drying. rain, overcast: the eased weather.
export function soakStep(soak, pond, rain, overcast, dt) {
  if (!(dt > 0)) return [soak, pond]
  const dry = SOAK.dry + (SOAK.dryOvercast - SOAK.dry) * overcast
  soak += rain * (1 - soak) * (1 - Math.exp(-dt / SOAK.wet))
  soak -= (1 - rain) * soak * (1 - Math.exp(-dt / dry))
  pond += rain * (1 - pond) * (1 - Math.exp(-dt / SOAK.fill))
  pond -= (1 - rain) * pond * (1 - Math.exp(-dt / SOAK.drain))
  const clean = v => v < 1e-4 ? 0 : v > 1 - 1e-4 ? 1 : v
  return [clean(soak), clean(pond)]
}

// Targets per mode. Cloudy is a thin, high grey veil (うっすら雲に覆われて);
// rainy is heavier and lower.
export const TARGETS = {
  sunny: { overcast: 0, rain: 0 },
  cloudy: { overcast: .72, rain: 0 },
  rainy: { overcast: 1, rain: 1 }
}

export function parseWeather(query) {
  const get = k => (query && typeof query.get === 'function') ? query.get(k) : null
  const raw = (get('weather') || '').toLowerCase()
  const mode = MODES.includes(raw) ? raw : 'sunny'
  const w = get('wind')
  const strong = w === '1' || w === 'true' || w === 'strong'
  // ?soak=0..1 (captures): how far the wetting has gone; default settled.
  const soak = parseFloat(get('soak'))
  return Number.isFinite(soak) ? { mode, strong, soak: Math.min(1, Math.max(0, soak)) } : { mode, strong }
}

// Exponential ease with a time constant in seconds; returns the new value.
export function ease(value, target, dt, tau) {
  if (!(dt > 0)) return value
  const k = 1 - Math.exp(-dt / tau)
  const next = value + (target - value) * k
  return Math.abs(next - target) < 1e-4 ? target : next
}

// Weather state machine, free of three/DOM (tested in tests/weather.test.js).
export function weatherState(start = {}, uniforms = weatherUniforms) {
  const state = {
    mode: MODES.includes(start.mode) ? start.mode : 'sunny',
    strong: !!start.strong,
    // A fixed wetting for captures (settle), or undefined: as the weather.
    soak: start.soak
  }
  const target = () => ({ ...TARGETS[state.mode], wind: state.strong ? 1 : 0 })
  function settle() {
    const t = target()
    uniforms.overcast.value = t.overcast
    uniforms.rain.value = t.rain
    uniforms.wind.value = t.wind
    if (uniforms.soak) uniforms.soak.value = uniforms.pond.value = state.soak ?? t.rain
  }
  // Rain comes after the sky darkens and stops before it clears; the wind
  // picks up in a few seconds.
  function update(dt) {
    const t = target()
    const u = uniforms
    u.overcast.value = ease(u.overcast.value, t.overcast, dt, 4)
    const rainTarget = t.rain * Math.min(1, u.overcast.value / Math.max(.01, t.overcast || 1))
    u.rain.value = ease(u.rain.value, rainTarget, dt, t.rain > u.rain.value ? 3 : 1.5)
    u.wind.value = ease(u.wind.value, t.wind, dt, 2.5)
    if (u.soak) [u.soak.value, u.pond.value] = soakStep(u.soak.value, u.pond.value, u.rain.value, u.overcast.value, dt)
  }
  settle()
  return { state, settle, update, target }
}

export function initWeather(ctx, query, capture, onOpen) {
  const machine = weatherState(parseWeather(query))
  const listeners = []
  const weather = ctx.weather = {
    ...weatherUniforms,
    get mode() { return machine.state.mode },
    get strong() { return machine.state.strong },
    set(mode) {
      if (!MODES.includes(mode) || mode === machine.state.mode) return
      machine.state.mode = mode
      if (ctx.frozenClock) machine.settle()
      for (const fn of listeners) fn(weather)
    },
    setStrong(on) {
      on = !!on
      if (on === machine.state.strong) return
      machine.state.strong = on
      if (ctx.frozenClock) machine.settle()
      for (const fn of listeners) fn(weather)
    },
    onChange(fn) { listeners.push(fn) },
    settle: machine.settle
  }
  // The lighting probe (render/daylight.js) holds the sky that wet surfaces,
  // the mirror and the image-based light see: rebake it as the sky changes
  // (one face per frame), every .12 of overcast and once more when settled.
  let baked = weatherUniforms.overcast.value
  ctx.onUpdate?.((t, dt) => {
    if (ctx.frozenClock) machine.settle()
    else machine.update(dt)
    const o = weatherUniforms.overcast.value
    if (Math.abs(o - baked) > .12 || (o !== baked && o === machine.target().overcast)) {
      baked = o
      ctx.refreshProbe?.()
    }
  })
  if (ctx.scene && ctx.onUpdate) weather.rain3d = addRain(ctx)
  if (!capture && typeof document !== 'undefined') {
    import('../ui/weather.js').then(m => m.mountWeather(weather, { onOpen })).catch(error => console.error(error))
  }
  return weather
}
