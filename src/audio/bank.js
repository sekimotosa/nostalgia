// Bakes every sound of the soundscape into plain sample arrays. Runs before the
// first gesture, in small slices so it never holds the main thread for long.
// Loops are generated as cycles (events wrap, filters are primed over the
// cycle) so they repeat without a seam or crossfade.
import { RATE, rng, filter, white, pink, toRms, toPeak, add, ping, burst, curve, slowNoise, soften } from './dsp.js'

const TAU = Math.PI * 2
const sound = (...channels) => ({ channels })

// Continuous tonal call: frequency and amplitude follow per-sample functions of
// time; a pulse train at `buzz` Hz amplitude-modulates the carrier into the
// nasal, tymbal-driven tone of a singing cicada.
function call(x, start, dur, freq, amp, buzz, r, breath = .04) {
  const s0 = Math.round(start * RATE), n = Math.min(Math.round(dur * RATE), x.length - s0)
  const ph0 = r() * TAU, pb0 = r() * TAU, bc = Math.cos(TAU * buzz / RATE), bs = Math.sin(TAU * buzz / RATE)
  let re = Math.cos(ph0), im = Math.sin(ph0), bre = Math.cos(pb0), bim = Math.sin(pb0)
  let c = 1, s = 0, a = amp(0), da = 0
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0) {
      const t = i / RATE, w = TAU * freq(t) / RATE, next = amp(Math.min(i + 32, n) / RATE)
      c = Math.cos(w); s = Math.sin(w)
      a = amp(t); da = (next - a) / 32
      const m = 1 / Math.hypot(re, im), mb = 1 / Math.hypot(bre, bim)
      re *= m; im *= m; bre *= mb; bim *= mb
    }
    const p = .5 + .5 * bre, p2 = p * p
    x[s0 + i] += a * (im * (.3 + .7 * p2) + .2 * im * re * p2 + breath * (r() * 2 - 1) * p2)
    let t = re * c - im * s; im = re * s + im * c; re = t
    t = bre * bc - bim * bs; bim = bre * bs + bim * bc; bre = t
    a += da
  }
}

// アブラゼミ: dense frying crackle, band-limited to ~2–9 kHz, pulsed at the
// tymbal rate with a slow tremolo. One cycle of `seconds`.
function abura(seed, seconds = 6) {
  const r = rng(seed), n = Math.round(seconds * RATE), x = white(n, r, .35)
  for (let i = 0; i < n; i++) if (r() < 3000 / RATE) x[i] += (r() < .5 ? -1 : 1) * (.3 + 1.6 * r() ** 3)
  filter(x, 'highpass', 2000, .7, { loop: true })
  filter(x, 'bandpass', 4400, 1, { loop: true })
  filter(x, 'peaking', 3000, 1.4, { db: 5, loop: true })
  filter(x, 'lowpass', 9500, .7, { loop: true })
  const cyc = f => Math.round(f * seconds) / seconds
  const fp = cyc(84 + r() * 8), ft = cyc(6.5), fw = cyc(.5)
  for (let i = 0; i < n; i++) {
    const t = i / RATE, p = .5 + .5 * Math.sin(TAU * fp * t + .6 * Math.sin(TAU * fw * t))
    x[i] *= (.38 + .62 * p * p) * (.86 + .14 * Math.sin(TAU * ft * t))
  }
  return sound(toRms(soften(toRms(x, .2), .7), .2))
}

// ミンミンゼミ: "ミーーン ミンミンミン… ミーー". Each unit glides from the bright
// "mi" tone down into the darker, quieter "n" without fully stopping.
function minmin(seed) {
  const r = rng(seed)
  const A = [[0, 0]], P = [[0, 0]]
  const d0 = 1.1 + r() * .8
  A.push([d0 * .8, 1], [d0, .32]); P.push([d0 * .72, 1], [d0, .08])
  let t = d0, d = .36 + r() * .08
  const units = 4 + Math.floor(r() * 5)
  for (let k = 0; k < units; k++) {
    d *= .97 + r() * .05
    A.push([t + d * .2, 1], [t + d * .56, .93], [t + d * .86, .32], [t + d, .28])
    P.push([t + d * .22, 1], [t + d * .56, .94], [t + d * .88, .08], [t + d, .05])
    t += d
  }
  const d1 = 1.3 + r() * .9
  A.push([t + d1 * .22, 1], [t + d1 * .55, .8], [t + d1, 0]); P.push([t + d1 * .25, 1], [t + d1 * .7, .82], [t + d1, .6])
  t += d1
  const x = new Float32Array(Math.ceil((t + .05) * RATE))
  const amp = curve(A), pitch = curve(P)
  const hi = 3550 * (1 + (r() - .5) * .06), lo = hi * .78
  call(x, 0, t, s => (lo + (hi - lo) * pitch(s)) * (1 + .005 * Math.sin(TAU * 5.3 * s)), amp, 180 + r() * 40, r)
  filter(x, 'highpass', 1500, .7)
  return sound(toPeak(x, .8))
}

