import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import * as T from 'three'
import { setHours, START_HOURS } from '../src/render/time-of-day.js'
import { addLamps, lampUniforms } from '../src/render/lamps.js'
import { buildFireflies } from '../src/fauna/fireflies.js'
import { random, riverX, riverRadius, ground, waterLine } from '../src/land.js'

// A renderer that records compileAsync and lets the test decide when the
// programs are ready.
function fakeRenderer() {
  const calls = []
  let target = null
  return {
    calls,
    getRenderTarget: () => target,
    setRenderTarget: t => { target = t },
    compileAsync(scene, camera, targetScene) {
      let resolve
      const ready = new Promise(r => { resolve = r })
      calls.push({ scene, targetScene, environment: targetScene.environment, lights: targetScene.children.filter(o => o.isLight).length, target, resolve })
      return ready
    }
  }
}
const settle = () => new Promise(r => setTimeout(r, 0))

const scene = new T.Scene()
scene.environment = new T.Texture()
const renderer = fakeRenderer()
let refreshes = 0
const ctx = {
  refreshProbe: () => { refreshes++ },
  scene, renderer, camera: new T.PerspectiveCamera(60, 16 / 9, .1, 5000), hdrType: T.HalfFloatType,
  random, time: { value: 0 }, riverX, riverRadius, ground, waterLine, frozenClock: false,
  lampSpots: [
    { kind: 'street', position: [0, 5, -6] }, { kind: 'street', position: [0, 5, 35] },
    { kind: 'genkan', position: [3, 2.2, 10] }, { kind: 'porch', position: [9, 2.4, 20] },
    { kind: 'shop', position: [-6, 2.6, 30] }
  ]
}
const lamps = addLamps(ctx)
const fireflies = buildFireflies(ctx)
const lit = () => { let n = 0; scene.traverse(o => { if (o.isPointLight) n++ }); return n }

test('dusk lamps: lights only by dusk, compiled before they join', async () => {
  assert.equal(lamps.filter(l => l.light).length, 4, 'porches are bulbs only')
  // Before the first frame (the page opens at dusk) the lights join at once.
  setHours(19.3)
  assert.equal(lit(), 4)
  assert.equal(renderer.calls.length, 0)
  assert.equal(lampUniforms.lampsOn.value, 1)
  // By day they leave the scene: no fragment pays for them.
  setHours(START_HOURS)
  assert.equal(lit(), 0)
  assert.ok(lamps.every(l => !l.bulb.visible))
  assert.equal(lampUniforms.lampsOn.value, 0)
  // The watch back to dusk: compile first (into a linear HDR target, the
  // current target restored), join once ready.
  setHours(19.3)
  // Two variants (eye with the environment, probe without), one compile pass.
  assert.equal(renderer.calls.length, 2)
  for (const call of renderer.calls) {
    assert.equal(call.scene, scene)
    assert.equal(call.lights, 4)
    assert.equal(call.target.texture.type, T.HalfFloatType)
  }
  assert.equal(renderer.getRenderTarget(), null)
  assert.equal(lit(), 0, 'not before the programs are ready')
  assert.ok(lamps.some(l => l.bulb.visible), 'the bulbs glow meanwhile')
  const before = refreshes
  renderer.calls[0].resolve()
  await settle()
  assert.equal(lit(), 0, 'not before both variants are ready')
  renderer.calls[1].resolve()
  await settle()
  assert.equal(lit(), 4)
  // The probe is rebaked so the valley's ambient light takes the lamps in.
  assert.equal(refreshes, before + 1)
})

test('dusk lamps: back to day while compiling, the late result is dropped', async () => {
  setHours(START_HOURS)
  setHours(19.3)
  const calls = renderer.calls.slice(-2), refreshed = refreshes
  setHours(START_HOURS)
  for (const call of calls) call.resolve()
  await settle()
  assert.equal(lit(), 0)
  assert.equal(refreshes, refreshed, 'nothing joined, nothing to rebake')
  // Creeping through the threshold starts at most one compile pass.
  const before = renderer.calls.length
  for (const h of [18.9, 18.95, 19, 19.05, 19.1]) setHours(h)
  assert.equal(renderer.calls.length, before + 2)
  for (const call of renderer.calls.slice(before)) call.resolve()
  await settle()
  assert.equal(lit(), 4)
})

