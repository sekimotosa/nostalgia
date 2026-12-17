// 「あの夏、帰る時間」(既定で有効、?homeward=0 で無効。最初の操作の後に別チャンクで読み込む)
//
// Two small, once-only sounds on top of the soundscape (scape.js), with no UI:
//   glass  Near the open bay of the Kawase farmhouse, when the walker stops (or
//          lingers), someone deep inside sets one more glass with ice on the
//          low table: a soft "コト" and a few clinks, muffled by the rooms.
//          Once per visit.
//   chime  At 17:00 a loudspeaker in a far village plays a short original
//          phrase; the mountain answers once, late and dull. Plays when the
//          clock creeps across 17:00 or the watch is set to 17:00 exactly;
//          never for a time that was skipped over, and not again within
//          CHIME_REST seconds.
//
// Costs nothing between events: update() compares a few numbers per frame;
// nodes exist only while a sound plays. Own random sequence (does not touch
// the scape's), buffers baked once (~10 ms) after the first gesture.
import { RATE, rng, filter, burst, ping, add, toPeak, soften } from './dsp.js'

export const PARAM = 'homeward'

// Kawase house: centre (-11.48, -13.26), front (+z) face at z ≈ -9.6; the open
// bay and the veranda are a little west of the centre.
export const VERANDA = { x: -12.4, z: -8.6, radius: 7 }
// The low table deep inside, behind the open bay (floor ≈ .47 m + table).
export const TABLE = { x: -12.5, y: .85, z: -11.9 }
// The far village loudspeaker, down the valley, and the slope that answers.
export const SPEAKER = { x: -70, y: 14, z: -330 }
export const SLOPE = { x: 190, y: 70, z: 170 }
export const SOUND_SPEED = 343

export const CHIME_HOURS = 17
export const CHIME_REST = 300
// More than this between two frames is a watch jump, not the clock creeping
// (natural passage is CLOCK_RATE/3600 h per real second: ≈ .00005 h per frame).
export const JUMP = .01

const LEVEL = { glass: .7, chime: .15, echo: .045 }

// --- the two decisions (pure; tested without audio) ----------------------------

// fire(hours, now) -> true once when 17:00 is reached by the creeping clock or
// set exactly on the watch.
export function chimeClock({ at = CHIME_HOURS, rest = CHIME_REST } = {}) {
  let prev = null, last = -Infinity
  return (hours, now) => {
    if (hours == null || !Number.isFinite(hours)) return false
    const p = prev
    prev = hours
    if (p === null || now - last < rest) return false
    const d = hours - p
    const creeping = d >= 0 && d < JUMP
    const reached = creeping ? p < at && hours >= at : d !== 0 && hours >= at - 1e-6 && hours < at + .5 / 60
    if (reached) last = now
    return reached
  }
}

// fire(now, x, z) -> true once per visit: after walking, the listener stands
// still near the open bay for a moment; or simply lingers there.
export function glassTrigger({ x0 = VERANDA.x, z0 = VERANDA.z, radius = VERANDA.radius, still = 1, linger = 15, r = rng(1709) } = {}) {
  let px = null, pz = null, pt = 0, speed = 0, walked = -Infinity, calm = 0, stay = 0, due = null, done = false
  return (now, x, z) => {
    if (done) return false
    if (px === null) { px = x; pz = z; pt = now; return false }
    const dt = now - pt
    if (dt <= 0) return false
    const v = Math.hypot(x - px, z - pz) / dt
    px = x; pz = z; pt = now
    speed += (v - speed) * Math.min(1, dt / .25)
    if (speed > .5) walked = now
    const near = Math.hypot(x - x0, z - z0) < radius && z > z0 - 1
    if (due !== null) {
      if (now < due) return false
      done = true
      return true
    }
    if (!near) { calm = 0; stay = 0; return false }
    stay += dt
    calm = speed < .12 ? calm + dt : 0
    // Stopped after walking (the stop began within 3 s of the last steps).
    if ((calm >= still && now - calm - walked < 3) || stay >= linger) due = now + .4 + .9 * r()
    return false
  }
}

// --- sounds ---------------------------------------------------------------------

