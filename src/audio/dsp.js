// Sample-level helpers for baking sounds into buffers once, ahead of playback.
// Everything here runs in plain JS without an AudioContext.

export const RATE = 48000
const TAU = Math.PI * 2

export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

export const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// RBJ cookbook biquad; the bandpass has 0 dB peak gain.
function coeffs(type, f, q, db) {
  const w = TAU * Math.min(f, RATE * .45) / RATE, c = Math.cos(w), a = Math.sin(w) / (2 * q)
  let b0, b1, b2, a0, a1, a2
  if (type === 'lowpass') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0 }
  else if (type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0 }
  else if (type === 'bandpass') { b0 = a; b1 = 0; b2 = -a }
  if (type === 'peaking') {
    const A = 10 ** (db / 40)
    b0 = 1 + a * A; b1 = -2 * c; b2 = 1 - a * A; a0 = 1 + a / A; a1 = -2 * c; a2 = 1 - a / A
  } else { a0 = 1 + a; a1 = -2 * c; a2 = 1 - a }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
}

// In-place filter. With loop=true the state is primed by one silent pass, so a
// buffer that was generated as a cycle stays seamless where it wraps.
export function filter(x, type, f, q = .707, { db = 0, loop = false } = {}) {
  const [b0, b1, b2, a1, a2] = coeffs(type, f, q, db)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let pass = loop ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < x.length; i++) {
      const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1; x1 = v; y2 = y1; y1 = y
      if (pass) x[i] = y
    }
  }
  return x
}

export function white(n, r, amp = 1) {
  const x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = (r() * 2 - 1) * amp
  return x
}

// Paul Kellet's pink filter, primed over the cycle like filter(..., {loop:true}).
export function pink(n, r) {
  const w = white(n, r), x = new Float32Array(n)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const v = w[i]
      b0 = .99886 * b0 + v * .0555179; b1 = .99332 * b1 + v * .0750759
      b2 = .969 * b2 + v * .153852; b3 = .8665 * b3 + v * .3104856
      b4 = .55 * b4 + v * .5329522; b5 = -.7616 * b5 - v * .016898
      if (pass) x[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + v * .5362) * .11
      b6 = v * .115926
    }
  }
  return x
}

export function rms(x) {
  let s = 0
  for (let i = 0; i < x.length; i++) s += x[i] * x[i]
  return Math.sqrt(s / x.length)
}

export function peak(x) {
  let p = 0
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]))
  return p
}

export function scale(x, k) {
  for (let i = 0; i < x.length; i++) x[i] *= k
  return x
}

export const toRms = (x, target) => scale(x, target / Math.max(1e-9, rms(x)))
export const toPeak = (x, target) => scale(x, target / Math.max(1e-9, peak(x)))

// Gentle saturation that keeps |x| below `ceiling` (tames crackle crest factor).
export function soften(x, ceiling) {
  for (let i = 0; i < x.length; i++) x[i] /= Math.sqrt(1 + (x[i] / ceiling) ** 2)
  return x
}

export function add(x, y, k = 1) {
  for (let i = 0; i < x.length; i++) x[i] += y[i] * k
  return x
}

// A damped, optionally gliding sinusoid written into x (wrapping when loop).
// rise: relative frequency increase per unit of decay (bubble chirp).
// Runs as a rotating phasor with recursive envelopes: no per-sample exp/sin.
export function ping(x, start, f, decay, amp, { rise = 0, loop = false, attack = 0, phase = 0, tail = 5.5 } = {}) {
  const n = x.length, len = Math.min(Math.ceil(tail / decay * RATE), loop ? n : n - start)
  const fall = Math.exp(-decay / RATE), soften = attack ? Math.exp(-1 / (attack * RATE)) : 0
  let re = Math.cos(phase), im = Math.sin(phase), env = amp, att = attack ? 1 : 0, c = 1, s = 0
  for (let j = 0; j < len; j++) {
    if ((j & 31) === 0) {
      const w = TAU * f * (1 + rise * decay * j / RATE) / RATE
      c = Math.cos(w); s = Math.sin(w)
      const m = 1 / Math.hypot(re, im)
      re *= m; im *= m
    }
    x[loop ? (start + j) % n : start + j] += env * (1 - att) * im
    const r2 = re * c - im * s
    im = re * s + im * c; re = r2
    env *= fall; att *= soften
  }
}

// Noise burst with an exponential tail, written into x.
export function burst(x, start, decay, amp, r, attack = .0004) {
  const len = Math.min(Math.ceil(6 / decay * RATE), x.length - start)
  for (let j = 0; j < len; j++) {
    const t = j / RATE
    x[start + j] += amp * (r() * 2 - 1) * Math.exp(-decay * t) * (1 - Math.exp(-t / attack))
  }
}

// Piecewise curve through [time, value] keys with cosine easing. Keeps a
// cursor, so sweeping t forward costs O(1) per call.
export function curve(keys) {
  let i = 1
  return t => {
    if (t <= keys[0][0]) return keys[0][1]
    if (t < keys[i - 1][0]) i = 1
    while (i < keys.length && t > keys[i][0]) i++
    if (i >= keys.length) return keys[keys.length - 1][1]
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]
    const u = (t - t0) / Math.max(1e-6, t1 - t0)
    return v0 + (v1 - v0) * (.5 - .5 * Math.cos(Math.PI * u))
  }
}

// Smooth periodic value noise in [0,1]; period in seconds.
export function slowNoise(r, period, cycles) {
  const harmonics = []
  for (let h = 1; h <= 4; h++) harmonics.push([Math.round(cycles * h * (.7 + r() * .6)) || h, r() * TAU, 1 / h])
  const norm = harmonics.reduce((s, h) => s + h[2], 0)
  return t => .5 + .5 * harmonics.reduce((s, [c, p, a]) => s + a * Math.sin(TAU * c * t / period + p), 0) / norm
}
