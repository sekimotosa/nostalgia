import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import * as T from 'three'
import { setHours, day, dayUniforms, skyLut, sunDirection, NOON_SUN, START_HOURS, CLOCK_RATE, hoursLabel, wrapHours } from '../src/render/time-of-day.js'
import { AZ, EL } from '../src/render/sky-model.js'

const half = v => T.DataUtils.fromHalfFloat(v)

test('13:00 renders exactly as the tuned look', () => {
  setHours(START_HOURS)
  assert.ok(sunDirection.distanceTo(NOON_SUN) < 1e-9)
  assert.deepEqual(dayUniforms.daySun.value.toArray(), [1, 1, 1])
  assert.deepEqual(dayUniforms.daySky.value.toArray(), [1, 1, 1, 0])
  assert.deepEqual(dayUniforms.dayCloud.value.toArray().map(v => +v.toFixed(6)), [1, 1, 1])
  assert.equal(day.gain, 1)
  assert.equal(day.dusk, 0)
  const data = skyLut.image.data
  for (let n = 0; n < AZ * EL; n++) {
    for (let k = 0; k < 3; k++) {
      assert.equal(half(data[n * 4 + k]), 1, 'sky tint')
      assert.equal(half(data[(n + AZ * EL) * 4 + k]), 0, 'sun glow')
    }
  }
})

test('dusk: the sun reddens and sinks, the lamps come on, the sky stays finite', () => {
  let last = Infinity
  for (const h of [16, 17.5, 18.5, 19, 19.25, 19.5]) {
    setHours(h)
    const s = dayUniforms.daySun.value
    assert.ok(sunDirection.y < last, 'sun sinks')
    last = sunDirection.y
    if (sunDirection.y > .05) assert.ok(s.x > s.y && s.y > s.z, 'low sun is warm')
    for (const v of skyLut.image.data) assert.ok(Number.isFinite(half(v)) && half(v) >= 0)
  }
  setHours(17)
  assert.equal(day.dusk, 0)
  setHours(19.4)
  assert.equal(day.dusk, 1)
  assert.ok(day.gain > 1, 'blue hour lifted')
  // The ambient sky light reads cold after sunset (against the warm lamps).
  assert.ok(day.skyTint.b > day.skyTint.g)
  assert.ok(sunDirection.y < -.05 && sunDirection.y > -.12, 'blue hour, not night')
})

test('the clock runs the whole day, [0, 24), and labels it', () => {
  setHours(3)
  assert.equal(day.hours, 3)
  setHours(23)
  assert.equal(day.hours, 23)
  setHours(24)
  assert.equal(day.hours, 0)
  setHours(25.5)
  assert.equal(day.hours, 1.5)
  setHours(-1)
  assert.equal(day.hours, 23)
  setHours(NaN)
  assert.equal(day.hours, START_HOURS)
  assert.equal(wrapHours(48.25), .25)
  assert.equal(hoursLabel(0), '午前 0時')
  assert.equal(hoursLabel(23.9999), '午前 0時', 'rounds over midnight')
  assert.equal(hoursLabel(0.5), '午前 0時 30分')
  assert.equal(hoursLabel(23.75), '午後 11時 45分')
  assert.equal(hoursLabel(12), '正午')
  assert.equal(hoursLabel(18.5), '午後 6時 30分')
  assert.equal(hoursLabel(5.25), '午前 5時 15分')
  setHours(START_HOURS)
})

test('night: a deep blue sky, not black, never infinite; the lamps stay on', () => {
  for (const h of [20, 21, 22.5, 0, 1.5, 3]) {
    setHours(h)
    assert.ok(sunDirection.y < -.15, 'sun well down')
    assert.equal(day.dusk, 1)
    assert.ok(Number.isFinite(day.gain) && day.gain > 1 && day.gain < 200, `gain ${day.gain}`)
    assert.deepEqual(dayUniforms.daySun.value.toArray(), [0, 0, 0], 'no sunlight')
    const t = day.skyTint
    assert.ok(t.b > t.g && t.g > t.r, 'blue night light')
    assert.ok(day.skyLevel > .003 && day.skyLevel < .03, `night level ${day.skyLevel}`)
    for (const v of skyLut.image.data) assert.ok(Number.isFinite(half(v)) && half(v) >= 0 && half(v) < 6e4)
  }
})

test('the night is darker than the blue hour, and lightens again before sunrise', () => {
  const level = h => (setHours(h), day.skyLevel)
  assert.ok(level(19.25) > level(19.6) && level(19.6) >= level(21) * .99)
  assert.ok(level(4.3) > level(3) && level(5) > level(4.3) && level(6) > level(5))
})

test('the clock creeps over midnight into the morning, and noon returns exactly', () => {
  setHours(23.9)
  let h = 23.9
  for (let f = 0; f < 600; f++) setHours(h += 30 * CLOCK_RATE / 60 / 3600, false)
  assert.ok(day.hours > 0 && day.hours < 1, `wrapped to ${day.hours}`)
  setHours(START_HOURS)
  assert.deepEqual(dayUniforms.daySky.value.toArray(), [1, 1, 1, 0])
  assert.equal(day.gain, 1)
  assert.equal(day.dusk, 0)
})
