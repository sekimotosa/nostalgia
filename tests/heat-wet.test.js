import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { summerFactors } from '../src/render/summer.js'
import { weatherState, SOAK } from '../src/render/weather.js'

// 陽炎 (REF_INFO4 未実装？): the shimmer rises off dry, sun-baked ground. After
// a shower the soaked ground holds it back until it dries; nothing else of
// the summer look waits for the ground.

test('dry ground keeps the midday shimmer exactly as before', () => {
  const before = summerFactors({ sunY: .86 })
  for (const soak of [undefined, 0, { value: 0 }, { value: NaN }]) {
    assert.deepEqual(summerFactors({ sunY: .86, soak }), before)
  }
  assert.ok(before.heat > .99)
})

test('soaked ground suppresses only the shimmer', () => {
  const dry = summerFactors({ sunY: .86 })
  const wet = summerFactors({ sunY: .86, soak: { value: 1 } })
  assert.equal(wet.heat, 0)
  for (const k of ['clear', 'day', 'golden', 'dust', 'breeze']) assert.equal(wet[k], dry[k], k)
  // Monotonic in the wetness.
  let last = Infinity
  for (let s = 0; s <= 1.0001; s += .05) {
    const h = summerFactors({ sunY: .86, soak: s }).heat
    assert.ok(h <= last + 1e-12, `soak ${s.toFixed(2)}: ${h} > ${last}`)
    last = h
  }
})

test('after rain stops the shimmer returns gradually as the ground dries', () => {
  const u = { rain: { value: 0 }, overcast: { value: 0 }, wind: { value: 0 }, soak: { value: 0 }, pond: { value: 0 } }
  const w = weatherState({ mode: 'rainy' }, u)
  assert.equal(u.soak.value, 1)
  w.state.mode = 'sunny'
  const heat = () => summerFactors({ sunY: .86, sunlight: 1, overcast: u.overcast, rain: u.rain, soak: u.soak }).heat
  const at = {}
  for (let t = 0; t <= 900; t += .5) {
    w.update(.5)
    if ([30, 120, 300, 900].includes(t)) at[t] = heat()
  }
  // The sky has cleared and the rain stopped within half a minute ...
  assert.ok(u.rain.value < .01 && u.overcast.value < .01)
  // ... but the ground is still wet: no shimmer yet.
  assert.ok(at[30] < .02, 'heat at 30s ' + at[30])
  // It builds up while the ground dries (dry time constant SOAK.dry).
  assert.ok(at[120] < at[300] && at[300] < at[900], JSON.stringify(at))
  assert.ok(at[300] > .2 && at[300] < .9, 'heat at 300s ' + at[300])
  assert.ok(at[900] > .95, 'heat at 900s ' + at[900])
  assert.equal(SOAK.dry, 260)
})