// ツクツクボウシ, simplified: a buzzing lead-in, "tsuku-tsuku-bōshi" units,
// three rising-falling "ui-yōsu" and a fading "jii".
function tsuku(seed) {
  const r = rng(seed)
  const tones = [], buzzes = []
  for (let k = 0; k < 10; k++) buzzes.push([k * .11, .07, .25 + .07 * k])
  let t = 1.2
  const units = 6 + Math.floor(r() * 4)
  for (let u = 0; u < units; u++) {
    const g = Math.min(1, (u + 1) / 3)
    for (const o of [0, .2]) tones.push([t + o, .05, 5600, 5000, .8 * g], [t + o + .1, .05, 4800, 4300, .7 * g])
    tones.push([t + .42, .3, 3700, 4500, g], [t + .74, .13, 5400, 4700, .7 * g])
    t += .98 + r() * .06
  }
  for (let k = 0; k < 3; k++) {
    tones.push([t, .36, 3200, 4800, .9], [t + .34, .36, 4800, 3000, .7])
    t += .85
  }
  buzzes.push([t, 1.6, .9])
  const x = new Float32Array(Math.ceil((t + 1.7) * RATE)), noise = new Float32Array(x.length)
  for (const [s, dur, f0, f1, a] of tones) {
    call(x, s, dur, u => f0 + (f1 - f0) * u / dur, u => a * Math.max(0, Math.sin(Math.PI * u / dur)) ** .6, 240, r)
  }
  for (const [s, dur, a] of buzzes) {
    const s0 = Math.round(s * RATE), n = Math.round(dur * RATE)
    for (let i = 0; i < n; i++) {
      const u = i / n, env = dur > 1 ? Math.min(1, u * 20) * (1 - u) ** 1.5 : Math.sin(Math.PI * u)
      noise[s0 + i] += a * env * (r() * 2 - 1)
    }
  }
  filter(noise, 'bandpass', 4800, 2)
  add(x, noise, 1.6)
  filter(x, 'highpass', 1800, .7)
  return sound(toPeak(x, .8))
}

// ヒグラシ: "カナカナカナ…" at dusk and dawn. A falling run of short, bright
// trilled notes (two alternating registers) that slows and fades.
function higurashi(seed) {
  const r = rng(seed)
  const notes = []
  let t = 0, d = .105 + r() * .02
  const units = 34 + Math.floor(r() * 14), top = 5300 * (1 + (r() - .5) * .06)
  for (let k = 0; k < units; k++) {
    const u = k / units
    const f = top * (1 - .16 * u) * (k % 2 ? .95 : 1)
    const a = Math.min(1, (k + 1) / 6) * (1 - .75 * u * u)
    notes.push([t, d * .78, f, f * .88, a])
    t += d
    d *= 1.012 + r() * .006
  }
  const x = new Float32Array(Math.ceil((t + .2) * RATE))
  for (const [s, dur, f0, f1, a] of notes) {
    call(x, s, dur, v => f0 + (f1 - f0) * v / dur, v => a * Math.max(0, Math.sin(Math.PI * v / dur)) ** .5, 330, r, .02)
  }
  filter(x, 'highpass', 2500, .7)
  return sound(toPeak(x, .8))
}

