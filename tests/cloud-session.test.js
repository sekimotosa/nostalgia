import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { makeField, cloudsAt } from '../src/render/cloud-field.js'

const key = (list, least = -21) => list.filter(c => c.bias > least).map(c => [c.x, c.z, c.hx, c.h].map(v => v.toFixed(1)).join(',')).sort().join(';')

test('the opening sky is the same on every visit; later clouds differ', () => {
  const a = makeField(5, 0), b = makeField(5, 12345), c = makeField(5, 999)
  // The opening minutes: every cloud is one that was already there.
  // (Wisps born in those minutes may differ; grown clouds may not.)
  for (const t of [0, 30]) {
    assert.equal(key(cloudsAt(b, t), -12), key(cloudsAt(a, t), -12), `t=${t}`)
    assert.equal(key(cloudsAt(c, t), -12), key(cloudsAt(a, t), -12))
  }
  assert.equal(key(cloudsAt(b, 0)), key(cloudsAt(a, 0)))
  // An hour on, most of the sky has been born since: visits differ.
  const late = 3600 * 1.3
  assert.notEqual(key(cloudsAt(b, late)), key(cloudsAt(a, late)))
  assert.notEqual(key(cloudsAt(b, late)), key(cloudsAt(c, late)))
  // The same visit is a pure function of time (captures, reflections).
  assert.equal(key(cloudsAt(b, late)), key(cloudsAt(makeField(5, 12345), late)))
})
