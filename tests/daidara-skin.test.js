import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import * as T from 'three'
import { addDaidarabotchi, lump } from '../src/daidara.js'
import { PARTS, skinVertex, skinFragment } from '../src/daidara-skin.js'

// A scene context with just what the giant reads.
function build(low = false) {
  const updates = []
  const ctx = {
    scene: new T.Scene(), noiseTexture: new T.Texture(), low,
    camera: new T.PerspectiveCamera(61, 16 / 9, .1, 9000),
    renderer: { getDrawingBufferSize: v => v.set(1600, 900) },
    onUpdate: fn => updates.push(fn)
  }
  const giant = addDaidarabotchi(ctx)
  return { giant, step: t => updates.forEach(fn => fn(t)) }
}
const skins = giant => {
  const out = []
  giant.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.material.colorWrite !== false) out.push(o) })
  return out
}

test('its skin is smooth: one vertex per point, normals shared across faces', () => {
  // As the chest is made (daidara.js).
  const g = lump([100, 60, 80], 4, 3.1, { rough: .1, fine: .01, octaves: 3 })
  assert.ok(g.index, 'indexed')
  const p = g.attributes.position, n = g.attributes.normal
  // three's icosphere of detail 4 has 10·5²+2 distinct points; unmerged it
  // had three per face.
  assert.equal(p.count, 10 * 5 ** 2 + 2)
  // No point is split (a split point is a crease in the light).
  const seen = new Set()
  for (let i = 0; i < p.count; i++) seen.add([p.getX(i), p.getY(i), p.getZ(i)].map(x => x.toFixed(4)).join())
  assert.equal(seen.size, p.count)
  // The three corners of a face have their own normals, close together.
  const a = new T.Vector3(), b = new T.Vector3()
  let mean = 0, faces = 0
  for (let f = 0; f < g.index.count; f += 3, faces++) {
    mean += Math.acos(Math.min(1, a.fromBufferAttribute(n, g.index.getX(f)).dot(b.fromBufferAttribute(n, g.index.getX(f + 1)))))
  }
  mean /= faces
  assert.ok(mean > .01 && mean < .3, `corners differ by ${mean.toFixed(3)} rad on average`)
  assert.deepEqual(g.userData.radius, [100, 60, 80])
})

test('its forest is drawn after its body, so the trees behind its near skin stay hidden', () => {
  const { giant } = build()
  const body = skins(giant), forest = []
  giant.traverse(o => { if (o.isInstancedMesh) forest.push(o) })
  assert.ok(body.length >= 10 && forest.length >= 2)
  for (const t of forest) {
    assert.ok(t.material.transparent, 'sorted with the transparent body')
    assert.ok(t.material.depthTest !== false && t.material.depthWrite !== false)
    for (const m of body) assert.ok(t.renderOrder > m.renderOrder, 'after the skin')
  }
  // The depth of the whole body goes down first.
  const depth = []
  giant.traverse(o => { if (o.isMesh && o.material.colorWrite === false) depth.push(o) })
  assert.equal(depth.length, body.length)
  for (const d of depth) assert.ok(d.renderOrder < 0)
})

test('each part knows itself and the rough shape of the others (the joins)', () => {
  const { giant, step } = build()
  step(300)
  const body = skins(giant)
  assert.ok(body.length <= PARTS)
  const ids = body.map(m => m.geometry.attributes.part.getX(0))
  assert.equal(new Set(ids).size, body.length, 'one id per part')
  for (const m of body) {
    const a = m.geometry.attributes.part
    for (let i = 0; i < a.count; i += 97) assert.equal(a.getX(i), a.getX(0))
  }
  const bodies = body[0].material.uniforms.bodies.value
  assert.equal(bodies.length, PARTS)
  const ellipse = (i, p) => p.clone().applyMatrix4(bodies[i]).length()
  const v = new T.Vector3()
  for (const m of body) {
    const id = m.geometry.attributes.part.getX(0)
    // Its own centre is the middle of its shape, its surface about 1 out.
    assert.ok(ellipse(id, v.setFromMatrixPosition(m.matrixWorld)) < 1e-6)
    const p = m.geometry.attributes.position
    let mean = 0
    for (let i = 0; i < p.count; i++) mean += ellipse(id, v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld))
    mean /= p.count
    assert.ok(Math.abs(mean - 1) < .12, `${m.name}: surface at ${mean.toFixed(2)}`)
  }
  // The shoulders sink into the chest: part of their skin lies inside it.
  const chest = body.find(m => m.name.endsWith('胴')), shoulder = body.find(m => m.name.endsWith('肩'))
  const c = chest.geometry.attributes.part.getX(0), p = shoulder.geometry.attributes.position
  let inside = 0
  for (let i = 0; i < p.count; i++) if (ellipse(c, v.fromBufferAttribute(p, i).applyMatrix4(shoulder.matrixWorld)) < 1.1) inside++
  assert.ok(inside > p.count * .05, `${inside} of ${p.count}`)
  // Unused entries are far from everything.
  for (let i = body.length; i < PARTS; i++) assert.ok(ellipse(i, new T.Vector3(0, 300, -1300)) > 100)
})

test('its skin shader declares what the parts feed it', () => {
  assert.match(skinVertex, /attribute float part;/)
  assert.match(skinFragment, new RegExp(`#define PARTS ${PARTS}`))
  assert.match(skinFragment, /uniform mat4 bodies\[PARTS\];/)
  assert.match(skinFragment, /uniform vec3 water;/)
  const { giant } = build()
  for (const m of skins(giant)) {
    for (const u of ['bodies', 'water', 'night', 'time', 'origin']) assert.ok(m.material.uniforms[u], u)
  }
})
