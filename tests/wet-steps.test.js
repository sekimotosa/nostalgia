import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { ground, waterLine, riverX, puddles, puddleDistance } from '../src/land.js'
import { terrainSampler, createTrail, solePoint, wetSteps, MAX_PRINTS, KEEP, GRASS_KEEP, LEAST, SHADE_RATE, PUDDLE } from '../src/wet-steps.js'

// A grid laid out and split as terrain.js does it: uneven spacing, rows of
// increasing z, triangles (a, a+cols, a+1) and (a+1, a+cols, a+cols+1).
function grid(xs, zs, height) {
  const cols = xs.length, rows = zs.length, n = cols * rows
  const pos = new Float32Array(n * 3), road = new Float32Array(n * 4), soil = new Float32Array(n * 4)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = i + j * cols
    pos.set([xs[i], height(xs[i], zs[j]), zs[j]], k * 3)
    road.set([xs[i], zs[j], 1, 0], k * 4)
    soil.set([0, 0, 0, 0], k * 4)
  }
  const index = []
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = i + j * cols
    index.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1)
  }
  const g = new T.BufferGeometry()
  g.setIndex(index)
  g.setAttribute('position', new T.BufferAttribute(pos, 3))
  g.setAttribute('roadData', new T.BufferAttribute(road, 4))
  g.setAttribute('soilData', new T.BufferAttribute(soil, 4))
  return g
}
const range = (a, b, step) => { const v = []; for (let x = a; x <= b + 1e-9; x += step) v.push(+x.toFixed(4)); return v }

test('the sampler lies on the drawn triangles, not on ground()', () => {
  const xs = [...range(-1, 1, .137), 1.2, 1.5], zs = [...range(-1, 1, .091), 1.3]
  const g = grid(xs, zs, (x, z) => .3 * Math.sin(7 * x + 3 * z) + .1 * Math.cos(11 * z))
  const sample = terrainSampler(g)
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide }))
  const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0)
  let worst = 0, n = 0
  for (let k = 0; k < 400; k++) {
    const x = -.95 + 2.3 * ((k * .618) % 1), z = -.95 + 2.1 * ((k * .377) % 1)
    const s = sample(x, z)
    ray.set(new T.Vector3(x, 5, z), down)
    const hit = ray.intersectObject(mesh)[0]
    if (!hit) continue
    n++
    worst = Math.max(worst, Math.abs(hit.point.y - s.y))
    const face = hit.face.normal.clone()
    if (face.y < 0) face.negate()
    assert.ok(face.dot(s.normal) > .9999, 'normal of the containing triangle')
    // Interpolated attributes follow the same weights as the position.
    assert.ok(Math.abs(s.road[0] - x) < 1e-5 && Math.abs(s.road[1] - z) < 1e-5)
  }
  assert.ok(n > 350)
  assert.ok(worst < 1e-5, `height error ${worst}`)
  assert.equal(sample(-3, 0), null, 'outside the grid')
})

const dry = [{ depth: -.2 }, { depth: -.2 }]
const wading = [{ depth: .15 }, { depth: .15 }]

test('no prints without having been in the water, and none while standing', () => {
  const trail = createTrail()
  for (let k = 0; k < 20; k++) { trail.tick(1 / 60, 1, dry); assert.equal(trail.land(k & 1, k * .7, 0, 0, 'ground'), null) }
  for (let k = 0; k < 60; k++) trail.tick(1 / 60, 1, wading)
  for (let k = 0; k < 600; k++) trail.tick(1 / 60, 1, dry)
  assert.equal(trail.prints.length, 0, 'standing still leaves nothing')
})

test('a few steps out of the stream: alternating, weaker each time, then none', () => {
  const trail = createTrail()
  for (let k = 0; k < 30; k++) trail.tick(1 / 60, 1, wading)
  const strengths = []
  for (let step = 0; step < 30; step++) {
    for (let k = 0; k < 24; k++) trail.tick(1 / 60, 1, dry)
    const print = trail.land(step & 1, 0, -step * .35, 0, 'ground')
    if (print) { strengths.push(print.strength); assert.equal(print.side, step & 1 ? 1 : -1) }
  }
  assert.ok(strengths.length >= 4 && strengths.length <= 10, `${strengths.length} prints`)
  for (let k = 2; k < strengths.length; k++) assert.ok(strengths[k] < strengths[k - 2], 'each sole gives up water')
  assert.ok(strengths.at(-1) >= LEAST)
  assert.ok(Math.abs(strengths[2] / strengths[0] - KEEP) < .05)
})

