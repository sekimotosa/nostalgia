import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { makeField, windField, WIND_SPEED } from '../src/wind.js'
import { WIND, windGLSL } from '../src/field/glsl.js'
import { grainMap } from '../src/terrain.js'

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// wind.js mirrors gust() term by term; a change to the shader must be carried
// over, or the bell and the sound drift away from the visible 稲波.
test('wind: the shader still has the terms wind.js mirrors', () => {
  const src = windGLSL.replace(/\s+/g, '')
  for (const term of ['q=p-WIND*summer*3.4', 'texture(windNoise,q*(1./2304.))', 'texture(windNoise,q*(1./768.)+vec2(.37,.71)+summer*.0004)',
    'e=.62*a.r+.38*b.g', 'zone=smoothstep(.34,.78,e)', 'crest=.5+.5*sin(dot(q,WIND)*.78+e*5.)', 'strength=.1+.9*zone*crest*crest',
    'side=vec2(-WIND.y,WIND.x)*(a.b-.5)*.9', 'returnvec3((WIND+side)*(strength+squall*(.46+.23*crest)),mix(strength,1.,.5*squall))'])
    assert.ok(src.includes(term), term)
  assert.equal(WIND_SPEED, 3.4)
})

test('wind: uniform noise gives the closed-form gust', () => {
  const v = 150, data = new Uint8Array(256 * 256 * 4).fill(v), f = makeField(data), o = {}
  const n = v / 255, zone = smoothstep(.34, .78, n), side = (n - .5) * .9
  for (const [x, z, t] of [[0, 0, 0], [3.3, -7.1, 12.5], [-40, 18, 900]]) {
    f.gust(x, z, t, o)
    const qx = x - WIND.x * t * 3.4, qz = z - WIND.y * t * 3.4
    const crest = .5 + .5 * Math.sin((qx * WIND.x + qz * WIND.y) * .78 + n * 5), s = .1 + .9 * zone * crest * crest
    assert.ok(Math.abs(o.s - s) < 1e-9 && Math.abs(o.zone - zone) < 1e-9)
    assert.ok(Math.abs(o.x - (WIND.x - WIND.y * side) * s) < 1e-9)
    assert.ok(Math.abs(o.z - (WIND.y + WIND.x * side) * s) < 1e-9)
    // The strong wind (squall): the lulls fill halfway, the bend grows.
    for (const q of [.4, 1]) {
      const w = f.gust(x, z, t, {}, q), bend = s + q * (.46 + .23 * crest)
      assert.ok(Math.abs(w.s - (s + (1 - s) * .5 * q)) < 1e-9)
      assert.ok(Math.abs(w.x - (WIND.x - WIND.y * side) * bend) < 1e-9 && Math.abs(w.z - (WIND.y + WIND.x * side) * bend) < 1e-9)
    }
  }
})

test('wind: texel centres, bilinear halfway and repeat wrapping like texture()', () => {
  const data = new Uint8Array(256 * 256 * 4), i = 10, j = 20
  data[(j * 256 + i) * 4] = 255 // a.r at one texel
  const f = makeField(data), o = {}
  // a = texture(q/2304): texel (i, j) centre at q = (i+.5, j+.5)*9; t = 0.
  const at = (u, v) => (f.gust((u + .5) * 9, (v + .5) * 9, 0, o), o)
  const e = u => smoothstep(.34, .78, .62 * u)
  assert.ok(Math.abs(at(i, j).zone - e(1)) < 1e-9, 'centre')
  assert.ok(Math.abs(at(i + .5, j).zone - e(.5)) < 1e-9, 'halfway')
  assert.ok(Math.abs(at(i + 256, j - 256).zone - e(1)) < 1e-9, 'repeat')
  assert.equal(at(i + 2, j).zone, 0)
})

