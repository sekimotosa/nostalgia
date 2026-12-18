// ダイダラボッチの音 (REF_INFO4: 出現時の音、歩く地響き。鳴き声はなし)
//
// The giant (daidara.js) is ~1.3 km off, so everything it does arrives late
// and dull, and in two parts:
//   ground  The footfall runs through the earth first (GROUND_SPEED): a low
//           tremor from everywhere at once, and a moment later the glass and
//           the sliding doors of the house nearby rattle in their frames.
//   air     Seconds later (distance / SOUND_SPEED, ~3.8 s) the blow itself
//           comes over the ridge from where it stands: a deep, rolling thud
//           with the far crash of rock and timber in it, the highs eaten by
//           a kilometre of summer air.
// Rising out of the valley and sinking back into it, the earth groans (a low
// rumble that swells and breathes, also from where it is) and slopes give
// way off its body: landslides of rock and trees. Walking, a faint rumble
// follows it and now and then a small slide. It has no voice.
//
// Driven by the scene clock through the pure walk in daidara.js, so what is
// heard matches what is seen. A jump of the clock (more than JUMP seconds,
// or backwards) skips the steps in between instead of playing them all.
// Loaded with the first gesture in its own chunk and only when the giant is
// there (?daidara=0 has neither). Buffers are baked in a worker (giant-bake.js);
// between events update() only compares numbers and moves one panner.
import { RATE, rng } from './dsp.js'
import { bakeGiant, bakeGiantSlowly } from './giant-bake.js'
import { walkAt, placeAt, footfalls, PATH, HIPS } from '../daidara.js'

export const SOUND_SPEED = 343
// Surface waves in valley soil and rock: much faster than sound in air.
export const GROUND_SPEED = 1400
export const JUMP = 1
export { bakeGiant, bakeGiantSlowly }
// Bus gains (into the master chain, before its compressor).
export const LEVEL = { thud: .8, ground: .42, rumble: .5, cascade: .3, rattle: .22 }
// The Kawase house (its open bay and veranda): what rattles when it treads.
export const HOUSES = [{ x: -11.6, y: 1.3, z: -9.8 }, { x: -12.6, y: 2.4, z: -13.5 }]

// Arrival delays (seconds) of the two paths over a distance in metres.
export function delays(distance) {
  return { ground: distance / GROUND_SPEED, air: distance / SOUND_SPEED }
}

// The earth's groan (0..1) for a walk state: full while it heaves itself up
// or sinks, a faint undertone while it walks, nothing at rest or hidden.
export function rumbleLevel(w) {
  return Math.min(1, Math.abs(w.lift) * 55) + .14 * w.walking * w.rise
}

// --- baking (giant-bake.js) ---------------------------------------------------

// Bake in a worker so the first gesture's frames never wait (~0.6 s of work
// here, more on a phone); fall back to slices on the main thread.
export function bakeGiantOffThread() {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./giant-worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = e => { worker.terminate(); resolve(e.data) }
    worker.onerror = e => { worker.terminate(); reject(e) }
  }).catch(() => bakeGiantSlowly())
}

// --- playing ------------------------------------------------------------------

function place(node, x, y, z) {
  if (node.positionX) {
    node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z
  } else node.setPosition(x, y, z)
}

