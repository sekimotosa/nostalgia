import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { changed } from '../src/ui/watch.js'

// Confirming the watch at the minute it opened at must not reset the clock:
// that redraws every sun-dependent cache in one frame (render/daylight.js).
test('watch: confirming the time already shown changes nothing', () => {
  const opened = Math.round(17.4321 * 60) / 60
  assert.equal(changed(opened, opened), false)
  // Rounding noise from a drag that came back to the same minute.
  assert.equal(changed(opened, opened + 1e-9), false)
  assert.equal(changed(opened, opened + 1 / 60), true, 'one minute on')
  assert.equal(changed(opened, opened - 5 / 60), true, 'arrow key back')
  assert.equal(changed(opened, opened + 12), true, 'same face, other half of the day')
})

// A minimal Web Audio graph: enough for createScape, recording the sources.
function fakeAudio() {
  const sources = []
  class Param {
    constructor(v = 0) { this.value = v }
    // Jumps straight to the target: the test only needs where it heads.
    setTargetAtTime(v) { this.value = v; return this }
    setValueAtTime(v) { this.value = v; return this }
    linearRampToValueAtTime(v) { this.value = v; return this }
  }
  class Node {
    constructor(ac, o = {}) {
      for (const [k, v] of Object.entries(o)) this[k] = typeof v === 'number' && k !== 'type' ? new Param(v) : v
      for (const k of ['gain', 'frequency', 'Q', 'pan', 'playbackRate', 'positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ'])
        this[k] ??= new Param(k === 'gain' ? 1 : 0)
    }
    connect(n) { return n }
    disconnect() {}
  }
  class Source extends Node {
    constructor(ac, o) { super(ac, o); this.started = null; this.stopped = null; sources.push(this) }
    start(when) { this.started = when }
    stop(when) { this.stopped = when }
  }
  const globals = { GainNode: Node, PannerNode: Node, BiquadFilterNode: Node, StereoPannerNode: Node, AudioBufferSourceNode: Source }
  const listener = {}
  for (const k of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']) listener[k] = new Param()
  return { sources, globals, ac: { currentTime: 0, listener } }
}

test('frogs: the loops play only from dusk on', async () => {
  const audio = fakeAudio()
  Object.assign(globalThis, audio.globals)
  const { createScape } = await import('../src/audio/scape.js')
  const buffer = name => ({ name, duration: 2 })
  const frog = buffer('frog')
  const bank = { frogs: [frog], furin: [buffer('furin')], kite: [buffer('kite')], engine: [buffer('engine')] }
  const scape = createScape(audio.ac, bank, { ground: () => 0 }, new audio.globals.GainNode(audio.ac), { layers: ['life'] })
  const frogs = () => audio.sources.filter(s => s.buffer === frog)
  const singing = () => frogs().filter(s => s.started !== null && s.stopped === null).length
  let now = 0
  const run = (sunHeight, seconds = 3) => { for (const end = now + seconds; now < end; now += .5) scape.update(now, null, 1, sunHeight) }

  run(.8)
  assert.equal(frogs().length, 0, 'nothing decoded by day')
  run(-.1)
  assert.equal(singing(), 6, 'six paddies at night')
  for (const s of frogs()) assert.equal(s.loop, true)
  run(-.12, 10)
  assert.equal(frogs().length, 6, 'started once, not every tick')
  // Back to day (the watch): stopped once the night bus has faded.
  run(.8)
  assert.equal(singing(), 0)
  assert.ok(frogs().every(s => s.stopped !== null))
  run(-.1)
  assert.equal(singing(), 6, 'and again the next night')
  assert.equal(frogs().length, 12)
})