test('wind: crests travel downwind at 3.4 m/s through the real noise', () => {
  const { gust } = windField(grainMap(511)), o = {}
  const corr = (dx, dz, dt) => {
    const a = [], b = []
    for (let k = 0; k < 4000; k++) {
      const x = (k % 80) * 1.3 - 50, z = Math.floor(k / 80) * 1.7 - 40, t = 100 + k * .37
      a.push(gust(x, z, t, o).s); b.push(gust(x + dx, z + dz, t + dt, o).s)
    }
    const m = v => v.reduce((p, q) => p + q, 0) / v.length, ma = m(a), mb = m(b)
    let num = 0, va = 0, vb = 0
    for (let k = 0; k < a.length; k++) { num += (a[k] - ma) * (b[k] - mb); va += (a[k] - ma) ** 2; vb += (b[k] - mb) ** 2 }
    return num / Math.sqrt(va * vb)
  }
  const d = 2 * 3.4
  assert.ok(corr(WIND.x * d, WIND.y * d, 2) > .93, 'downwind 2 s later: the same crest (the fine octave drifts a little)')
  assert.ok(corr(0, 0, 2) < .5, 'standing still, 2 s later: another place in the wave')
  assert.ok(corr(-WIND.x * d, -WIND.y * d, 2) < .3, 'not upwind')
  // Pure in (x, z, t): the bell, the sound and the strip agree, and shots repeat.
  assert.deepEqual({ ...gust(1.5, -3, 77.25, {}) }, { ...gust(1.5, -3, 77.25, {}) })
  const s = []
  for (let t = 0; t < 600; t += .5) s.push(gust(-10.28, -8.53, t, o).s)
  assert.ok(Math.min(...s) >= .1 - 1e-12 && Math.max(...s) <= 1 + 1e-12)
  assert.ok(s.filter(v => v < .15).length > s.length * .3, 'lulls between the groups')
  assert.ok(s.filter(v => v > .5).length > s.length * .05, 'and real gusts')
})

// --- the soundscape ----------------------------------------------------------

