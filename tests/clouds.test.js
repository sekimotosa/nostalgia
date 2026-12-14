import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { makeField, cloudsAt, inSkyView, castsOnMap, sunVisibility, pack, MAX_CLOUDS } from '../src/render/cloud-field.js'
import { makeShape, SHAPES, CELL } from '../src/render/cloud-shapes.js'
import { sunDirection } from '../src/render/clouds.js'

const field = makeField()
const eye = new T.Vector3(0, 1.25, 22)
const sun = sunDirection

function points(c) {
  const samples = []
  for (const dx of [-1, 0, 1]) for (const dy of [0, .5, 1]) for (const dz of [-1, 0, 1]) {
    samples.push(new T.Vector3(c.x + dx * c.hx * c.c - dz * c.hz * c.s,
      c.y + dy * c.h, c.z + dx * c.hx * c.s + dz * c.hz * c.c))
  }
  return samples
}

test('cloud boxes in the eye or in the ground shadow map survive their own pass', () => {
  const camera = new T.PerspectiveCamera(61, 1.78, .035, 1850)
  const frustum = new T.Frustum(), vp = new T.Matrix4()
  const origin = new T.Vector2(-160, 128)
  let offscreen = 0, projected = 0, far = 0, visibleFromBehind = 0
  for (const t of [0, 45, 62, 250, 1200, 3600, 23000]) {
    const list = cloudsAt(field, t)
    const vec = () => Array.from({length:MAX_CLOUDS}, () => new T.Vector4())
    assert.equal(pack(list, eye, vec(), vec(), vec()), list.filter(c => c.bias > -21).length)
    camera.position.copy(eye)
    camera.rotation.set((t % 7) / 6, t * .04, 0, 'YXZ')
    camera.updateMatrixWorld()
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(vp)
    for (const c of list) {
      const keep = inSkyView(c, frustum.planes)
      const shadow = castsOnMap(c, origin, 4096, sun)
      if (!keep) offscreen++
      if (shadow && !keep) visibleFromBehind++
      for (const p of points(c)) {
        const q = p.clone().addScaledVector(sun, -p.y / sun.y)
        if (Math.abs(q.x - origin.x) <= 2048 && Math.abs(q.z - origin.y) <= 2048) {
          assert.ok(shadow)
          projected++
        }
        const ndc = p.clone().project(camera)
        if (p.clone().applyMatrix4(camera.matrixWorldInverse).z < 0 && Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) < 1) {
          assert.ok(keep)
          if (ndc.z > 1 && c.tower) far++
        }
      }
    }
  }
  assert.ok(offscreen && projected && far && visibleFromBehind)
})

test('the first shadow arrives from the ridges and moves on', () => {
  const atlas = new Uint8Array(CELL ** 3 * SHAPES)
  for (let i = 0; i < SHAPES; i++) atlas.set(makeShape(i), CELL ** 3 * i)
  const at = (t, z = eye.z) => sunVisibility(cloudsAt(field, t), atlas, { x: 0, y: eye.y, z }, sun)
  assert.ok(at(0) > .95)
  assert.ok(at(45, -180) < .2 && at(45) > .8)
  assert.ok(at(62) < .2)
  assert.ok(at(180) > .8)
})