test('what the ground takes from the sole', () => {
  const trail = createTrail()
  trail.tick(1 / 60, 1, wading)
  trail.tick(1 / 60, 1, dry)
  const before = trail.soak[0]
  assert.equal(trail.land(0, 0, 0, 0, 'soaked'), null)
  assert.equal(trail.soak[0], before, 'wet mud keeps the sole wet')
  assert.equal(trail.land(0, 0, 0, 0, 'deck'), null)
  assert.ok(Math.abs(trail.soak[0] - before * KEEP) < 1e-9, 'deck or stone: no print, but wiped')
  const print = trail.land(0, 0, 0, 0, 'grass')
  assert.ok(print, 'grass: the shader hides it')
  assert.ok(Math.abs(trail.soak[0] - before * KEEP * GRASS_KEEP) < 1e-9)
})

test('prints are capped, and leave once dry even in the shade', () => {
  const trail = createTrail()
  trail.tick(1 / 60, 0, wading)
  for (let k = 0; k < 40; k++) { trail.soak[0] = trail.soak[1] = 1; trail.land(k & 1, k, 0, 0, 'ground') }
  assert.equal(trail.prints.length, MAX_PRINTS)
  // Every print holds the same water: a weaker, later one does not leave
  // before the older ones (they dry in the order they were made).
  trail.tick(.5, 0, dry)
  trail.soak[0] = .3
  const weak = trail.land(0, 0, 0, 0, 'ground')
  const order = []
  for (let t = 0; t < 1 / SHADE_RATE + 2; t += .25) {
    const before = trail.prints.slice()
    trail.tick(.25, 0, dry)
    for (const p of before) if (!trail.prints.includes(p)) order.push(p)
  }
  assert.equal(trail.prints.length, 0)
  assert.equal(order.at(-1), weak)
  for (let k = 1; k < order.length; k++) assert.ok(order[k].born >= order[k - 1].born)
})

test('sole orientation: toes ahead, little toe outward on each foot', () => {
  for (const yaw of [0, .7, -2.4]) {
    const forward = new T.Vector2(-Math.sin(yaw), -Math.cos(yaw)), right = new T.Vector2(Math.cos(yaw), -Math.sin(yaw))
    for (const side of [-1, 1]) {
      const print = { x: 3, z: -2, yaw, side }
      const heel = solePoint(print, 0, -.03), toe = solePoint(print, 0, .13), out = solePoint(print, .04, 0)
      assert.ok(toe.clone().sub(heel).dot(forward) > .159)
      assert.ok(Math.abs(toe.clone().sub(heel).dot(right)) < 1e-9)
      assert.ok(out.clone().sub(new T.Vector2(3, -2)).dot(right) * side > .039, 'lateral points away from the body')
    }
  }
})

// The real valley's heights around the lane by the bridge, gridded like terrain.js.
function valley() {
  const scene = new T.Scene()
  const g = grid(range(-1, 9, .135), range(-2, 4, .116), ground)
  const tile = new T.Mesh(g, new T.MeshBasicMaterial())
  tile.name = '畦と轍'
  scene.add(tile)
  const compiled = []
  const ctx = {
    scene, camera: new T.PerspectiveCamera(), hdrType: T.HalfFloatType, noiseTexture: new T.Texture(), sunlight: { value: 1 },
    renderer: { getRenderTarget: () => null, setRenderTarget() {}, compileAsync: (o, c, s) => { compiled.push(o); return Promise.resolve() } }
  }
  return { ctx, compiled, sample: terrainSampler(g) }
}

test('in the scene: one mesh, compiled once, prints on the drawn ground only', () => {
  const { ctx, compiled, sample } = valley()
  const steps = wetSteps(ctx)
  const legs = [{ x: 0, z: 0, depth: -1 }, { x: 0, z: 0, depth: -1 }]
  steps.step(1 / 60, legs, -1, 0, null)
  assert.equal(steps.mesh, null, 'nothing is built before the feet get wet')
  // Wading by the bank at z≈2.4, then walking west onto the lane at z≈1.2.
  const x0 = riverX(2.4) - 1.6
  assert.ok(waterLine(2.4) > ground(x0, 2.4), 'start in the stream')
  legs[0].depth = legs[1].depth = .1
  steps.step(1 / 60, legs, -1, Math.PI / 2, null)
  assert.equal(compiled.length, 1)
  const mesh = steps.mesh
  assert.ok(mesh && !mesh.visible)
  let printed = 0
  for (let k = 0; k < 14; k++) {
    const x = x0 - k * .55, z = 1.2 + .1 * (k & 1)
    for (const leg of legs) { leg.x = x; leg.z = z; leg.depth = waterLine(z) - ground(x, z) }
    const before = steps.trail.prints.length
    steps.step(1 / 60, legs, k & 1, Math.PI / 2, null)
    if (steps.trail.prints.length > before) {
      printed++
      assert.ok(ground(x, z) > waterLine(z), 'never in the water')
    }
    for (let f = 0; f < 20; f++) steps.step(1 / 60, legs, -1, Math.PI / 2, null)
  }
  assert.ok(printed >= 3, `${printed} prints`)
  assert.ok(mesh.visible)
  assert.equal(ctx.scene.children.filter(o => o.name === '濡れた足跡').length, 1)
  assert.equal(compiled.length, 1)
  // Every used vertex sits 3 mm above the drawn terrain.
  const pos = mesh.geometry.attributes.position
  for (let v = 0; v < steps.trail.prints.length * 32; v++) {
    const s = sample(pos.getX(v), pos.getZ(v))
    assert.ok(Math.abs(pos.getY(v) - s.y - .003) < 1e-4)
  }
  // The bridge deck and the stream take no print.
  const count = steps.trail.prints.length
  steps.trail.soak[0] = 1
  Object.assign(legs[0], { x: 6, z: 0, depth: -1 })
  steps.step(1 / 60, legs, 0, 0, null)
  steps.trail.soak[0] = 1
  Object.assign(legs[0], { x: x0, z: 2.4, depth: -1 })
  steps.step(1 / 60, legs, 0, 0, null)
  assert.equal(steps.trail.prints.length, count)
  // Long after, in the shade, all gone and nothing drawn.
  for (let t = 0; t < 1 / SHADE_RATE + 1; t += .5) steps.step(.5, legs, -1, 0, null)
  assert.equal(steps.trail.prints.length, 0)
  assert.equal(mesh.visible, false)
})