// out: the master input (the listener is set by scape.js each frame).
// update(now, t, pose): now = ac.currentTime, t = scene clock (s), pose {x,y,z}.
export function createGiantSound(ac, out, baked = bakeGiant(), { path = PATH, seed = 4219 } = {}) {
  const r = rng(seed + 77)
  const buffers = {}
  for (const [name, list] of Object.entries(baked)) {
    buffers[name] = list.map(data => {
      const b = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: RATE })
      b.copyToChannel(data, 0)
      return b
    })
  }
  const pick = list => list[Math.floor(r() * list.length)]
  const bus = new GainNode(ac, { gain: 1 })
  bus.connect(out)
  // Over the ridge from where it stands: panned, a kilometre of air on it.
  const air = new GainNode(ac, { gain: 1 })
  const panner = new PannerNode(ac, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: path.radius, rolloffFactor: 1, maxDistance: 100000 })
  air.connect(new BiquadFilterNode(ac, { type: 'lowpass', frequency: 1200, Q: .5 })).connect(panner).connect(bus)
  // Through the ground: from everywhere, only the lows.
  const ground = new GainNode(ac, { gain: 1 })
  ground.connect(new BiquadFilterNode(ac, { type: 'lowpass', frequency: 85, Q: .6 })).connect(bus)
  // The house: its panes are heard only near it.
  const houses = HOUSES.map(h => {
    const p = new PannerNode(ac, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 3, rolloffFactor: 1.3, maxDistance: 10000 })
    place(p, h.x, h.y, h.z)
    p.connect(bus)
    return p
  })
  function play(buffer, dest, when, gain, rate = 1) {
    const src = new AudioBufferSourceNode(ac, { buffer, playbackRate: rate })
    const g = new GainNode(ac, { gain })
    src.connect(g).connect(dest)
    src.onended = () => g.disconnect()
    src.start(when)
    return src
  }

  let last = null, loop = null, loudSince = -Infinity, nextSlide = 0, nextLevel = 0
  const rumbleGain = new GainNode(ac, { gain: 0 })
  rumbleGain.connect(air)
  // Counters for checks (tests and the offline render).
  const heard = { falls: 0, slides: 0, rattles: 0, jumps: 0 }

  function update(now, t, pose) {
    const w = walkAt(t, path), at = placeAt(t, path, w)
    place(panner, at.x, at.ground + HIPS + 100, at.z)
    const d = Math.hypot(at.x - pose.x, at.ground + HIPS - pose.y, at.z - pose.z)
    const lag = delays(d)
    const jumped = last === null || t < last || t - last > JUMP
    if (jumped && last !== null) heard.jumps++
    if (!jumped) {
      for (const s of footfalls(last, t, path, JUMP)) {
        heard.falls++
        const thud = pick(buffers.thud), rate = .94 + .1 * r()
        play(thud, air, now + lag.air, LEVEL.thud * s, rate)
        play(thud, ground, now + lag.ground, LEVEL.ground * s, rate * .92)
        if (s > .5) {
          heard.rattles++
          for (const h of houses) play(pick(buffers.rattle), h, now + lag.ground + .05 + .08 * r(), LEVEL.rattle * (s - .35) * (.7 + .3 * r()), .95 + .1 * r())
        }
      }
    }
    last = t
    if (now < nextLevel && !jumped) return
    nextLevel = now + .25
    // The groan: follows the heave, as late as the air carries it.
    const level = rumbleLevel(w)
    if (level > .003) {
      loudSince = now
      if (!loop) {
        loop = new AudioBufferSourceNode(ac, { buffer: buffers.rumble[0], loop: true })
        loop.connect(rumbleGain)
        loop.start(now, r() * buffers.rumble[0].duration)
      }
    }
    if (loop) rumbleGain.gain.setTargetAtTime(LEVEL.rumble * level, now + (jumped ? 0 : lag.air), 1.6)
    if (loop && now - loudSince > 20) {
      // Disconnect this loop when it ends, not whichever one `loop` holds then
      // (a new groan may have started in between).
      const old = loop
      old.onended = () => old.disconnect()
      old.stop(now)
      loop = null
    }
    // Slopes giving way: often while it heaves, now and then as it walks.
    const heave = Math.min(1, Math.abs(w.lift) * 55)
    if (w.rise > 0 && now >= nextSlide && (heave > .2 || w.walking > .5)) {
      const strong = heave > .2
      if (strong || r() < .5) {
        heard.slides++
        play(pick(buffers.cascade), air, now + lag.air + .5 * r(), LEVEL.cascade * (strong ? .6 + .4 * heave : .35) * (.7 + .3 * r()), .85 + .3 * r())
      }
      nextSlide = now + (strong ? 6 + 5 * r() : 25 + 35 * r())
    }
  }
  return { update, heard, bus }
}
