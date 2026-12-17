import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { random } from '../src/land.js'
import { FarmBuilder } from '../src/farm/mesh.js'
import { addEngawa } from '../src/farm/engawa.js'
import { gust, pixelScale, SMOKE_PX, EMBER_RADIUS, EMBER_PX, EMBER_LEAST, CARD_LEAST } from '../src/farm/engawa-summer.js'
import { DETAIL } from '../src/render/layers.js'

// The veranda in node: plain materials stand in for the textured ones (the
// card's canvas texture is skipped without a document).
function build(rows) {
  const scene = new T.Scene(), updates = []
  const ctx = { scene, random, time: { value: 0 }, onUpdate: fn => updates.push(fn) }
  // The drawing buffer's height (no renderer: 540 rows).
  if (rows) ctx.renderer = { getDrawingBufferSize: v => v.set(rows * 16 / 9, rows) }
  const mats = new Proxy({}, {
    get: (m, key) => m[key] ??= new T.MeshStandardMaterial({ name: String(key) }),
    set: (m, key, value) => { m[key] = value; return true }
  })
  const detail = new FarmBuilder(ctx, mats, 753)
  addEngawa(detail)
  const group = detail.flush('川瀬家・軒下', false)
  const camera = new T.PerspectiveCamera(61, 16 / 9, .05, 5000)
  const update = (t, at) => { camera.position.set(...at); for (const fn of updates) fn(t, 1 / 60, camera) }
  const named = name => scene.getObjectByName(name)
  return { scene, group, update, named, camera, ctx }
}

test('smoke, ember and card are drawn by the eye only and cast no shadows', () => {
  const { named } = build()
  for (const name of ['蚊取り線香の煙', '蚊取り線香の火']) {
    const m = named(name)
    assert.equal(m.layers.mask, 1 << DETAIL, name)
    assert.equal(m.castShadow, false, name)
  }
  named('ラジオ体操カード').traverse(m => {
    if (m.isMesh) { assert.equal(m.layers.mask, 1 << DETAIL); assert.equal(m.castShadow, false) }
  })
})

test('first frame compiles the smoke and the card; afterwards nothing is drawn from afar', () => {
  const { update, named } = build()
  const smoke = named('蚊取り線香の煙'), ember = named('蚊取り線香の火'), card = named('ラジオ体操カード')
  const cardMeshes = []
  card.traverse(m => { if (m.isMesh) cardMeshes.push(m) })
  const far = [0, 1.2, 22], near = [-12.3, 1.23, -8]
  update(0, far)
  // Drawn once (invisibly) with the first frame, culling off, so the
  // programs exist before the player walks up.
  assert.ok(smoke.visible && ember.visible && !smoke.frustumCulled)
  assert.ok(card.visible && cardMeshes.every(m => !m.frustumCulled))
  assert.equal(smoke.material.uniforms.fade.value, 0)
  // Up close the first frame already draws the smoke at full strength.
  const again = build()
  again.update(0, near)
  assert.ok(again.named('蚊取り線香の煙').material.uniforms.fade.value > .99)
  update(.1, far)
  assert.ok(!smoke.visible && !ember.visible && !card.visible)
  assert.ok(smoke.frustumCulled && ember.frustumCulled && cardMeshes.every(m => m.frustumCulled))
  update(.2, near)
  assert.ok(smoke.visible && ember.visible && card.visible)
  assert.ok(smoke.material.uniforms.fade.value > .99)
  // Fades out rather than popping (5.5 to 9 m at 540 rows and 61°).
  const origin = ember.position
  update(.3, [origin.x, origin.y, origin.z + 7.2])
  const fade = smoke.material.uniforms.fade.value
  assert.ok(fade > .1 && fade < .9, String(fade))
  update(.4, [origin.x, origin.y, origin.z + 9.1])
  assert.ok(!smoke.visible)
})