// アマガエル in the paddies after sunset: bursts of "ケッケッケッ" — short
// nasal pulses around 1.6 kHz, several per second. One cycle of `seconds`.
function frogs(seed, seconds = 8) {
  const r = rng(seed)
  const x = new Float32Array(Math.round(seconds * RATE))
  // A few frogs, each calling in runs; the cycle wraps.
  for (let frog = 0; frog < 5; frog++) {
    const f = 1450 + r() * 500, gap = .17 + r() * .08, level = .4 + .6 * r()
    let t = r() * seconds
    for (let run = 0; run < 3; run++) {
      const n = 5 + Math.floor(r() * 9)
      for (let k = 0; k < n; k++) {
        const s = (t + k * gap) % seconds
        if (s + .07 < seconds) call(x, s, .055 + r() * .02, v => f * (1 + .06 * v / .07), v => level * Math.sin(Math.PI * Math.min(1, v / .07)) ** .7, 95 + r() * 30, r, .08)
      }
      t += n * gap + .6 + r() * 1.8
    }
  }
  filter(x, 'bandpass', 1900, .9, { loop: true })
  return sound(toRms(soften(toRms(x, .18), .7), .18))
}

// A shallow stream over stones (せせらぎ, REF_INFO4 川の効果音). The old
// version rang bubbles of 1.3–7 mm (470–2500 Hz), sparse enough that each
// big one was heard on its own: a steady "poko poko", boiling rather than
// running water. Here the bubbles are small (0.5–2.6 mm, 1.3–6.5 kHz), many
// and short, so they fuse into the bright, liquid chatter of a riffle; a
// rare mid-sized one keeps the water wet without bubbling. Under them, a
// gurgle: band noise whose level flickers at 8–20 Hz like water slipping
// over a lip, a low rush and the high hiss of broken water.
// Mono cycle of `seconds`; levels = [chatter, rush, hiss, gurgle].
function water(seed, seconds, bubbles, levels) {
  const r = rng(seed), n = Math.round(seconds * RATE)
  const babble = new Float32Array(n), mod = slowNoise(r, seconds, 3)
  const count = Math.round(bubbles * seconds * 5)
  for (let made = 0; made < count;) {
    const s = Math.floor(r() * n)
    if (r() > .35 + .65 * mod(s / RATE)) continue
    made++
    const mid = r() < .03
    const radius = mid ? 2.6 + 1.2 * r() : Math.exp(Math.log(.5) + r() * Math.log(2.6 / .5)), f = 3260 / radius
    ping(babble, s, f, .07 * f + .0016 * f ** 1.5, radius ** .8 * (.25 + .75 * r()) * (mid ? .45 : 1),
      { rise: .1 + .4 * r(), loop: true, attack: .0004, tail: 4 })
  }
  filter(babble, 'highpass', 900, .7, { loop: true })
  toRms(babble, levels[0])
  // Gurgle: a flickering envelope (random knots every 40–120 ms, smoothed).
  const gurgle = white(n, r)
  filter(gurgle, 'bandpass', 1100, .7, { loop: true })
  filter(gurgle, 'bandpass', 1500, .6, { loop: true })
  const knots = []
  for (let t = 0; t < seconds;) { knots.push([t, r() ** 2]); t += .04 + .08 * r() }
  for (let k = 0, i = 0; i < n; i++) {
    const t = i / RATE
    while (k + 1 < knots.length && knots[k + 1][0] <= t) k++
    const [a, va] = knots[k], [b, vb] = knots[k + 1] ?? [seconds, knots[0][1]]
    const u = (t - a) / (b - a), e = va + (vb - va) * u * u * (3 - 2 * u)
    gurgle[i] *= e * (.4 + .6 * mod(t))
  }
  add(babble, toRms(gurgle, levels[3] ?? levels[0] * .5))
  const rush = white(n, r)
  filter(rush, 'lowpass', 420, .7, { loop: true }); filter(rush, 'lowpass', 420, .7, { loop: true })
  add(babble, toRms(rush, levels[1]))
  const hiss = white(n, r), swell = slowNoise(r, seconds, 5)
  filter(hiss, 'bandpass', 3200, .5, { loop: true })
  for (let i = 0; i < n; i++) hiss[i] *= .4 + .6 * swell(i / RATE)
  add(babble, toRms(hiss, levels[2]))
  filter(babble, 'highpass', 60, .7, { loop: true })
  return sound(soften(babble, .8))
}

// --- footsteps: short one-shots, a few variants per surface ---------------