function delays(x, taps) {
  const y = new Float32Array(x.length)
  add(y, x)
  for (const [seconds, k] of taps) {
    const s = Math.round(seconds * RATE)
    for (let i = s; i < x.length; i++) y[i] += x[i - s] * k
  }
  return y
}

// "コト" of a glass base on a wooden table, then the ice settling.
function glass(r) {
  const n = Math.round(1.1 * RATE), x = new Float32Array(n), click = new Float32Array(n), ice = new Float32Array(n)
  const s0 = Math.round(.01 * RATE)
  // The table board and the thick glass base.
  ping(x, s0, 205 + 20 * r(), 38, .5, { attack: .0012 })
  ping(x, s0, 470 + 40 * r(), 60, .22, { attack: .0008 })
  burst(click, s0, 260, .5, r, .0003)
  ping(x, s0, 2650 + 200 * r(), 45, .08, { attack: .0004 })
  ping(x, s0, 4300 + 300 * r(), 70, .05, { attack: .0003 })
  // Ice: two or three small knocks against the glass, then one settling.
  let t = .06 + .03 * r()
  for (let k = 0, m = 2 + Math.floor(r() * 2); k <= m; k++) {
    const s = Math.round(t * RATE), a = (k === m ? .45 : 1) * (.09 + .06 * r())
    for (const f of [2300 + 1400 * r(), 4200 + 1600 * r()]) ping(ice, s, f, 45 + 35 * r(), a, { attack: .0002, phase: r() * 6.28 })
    burst(ice, s, 1100, a * .6, r, .0001)
    t += k === m - 1 ? .18 + .15 * r() : .035 + .06 * r()
  }
  filter(click, 'bandpass', 1800, .8)
  add(x, click, .35)
  // Heard from the veranda through two rooms: dull and a little roomy. The
  // small bright clinks of the ice survive the walls better than they would
  // by physics alone, or the cicadas (2–8 kHz) bury them entirely.
  filter(x, 'lowpass', 2600, .6)
  filter(x, 'lowpass', 3400, .6)
  filter(ice, 'lowpass', 5200, .6)
  add(x, ice, 2.2)
  const y = delays(x, [[.007, .35], [.013, .26], [.023, .17], [.041, .1], [.067, .05]])
  return fadeOut(toPeak(y, .7), .15)
}

// Original five-note phrase on an electronic carillon, through a horn speaker
// a few hundred metres away. Falling, settling on the long last note.
const PHRASE = [[659.26, 0, 1], [587.33, .62, .9], [493.88, 1.24, .95], [587.33, 1.86, .85], [440, 2.6, 1.1]]
function* chime(r) {
  const n = Math.round(8.5 * RATE), x = new Float32Array(n)
  const partials = [[1, 1, 1.9], [2.0, .42, 1.1], [3.0, .16, .6], [4.18, .08, .4], [5.4, .04, .25]]
  for (const [f, t, a] of PHRASE) {
    const s = Math.round((.02 + t) * RATE), hold = t > 2 ? 1.6 : 1
    for (const [ratio, amp, tau] of partials) {
      // The two lowest partials beat slowly (a pair of detuned bars).
      const beat = .6 + .8 * r(), sides = ratio < 2.5 ? [-1, 1] : [0]
      for (const side of sides) ping(x, s, f * ratio + side * beat, 1 / (tau * hold), a * amp / sides.length, { attack: .004, phase: r() * 6.28, tail: 4.5 })
    }
    yield
  }
  // Horn speaker: no lows, a honky mid, a little breakup.
  filter(x, 'highpass', 420, .7); filter(x, 'highpass', 420, .7)
  yield
  filter(x, 'peaking', 1500, .9, { db: 6 })
  toPeak(x, 1); soften(x, .55)
  filter(x, 'lowpass', 3600, .7)
  yield
  // Over the fields: high frequencies gone, the valley's near slap-backs.
  filter(x, 'lowpass', 2300, .6)
  yield
  return fadeOut(toPeak(delays(x, [[.038, .3], [.091, .16], [.17, .07]]), .75), 1.2)
}

function fadeOut(x, seconds) {
  const m = Math.round(seconds * RATE)
  for (let i = 0; i < m; i++) x[x.length - 1 - i] *= (i / m) ** 2
  return x
}