function fakeAudio() {
  const log = []
  class Param {
    constructor(owner, name, v = 0) { this.owner = owner; this.name = name; this.value = v }
    rec(kind, v, t) { log.push({ node: this.owner, name: this.name, kind, v, t }); this.value = v; return this }
    setTargetAtTime(v, t) { return this.rec('target', v, t) }
    setValueAtTime(v, t) { return this.rec('set', v, t) }
    linearRampToValueAtTime(v, t) { return this.rec('ramp', v, t) }
    setValueCurveAtTime() { return this }
  }
  let id = 0
  class Node {
    constructor(ac, o = {}) {
      this.id = id++
      for (const [k, v] of Object.entries(o)) this[k] = typeof v === 'number' && k !== 'type' ? new Param(this, k, v) : v
      for (const k of ['gain', 'frequency', 'Q', 'pan', 'playbackRate', 'positionX', 'positionY', 'positionZ'])
        this[k] ??= new Param(this, k, k === 'gain' ? 1 : 0)
      this.to = []
    }
    connect(n) { this.to.push(n); return n }
    disconnect() {}
  }
  class Source extends Node {
    constructor(ac, o) { super(ac, o); log.push({ kind: 'source', buffer: o.buffer }) }
    start(when) { log.push({ kind: 'start', node: this, t: when }) }
    stop() {}
  }
  const globals = { GainNode: Node, PannerNode: Node, BiquadFilterNode: Node, StereoPannerNode: Node, AudioBufferSourceNode: Source }
  const listener = {}
  for (const k of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']) listener[k] = new Param(null, k)
  return { log, globals, ac: { currentTime: 0, listener } }
}

async function scapeWith(field, layers) {
  const audio = fakeAudio()
  Object.assign(globalThis, audio.globals)
  const { createScape } = await import('../src/audio/scape.js')
  const b = name => ({ name, duration: 2 })
  const bank = { wind: [b('wind')], furin: [b('furin0'), b('furin1')], kite: [b('kite')], engine: [b('engine')], frogs: [b('frog')] }
  const scape = createScape(audio.ac, bank, { ground: () => 0 }, new audio.globals.GainNode(audio.ac), { layers, field })
  return { audio, scape }
}

// A single crest front moving downwind along +z at 3.4 m/s, at u = z - 3.4·τ.
function front(z0, clock) {
  const f = (x, z, ahead, out) => {
    const u = z - (z0 + 3.4 * (clock.now + ahead))
    out.s = .1 + .9 * Math.exp(-u * u / 4); out.zone = out.s > .2 ? 1 : 0; out.crest = 1; out.x = 0; out.z = out.s
    return out
  }
  f.dx = 0; f.dz = 1
  return f
}

test('wind sound: the rustle comes in from upwind with the crest, the body swells at the ear', async () => {
  const clock = { now: 0 }, calls = []
  const field = front(-30, clock)
  const spy = Object.assign((x, z, ahead, out) => { calls.push(ahead); return field(x, z, ahead, out) }, { dx: 0, dz: 1 })
  const { audio, scape } = await scapeWith(spy, ['wind'])
  const pose = { x: 0, y: 1.25, z: 0, fx: 0, fy: 0, fz: -1, ux: 0, uy: 1, uz: 0 }
  const track = []
  for (let now = 0; now < 14; now += 1 / 30) {
    clock.now = now; audio.ac.currentTime = now
    scape.update(now, pose, 1, .8)
    const ramps = audio.log.filter(e => e.kind === 'ramp' && e.name === 'positionZ')
    if (ramps.length) track.push({ now, z: ramps.at(-1).v, t: ramps.at(-1).t })
  }
  assert.ok(calls.every(a => a >= 0 && a <= 1.1), 'reads the field at most a second ahead, never behind')
  // The front reaches the listener (z = 0) at 30 / 3.4 ≈ 8.8 s; the rustle
  // stands upwind (−z) before that and closes in as the crest arrives.
  const at = t => track.reduce((best, e) => Math.abs(e.t - t) < Math.abs(best.t - t) ? e : best).z
  assert.ok(at(4.5) < -10, `still far upwind at 4.5 s (${at(4.5)})`)
  assert.ok(at(8) > at(6) && at(6) > at(5), 'closes in')
  assert.ok(at(8.6) > -3, `at the ear as the crest arrives (${at(8.6)})`)
  // Body gain at the ear peaks around the arrival, not before.
  const gain = audio.log.filter(e => e.kind === 'target' && e.name === 'gain' && e.node.id === bodyGainId(audio.log))
  const peak = gain.reduce((a, b) => b.v > a.v ? b : a)
  assert.ok(Math.abs(peak.t - 30 / 3.4) < .8, `body peaks at ${peak.t}`)
})

// The ear's body gain is the first gain node automated with τ = .7.
function bodyGainId(log) {
  return log.find(e => e.kind === 'target' && e.name === 'gain').node.id
}

test('風鈴: rings with the wind at the eaves, keeps quiet in a lull', async () => {
  const count = async s => {
    const clock = { now: 0 }
    const field = Object.assign((x, z, ahead, out) => {
      const v = s(clock.now + ahead); out.s = v; out.zone = v > .3 ? 1 : 0; out.crest = 1; out.x = 0; out.z = v; return out
    }, { dx: 0, dz: 1 })
    const { audio, scape } = await scapeWith(field, ['life'])
    for (let now = 0; now < 600; now += .1) { clock.now = now; audio.ac.currentTime = now; scape.update(now, null, 1, .8) }
    return audio.log.filter(e => e.kind === 'source' && e.buffer.name.startsWith('furin')).length
  }
  const calm = await count(() => .1)
  const gusty = await count(t => .1 + .9 * Math.max(0, Math.sin(t * 2.6)) ** 2)
  assert.ok(calm < 40, `a lull: a stray strike now and then (${calm} in 10 min)`)
  assert.ok(gusty > 3 * Math.max(calm, 5), `crests passing: ${gusty} vs calm ${calm}`)
})
