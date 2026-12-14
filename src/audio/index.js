// Procedural WebAudio soundscape: cicadas, the stream, wind, footsteps and a few
// sparse far sounds. Nothing is loaded from files; every sound is baked from
// noise and oscillators (bank.js) and played through a spatial graph (scape.js).
// walk.js calls start() on each user gesture and step(x,z) on every footfall.
import { bakeBank, realize } from './bank.js'
import { createScape, masterChain } from './scape.js'
import { surfaceAt } from './surface.js'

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

  function begin() {
    const master = masterChain(ac)
    scape = createScape(ac, realize(raw, ac), ctx, master.input)
    raw = null
    master.fadeIn(3)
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
  ctx.onUpdate((t, dt, camera) => {
    if (!scape || ac.state !== 'running') return
    const e = camera.matrixWorld.elements
    pose.x = e[12]; pose.y = e[13]; pose.z = e[14]
    pose.fx = -e[8]; pose.fy = -e[9]; pose.fz = -e[10]
    pose.ux = e[4]; pose.uy = e[5]; pose.uz = e[6]
    scape.update(ac.currentTime, pose, ctx.sunlight?.value ?? 1)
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