// The mountain's single late answer: duller and smeared by the forested slope.
function* echo(src, r) {
  const n = src.length + Math.round(.5 * RATE), x = new Float32Array(n)
  for (let k = 0; k < 28; k++) {
    const s = Math.round((k / 28) ** 1.6 * .42 * RATE + r() * .004 * RATE), g = (.5 + r()) * Math.exp(-k / 9)
    for (let i = 0; i < src.length; i++) x[i + s] += src[i] * g
    if (k % 4 === 3) yield
  }
  filter(x, 'lowpass', 1200, .6); filter(x, 'lowpass', 1500, .6)
  yield
  filter(x, 'highpass', 280, .7)
  return fadeOut(toPeak(x, .75), .8)
}

// Yields between slices of a few ms; returns { glass, chime, echo } as
// Float32Array samples at RATE. Deterministic.
function* baking(seed) {
  const r = rng(seed)
  const g = glass(r)
  yield
  const c = yield* chime(r)
  return { glass: g, chime: c, echo: yield* echo(c, r) }
}
export function bakeHomeward(seed = 1709) {
  const job = baking(seed)
  for (;;) { const s = job.next(); if (s.done) return s.value }
}
// In the page: one slice per task, so no frame waits on more than one slice.
export async function bakeHomewardSlowly(seed = 1709) {
  const job = baking(seed)
  for (;;) {
    const s = job.next()
    if (s.done) return s.value
    await new Promise(resolve => setTimeout(resolve, 0))
  }
}
export const bakeSlices = (seed = 1709) => baking(seed)

// --- live --------------------------------------------------------------------

export function echoDelay(listener, speaker = SPEAKER, slope = SLOPE) {
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  return (d(speaker, slope) + d(slope, listener) - d(speaker, listener)) / SOUND_SPEED
}

function place(node, x, y, z) {
  if (node.positionX) {
    node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z
  } else node.setPosition(x, y, z)
}

// out: the master input (pre-compressor), like the scape's buses.
export function createHomeward(ac, out, { ground = () => 0, seed = 1709, baked = bakeHomeward(seed) } = {}) {
  const buffer = data => {
    const b = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: RATE })
    b.copyToChannel(data, 0)
    return b
  }
  const buffers = { glass: buffer(baked.glass), chime: buffer(baked.chime), echo: buffer(baked.echo) }
  const r = rng(seed + 1)
  const chimeAt = chimeClock(), glassAt = glassTrigger({ r })
  const log = []

  function emit(name, when, x, y, z, { gain, ref = 1, rolloff = 1, rate = 1 }) {
    const src = new AudioBufferSourceNode(ac, { buffer: buffers[name], playbackRate: rate })
    const g = new GainNode(ac, { gain })
    const panner = new PannerNode(ac, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: ref, rolloffFactor: rolloff, maxDistance: 10000 })
    place(panner, x, y, z)
    src.connect(g).connect(panner).connect(out)
    src.onended = () => { g.disconnect(); panner.disconnect() }
    src.start(when)
    log.push({ name, when })
    return src
  }

  function playGlass(when) {
    emit('glass', when, TABLE.x, ground(TABLE.x, TABLE.z) + TABLE.y, TABLE.z, { gain: LEVEL.glass, ref: 2.5, rate: .97 + .06 * r() })
  }
  // Distances are folded into the levels (the speaker is far; the panners
  // only place the direction).
  function playChime(when, listener) {
    emit('chime', when, SPEAKER.x, SPEAKER.y, SPEAKER.z, { gain: LEVEL.chime, rolloff: 0 })
    const delay = Math.min(3, Math.max(.8, echoDelay(listener)))
    emit('echo', when + delay, SLOPE.x, SLOPE.y, SLOPE.z, { gain: LEVEL.echo, rolloff: 0 })
  }

  const here = { x: 0, y: 1.25, z: 0 }
  function update(now, pose, hours) {
    if (pose) { here.x = pose.x; here.y = pose.y; here.z = pose.z }
    if (chimeAt(hours, now)) playChime(now + .05, here)
    if (pose && glassAt(now, pose.x, pose.z)) playGlass(now + .02)
  }

  return { update, playGlass, playChime, log }
}
