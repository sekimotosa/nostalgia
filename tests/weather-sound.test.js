// The soundscape and the weather (src/audio/scape.js update(..., weather)).
// A fake Web Audio records every node, connection and automation, so the
// checks run without a browser: fair weather replays the soundscape exactly,
// rain and a strong wind change the voices and the layers they should, and
// everything comes back when the sky clears.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { weatherMix, LAYERS } from '../src/audio/scape.js'

function fakeAudio() {
  const log = []
  let id = 0
  class Param {
    constructor(owner, name, v = 0) { this.owner = owner; this.name = name; this.value = v }
    rec(kind, v, t) { log.push({ kind, node: this.owner.id, name: this.name, v, t }); this.value = v; return this }
    setTargetAtTime(v, t) { return this.rec('target', v, t) }
    setValueAtTime(v, t) { return this.rec('set', v, t) }
    linearRampToValueAtTime(v, t) { return this.rec('ramp', v, t) }
    setValueCurveAtTime(curve, t, d) { return this.rec('curve', curve.length + ':' + d, t) }
    cancelScheduledValues() { return this }
  }
  class Node {
    constructor(ac, o = {}) {
      this.id = id++
      this.kind = new.target.name
      for (const [k, v] of Object.entries(o)) this[k] = typeof v === 'number' && k !== 'type' ? new Param(this, k, v) : v
      for (const k of ['gain', 'frequency', 'Q', 'pan', 'playbackRate', 'positionX', 'positionY', 'positionZ'])
        this[k] ??= new Param(this, k, k === 'gain' ? 1 : 0)
      this.to = new Set()
      log.push({ kind: 'node', node: this.id, type: this.kind + (o.type ? ':' + o.type : '') })
    }
    connect(n) { this.to.add(n); log.push({ kind: 'connect', node: this.id, to: n.id }); return n }
    disconnect(n) { if (n) this.to.delete(n); else this.to.clear(); log.push({ kind: 'disconnect', node: this.id, to: n?.id }) }
  }
  class AudioBufferSourceNode extends Node {
    start(when, offset) { log.push({ kind: 'start', node: this.id, buffer: this.buffer.name, t: when, offset }) }
    stop(when) { log.push({ kind: 'stop', node: this.id, buffer: this.buffer.name, t: when }) }
    addEventListener() {}
  }
  class GainNode extends Node {}
  class PannerNode extends Node {}
  class BiquadFilterNode extends Node {}
  class StereoPannerNode extends Node {}
  const listener = {}
  for (const k of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']) listener[k] = new Param({ id: -1 }, k)
  return { log, globals: { GainNode, PannerNode, BiquadFilterNode, StereoPannerNode, AudioBufferSourceNode }, ac: { currentTime: 0, listener } }
}

const NAMES = ['abura', 'minmin', 'tsuku', 'higurashi', 'frogs', 'wind', 'gravel', 'concrete', 'asphalt', 'grass', 'splash', 'furin', 'engine', 'kite', 'rain', 'patter']
const fakeBank = () => Object.fromEntries(NAMES.map(n => [n, [0, 1].map(i => ({ name: n + i, duration: n === 'rain' ? 6 : 3 }))]))

// A travelling, gusty paddy wind (the shape of wind.js gust()).
function gusty(clock) {
  return Object.assign((x, z, ahead, out) => {
    const t = clock.now + ahead - z / 3.4, v = .1 + .9 * Math.max(0, Math.sin(t * .9) * Math.sin(t * .23)) ** 2
    out.s = v; out.zone = v > .25 ? 1 : .2; out.crest = 1; out.x = 0; out.z = v
    return out
  }, { dx: 0, dz: 1 })
}

// Runs a scape for `seconds` with weather(t) (null = no argument at all).
export async function run({ seconds = 240, weather = () => null, sunHeight = () => .8, field = true, layers = LAYERS, dt = .1 } = {}) {
  const audio = fakeAudio()
  Object.assign(globalThis, audio.globals)
  const { createScape } = await import('../src/audio/scape.js')
  const clock = { now: 0 }
  const out = new audio.globals.GainNode(audio.ac)
  const scape = createScape(audio.ac, fakeBank(), { ground: () => 0, trunks: [] }, out, { layers, field: field ? gusty(clock) : null })
  const pose = { x: 0, y: 1.25, z: 22, fx: 0, fy: 0, fz: -1, ux: 0, uy: 1, uz: 0 }
  for (let now = 0; now < seconds; now += dt) {
    clock.now = now; audio.ac.currentTime = now
    const w = weather(now)
    if (w === null) scape.update(now, pose, 1, sunHeight(now))
    else scape.update(now, pose, 1, sunHeight(now), w)
    if (Math.round(now * 10) % 7 === 0) scape.footstep('gravel', now)
  }
  return audio.log
}
export const starts = (log, name, a = 0, b = Infinity) => log.filter(e => e.kind === 'start' && e.buffer.startsWith(name) && e.t >= a && e.t < b).length
const FAIR = { rain: 0, overcast: 0, wind: 0 }
const RAINY = { rain: 1, overcast: 1, wind: 0 }

test('weather mix: fair weather leaves every voice as it was', () => {
  const m = weatherMix(FAIR)
  assert.deepEqual(m, { cicadas: 1, kana: 0, kanaHush: 1, frogs: 0, kite: true })
  assert.deepEqual(weatherMix(), m)
  const rain = weatherMix(RAINY), cloudy = weatherMix({ overcast: .72 })
  assert.ok(rain.cicadas < .03 && rain.frogs > .4 && !rain.kite && rain.kana === 0)
  assert.ok(cloudy.cicadas > .6 && cloudy.cicadas < .7 && cloudy.kana > .15 && cloudy.kite)
  assert.ok(weatherMix({ wind: 1 }).cicadas === .7)
})

test('fair weather replays the soundscape exactly (with and without the paddy wind)', async () => {
  for (const field of [true, false]) {
    // Day into dusk and night, so the ヒグラシ and the frogs take part too.
    const sunHeight = t => .5 - t / 300
    const none = await run({ field, sunHeight, seconds: 300 })
    const fair = await run({ field, sunHeight, seconds: 300, weather: () => FAIR })
    assert.ok(none.length > 3000, `${none.length} events`)
    assert.deepEqual(fair, none)
    // Nothing of the weather is built or played: no rain loops, no moan.
    assert.equal(starts(none, 'rain') + starts(none, 'patter'), 0)
    assert.equal(none.filter(e => e.kind === 'node' && e.type === 'BiquadFilterNode:bandpass').length, 2, 'only the body and the rustle')
  }
})

test('rain: the loops play only while it rains, and the day voices hush, then return', async () => {
  // Sunny for 2 min, rain from 120 s to 300 s, sunny again until 480 s.
  const weather = t => t >= 120 && t < 300 ? RAINY : FAIR
  const log = await run({ seconds: 480, weather })
  const rainStarts = log.filter(e => e.kind === 'start' && /^(rain|patter)/.test(e.buffer))
  assert.equal(rainStarts.length, 2, 'one hiss and one patter loop')
  assert.ok(rainStarts.every(e => e.t >= 120 && e.t < 121.5), 'start as the rain begins')
  const stops = log.filter(e => e.kind === 'stop' && /^(rain|patter)/.test(e.buffer))
  assert.equal(stops.length, 2)
  assert.ok(stops.every(e => e.t > 309 && e.t < 312), `stop ~10 s after the rain (${stops.map(e => e.t.toFixed(1))})`)
  // New cicada bouts: plenty before, (almost) none in the downpour, back after.
  const bouts = (a, b) => starts(log, 'abura', a, b) + starts(log, 'minmin', a, b)
  const before = bouts(20, 120), during = bouts(140, 300), after = bouts(320, 480)
  assert.ok(before > 10, `before ${before}`)
  assert.ok(during <= 2, `in the rain ${during}`)
  assert.ok(after > before * .6, `after ${after} vs before ${before}`)
})

test('rain by day: the アマガエル call; fair day: they do not', async () => {
  const fair = await run({ seconds: 60, weather: () => FAIR })
  assert.equal(starts(fair, 'frogs'), 0)
  const wet = await run({ seconds: 60, weather: () => RAINY })
  assert.ok(starts(wet, 'frogs') >= 6, 'the paddy frogs start')
  assert.equal(starts(wet, 'kite'), 0, 'no トンビ in the rain')
})

test('strong wind: the moan is built only in the wind and let go after; the 風鈴 rings more', async () => {
  const strong = { rain: 0, overcast: 0, wind: 1 }
  const weather = t => t < 300 ? strong : FAIR
  const log = await run({ seconds: 330, weather, layers: ['wind', 'life'] })
  const moan = log.filter(e => e.kind === 'node' && e.type === 'BiquadFilterNode:bandpass').slice(2)
  assert.equal(moan.length, 2, 'two narrow band-passes')
  const ids = new Set(moan.map(e => e.node))
  assert.ok(log.some(e => e.kind === 'disconnect' && ids.has(e.to) && e.t === undefined), 'disconnected once calm')
  const calmLog = await run({ seconds: 300, weather: () => FAIR, layers: ['wind', 'life'] })
  const windy = starts(log, 'furin', 0, 300), calm = starts(calmLog, 'furin')
  assert.ok(windy > 1.5 * calm && windy < 6 * Math.max(calm, 10), `風鈴 ${windy} in a strong wind vs ${calm} (5 min)`)
  // The roar at the ear is louder in the strong wind.
  const body = id => log.filter(e => e.kind === 'target' && e.name === 'gain' && e.node === id)
  const bodyId = log.find(e => e.kind === 'target' && e.name === 'gain').node
  const mean = (a, b) => { const v = body(bodyId).filter(e => e.t >= a && e.t < b); return v.reduce((s, e) => s + e.v, 0) / v.length }
  assert.ok(mean(60, 290) > 2 * mean(305, 330), `roar ${mean(60, 290).toFixed(3)} vs calm ${mean(305, 330).toFixed(3)}`)
})

test('weather values are clamped and NaN-safe', async () => {
  const log = await run({ seconds: 20, weather: () => ({ rain: NaN, overcast: 7, wind: -2 }) })
  assert.ok(log.every(e => !('v' in e) || typeof e.v !== 'number' || Number.isFinite(e.v)))
  assert.equal(starts(log, 'rain'), 0, 'NaN rain is no rain')
})