function grains(x, r, count, spread, amp, fmin = 1500, fmax = 7500) {
  for (let g = 0; g < count; g++) {
    const t = .002 + spread * r() ** 1.8
    ping(x, Math.floor(t * RATE), fmin + r() * (fmax - fmin), 900 + r() * 1600, amp * (.25 + .75 * r()) * Math.exp(-t / (spread * .5)))
  }
}

function gravel(r) {
  const n = Math.round(.26 * RATE), x = new Float32Array(n)
  const thud = new Float32Array(n)
  burst(thud, 0, 55, 1, r, .002)
  filter(thud, 'lowpass', 240, .8); filter(thud, 'lowpass', 240, .8)
  add(x, toPeak(thud, .45))
  const crunch = new Float32Array(n)
  burst(crunch, Math.round(.004 * RATE), 30, 1, r, .004)
  filter(crunch, 'bandpass', 2300, .7)
  add(x, toPeak(crunch, .3))
  grains(x, r, 24 + Math.floor(r() * 20), .14, .4)
  filter(x, 'highpass', 55, .7)
  return sound(toPeak(x, .85))
}

function hard(r, gritty) {
  const n = Math.round(.2 * RATE), x = new Float32Array(n)
  const heel = Math.round(0), toe = Math.round((.04 + .03 * r()) * RATE)
  ping(x, heel, 95 + r() * 40, 55, .5, { attack: .0015 })
  ping(x, toe, 120 + r() * 50, 70, .2, { attack: .001 })
  const click = new Float32Array(n)
  burst(click, heel, 500, 1, r, .0002)
  burst(click, toe, 600, .5, r, .0002)
  filter(click, 'bandpass', 1500 + r() * 500, 1)
  add(x, toPeak(click, .6))
  const scuff = new Float32Array(n)
  burst(scuff, Math.round(.015 * RATE), 28, 1, r, .01)
  filter(scuff, 'bandpass', 3800, .7)
  add(x, toPeak(scuff, gritty ? .2 : .1))
  grains(x, r, gritty ? 10 + Math.floor(r() * 8) : 3 + Math.floor(r() * 4), .09, gritty ? .14 : .08, 2500, 8000)
  filter(x, 'highpass', 60, .7)
  return sound(toPeak(x, .85))
}

function grass(r) {
  const n = Math.round(.3 * RATE), x = new Float32Array(n)
  const swish = new Float32Array(n)
  burst(swish, 0, 14, 1, r, .022)
  filter(swish, 'bandpass', 3300, .55)
  add(x, toPeak(swish, .4))
  const blades = new Float32Array(n)
  for (let k = 0, m = 50 + Math.floor(r() * 40); k < m; k++) {
    const t = .19 * r() ** 1.3
    blades[Math.floor(t * RATE)] += (r() < .5 ? -1 : 1) * (.3 + .7 * r()) * Math.exp(-t / .09)
  }
  filter(blades, 'highpass', 3000, .7)
  add(x, toPeak(blades, .3))
  const thud = new Float32Array(n)
  burst(thud, 0, 60, 1, r, .003)
  filter(thud, 'lowpass', 200, .8)
  add(x, toPeak(thud, .2))
  return sound(toPeak(x, .7))
}

function splash(r) {
  const n = Math.round(.5 * RATE), x = new Float32Array(n)
  const body = new Float32Array(n)
  burst(body, 0, 16, 1, r, .004)
  filter(body, 'bandpass', 1100, .5)
  add(x, toPeak(body, .45))
  const hiss = new Float32Array(n)
  burst(hiss, 0, 22, 1, r, .002)
  filter(hiss, 'highpass', 2500, .7)
  add(x, toPeak(hiss, .2))
  for (let k = 0, m = 22 + Math.floor(r() * 12); k < m; k++) {
    const t = .005 + .18 * r() ** 1.5, radius = 1 + 4 * r(), f = 3260 / radius
    ping(x, Math.floor(t * RATE), f, .043 * f + .0014 * f ** 1.5, .25 * Math.exp(-t / .1), { rise: .4, attack: .0003 })
  }
  for (let k = 0, m = 4 + Math.floor(r() * 5); k < m; k++) {
    const t = .08 + .3 * r()
    ping(x, Math.floor(t * RATE), 2000 + 2500 * r(), 200, .12 * (.4 + .6 * r()), { rise: .5, attack: .0003 })
  }
  filter(x, 'highpass', 80, .7)
  return sound(toPeak(x, .85))
}

