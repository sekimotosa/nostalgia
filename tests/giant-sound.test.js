import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { bakeGiant, createGiantSound, delays, rumbleLevel, LEVEL, SOUND_SPEED, GROUND_SPEED } from '../src/audio/giant.js'
import { walkAt, placeAt, PATH } from '../src/daidara.js'
import { rms, peak, RATE } from '../src/audio/dsp.js'

const baked = bakeGiant()

test('the giant has no voice: footfalls, groan, slides and rattles only', () => {
  assert.deepEqual(Object.keys(baked).sort(), ['cascade', 'rattle', 'rumble', 'thud'])
})

test('baked sounds are finite, under the ceiling and long enough', () => {
  for (const [name, list] of Object.entries(baked)) {
    for (const x of list) {
      assert.ok(x.every(Number.isFinite), name)
      assert.ok(peak(x) <= .95 && peak(x) > .3, `${name} peak ${peak(x)}`)
      assert.ok(rms(x) > .005, `${name} rms`)
    }
  }
  assert.ok(baked.thud[0].length > 5 * RATE)
  // The rumble loops without a click: its ends meet.
  const loop = baked.rumble[0], n = loop.length
  assert.ok(Math.abs(loop[0] - loop[n - 1]) < .05, 'seamless loop')
})

// Low: most of a footfall's energy is under 120 Hz (a kilometre of air).
test('a footfall is low and dull', () => {
  const x = baked.thud[0]
  let lowE = 0, allE = 0, y = 0
  const a = Math.exp(-2 * Math.PI * 120 / RATE)
  for (let i = 0; i < x.length; i++) {
    y = a * y + (1 - a) * x[i]
    lowE += y * y; allE += x[i] * x[i]
  }
  assert.ok(lowE / allE > .5, `low share ${(lowE / allE).toFixed(2)}`)
})

test('delays and the groan', () => {
  const d = delays(1300)
  assert.ok(Math.abs(d.air - 1300 / SOUND_SPEED) < 1e-9 && d.ground < d.air && Math.abs(d.ground - 1300 / GROUND_SPEED) < 1e-9)
  assert.equal(rumbleLevel({ lift: 0, walking: 0, rise: 1 }), 0, 'silent at rest')
  assert.equal(rumbleLevel({ lift: 0, walking: 0, rise: 0 }), 0, 'silent hidden')
  assert.ok(rumbleLevel({ lift: 1.5 / PATH.rise, walking: 0, rise: .5 }) > .9, 'loud while heaving')
  const walking = rumbleLevel({ lift: 0, walking: 1, rise: 1 })
  assert.ok(walking > 0 && walking < .2, 'faint while walking')
})

// --- the player, on a stub AudioContext ----------------------------------------
function stubAudio() {
  const started = []
  class Node {
    constructor(ac, o = {}) { Object.assign(this, o); this.outs = [] }
    connect(n) { this.outs.push(n); return n }
    disconnect() {}
  }
  const param = v => ({ value: v, events: [], setTargetAtTime(x, t, k) { this.events.push([x, t, k]) } })
  globalThis.GainNode = class extends Node { constructor(ac, o = {}) { super(ac); this.gain = param(o.gain ?? 1) } }
  globalThis.BiquadFilterNode = class extends Node {}
  globalThis.PannerNode = class extends Node { constructor(ac, o) { super(ac, o); this.positionX = param(0); this.positionY = param(0); this.positionZ = param(0) } }
  globalThis.AudioBuffer = class { constructor({ length }) { this.length = length; this.duration = length / RATE } copyToChannel() {} }
  globalThis.AudioBufferSourceNode = class extends Node {
    constructor(ac, o) { super(ac, o); this.playbackRate = o.playbackRate ?? 1 }
    start(when) { started.push({ buffer: this.buffer, when, dest: this.outs[0], node: this }) }
    stop() {}
  }
  return { started, ac: { currentTime: 0 } }
}

