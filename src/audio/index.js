// Procedural WebAudio soundscape: cicadas, the stream, wind, footsteps and a few
// sparse far sounds. Nothing is loaded from files; every sound is baked from
// noise and oscillators (bank.js) and played through a spatial graph (scape.js).
// walk.js calls start() on each user gesture and step(x,z) on every footfall.
import { bakeBank, realize } from './bank.js'
import { createScape, masterChain } from './scape.js'
import { surfaceAt } from './surface.js'
import { sunDirection } from '../render/time-of-day.js'
import { windField } from '../wind.js'
import { WIND } from '../field/glsl.js'

// ?homeward=0 (or false / off) turns 「あの夏、帰る時間」 off; anything else,
// or nothing, leaves it on.
export function homewardOn(search) {
  const v = new URLSearchParams(search).get('homeward')
  return v === null || !['0', 'false', 'off'].includes(v.toLowerCase())
}

// Bake in a worker so loading frames never wait on it; fall back to baking in
// slices on the main thread if module workers are unavailable.
function bake() {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = e => { worker.terminate(); resolve(e.data) }
    worker.onerror = e => { worker.terminate(); reject(e) }
  }).catch(() => bakeBank())
}

export function createAudio(ctx) {
  let ac = null, scape = null, failed = false
  // Bake during load, so the first gesture only has to wire nodes.
  let raw = null
  const baking = bake().then(bank => { raw = bank }, error => { failed = true; console.warn('audio bake failed', error) })

  // 「あの夏、帰る時間」(homeward.js: a glass set down inside the Kawase house,
  // the 17:00 village chime). On by default, ?homeward=0 turns it off. Loaded
  // and baked after the first gesture, in its own chunk.
  let homeward = null
  // ダイダラボッチ (giant.js): its footfalls and the earth's groan, late by
  // the distance. Only when the giant is there (?daidara=0 has neither).
  let giant = null
  // The 稲波 the eye sees, read at a few points for the wind and the 風鈴
  // (wind.js; the scene clock, so it lines up with the bending rice).
  function paddyWind() {
    if (!ctx.noiseTexture?.image?.data || !ctx.time) return null
    const { gust } = windField(ctx.noiseTexture)
    const field = (x, z, ahead, out) => gust(x, z, ctx.time.value + ahead, out)
    field.dx = WIND.x; field.dz = WIND.y
    return field
  }
  function begin() {
    const master = masterChain(ac)
    scape = createScape(ac, realize(raw, ac), ctx, master.input, { field: paddyWind() })
    raw = null
    master.fadeIn(3)
    if (homewardOn(location.search))
      import('./homeward.js').then(async m => {
        const baked = await m.bakeHomewardSlowly()
        homeward = m.createHomeward(ac, master.input, { ground: ctx.ground, baked })
      }).catch(error => console.warn('homeward', error))
    if (ctx.daidara)
      import('./giant.js').then(async m => {
        const baked = await m.bakeGiantOffThread()
        giant = m.createGiantSound(ac, master.input, baked)
      }).catch(error => console.warn('giant', error))
  }

  function start() {
    if (failed) return
    if (ac) {
      if (ac.state === 'suspended' && !document.hidden) ac.resume().catch(() => {})
      return
    }
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) { failed = true; return }
    try { ac = new Context({ latencyHint: 'playback' }) } catch (error) { failed = true; return }
    ac.resume?.().catch(() => {})
    baking.then(() => { if (raw && !failed) begin() })
  }

  const pose = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1, ux: 0, uy: 1, uz: 0 }
  // render/weather.js eases these already; read every frame (it may arrive late).
  const weather = { rain: 0, overcast: 0, wind: 0 }
  ctx.onUpdate((t, dt, camera) => {
    if (!scape || ac.state !== 'running') return
    const e = camera.matrixWorld.elements
    pose.x = e[12]; pose.y = e[13]; pose.z = e[14]
    pose.fx = -e[8]; pose.fy = -e[9]; pose.fz = -e[10]
    pose.ux = e[4]; pose.uy = e[5]; pose.uz = e[6]
    const w = ctx.weather
    weather.rain = w?.rain?.value ?? 0; weather.overcast = w?.overcast?.value ?? 0; weather.wind = w?.wind?.value ?? 0
    scape.update(ac.currentTime, pose, ctx.sunlight?.value ?? 1, sunDirection.y, weather)
    homeward?.update(ac.currentTime, pose, ctx.day?.hours)
    giant?.update(ac.currentTime, t, pose)
  })

  document.addEventListener('visibilitychange', () => {
    if (!ac || failed) return
    if (document.hidden) ac.suspend().catch(() => {})
    else ac.resume().catch(() => {})
  })

  return {
    start,
    step(x, z) {
      if (scape && ac.state === 'running') scape.footstep(surfaceAt(x, z))
    }
  }
}
