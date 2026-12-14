// The live soundscape graph. Works against any BaseAudioContext, so the same
// code renders in the page and in an OfflineAudioContext for checks.
//
// Layers feed per-layer buses into `out`:
//   cicadas  アブラゼミ / ミンミンゼミ on tree trunks, a far ツクツクボウシ, a chorus bed
//   water    riffles along the stream plus one emitter tracking the nearest bank
//   wind     slow gusts in rice and leaves (stronger when a cloud shades the sun)
//   steps    footsteps chosen by surface
//   life     風鈴 at the farmhouse eaves, a far トンビ, a kei truck behind the ridge
import { rng, slowNoise } from './dsp.js'

export const LAYERS = ['cicadas', 'water', 'wind', 'steps', 'life']

const LEVEL = {
  cicadas: 2.4, abura: .5, minmin: .42, tsuku: .45, chorus: .11,
  water: 1.4, riffle: .5, flow: .32,
  wind: 1, gust: .35, leaves: .3,
  steps: .45, life: 1, furin: 1, engine: .8, kite: .7,
}

const STEP = {
  gravel: { set: 'gravel', gain: 1, rate: 1 },
  yard: { set: 'gravel', gain: .55, rate: .82 },
  concrete: { set: 'concrete', gain: .8, rate: 1 },
  asphalt: { set: 'asphalt', gain: .75, rate: .95 },
  grass: { set: 'grass', gain: .75, rate: 1 },
  water: { set: 'splash', gain: .8, rate: 1 },
  puddle: { set: 'splash', gain: .4, rate: 1.3 },
}

const RIFFLES = [[-58, .6], [-41, .85], [-23, .7], [-8, .8], [1.5, 1], [13, .65], [27, .9], [44, .7], [60, .6]]
const FURIN = [-10.28, 2.1, -8.53]
const ROADS = [[[-160, -105], [160, -105]], [[125, -150], [125, 150]], [[-120, 150], [-120, -150]]]

// Chrome's compressor adds automatic make-up gain (~+7 dB here), so the
// master level sits well below unity.
export const MASTER = .5

export function masterChain(ac, destination = ac.destination) {
  const input = new GainNode(ac, { gain: 0 })
  const comp = new DynamicsCompressorNode(ac, { threshold: -16, knee: 10, ratio: 3.5, attack: .006, release: .3 })
  const guard = new DynamicsCompressorNode(ac, { threshold: -4, knee: 0, ratio: 20, attack: .001, release: .1 })
  input.connect(comp).connect(guard).connect(destination)
  return {
    input,
    fadeIn(seconds, level = MASTER) {
      const t = ac.currentTime
      input.gain.cancelScheduledValues(t)
      input.gain.setValueAtTime(input.gain.value, t)
      input.gain.linearRampToValueAtTime(level, t + seconds)
    }
  }
}

function place(node, x, y, z) {
  if (node.positionX) {
    node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z
  } else node.setPosition(x, y, z)
}

// Spread n emitters over candidates by farthest-point sampling.
function spread(points, n, first) {
  const chosen = [], best = points.map(p => Math.hypot(p.x - first[0], p.z - first[1]) * .25)
  for (let k = 0; k < n && points.length; k++) {
    // Favour trees closer to the lane (x≈0) where the listener walks.
    let i = 0
    const score = j => best[j] / (1 + Math.abs(points[j].x) / 25)
    for (let j = 1; j < points.length; j++) if (score(j) > score(i)) i = j
    if (best[i] <= 0) break
    chosen.push(points[i])
    for (let j = 0; j < points.length; j++) best[j] = Math.min(best[j], Math.hypot(points[j].x - points[i].x, points[j].z - points[i].z))
  }
  return chosen
}