test('culled by what they cover on screen, not at a fixed distance', () => {
  // The same spot across the yard: kept on a taller screen, dropped on a short one.
  const low = build(540), high = build(1440)
  const scale = pixelScale(low.ctx, low.camera)
  assert.ok(Math.abs(scale - 540 / (2 * Math.tan(30.5 * Math.PI / 180))) < 1e-9)
  for (const b of [low, high]) b.update(0, [0, 0, 0])
  const origin = low.named('蚊取り線香の火').position
  const at = [origin.x, origin.y + .5, origin.z + 9.5]
  for (const b of [low, high]) b.update(.1, at)
  assert.ok(!low.named('蚊取り線香の煙').visible && high.named('蚊取り線香の煙').visible)
  // The ember never shrinks below EMBER_PX; what it lacks in size it lacks in colour.
  for (const b of [low, high]) {
    const ember = b.named('蚊取り線香の火'), perMetre = pixelScale(b.ctx, b.camera) / b.camera.position.distanceTo(origin)
    const across = 2 * EMBER_RADIUS * perMetre, cover = (across / EMBER_PX) ** 2
    assert.ok(across < EMBER_PX)
    assert.equal(ember.visible, cover >= EMBER_LEAST)
    if (ember.visible) assert.ok(Math.abs(2 * ember.scale.x * perMetre - EMBER_PX) < 1e-9)
  }
  // The card from the yard gate (about 9 m, at a child's eye height): a
  // sliver on 540 rows, kept on 1440.
  const gate = [-6.4, 1.23, -4.2]
  for (const b of [low, high]) b.update(.2, gate)
  const card = b => b.named('ラジオ体操カード').visible
  assert.ok(card(high), 'kept where it still covers pixels')
  // Seen from above (a hill, the tower view) it is no longer foreshortened.
  for (const b of [low, high]) b.update(.3, [-11, 20, 6])
  assert.ok(card(low) && card(high))
  // From below the floor it shows nothing.
  for (const b of [low, high]) b.update(.4, [-10.4, .2, -8.5])
  assert.ok(!card(low) && !card(high))
  assert.ok(CARD_LEAST > 0 && SMOKE_PX[0] < SMOKE_PX[1])
})

test('the coil burns inside its dish on the veranda floor, clear of the tea', () => {
  const { named } = build()
  const tip = named('蚊取り線香の火').position
  // Veranda frame (-11.48,-13.26); the dish centre at (-1.3, 4.22).
  const cx = -11.48 - 1.3, cz = -13.26 + 4.22
  assert.ok(Math.hypot(tip.x - cx, tip.z - cz) < .05)
  assert.ok(tip.y > .472 + .015 && tip.y < .472 + .03)
  // The watermelon dish (radius .151) at (-0.804, 4.369).
  assert.ok(Math.hypot(-1.3 + .804, 4.22 - 4.369) > .151 + .075 + .05)
})

test('the card lies beside the straw hat without touching its brim', () => {
  const { named } = build()
  const box = new T.Box3().setFromObject(named('ラジオ体操カード'))
  const hat = new T.Vector2(-11.48 + .752, -13.26 + 4.292)
  for (const x of [box.min.x, box.max.x]) for (const z of [box.min.z, box.max.z]) {
    // Brim radius .188; the card's corners stay outside it.
    assert.ok(Math.hypot(x - hat.x, z - hat.y) > .188, `${x},${z}`)
  }
  assert.ok(box.min.y > .472 && box.max.y < .472 + .012)
  // On the boards, short of the veranda edge (z = 4.752).
  assert.ok(box.max.z < -13.26 + 4.752)
})

test('the smoke leans with the same breeze as the wind-bell strip', () => {
  // farm/fabric.js: gust = .16 + .19 sin(.82t) + .11 sin(2.7t + 1.94)
  for (const t of [0, 1.3, 7, 42.5]) {
    assert.equal(gust(t), .16 + .19 * Math.sin(t * .82) + .11 * Math.sin(t * 2.7 + 1.94))
  }
  // The shader's closed-form windSum (read from the source) is its integral.
  const source = readFileSync(new URL('../src/farm/engawa-summer.js', import.meta.url), 'utf8')
  const body = source.match(/float windSum\(float a,float b\)\{[^}]*?return ([^;]+);/)[1]
  const windSum = new Function('a', 'b', 'const cos = Math.cos; return ' + body)
  let sum = 0
  const n = 20000, a = 3, b = 10.5
  for (let i = 0; i < n; i++) sum += gust(a + (i + .5) * (b - a) / n) * (b - a) / n
  assert.ok(Math.abs(sum - windSum(a, b)) < 1e-6)
})
