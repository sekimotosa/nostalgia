// Baking the giant's sounds (audio/giant.js plays them). Plain JS on
// Float32Arrays, no AudioContext, no scene: runs in a worker
// (giant-worker.js) or, failing that, in slices on the main thread.
import { RATE, rng, filter, white, ping, burst, toPeak, toRms, soften, add, slowNoise } from './dsp.js'

// Brown noise (leaky integration of white), DC removed.
function brown(n, r, loop = false) {
  const w = white(n, r), x = new Float32Array(n)
  let y = 0
  for (let pass = loop ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      y = .997 * y + w[i] * .06
      if (pass) x[i] = y
    }
  }
  return filter(x, 'highpass', 14, .707, { loop })
}

// A noise burst that wraps around the end (for loops).
function burstLoop(x, start, decay, amp, r) {
  const n = x.length, len = Math.min(n, Math.ceil(6 / decay * RATE))
  for (let j = 0; j < len; j++) x[(start + j) % n] += amp * (r() * 2 - 1) * Math.exp(-decay * j / RATE) * (1 - Math.exp(-j / (.0006 * RATE)))
}

// One footfall as heard from ~1.3 km: the blow (falling low partials), the
// ground rolling under it and settling, debris of rock and timber after.
function thud(seed) {
  const r = rng(seed), n = Math.round(6.5 * RATE), at = Math.round(.03 * RATE)
  const blow = new Float32Array(n)
  ping(blow, at, 28 + 5 * r(), 1.25, 1, { rise: -.07, attack: .07 })
  ping(blow, at, 43 + 6 * r(), 2.1, .6, { rise: -.05, attack: .05 })
  ping(blow, at, 62 + 9 * r(), 3.4, .4, { rise: -.03, attack: .035 })
  // The body of the boom (what a small speaker still gives).
  ping(blow, at, 88 + 14 * r(), 5, .3, { attack: .03 })
  ping(blow, at, 118 + 16 * r(), 7, .16, { attack: .025 })
  toPeak(blow, 1)
  // The ground rolling: a dull swell, then a second, smaller settle.
  const roll = filter(filter(brown(n, r), 'lowpass', 120), 'lowpass', 150)
  const settle = .7 + .5 * r()
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    roll[i] *= (1 - Math.exp(-t / .14)) * Math.exp(-t / 1.5) + .4 * Math.exp(-(((t - settle) / .4) ** 2))
  }
  toPeak(roll, .55)
  // Rock and timber giving way far off: sparse cracks thinning out.
  const debris = new Float32Array(n)
  for (let k = 0; k < 60; k++) {
    const t = .25 + 3.6 * r() ** 1.7
    burst(debris, Math.round(t * RATE), 30 + 70 * r(), (.25 + .75 * r()) * Math.exp(-t / 1.4), r, .002)
  }
  filter(debris, 'bandpass', 380 + 160 * r(), .55)
  filter(debris, 'lowpass', 1300)
  toPeak(debris, .22)
  add(add(blow, roll), debris)
  return soften(toPeak(blow, .9), .95)
}

// The earth groaning, a seamless loop: a deep breathing rumble, a strained
// band of creaking rock in it, the crumble of small stones.
function rumble(seed, seconds = 12) {
  const r = rng(seed), n = Math.round(seconds * RATE)
  const x = filter(filter(brown(n, r, true), 'lowpass', 75, .707, { loop: true }), 'lowpass', 95, .707, { loop: true })
  toRms(x, .3)
  const strain = filter(filter(white(n, r), 'bandpass', 150, 1.1, { loop: true }), 'bandpass', 170, 1.1, { loop: true })
  toRms(strain, .07)
  const crumble = new Float32Array(n)
  for (let k = 0; k < 140; k++) burstLoop(crumble, Math.floor(r() * n), 40 + 90 * r(), .3 + .7 * r(), r)
  filter(filter(crumble, 'bandpass', 520, .6, { loop: true }), 'lowpass', 1200, .707, { loop: true })
  toRms(crumble, .035)
  // Breathing: slow swells (periods that divide the loop, so it stays seamless).
  const swell = slowNoise(r, seconds, 1), tremble = slowNoise(r, seconds, 7)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    x[i] = x[i] * (.55 + .9 * swell(t)) + strain[i] * (.3 + 1.4 * tremble(t) ** 2) + crumble[i] * (.6 + .8 * tremble(t))
  }
  return soften(toPeak(x, .8), .9)
}

