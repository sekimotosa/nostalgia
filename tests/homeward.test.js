import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { chimeClock, glassTrigger, bakeHomeward, bakeSlices, echoDelay, createHomeward, JUMP, CHIME_REST, VERANDA } from '../src/audio/homeward.js'
import { RATE } from '../src/audio/dsp.js'
import { CLOCK_RATE } from '../src/render/time-of-day.js'

// Natural passage per frame at 60 fps.
const FRAME = CLOCK_RATE / 3600 / 60

test('homeward: on by default, ?homeward=0 turns it off; loaded on demand', async () => {
  const src = readFileSync(new URL('../src/audio/index.js', import.meta.url), 'utf8')
  assert.ok(!/^import[^\n]*homeward/m.test(src), 'no static import (its own chunk, after the first gesture)')
  assert.match(src, /homewardOn\(location\.search\)\)[\s\S]*import\('\.\/homeward\.js'\)/)
  const { homewardOn } = await import('../src/audio/index.js')
  for (const q of ['', '?hour=16.98', '?homeward', '?homeward=1', '?weather=rainy&homeward=on'])
    assert.equal(homewardOn(q), true, q || '(none)')
  for (const q of ['?homeward=0', '?homeward=false', '?quality=low&homeward=OFF'])
    assert.equal(homewardOn(q), false, q)
})

test('homeward: a creeping frame is far below the jump threshold', () => {
  // Even a 10 fps hitch (6 frames) stays "creeping".
  assert.ok(FRAME * 6 < JUMP / 10)
})

test('chime: the creeping clock across 17:00 plays once', () => {
  const fire = chimeClock()
  let h = 16.99, now = 0, count = 0
  for (; h < 17.02; h += FRAME, now += 1 / 60) if (fire(h, now)) count++
  assert.equal(count, 1)
})

test('chime: setting the watch to exactly 17:00 plays; skipping past it does not', () => {
  let fire = chimeClock()
  fire(13, 0)
  assert.equal(fire(17, 1), true, 'set to 17:00')
  fire = chimeClock()
  fire(13, 0)
  assert.equal(fire(17.5, 1), false, 'set to 17:30')
  // …and the skipped 17:00 is not played later on.
  let h = 17.5, now = 1, count = 0
  for (let k = 0; k < 600; k++) if (fire(h += FRAME, now += 1 / 60)) count++
  assert.equal(count, 0)
  fire = chimeClock()
  fire(16.5, 0)
  assert.equal(fire(17 + 1 / 60, 1), false, 'set to 17:01')
  // Set back from evening to 17:00 also counts as setting it.
  fire = chimeClock()
  fire(18.25, 0)
  assert.equal(fire(17, 1), true)
})

test('chime: a stalled frame that jumps across 17:00 plays nothing', () => {
  const fire = chimeClock()
  fire(16.995, 0)
  assert.equal(fire(16.995 + JUMP * 2, 5), false)
})

test('chime: starting at or after 17:00 is silent; repeats are held back', () => {
  let fire = chimeClock()
  assert.equal(fire(17, 0), false, 'first sample only initialises')
  assert.equal(fire(17 + FRAME, .02), false)
  fire = chimeClock()
  fire(16.9, 0)
  assert.equal(fire(17, 1), true)
  fire(16.9, 2)
  assert.equal(fire(17, 3), false, 'set again within the rest')
  fire(16.9, 4 + CHIME_REST)
  assert.equal(fire(17, 5 + CHIME_REST), true, 'after the rest')
  assert.equal(fire(NaN, 6 + CHIME_REST), false)
  assert.equal(fire(undefined, 7 + CHIME_REST), false)
})

// Walk path: from the lane into the yard, toward the veranda.
function walkTo(fire, from, to, speed, now, dt = 1 / 60) {
  const d = Math.hypot(to.x - from.x, to.z - from.z), n = Math.max(1, Math.round(d / speed / dt))
  let fired = 0
  for (let k = 1; k <= n; k++) if (fire(now += dt, from.x + (to.x - from.x) * k / n, from.z + (to.z - from.z) * k / n)) fired++
  return { now, fired }
}
function stand(fire, at, seconds, now, dt = 1 / 60) {
  let fired = 0, first = null
  for (let k = 0; k < seconds / dt; k++) if (fire(now += dt, at.x, at.z)) { fired++; first ??= now }
  return { now, fired, first }
}

test('glass: stopping near the open bay after walking plays once, a moment later', () => {
  const fire = glassTrigger()
  const lane = { x: -1.5, z: -6 }, yard = { x: -9, z: -6.5 }
  let s = walkTo(fire, { x: -1.5, z: 10 }, lane, 1.4, 0)
  s = walkTo(fire, lane, yard, 1.4, s.now)
  assert.equal(s.fired, 0, 'not while walking')
  const stop = s.now
  const w = stand(fire, yard, 4, stop)
  assert.equal(w.fired, 1)
  const after = w.first - stop
  assert.ok(after > 1.2 && after < 3, `plays ${after.toFixed(2)} s after stopping`)
  // Never again in this visit, even after walking away and back.
  s = walkTo(fire, yard, lane, 1.4, w.now)
  s = walkTo(fire, lane, yard, 1.4, s.now)
  assert.equal(stand(fire, yard, 30, s.now).fired, 0)
})

