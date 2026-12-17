import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { parseWeather, weatherState, initWeather, ease, TARGETS, MODES } from '../src/render/weather.js'
import { dropAt, BOX, CURTAINS, rainCounts } from '../src/render/rain.js'

const fresh = () => ({ rain: { value: 0 }, overcast: { value: 0 }, wind: { value: 0 } })
const q = s => new URLSearchParams(s)

test('weather: ?weather and ?wind pick the start; anything else is a sunny calm day', () => {
  assert.deepEqual(parseWeather(q('')), { mode: 'sunny', strong: false })
  assert.deepEqual(parseWeather(q('weather=rainy&wind=1')), { mode: 'rainy', strong: true })
  assert.deepEqual(parseWeather(q('weather=CLOUDY')), { mode: 'cloudy', strong: false })
  assert.deepEqual(parseWeather(q('weather=snow&wind=0')), { mode: 'sunny', strong: false })
  assert.deepEqual(parseWeather(null), { mode: 'sunny', strong: false })
})

test('weather: targets stay in 0..1 and rain only comes with a full deck', () => {
  for (const m of MODES) for (const v of Object.values(TARGETS[m])) assert.ok(v >= 0 && v <= 1)
  assert.equal(TARGETS.sunny.overcast, 0)
  assert.ok(TARGETS.cloudy.overcast > .4 && TARGETS.cloudy.rain === 0)
  assert.equal(TARGETS.rainy.rain, 1)
})

test('weather: the state starts settled and eases toward a new target', () => {
  const u = fresh()
  const m = weatherState({ mode: 'cloudy', strong: true }, u)
  assert.equal(u.overcast.value, TARGETS.cloudy.overcast)
  assert.equal(u.wind.value, 1)
  m.state.mode = 'rainy'
  m.update(1 / 60)
  assert.ok(u.overcast.value > TARGETS.cloudy.overcast && u.overcast.value < 1, 'drifts, no pop')
  for (let i = 0; i < 60 * 60; i++) m.update(1 / 60)
  assert.equal(u.overcast.value, 1)
  assert.equal(u.rain.value, 1)
  // Clearing: the rain stops before the sky clears.
  m.state.mode = 'sunny'
  for (let i = 0; i < 60 * 2; i++) m.update(1 / 60)
  assert.ok(u.rain.value < u.overcast.value)
  for (let i = 0; i < 60 * 60; i++) m.update(1 / 60)
  assert.equal(u.overcast.value, 0)
  assert.equal(u.rain.value, 0)
  m.update(0); m.update(NaN)
  assert.equal(u.overcast.value, 0)
})

test('weather: ease never overshoots and snaps when close', () => {
  assert.equal(ease(0, 1, 0, 2), 0)
  const v = ease(0, 1, 100, 2)
  assert.equal(v, 1)
  assert.ok(ease(0, 1, .5, 2) < 1)
})

test('weather: initWeather sets ctx.weather and follows set/setStrong (capture settles at once)', () => {
  const updates = []
  const ctx = { onUpdate: fn => updates.push(fn), frozenClock: true }
  let probe = 0
  ctx.refreshProbe = () => probe++
  const w = initWeather(ctx, q('weather=cloudy'), true)
  assert.equal(ctx.weather, w)
  assert.equal(w.mode, 'cloudy')
  assert.equal(w.strong, false)
  for (const k of ['rain', 'overcast', 'wind']) assert.ok('value' in w[k])
  let seen = 0
  w.onChange(() => seen++)
  w.set('rainy')
  assert.equal(w.rain.value, 1)
  w.set('rainy')
  w.set('hail')
  assert.equal(seen, 1, 'unknown or same modes change nothing')
  w.setStrong(true)
  assert.equal(w.wind.value, 1)
  assert.equal(seen, 2)
  updates.forEach(fn => fn(0, 1 / 60))
  assert.ok(probe >= 1, 'the probe is rebaked for the new sky')
  // Back to sunny for the other tests (shared uniforms).
  w.set('sunny'); w.setStrong(false)
})

test('rain: drops are fixed in the world and wrap around the eye', () => {
  const seed = [.3, .6, .9], wind = [1, 3]
  const a = dropAt(seed, 8, wind, 2, [0, 1, 0])
  const b = dropAt(seed, 8, wind, 2, [.2, 1, .1])
  // A small step of the eye moves no drop (unless it crosses the box edge).
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[k] - b[k]) < 1e-9)
  for (const eye of [[0, 1, 0], [100, 5, -40], [-7.3, 1.2, 22]]) {
    const p = dropAt(seed, 8, wind, 13.7, eye)
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(p[k] - eye[k]) <= BOX[k] / 2 + 1e-9)
  }
  // Falling: lower a moment later (away from the wrap).
  const t0 = dropAt([.5, .9, .5], 8, [0, 0], 0, [0, 0, 0]), t1 = dropAt([.5, .9, .5], 8, [0, 0], .1, [0, 0, 0])
  assert.ok(Math.abs(t1[1] - (t0[1] - .8)) < 1e-9)
})

test('rain: curtains grow outward and leave the far valley visible; budgets shrink on phones', () => {
  let left = 1
  for (let i = 0; i < CURTAINS.length; i++) {
    if (i) assert.ok(CURTAINS[i][0] > CURTAINS[i - 1][0])
    left *= 1 - CURTAINS[i][1]
  }
  assert.ok(left > .35, `the ridges keep ${left.toFixed(2)} of their contrast`)
  const hi = rainCounts({}), lo = rainCounts({ low: true }), ph = rainCounts({ mobile: true })
  assert.ok(hi.drops > lo.drops && lo.drops > ph.drops)
})