// 風鈴: a small glass bell; each partial is a slightly mistuned pair so the
// ring shimmers ("chi-riin"). Some variants have the clapper bounce twice.
function furin(r, twice) {
  const n = Math.round(2.6 * RATE), x = new Float32Array(n), click = new Float32Array(n)
  const f1 = 2650 * (1 + (r() - .5) * .03)
  const partials = [[1, 1, 1.6], [2.32, .42, .95], [4.25, .22, .55], [6.63, .1, .32], [9.4, .05, .2]]
  const strike = (t0, a) => {
    const s = Math.round(t0 * RATE)
    for (const [ratio, amp, tau] of partials) {
      const beat = .7 + r() * 1.6
      for (const side of [-1, 1]) ping(x, s, f1 * ratio + side * beat, 1 / tau, a * amp / 2, { attack: .0005, phase: r() * TAU })
    }
    burst(click, s, 900, a, r, .0001)
  }
  strike(0, 1)
  if (twice) strike(.05 + .07 * r(), .45 + .25 * r())
  filter(click, 'highpass', 3500, .7)
  add(x, click, .2)
  return sound(toPeak(x, .8))
}

// 1970s kei truck heard from far away: uneven two-cylinder exhaust pops.
function engine(seed, seconds = 2) {
  const r = rng(seed), n = Math.round(seconds * RATE), x = new Float32Array(n), pops = new Float32Array(n)
  const count = Math.round(31 * seconds)
  for (let k = 0; k < count; k++) {
    const s = (Math.round((k / count * seconds + (r() - .5) * .002) * RATE) + n) % n
    const a = (k % 2 ? .78 : 1) * (.85 + .3 * r())
    ping(x, s, 72 + r() * 14, 38, a, { loop: true, attack: .0015 })
    for (let j = 0; j < 2000; j++) pops[(s + j) % n] += a * (r() * 2 - 1) * Math.exp(-140 * j / RATE)
  }
  filter(pops, 'lowpass', 650, .7, { loop: true })
  add(x, pops, .6)
  filter(x, 'lowpass', 1400, .7, { loop: true })
  filter(x, 'highpass', 35, .7, { loop: true })
  return sound(toRms(x, .25))
}

// トンビ: "ピーー" then a descending "ヒョロロロ" warble.
function kite(r) {
  const parts = []
  const d0 = .55 + .25 * r()
  parts.push([0, d0, curve([[0, 2050], [.35 * d0, 2500], [d0, 2350]]), curve([[0, 0], [.08, 1], [d0 * .7, .9], [d0, 0]])])
  let t = d0 + .04
  for (let k = 0, m = 4 + Math.floor(r() * 3); k < m; k++) {
    const d = .11 + .03 * r(), base = 2350 * (1 - .03 * k), a = .75 * (1 - .08 * k)
    parts.push([t, d, u => base * (1 - .28 * u / d), u => a * Math.sin(Math.PI * u / d) ** .8])
    t += d
  }
  const x = new Float32Array(Math.ceil((t + .1) * RATE))
  for (const [s, d, f, a] of parts) {
    const s0 = Math.round(s * RATE), n = Math.round(d * RATE)
    let ph = 0
    for (let i = 0; i < n; i++) {
      const u = i / RATE
      ph += TAU * f(u) / RATE
      x[s0 + i] += a(u) * (Math.sin(ph) + .07 * Math.sin(2 * ph))
    }
  }
  filter(x, 'highpass', 600, .7)
  return sound(toPeak(x, .8))
}

// Steady rain over the fields: a dense, fine hiss with a soft low body and a
// slow swell. Two decorrelated channels (wide, not localised). One cycle.
function rainBed(seed, seconds = 6) {
  const channel = r => {
    const n = Math.round(seconds * RATE), x = white(n, r, .5)
    // Countless tiny impacts give the hiss its grain.
    for (let i = 0; i < n; i++) if (r() < 2200 / RATE) x[i] += (r() < .5 ? -1 : 1) * (.4 + 1.4 * r() ** 2)
    filter(x, 'highpass', 700, .6, { loop: true })
    filter(x, 'lowpass', 7500, .6, { loop: true })
    filter(x, 'peaking', 3200, .9, { db: 3, loop: true })
    toRms(x, .18)
    const body = pink(n, r)
    filter(body, 'lowpass', 380, .7, { loop: true })
    add(x, toRms(body, .07))
    const swell = slowNoise(r, seconds, 2)
    for (let i = 0; i < n; i++) x[i] *= .82 + .18 * swell(i / RATE)
    return toRms(soften(x, .8), .2)
  }
  const r = rng(seed)
  return sound(channel(r), channel(r))
}