test('glass: standing still elsewhere, or passing by on the lane, is silent', () => {
  let fire = glassTrigger()
  assert.equal(stand(fire, { x: 0, z: 22 }, 60, 0).fired, 0, 'at the start point')
  fire = glassTrigger()
  assert.equal(stand(fire, { x: -1.5, z: -6 }, 60, 0).fired, 0, 'on the lane by the wall')
  fire = glassTrigger()
  let s = walkTo(fire, { x: -1.5, z: 10 }, { x: -1.5, z: -30 }, 1.4, 0)
  assert.equal(s.fired, 0)
  fire = glassTrigger()
  assert.equal(stand(fire, { x: VERANDA.x, z: VERANDA.z - 3 }, 30, 0).fired, 0, 'behind the front face (inside the house)')
})

test('glass: lingering near the veranda without a clear stop also plays once', () => {
  const fire = glassTrigger()
  // Shuffling slowly around (never quite still, never walking).
  let now = 0, fired = 0
  for (let k = 0; k < 60 * 25; k++) {
    now += 1 / 60
    if (fire(now, -10 + .3 * Math.sin(now * 1.3), -6 + .3 * Math.cos(now * 1.1))) fired++
  }
  assert.equal(fired, 1)
})

test('bake: short, finite, deterministic, peaks below the ceiling', () => {
  const a = bakeHomeward(), b = bakeHomeward()
  for (const [name, x] of Object.entries(a)) {
    let peak = 0
    for (const v of x) { assert.ok(Number.isFinite(v), name); peak = Math.max(peak, Math.abs(v)) }
    assert.ok(peak > .5 && peak <= .76, `${name} peak ${peak}`)
    assert.deepEqual(x.slice(0, 2000), b[name].slice(0, 2000))
    assert.ok(Math.abs(x[x.length - 1]) < 1e-3, `${name} ends at silence`)
  }
  assert.ok(a.glass.length / RATE < 1.2, 'glass is short')
  assert.ok(a.chime.length / RATE < 9, 'chime is short')
})

// The page bakes one slice per task (bakeHomewardSlowly). Timing is left to
// the notes: this machine is shared and wall-clock limits would be flaky.
test('bake: comes in many small slices with the same result', () => {
  const job = bakeSlices()
  let slices = 0, s
  while (!(s = job.next()).done) slices++
  assert.ok(slices >= 15, `${slices} slices`)
  assert.deepEqual(s.value.chime.slice(100000, 101000), bakeHomeward().chime.slice(100000, 101000))
})

test('echo: the mountain answers late, by the path difference', () => {
  const d = echoDelay({ x: 0, y: 1.25, z: 0 })
  assert.ok(d > .8 && d < 3, `${d.toFixed(2)} s`)
})

// Minimal Web Audio: records sources, their buffers and positions.
function fakeAudio() {
  const sources = []
  class Param { constructor(v = 0) { this.value = v } }
  class Node {
    constructor(ac, o = {}) {
      Object.assign(this, o)
      for (const k of ['positionX', 'positionY', 'positionZ']) this[k] = new Param()
      this.gain = new Param(o.gain ?? 1)
      this.to = null
    }
    connect(n) { this.to = n; return n }
    disconnect() {}
  }
  class Source extends Node {
    constructor(ac, o) { super(ac, o); this.started = null; sources.push(this) }
    start(when) { this.started = when }
  }
  class Buffer {
    constructor({ length, sampleRate }) { this.length = length; this.duration = length / sampleRate }
    copyToChannel(data) { this.data = data }
  }
  return { sources, globals: { GainNode: Node, PannerNode: Node, AudioBufferSourceNode: Source, AudioBuffer: Buffer }, ac: { currentTime: 0 } }
}

test('live: nothing is created between events; chime and echo, then the glass', () => {
  const audio = fakeAudio()
  Object.assign(globalThis, audio.globals)
  const out = new audio.globals.GainNode(audio.ac)
  const h = createHomeward(audio.ac, out, { ground: () => 0 })
  const pose = { x: 0, y: 1.25, z: 22 }
  let now = 0, hours = 16.99
  for (; hours < 16.9999; hours += FRAME * 20) h.update(now += 1 / 3, pose, hours)
  assert.equal(audio.sources.length, 0, 'idle frames build no nodes')
  for (let k = 0; k < 10; k++) h.update(now += 1 / 3, pose, hours += FRAME * 20)
  assert.deepEqual(h.log.map(e => e.name), ['chime', 'echo'])
  const [chime, echo] = audio.sources
  const gap = echo.started - chime.started
  assert.ok(gap > .8 && gap < 3)
  const where = s => { const p = s.to.to; return [p.positionX.value, p.positionZ.value] }
  assert.ok(where(chime)[1] < -200 && where(echo)[0] > 100, 'speaker down the valley, the echo from the slope')
  // Walk into the yard and stop.
  for (let k = 0; k < 120; k++) { pose.x = -1.5 - 7.5 * k / 120; pose.z = -6; h.update(now += 1 / 60, pose, hours) }
  for (let k = 0; k < 240; k++) h.update(now += 1 / 60, pose, hours)
  assert.deepEqual(h.log.map(e => e.name), ['chime', 'echo', 'glass'])
  const glass = audio.sources[2]
  assert.deepEqual(where(glass).map(v => Math.round(v * 10) / 10), [-12.5, -11.9])
})
