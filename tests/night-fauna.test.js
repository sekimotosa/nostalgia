import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { roost, sheltered } from '../src/fauna/air.js'

test('dragonflies and butterflies fly by day and settle for the night', () => {
  for (const h of [6.5, 9, 13, 17, 18.4, undefined, NaN]) assert.equal(roost(h), 0, `hour ${h}`)
  for (const h of [19.5, 21, 0, 2.5, 4.8]) assert.equal(roost(h), 1, `hour ${h}`)
  // Everyone is down by 19:30, and up again by 6:00.
  const nerves = Array.from({ length: 30 }, (_, i) => .1 + .7 * i / 29)
  assert.ok(nerves.every(k => sheltered(k, roost(19.45)) > .97))
  assert.ok(nerves.every(k => sheltered(k, roost(6)) === 0))
  // Dusk thins them out one by one.
  let last = 0
  for (let h = 18.4; h <= 19.5; h += .05) {
    const n = nerves.filter(k => sheltered(k, roost(h)) > .97).length
    assert.ok(n >= last); last = n
  }
})