test('footfalls arrive by ground first, then by air, late by the distance', () => {
  const { started, ac } = stubAudio()
  const out = new GainNode(ac)
  const s = createGiantSound(ac, out, baked)
  const pose = { x: 0, y: 1.5, z: 22 }
  // Walk the scene clock through a crossing at 30 frames per second.
  const thuds = []
  for (let t = 300; t < 360; t += 1 / 30) {
    ac.currentTime = t - 300
    const before = started.length
    s.update(ac.currentTime, t, pose)
    for (const e of started.slice(before)) if (baked.thud.some(() => true) && e.buffer.length === Math.round(6.5 * RATE)) thuds.push({ ...e, now: ac.currentTime, t })
  }
  assert.ok(s.heard.falls >= 3, `${s.heard.falls} falls`)
  assert.equal(thuds.length, s.heard.falls * 2, 'each fall: ground and air')
  for (let i = 0; i < thuds.length; i += 2) {
    const [g, a] = thuds.slice(i, i + 2).sort((p, q) => p.when - q.when)
    const at = placeAt(g.t), d = Math.hypot(at.x - pose.x, at.z - pose.z)
    assert.ok(Math.abs(a.when - a.now - d / SOUND_SPEED) < .15, `air ${a.when - a.now} vs ${d / SOUND_SPEED}`)
    assert.ok(g.when - g.now < 1.2 && g.when - g.now > .5, 'ground first, ~1 s')
  }
  assert.ok(s.heard.rattles > 0, 'the panes rattle')
})

test('a jump of the clock plays nothing for the steps in between', () => {
  const { started, ac } = stubAudio()
  const s = createGiantSound(ac, new GainNode(ac), baked)
  const pose = { x: 0, y: 1.5, z: 22 }
  s.update(0, 300, pose)
  ac.currentTime = .05
  s.update(.05, 700, pose)
  ac.currentTime = .1
  s.update(.1, 650, pose)
  assert.equal(s.heard.falls, 0)
  assert.equal(s.heard.jumps, 2)
  assert.equal(started.filter(e => e.buffer.length === Math.round(6.5 * RATE)).length, 0)
})

test('the earth groans while it rises, late by the air, and falls silent at rest', () => {
  const { started, ac } = stubAudio()
  const s = createGiantSound(ac, new GainNode(ac), baked)
  const pose = { x: 0, y: 1.5, z: 22 }
  let t0 = 0
  for (let t = 0; t < 200; t += .1) {
    ac.currentTime = t
    s.update(t, t, pose)
    if (!t0 && walkAt(t).lift > 0) t0 = t
  }
  const loop = started.find(e => e.buffer.length === baked.rumble[0].length)
  assert.ok(loop, 'the rumble loop started')
  assert.ok(Math.abs(loop.when - t0) < .5, 'started with the heave')
  assert.ok(s.heard.slides >= 3, `${s.heard.slides} slides while rising`)
  // Its gain targets: up during the rise (delayed by the air), down at rest.
  const gainNode = loop.dest, events = gainNode.gain.events
  const peakTarget = Math.max(...events.map(e => e[0]))
  assert.ok(peakTarget > LEVEL.rumble * .8, 'loud while heaving')
  const first = events.find(e => e[0] > .01)
  const lag = placeAt(t0).distance / SOUND_SPEED
  assert.ok(first[1] - t0 > lag - .5, 'heard late by the distance')
})

// A groan that ends must not take the next one with it: after the rest the
// walk back starts a new loop while the old one is still winding down.
test('a stopped groan disconnects only itself', () => {
  const { started, ac } = stubAudio()
  const stopped = []
  const Source = globalThis.AudioBufferSourceNode
  globalThis.AudioBufferSourceNode = class extends Source {
    stop() { stopped.push(this) }
    disconnect() { this.disconnected = true }
  }
  const s = createGiantSound(ac, new GainNode(ac), baked)
  const pose = { x: 0, y: 1.5, z: 22 }
  const isLoop = e => e.buffer.length === baked.rumble[0].length
  let loops = 0
  for (let t = 0; t < 1400; t += .25) {
    ac.currentTime = t
    s.update(t, t, pose)
    const n = started.filter(isLoop).length
    if (n > loops) {
      loops = n
      // The old loops end only now, after the new one has started.
      for (const o of stopped.splice(0)) o.onended?.()
    }
  }
  assert.ok(loops >= 2, `${loops} groans`)
  const current = started.filter(isLoop).at(-1)
  assert.ok(!current.node?.disconnected, 'the new groan keeps playing')
})