test('dusk lamps: captures (frozen clock) get the lights at once', () => {
  setHours(START_HOURS)
  ctx.frozenClock = true
  const before = renderer.calls.length
  setHours(19.3)
  assert.equal(lit(), 4)
  assert.equal(renderer.calls.length, before)
  ctx.frozenClock = false
})

// render/daylight.js draws the lighting probe with scene.environment = null,
// which is a different program for every MeshStandardMaterial. Compiling only
// the eye's variant leaves the probe to compile synchronously on its next
// refresh after the lights join (a hitch at dusk). Both variants are compiled.
test('dusk lamps: the probe variant (no environment) is compiled too', () => {
  setHours(START_HOURS)
  const before = renderer.calls.length
  setHours(19.3)
  const calls = renderer.calls.slice(before)
  for (const c of calls) c.resolve()
  assert.ok(calls.some(c => c.environment === null), 'probe variant')
  assert.ok(calls.some(c => c.environment === scene.environment), 'eye variant')
})

test('fireflies: out after the lamps, gone by day, never culled', () => {
  setHours(START_HOURS)
  assert.equal(fireflies.visible, false)
  setHours(18.9)
  const early = fireflies.material.uniforms.glow.value
  setHours(19.3)
  assert.equal(fireflies.visible, true)
  assert.ok(fireflies.material.uniforms.glow.value > early)
  setHours(START_HOURS)
  assert.equal(fireflies.visible, false)
  // The vertex shader moves each one up to 1.15 m across and .43 m up or
  // down from its seed position; the fixed bounding sphere must hold them all.
  const { position } = fireflies.geometry.attributes, sphere = fireflies.geometry.boundingSphere
  const p = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i)
    assert.ok(sphere.distanceToPoint(p) <= -Math.hypot(1.15, .43, 1.15), `firefly ${i} near the edge`)
  }
})

test('late at night: windows go to bed, street lamps burn on, fireflies thin out', async () => {
  const { awake } = await import('../src/render/lamps.js')
  const { fliers } = await import('../src/fauna/fireflies.js')
  setHours(START_HOURS)
  ctx.frozenClock = true
  setHours(20.5)
  assert.equal(lampUniforms.lampsOn.value, 1, 'evening: every window can light')
  const street = lamps.filter(l => l.kind.light)
  setHours(1)
  assert.ok(lampUniforms.lampsOn.value > .25 && lampUniforms.lampsOn.value < .35, 'a few windows stay lit')
  assert.equal(lit(), 4, 'street lamps all night')
  assert.ok(street.every(l => l.bulb.visible && l.light.intensity === l.kind.candela))
  assert.ok(fireflies.visible && fireflies.material.uniforms.flying.value < .25)
  setHours(3.5)
  assert.equal(fireflies.visible, false, 'none in the small hours')
  // Monotonic: no window flickers back on while the night deepens.
  let last = Infinity
  for (let h = 20; h <= 27.5; h += .05) { const a = awake(h); assert.ok(a <= last + 1e-12); last = a }
  assert.ok(awake(5.2) > awake(3), 'farmers up before sunrise')
  let f = Infinity
  for (let h = 19; h <= 28; h += .05) { const v = fliers(h); assert.ok(v <= f + 1e-12 && v >= 0); f = v }
  setHours(START_HOURS)
  assert.equal(lampUniforms.lampsOn.value, 0)
  ctx.frozenClock = false
})

test('fireflies: rain keeps most in the grass, they come back as it clears', () => {
  setHours(20.5)
  const clear = fireflies.material.uniforms.flying.value
  assert.equal(clear, 1)
  ctx.weather = { rain: { value: 1 } }
  setHours(20.5 + 1 / 3600)
  assert.ok(Math.abs(fireflies.material.uniforms.flying.value - .1) < 1e-6 && fireflies.visible, 'a few still blink in the rain')
  ctx.weather.rain.value = 0
  setHours(20.5)
  assert.equal(fireflies.material.uniforms.flying.value, clear)
  delete ctx.weather
})
