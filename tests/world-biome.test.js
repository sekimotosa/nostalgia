import { test } from 'node:test'
import assert from 'node:assert/strict'
import { biomeAt, BIOMES } from '../src/world/biome.js'
import { riverCourse } from '../src/world/course.js'
import { WORLD_SEED } from '../src/world/seed.js'

test('weights sum to 1 and the id is the heaviest biome', () => {
  for (const [x, z] of [[0, 0], [-500, 800], [3000, -9000], [-0, -0], [riverCourse(900), 900], [1e5, 1e5]]) {
    const b = biomeAt(x, z)
    const sum = b.weights.reduce((s, w) => s + w, 0)
    assert.ok(Math.abs(sum - 1) < 1e-9)
    assert.equal(b.id, BIOMES[b.weights.indexOf(Math.max(...b.weights))].id)
    for (const p of b.params) assert.ok(p >= 0 && p <= 1)
  }
})

test('valley floor reads as paddies or river beach; high mountain as forest', () => {
  for (const z of [400, 700, 2500, -2500]) {
    const id = biomeAt(riverCourse(z) - 30, z).id
    assert.ok(['paddy', 'kawara', 'yato'].includes(id), `${z}: ${id}`)
  }
  // The south ring near its crest, far off the river.
  const high = biomeAt(-600, 1100)
  assert.ok(['sugi', 'zoki'].includes(high.id), high.id)
})

test('deterministic per seed', () => {
  const a = biomeAt(-1234, 5678, WORLD_SEED), b = biomeAt(-1234, 5678, WORLD_SEED)
  assert.deepEqual(a, b)
})
