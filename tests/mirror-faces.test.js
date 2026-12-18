import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import * as THREE from 'three'
import { capSamples, frontVisible, mirrorFaces } from '../src/render/mirror-faces.js'

// The curve mirror's cap as built in props/street.js (radius .4, curvature
// 1.5), facing +Z from (0, 2.4, 0). frontVisible gates the probe's timed
// refresh (render/daylight.js).
function cap() {
  const radius = .4, curvature = 1.5
  const g = new THREE.SphereGeometry(curvature, 64, 12, 0, 2 * Math.PI, 0, Math.asin(radius / curvature))
  g.rotateX(Math.PI / 2)
  g.translate(0, 0, .014 - Math.sqrt(curvature * curvature - radius * radius))
  const m = new THREE.Mesh(g)
  m.position.set(0, 2.4, 0)
  return capSamples(m)
}

test('the face is seen from in front and at the side, not from behind', () => {
  const s = cap()
  assert.ok(frontVisible(s, 0, 1.2, 6))
  assert.ok(frontVisible(s, 5, 1.2, .5), 'just in front of the plane, from the side')
  assert.ok(!frontVisible(s, 0, 1.2, -6))
  assert.ok(!frontVisible(s, 3, 1.2, -4))
  // Agrees with the face set: nothing to show from behind.
  assert.equal(mirrorFaces(s, 0, 1.2, -6, 0), 0)
  assert.notEqual(mirrorFaces(s, 0, 1.2, 6, 0), 0)
})

test('slack starts the refresh a little before the face comes round', () => {
  const s = cap()
  // Level with the cap, a little behind its curved rim.
  assert.ok(!frontVisible(s, 8, 2.4, -2.5))
  assert.ok(frontVisible(s, 8, 2.4, -2.5, [], .1))
})

test('the face mirrored in a water sheet counts', () => {
  const s = cap()
  // A cap tilted to face mostly up: an eye below and behind it sees only the
  // back, but its image in a sheet above the cap looks down on the face.
  const tilted = (() => {
    const radius = .4, curvature = 1.5
    const g = new THREE.SphereGeometry(curvature, 64, 12, 0, 2 * Math.PI, 0, Math.asin(radius / curvature))
    g.rotateX(Math.PI / 2)
    const m = new THREE.Mesh(g)
    m.rotation.set(-1.2, 0, 0, 'YXZ') // facing mostly up
    m.position.set(0, 2.4, 0)
    return capSamples(m)
  })()
  // Below the cap and behind its plane: only the back shows directly.
  assert.ok(!frontVisible(tilted, 0, .5, -1))
  // The same eye mirrored in a sheet at y = 4 (above the cap) looks down on it.
  const sheet = { normal: { x: 0, y: 1, z: 0 }, constant: -4 }
  assert.ok(frontVisible(tilted, 0, .5, -1, [sheet]))
  // A sheet that mirrors the eye to another place behind it adds nothing.
  assert.ok(!frontVisible(s, 0, 1.2, -6, [{ normal: { x: 1, y: 0, z: 0 }, constant: -3 }]))
})
