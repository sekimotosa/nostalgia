import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chunkOf, chunksWithin, sampleChunk, chunkHash, CHUNK, STEPS } from '../src/world/chunk.js'
import { hash32, noise2, rngFor, WORLD_SEED, SALT } from '../src/world/seed.js'
import { worldHeight } from '../src/world/height.js'
import { biomeAt } from '../src/world/biome.js'

test('chunk index uses floor: negative coordinates and -0', () => {
  assert.deepEqual(chunkOf(-.5, -.5), { cx: -1, cz: -1 })
  assert.deepEqual(chunkOf(-64, 63.999), { cx: -1, cz: 0 })
  assert.deepEqual(chunkOf(-64.001, 64), { cx: -2, cz: 1 })
  const z = chunkOf(-0, -0)
  assert.ok(Object.is(z.cx, 0) && Object.is(z.cz, 0))
  const near = chunksWithin(-1, -1, 80)
  assert.deepEqual(near[0], { cx: -1, cz: -1, d: 0 })
  for (const c of near) assert.ok(c.d <= 80)
})

// Neighbours across zero and far out, in every quadrant.
const PAIRS = [[-1, -1], [-1, 0], [0, -1], [2, 1], [-3, 2], [1, 3], [5, 12], [-20, -7], [40, -60], [-300, 250]]

test('shared chunk edges are bit-identical (heights, normals, carve), every LOD pair', () => {
  for (const [cx, cz] of PAIRS) for (const sa of STEPS) for (const sb of [sa, 8]) {
    const a = sampleChunk(cx, cz, { step: sa }), east = sampleChunk(cx + 1, cz, { step: sb }), south = sampleChunk(cx, cz + 1, { step: sb })
    const ratio = sb / sa
    for (let jb = 0; jb < east.n; jb++) {
      const ka = (jb * ratio) * a.n + a.n - 1, kb = jb * east.n
      assert.ok(Object.is(a.heights[ka], east.heights[kb]), `E ${cx},${cz} ${sa}/${sb} row ${jb}`)
      assert.ok(Object.is(a.carve[ka], east.carve[kb]))
      for (let q = 0; q < 3; q++) assert.ok(Object.is(a.normal[3 * ka + q], east.normal[3 * kb + q]))
      const kc = (a.n - 1) * a.n + jb * ratio, kd = jb
      assert.ok(Object.is(a.heights[kc], south.heights[kd]), `S ${cx},${cz} ${sa}/${sb} col ${jb}`)
      for (let q = 0; q < 3; q++) assert.ok(Object.is(a.normal[3 * kc + q], south.normal[3 * kd + q]))
    }
  }
})

test('revisit: a chunk is the same alone, after 50 others, and after a fresh import', async () => {
  const alone = chunkHash(sampleChunk(3, 7))
  const neg = chunkHash(sampleChunk(-4, -9, { step: 2 }))
  for (let k = 0; k < 50; k++) sampleChunk(-k, k * 3 - 40, { step: 8, normals: false })
  assert.equal(chunkHash(sampleChunk(3, 7)), alone)
  assert.equal(chunkHash(sampleChunk(-4, -9, { step: 2 })), neg)
  const fresh = await import('../src/world/chunk.js?revisit')
  assert.equal(fresh.chunkHash(fresh.sampleChunk(3, 7)), alone)
})

test('generation never calls Math.random; another seed gives another world', () => {
  const original = Math.random
  Math.random = () => { throw new Error('Math.random used') }
  try {
    for (const [cx, cz] of [[3, 7], [-2, 30], [0, -40]]) sampleChunk(cx, cz, { step: 4 })
    biomeAt(-700, 900); biomeAt(4000, -4000)
  } finally { Math.random = original }
  // Outside the rings the relief is seeded; inside, the drawn mountains are kept.
  assert.notEqual(chunkHash(sampleChunk(-40, 40, { step: 8, seed: 1 })), chunkHash(sampleChunk(-40, 40, { step: 8, seed: 2 })))
  assert.equal(worldHeight(-30, 20, 1), worldHeight(-30, 20, 2))
})

test('seeded primitives: stable values, independent streams, continuous across zero', () => {
  assert.equal(hash32(1, 2, 3), hash32(1, 2, 3))
  assert.notEqual(hash32(1, 2, 3), hash32(3, 2, 1))
  assert.notEqual(hash32(-1, 0), hash32(0, -1))
  const a = rngFor(WORLD_SEED, SALT.jizo, -2, 5), b = rngFor(WORLD_SEED, SALT.trees, -2, 5)
  assert.notEqual(a(), b())
  const c = rngFor(WORLD_SEED, SALT.jizo, -2, 5)(); assert.equal(c, rngFor(WORLD_SEED, SALT.jizo, -2, 5)())
  for (let x = -2; x <= 2; x += .001) assert.ok(Math.abs(noise2(7, 1, x + .001, .3) - noise2(7, 1, x, .3)) < .01)
  assert.equal(CHUNK, 64)
})