test('on by default, statically imported; ?wetsteps=0 leaves them out', () => {
  const source = readFileSync(new URL('../src/walk.js', import.meta.url), 'utf8')
  // A dynamic import would make a capture depend on when the chunk arrives.
  assert.match(source, /^import \{ wetSteps as createWetSteps \} from '\.\/wet-steps\.js'/m)
  assert.ok(!/import\(['"]\.\/wet-steps/.test(source), 'no dynamic import')
  assert.match(source, /get\('wetsteps'\)==='0'\?null:createWetSteps\(ctx\)/)
  assert.match(source, /wetSteps\?\.step\(/)
})

test('a puddle soaks the sole that lands in it; its rim keeps it wet', () => {
  const trail = createTrail()
  trail.tick(1 / 60, 1, dry)
  assert.equal(trail.land(1, 0, 0, 0, 'puddle'), null, 'no print in the water')
  assert.equal(trail.soak[1], 1)
  assert.equal(trail.soak[0], 0, 'only the foot that went in')
  assert.equal(trail.land(1, 0, 0, 0, 'soaked'), null)
  assert.equal(trail.soak[1], 1)
  const print = trail.land(1, 0, .5, 0, 'ground')
  assert.ok(print && print.side === 1 && print.strength === 1)
  assert.equal(trail.land(0, 0, 1, 0, 'ground'), null, 'the dry foot leaves nothing')
})

test('in the scene: through a puddle on the lane, then prints on the dry lane', () => {
  const { ctx, compiled } = valley()
  const steps = wetSteps(ctx)
  // The puddle at (1.44, -3.55) lies on the lane south of the bridge.
  const [px, pz] = puddles[3]
  assert.ok(puddleDistance(px, pz, puddles[3]) < PUDDLE)
  ctx.scene.children[0].geometry = grid(range(-1, 4, .135), range(-7, 0, .116), ground)
  const legs = [{ x: 0, z: 0, depth: -1 }, { x: 0, z: 0, depth: -1 }]
  const kinds = []
  // Walk north (yaw 0 faces −z, so heading +z is yaw π) through the puddle.
  for (let k = 0; k < 16; k++) {
    const z = pz - 1.6 + k * .35, x = px + (k & 1 ? .07 : -.07)
    Object.assign(legs[k & 1], { x, z, depth: waterLine(z) - ground(x, z) })
    const before = steps.trail.prints.length
    steps.step(1 / 60, legs, k & 1, Math.PI, null)
    const d = puddleDistance(x, z, puddles[3])
    kinds.push(steps.trail.prints.length > before ? 'print' : d < PUDDLE ? 'water' : d < 1.5 ? 'rim' : 'dry')
    for (let f = 0; f < 20; f++) steps.step(1 / 60, legs, -1, Math.PI, null)
  }
  const first = kinds.indexOf('water'), printed = kinds.lastIndexOf('print')
  assert.ok(first >= 0, kinds.join(' '))
  assert.ok(kinds.slice(0, first).every(k => k !== 'print'), 'nothing before the puddle: ' + kinds.join(' '))
  assert.ok(printed > first && kinds.filter(k => k === 'print').length >= 3, kinds.join(' '))
  assert.equal(compiled.length, 1)
  assert.ok(steps.mesh.visible)
  for (const p of steps.trail.prints) for (const q of puddles) assert.ok(puddleDistance(p.x, p.z, q) >= 1.5, 'no print in the puddle or its rim')
})
