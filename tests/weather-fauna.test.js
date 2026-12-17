import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import * as T from 'three'
import { random } from '../src/land.js'
import { FarmBuilder } from '../src/farm/mesh.js'
import { windbell } from '../src/farm/fabric.js'
import { shelter, sheltered } from '../src/fauna/air.js'

const weather = (rain, wind) => ({ rain: { value: rain }, overcast: { value: rain }, wind: { value: wind } })

test('a fine day keeps every dragonfly and butterfly flying', () => {
  for (const w of [undefined, {}, weather(0, 0)]) {
    assert.equal(shelter(w), 0)
    for (let k = .1; k <= .8; k += .05) assert.equal(sheltered(k, shelter(w)), 0)
  }
})

test('rain sends them all to cover one by one; a strong wind only the timid', () => {
  const nerves = Array.from({ length: 50 }, (_, i) => .1 + .7 * i / 49)
  const gone = cover => nerves.filter(k => sheltered(k, cover) > .97).length
  assert.equal(gone(shelter(weather(1, 0))), nerves.length)
  assert.equal(gone(shelter(weather(1, 1))), nerves.length)
  const windy = gone(shelter(weather(0, 1)))
  assert.ok(windy > 0 && windy < nerves.length / 2, `strong wind alone grounds ${windy}`)
  // As the eased rain builds, more leave and none come back.
  let last = 0
  for (let r = 0; r <= 1; r += .05) {
    const n = gone(shelter(weather(r, 0)))
    assert.ok(n >= last)
    last = n
  }
})

// The windbell's 短冊 in node: a random noise field stands in for the texture.
function bell(w) {
  const scene = new T.Scene(), updates = []
  const data = new Uint8Array(256 * 256 * 4)
  const rng = random(77)
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(rng() * 256)
  const ctx = { scene, random, time: { value: 0 }, onUpdate: fn => updates.push(fn), noiseTexture: { image: { data } }, weather: w }
  const mats = new Proxy({}, {
    get: (m, key) => m[key] ??= new T.MeshStandardMaterial({ name: String(key) }),
    set: (m, key, value) => { m[key] = value; return true }
  })
  const detail = new FarmBuilder(ctx, mats, 753)
  windbell(detail, detail)
  detail.flush('風鈴', false)
  const tag = scene.getObjectByName('風鈴の短冊')
  let mesh
  tag.traverse(o => { if (o.isMesh) mesh = o })
  const camera = new T.PerspectiveCamera()
  camera.position.set(-10, 1.5, -6)
  // Mean downwind (+z) reach of the hem over a minute at 30 fps.
  return () => {
    const pos = mesh.geometry.getAttribute('position'), rest = pos.array.slice()
    let reach = 0, n = 0, top = -Infinity
    for (let t = 0; t < 60; t += 1 / 30) {
      for (const fn of updates) fn(t, 1 / 30, camera)
      let z = -Infinity
      for (let k = 0; k < pos.count; k++) z = Math.max(z, pos.getZ(k) - rest[k * 3 + 2])
      reach += z; n++; top = Math.max(top, z)
      for (let k = 0; k < pos.array.length; k++) assert.ok(Number.isFinite(pos.array[k]))
    }
    return { mean: reach / n, top }
  }
}

test('the 短冊 is held out by a strong wind and swings as before on a calm day', () => {
  const calm = bell(weather(0, 0))(), none = bell(undefined)(), storm = bell(weather(1, 1))()
  assert.deepEqual(calm, none)
  assert.ok(storm.mean > calm.mean + .03, `storm ${storm.mean} vs calm ${calm.mean}`)
  assert.ok(storm.top < .19, 'still hangs from its string')
})