// A slope giving way off its body: a rush of rock, boulders booming, trees
// cracking and going down, thinning out.
function cascade(seed) {
  const r = rng(seed), n = Math.round(7 * RATE)
  const x = new Float32Array(n)
  const density = t => Math.min(1, t / .8) * Math.exp(-t / 2.2)
  for (let k = 0; k < 420; k++) {
    const t = 6 * r()
    if (r() > density(t)) continue
    burst(x, Math.round(t * RATE), 35 + 120 * r(), .2 + .8 * r(), r, .0015)
  }
  filter(x, 'bandpass', 600, .5)
  filter(x, 'lowpass', 1400)
  toPeak(x, .6)
  // Boulders: low knocks.
  for (let k = 0; k < 9; k++) {
    const t = .3 + 3.5 * r()
    ping(x, Math.round(t * RATE), 55 + 50 * r(), 7 + 6 * r(), .25 + .35 * r() * Math.exp(-t / 2), { attack: .01 })
  }
  // Trees: a few splitting cracks (bright, short), damped by the distance.
  const cracks = new Float32Array(n)
  for (let k = 0; k < 5; k++) {
    const t = .5 + 3 * r(), at = Math.round(t * RATE)
    for (let j = 0, m = 3 + Math.floor(4 * r()); j < m; j++) burst(cracks, at + Math.round(j * (.012 + .03 * r()) * RATE), 260 + 200 * r(), .6 + .4 * r(), r, .0003)
  }
  filter(cracks, 'bandpass', 1100, .9)
  toPeak(cracks, .2)
  add(x, cracks)
  return soften(toPeak(x, .85), .95)
}

// Glass and sliding doors rattling in their frames as the tremor passes.
function rattle(seed) {
  const r = rng(seed), n = Math.round(1.8 * RATE)
  const x = new Float32Array(n)
  let t = .01
  while (t < 1.5) {
    const env = Math.min(1, t / .12) * Math.exp(-t / .45)
    burst(x, Math.round(t * RATE), 700 + 500 * r(), env * (.5 + .5 * r()), r, .0002)
    t += 1 / (15 + 6 * r())
  }
  const glass = filter(filter(Float32Array.from(x), 'bandpass', 2600, 2.5), 'bandpass', 2600, 2.5)
  const frame = filter(Float32Array.from(x), 'bandpass', 780, 1.6)
  const pane = filter(Float32Array.from(x), 'bandpass', 4300, 3)
  toPeak(glass, 1); toPeak(frame, .7); toPeak(pane, .4)
  return soften(toPeak(add(add(glass, frame), pane), .6), .8)
}

export function bakeGiant(seed = 4219) {
  return {
    thud: [0, 1, 2].map(k => thud(seed + k)),
    rumble: [rumble(seed + 10)],
    cascade: [0, 1].map(k => cascade(seed + 20 + k)),
    rattle: [0, 1].map(k => rattle(seed + 30 + k))
  }
}

// The same, one buffer per task so loading frames never wait long.
export async function bakeGiantSlowly(seed = 4219) {
  const out = { thud: [], rumble: [], cascade: [], rattle: [] }
  const jobs = [
    ...[0, 1, 2].map(k => () => out.thud.push(thud(seed + k))),
    () => out.rumble.push(rumble(seed + 10)),
    ...[0, 1].map(k => () => out.cascade.push(cascade(seed + 20 + k))),
    ...[0, 1].map(k => () => out.rattle.push(rattle(seed + 30 + k)))
  ]
  for (const job of jobs) {
    job()
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  return out
}