export function createScape(ac, bank, world, out, { layers = LAYERS, seed = 7 } = {}) {
  const r = rng(seed)
  const on = new Set(layers)
  const pick = list => list[Math.floor(r() * list.length)]
  const height = (x, z) => world.ground ? world.ground(x, z) : 0
  const bus = {}
  for (const name of LAYERS) {
    bus[name] = new GainNode(ac, { gain: LEVEL[name] })
    if (on.has(name)) bus[name].connect(out)
  }

  const airy = [], tasks = [], movers = []
  const listener = { x: 0, y: 1.25, z: 22 }
  function emitter(target, x, y, z, ref, rolloff = 1, air = true) {
    const input = new GainNode(ac)
    const panner = new PannerNode(ac, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: ref, rolloffFactor: rolloff, maxDistance: 10000 })
    let tail = input, lp = null
    if (air) {
      lp = new BiquadFilterNode(ac, { type: 'lowpass', frequency: 16000, Q: .5 })
      tail = tail.connect(lp)
    }
    tail.connect(panner).connect(target)
    const e = { input, panner, lp, x, y, z, move(x, y, z) { e.x = x; e.y = y; e.z = z; place(panner, x, y, z) } }
    e.move(x, y, z)
    if (air) airy.push(e)
    return e
  }
  // One-shot source into a node; disconnects itself when done.
  function play(buffer, dest, when, { rate = 1, gain = 1, offset = 0, duration, loop = false } = {}) {
    const src = new AudioBufferSourceNode(ac, { buffer, playbackRate: rate, loop })
    const g = new GainNode(ac, { gain })
    src.connect(g).connect(dest)
    src.onended = () => g.disconnect()
    src.start(when, offset)
    if (duration !== undefined) src.stop(when + duration)
    return { src, g }
  }
  const every = (first, run) => tasks.push({ next: first, run })
  const t0 = ac.currentTime
  const gust = slowNoise(r, 233, 15)
  const wind = t => Math.max(0, Math.min(1, (gust(t) - .2) * 1.6))
  let sun = 1

  // --- cicadas -------------------------------------------------------------
  if (on.has('cicadas')) {
    const trunks = (world.trunks || []).filter(p => Math.abs(p.x) < 60 && Math.abs(p.z) < 75)
    let near = spread(trunks.map(p => ({ x: p.x, z: p.z })), 12, [0, 10])
    if (near.length < 6) {
      near = []
      for (let k = 0; k < 12; k++) near.push({ x: (k % 2 ? 1 : -1) * (9 + 14 * r()), z: -60 + k * 11 + 4 * r() })
    }
    const far = []
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2 + r() * .6, d = 85 + 30 * r()
      far.push({ x: Math.cos(a) * d * .8, z: Math.sin(a) * d })
    }
    const voice = (p, kind, ref) => {
      const e = emitter(bus.cicadas, p.x, height(p.x, p.z) + 2 + 3 * r(), p.z, ref)
      e.input.gain.value = (kind === 'abura' ? LEVEL.abura : LEVEL.minmin) * (.65 + .55 * r())
      e.rate = .95 + .1 * r()
      return e
    }
    const abura = (e, t) => {
      const dur = 8 + r() * 22, buffer = pick(bank.abura)
      const { g } = play(buffer, e.input, t, { rate: e.rate, gain: 0, offset: r() * buffer.duration, duration: dur + .05, loop: true })
      g.gain.setValueCurveAtTime(aburaEnvelope(dur, r), t, dur)
      return t + dur + 4 + r() * 26
    }
    const minmin = (e, t) => {
      for (let k = 2 + Math.floor(r() * 5); k > 0; k--) {
        const buffer = pick(bank.minmin)
        play(buffer, e.input, t, { rate: e.rate })
        t += buffer.duration / e.rate + .15 + r()
      }
      return t + 10 + r() * 35
    }
    near.forEach((p, i) => {
      const kind = i % 5 === 1 || i % 5 === 3 ? 'minmin' : 'abura'
      const e = voice(p, kind, 4)
      every(t0 + (kind === 'abura' ? r() * 4 : 1 + r() * 10), kind === 'abura' ? t => abura(e, t) : t => minmin(e, t))
    })
    far.forEach((p, i) => {
      const kind = i % 2 ? 'minmin' : 'abura'
      const e = voice(p, kind, 9)
      every(t0 + r() * 12, kind === 'abura' ? t => abura(e, t) : t => minmin(e, t))
    })
    const tp = far[2]
    const tsuku = emitter(bus.cicadas, tp.x * .9, height(tp.x, tp.z) + 4, tp.z * .9, 10)
    tsuku.input.gain.value = LEVEL.tsuku
    every(t0 + 15 + r() * 40, t => {
      play(bank.tsuku[0], tsuku.input, t, { rate: .97 + .06 * r() })
      return t + bank.tsuku[0].duration + 40 + r() * 70
    })
    // Distant chorus: detuned abura loops, panned wide, slowly swelling.
    const bed = new BiquadFilterNode(ac, { type: 'lowpass', frequency: 5200, Q: .4 })
    bed.connect(bus.cicadas)
    const swells = [.86, .92, .99, 1.06].map((rate, k) => {
      const buffer = bank.abura[k % bank.abura.length]
      const pan = new StereoPannerNode(ac, { pan: [-.75, -.25, .3, .8][k] })
      const { g } = play(buffer, pan, t0, { rate, gain: 0, offset: r() * buffer.duration, loop: true })
      pan.connect(bed)
      return { g, noise: slowNoise(r, 157, 9) }
    })
    every(t0, t => {
      for (const s of swells) s.g.gain.setTargetAtTime(LEVEL.chorus * (.3 + .7 * s.noise(t)), t, 2.5)
      bus.cicadas.gain.setTargetAtTime(LEVEL.cicadas * (.8 + .2 * sun), t, 2)
      return t + 1.5
    })
  }

  // --- stream -------------------------------------------------------------
  let flow = null
  if (on.has('water') && world.riverX) {
    RIFFLES.forEach(([z, strength], i) => {
      const e = emitter(bus.water, world.riverX(z), world.waterLine(z) + .1, z, 2.2, 1.15, false)
      const buffer = bank.riffle[i % bank.riffle.length]
      play(buffer, e.input, t0, { rate: .9 + .2 * r(), gain: LEVEL.riffle * strength, offset: r() * buffer.duration, loop: true })
    })
    flow = emitter(bus.water, world.riverX(listener.z), 0, listener.z, 3, 1, false)
    const buffer = bank.flow[0]
    play(buffer, flow.input, t0, { gain: LEVEL.flow, offset: r() * buffer.duration, loop: true })
  }

  // --- wind ---------------------------------------------------------------
  if (on.has('wind')) {
    const src = new AudioBufferSourceNode(ac, { buffer: bank.wind[0], loop: true })
    const body = new BiquadFilterNode(ac, { type: 'bandpass', frequency: 400, Q: .5 })
    const leaves = new BiquadFilterNode(ac, { type: 'bandpass', frequency: 2400, Q: .6 })
    const gBody = new GainNode(ac, { gain: 0 }), gLeaves = new GainNode(ac, { gain: 0 })
    src.connect(body).connect(gBody).connect(bus.wind)
    src.connect(leaves).connect(gLeaves).connect(bus.wind)
    src.start(t0, r() * 8)
    every(t0, t => {
      const g = wind(t), shade = 1 - sun
      gBody.gain.setTargetAtTime(LEVEL.gust * (.3 + .7 * g) * (1 + .5 * shade), t, 1.2)
      body.frequency.setTargetAtTime(300 + 500 * g, t, 1.2)
      gLeaves.gain.setTargetAtTime(LEVEL.leaves * (.12 + .88 * g * g) * (1 + .6 * shade), t, .9)
      leaves.frequency.setTargetAtTime(1800 + 1400 * g, t, 1.2)
      return t + .5
    })
  }

  // --- distant life ---------------------------------------------------------
  let truck = null, kite = null
  if (on.has('life')) {
    const bell = emitter(bus.life, ...FURIN, 2.2, 1.1, false)
    every(t0 + 1, t => {
      const g = wind(t)
      if (r() < .25 * (.02 + .45 * g ** 2.2)) {
        let when = t
        for (let k = 0, n = 1 + Math.floor(r() * 2.6); k < n; k++) {
          play(pick(bank.furin), bell.input, when, { rate: 1 + (r() - .5) * .006, gain: LEVEL.furin * (.45 + .55 * g) * (.6 + .4 * r()) * (k ? .7 : 1) })
          when += .12 + .3 * r()
        }
        return when + .5
      }
      return t + .25
    })

    const kiteEmitter = emitter(bus.life, 0, 40, 0, 12)
    every(t0 + 20 + r() * 40, t => {
      const a = r() * Math.PI * 2, d = 45 + 35 * r()
      kite = { cx: listener.x + Math.cos(a) * d, cz: listener.z + Math.sin(a) * d, y: 28 + 17 * r(), phase: r() * 6.28, t0: t }
      let when = t
      for (let k = 0, n = 2 + Math.floor(r() * 2); k < n; k++) {
        const buffer = pick(bank.kite)
        play(buffer, kiteEmitter.input, when, { rate: .97 + .06 * r(), gain: LEVEL.kite })
        when += buffer.duration + 2.4 + 2.5 * r()
      }
      return when + 70 + r() * 120
    })
    // Soars in slow circles while calling.
    movers.push(now => {
      if (!kite) return
      const a = kite.phase + (now - kite.t0) * .16
      kiteEmitter.move(kite.cx + 15 * Math.cos(a), kite.y, kite.cz + 15 * Math.sin(a))
    })

    const truckEmitter = emitter(bus.life, 0, 1, -105, 9)
    every(t0 + 35 + r() * 50, t => {
      let [a, b] = pick(ROADS)
      if (r() < .5) [a, b] = [b, a]
      const dur = Math.hypot(b[0] - a[0], b[1] - a[1]) / (7 + 3 * r())
      const { src, g } = play(bank.engine[0], truckEmitter.input, t, { gain: 0, duration: dur, loop: true, offset: r() * 2 })
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(LEVEL.engine, t + 4)
      g.gain.setValueAtTime(LEVEL.engine, t + dur - 4)
      g.gain.linearRampToValueAtTime(0, t + dur)
      const rate = src.playbackRate
      rate.setValueAtTime(.8, t)
      let s = t
      for (const [up, top, drop] of [[4, 1.18, .9], [5, 1.15, .95], [6, 1.08, 1]]) {
        rate.linearRampToValueAtTime(top, s += up)
        rate.linearRampToValueAtTime(drop, s += .35)
      }
      for (; s < t + dur - 3; s += 3 + 3 * r()) rate.linearRampToValueAtTime(.96 + .1 * r(), s)
      truck = { a, b, t0: t, dur }
      return t + dur + 90 + r() * 150
    })
    movers.push(now => {
      const u = truck ? (now - truck.t0) / truck.dur : -1
      if (u > 1) truck = null
      else if (u >= 0) truckEmitter.move(truck.a[0] + (truck.b[0] - truck.a[0]) * u, 1.5, truck.a[1] + (truck.b[1] - truck.a[1]) * u)
    })
  }

  let side = 1, lastStep = -1
  function footstep(kind, when = ac.currentTime) {
    if (!on.has('steps')) return
    const spec = STEP[kind] || STEP.grass
    const close = when - lastStep < .18 ? .6 : 1
    lastStep = when
    const pan = new StereoPannerNode(ac, { pan: side * (.08 + .06 * r()) })
    side = -side
    pan.connect(bus.steps)
    const { src } = play(pick(bank[spec.set]), pan, when, { rate: spec.rate * (.92 + .16 * r()), gain: spec.gain * close * (.75 + .35 * r()) })
    src.addEventListener('ended', () => pan.disconnect())
  }

  let lastAir = -1
  function update(now, pose, sunlight = 1) {
    sun = sunlight
    if (pose) {
      listener.x = pose.x; listener.y = pose.y; listener.z = pose.z
      const l = ac.listener
      if (l.positionX) {
        l.positionX.value = pose.x; l.positionY.value = pose.y; l.positionZ.value = pose.z
        l.forwardX.value = pose.fx; l.forwardY.value = pose.fy; l.forwardZ.value = pose.fz
        l.upX.value = pose.ux; l.upY.value = pose.uy; l.upZ.value = pose.uz
      } else {
        l.setPosition(pose.x, pose.y, pose.z)
        l.setOrientation(pose.fx, pose.fy, pose.fz, pose.ux, pose.uy, pose.uz)
      }
    }
    if (flow) {
      let bz = listener.z, bd = Infinity
      for (let dz = -8; dz <= 8; dz += 1) {
        const z = Math.max(-70, Math.min(70, listener.z + dz)), d = Math.hypot(world.riverX(z) - listener.x, z - listener.z)
        if (d < bd) { bd = d; bz = z }
      }
      flow.move(world.riverX(bz), world.waterLine(bz) + .1, bz)
    }
    for (const move of movers) move(now)
    for (const task of tasks) {
      for (let guard = 0; task.next < now + 1 && guard < 8; guard++) task.next = task.run(Math.max(task.next, now + .03))
    }
    if (now - lastAir > .25) {
      lastAir = now
      for (const e of airy) {
        const d = Math.hypot(e.x - listener.x, e.y - listener.y, e.z - listener.z)
        e.lp.frequency.setTargetAtTime(Math.max(2800, 19000 * Math.exp(-d / 55)), now, .15)
      }
    }
  }

  return { update, footstep, bus }
}

// Gain curve for one アブラゼミ bout: a stuttering "ジジジ" start, a long
// slowly breathing "ジーー", and a stuttering fade.
function aburaEnvelope(dur, r) {
  const rate = 80, n = Math.max(2, Math.ceil(dur * rate) + 1), env = new Float32Array(n)
  const rise = 1 + 1.5 * r(), fall = 1.8 + r(), breathe = 3 + 4 * r(), phase = r() * 6.28
  const stutter = 7 + 4 * r()
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1) * dur
    const up = Math.min(1, u / rise), down = Math.min(1, (dur - u) / fall)
    const pulse = .5 + .5 * Math.sin(u * stutter * Math.PI * 2)
    const edge = Math.min(up, down)
    env[i] = edge ** 1.5 * (edge < 1 ? .35 + .65 * pulse : 1) * (.85 + .15 * Math.sin(u / breathe * Math.PI * 2 + phase))
  }
  env[0] = 0; env[n - 1] = 0
  return env
}
