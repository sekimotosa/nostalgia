import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { greyness } from '../src/render/daylight.js'

// render/daylight.js reads the weather only through ctx.weather, which may
// be missing (weather.js not loaded yet, or not at all) or half filled.
test('weather light: missing or partial weather is a clear day', () => {
  assert.equal(greyness(undefined), 0)
  assert.equal(greyness(null), 0)
  assert.equal(greyness({}), 0)
  assert.equal(greyness({ overcast: {} }), 0)
  assert.equal(greyness({ overcast: { value: NaN }, rain: { value: undefined } }), 0)
})

test('weather light: overcast and rain grey the day, clamped to 0..1', () => {
  assert.equal(greyness({ overcast: { value: .4 } }), .4)
  assert.equal(greyness({ rain: { value: 1 } }), .9)
  assert.equal(greyness({ overcast: { value: 1 }, rain: { value: .2 } }), 1)
  assert.equal(greyness({ overcast: { value: 3 } }), 1)
  assert.equal(greyness({ overcast: { value: -1 }, wind: { value: 1 } }), 0, 'wind alone changes no light')
})