// Near drops: taps on leaves and the ground, and plinks in puddles (Minnaert
// bubbles). Sparse and distinct, so the rain has a near side. One cycle.
function rainPatter(seed, seconds = 8) {
  const channel = r => {
    const n = Math.round(seconds * RATE), x = new Float32Array(n), taps = new Float32Array(n)
    for (let k = 0, m = Math.round(26 * seconds); k < m; k++) {
      // burst() does not wrap: keep its tail clear of the seam.
      const s = Math.floor(r() * (n - 400)), a = .2 + .8 * r() ** 2
      burst(taps, s, 900 + 900 * r(), a, r, .0002)
      ping(x, s, 900 + 2400 * r(), 380 + 500 * r(), a * .35, { loop: true, attack: .0003, phase: r() * TAU })
    }
    for (let k = 0, m = Math.round(5 * seconds); k < m; k++) {
      const radius = 1.2 + 3 * r(), f = 3260 / radius
      ping(x, Math.floor(r() * n), f, .043 * f + .0014 * f ** 1.5, .22 * (.3 + .7 * r()), { rise: .2 + .4 * r(), loop: true, attack: .0003, tail: 4 })
    }
    filter(taps, 'bandpass', 2600, .7, { loop: true })
    add(x, taps, .6)
    filter(x, 'highpass', 400, .7, { loop: true })
    return toPeak(soften(x, .7), .7)
  }
  const r = rng(seed)
  return sound(channel(r), channel(r))
}

// Each recipe is a list of thunks, one per variant; baking yields between them.
function variants(count, seed, make) {
  const r = rng(seed)
  return Array.from({ length: count }, (_, i) => () => make(r, i))
}

const recipes = [
  ['abura', [() => abura(11), () => abura(12)]],
  ['minmin', [() => minmin(21), () => minmin(22), () => minmin(23)]],
  ['tsuku', [() => tsuku(31)]],
  ['higurashi', [() => higurashi(33), () => higurashi(34)]],
  ['frogs', [() => frogs(35), () => frogs(36)]],
  ['riffle', [() => water(41, 6, 150, [.12, .05, .07, .08]), () => water(42, 6, 130, [.12, .06, .065, .075])]],
  ['flow', [() => water(43, 6, 40, [.05, .07, .025, .05])]],
  ['wind', [() => sound(pink(8 * RATE, rng(51)), pink(8 * RATE, rng(52)))]],
  ['gravel', variants(6, 61, gravel)],
  ['concrete', variants(5, 62, r => hard(r, false))],
  ['asphalt', variants(5, 63, r => hard(r, true))],
  ['grass', variants(6, 64, grass)],
  ['splash', variants(4, 65, splash)],
  ['furin', variants(4, 71, (r, i) => furin(r, i % 2 === 1))],
  ['engine', [() => engine(81)]],
  ['kite', variants(2, 91, kite)],
  ['rain', [() => rainBed(101)]],
  ['patter', [() => rainPatter(102)]],
]

const pause = () => new Promise(resolve => setTimeout(resolve, 0))

// Returns { name: [ {channels:[Float32Array,...]} , ...variants ] }.
export async function bakeBank() {
  const bank = {}
  for (const [name, list] of recipes) {
    bank[name] = []
    for (const make of list) {
      const made = make()
      let bad = 0
      for (const data of made.channels) {
        for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i])) { data[i] = 0; bad++ }
      }
      if (bad) console.warn(`audio: ${bad} non-finite samples in ${name}`)
      bank[name].push(made)
      await pause()
    }
  }
  return bank
}

// Wrap the raw arrays as AudioBuffers for one context.
export function realize(bank, ac) {
  const out = {}
  for (const [name, list] of Object.entries(bank)) {
    out[name] = list.map(({ channels }) => {
      const buffer = ac.createBuffer(channels.length, channels[0].length, RATE)
      channels.forEach((data, c) => buffer.copyToChannel(data, c))
      return buffer
    })
  }
  return out
}

