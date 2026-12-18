import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tierHeight } from '../src/ridges.js'
import { ground, riverX, pathX, waterLine } from '../src/land.js'
import { meshTierHeight, meshRidgeHeight, ridgeBase } from '../src/world/ridge-field.js'
import { riverCourse, pathCourse, waterLevel, floodLevel, valleyHalfWidth, JOIN, BLEND } from '../src/world/course.js'
import { worldHeight, baseHeight, mountainHeight, carveDepth, HOME, CARVE } from '../src/world/height.js'
import { WORLD_SEED } from '../src/world/seed.js'

const SEEDS = [WORLD_SEED, 1, 0x7fffffff]

test('ridge field copy matches ridges.js tierHeight bit for bit', () => {
  for (let k = 0; k < 6000; k++) {
    const x = (k * 37.77) % 3000 - 1500, z = (k * 91.13) % 3000 - 1500
    for (let t = 0; t < 4; t++) assert.ok(Object.is(meshTierHeight(t, x, z), tierHeight(t, x, z)), `tier ${t} at ${x},${z}`)
  }
})

test('village valley is untouched: worldHeight === ground for |z| <= 68 inside HOME', () => {
  for (const seed of SEEDS)
    for (let z = -68; z <= 68; z += 1.37) for (let x = HOME.x0; x <= HOME.x1; x += 1.91)
      assert.ok(Object.is(worldHeight(x, z, seed), ground(x, z)), `${x},${z}`)
})

test('the exit is carved only near the river; HOME hills off the corridor stay ground', () => {
  for (const z of [80, 110, 150, -110, -150]) {
    const r = riverCourse(z)
    assert.ok(carveDepth(r, z) > 0 || worldHeight(r, z) < waterLevel(z), `river carved at ${z}`)
    for (const x of [-150, -120, 120, 150]) assert.ok(Object.is(worldHeight(x, z), ground(x, z)), `${x},${z}`)
  }
})

test('river and lane: identical to the village inside JOIN, C¹ through the blend', () => {
  for (let z = -JOIN; z <= JOIN; z += .5) {
    assert.ok(Object.is(riverCourse(z), riverX(z)))
    assert.ok(Object.is(pathCourse(z), pathX(z)))
  }
  for (const seed of SEEDS) for (const f of [riverCourse, pathCourse]) for (const sign of [1, -1]) {
    let prevSlope = null
    for (let a = JOIN - 5; a <= 1600; a += .5) {
      const z = sign * a, h = .05
      const slope = (f(z + h, seed) - f(z - h, seed)) / (2 * h)
      assert.ok(Math.abs(f(z + .5 * sign, seed) - f(z, seed)) < .5, `${f.name} jump near ${z}`)
      if (prevSlope !== null) assert.ok(Math.abs(slope - prevSlope) < .05, `${f.name} kink near ${z} seed ${seed}`)
      prevSlope = slope
    }
  }
})

test('lane keeps to the west bank, on the valley floor', () => {
  for (const seed of SEEDS) for (let a = BLEND; a <= 20000; a += 3.7) for (const z of [a, -a]) {
    const gap = riverCourse(z, seed) - pathCourse(z, seed)
    assert.ok(gap >= 6.5, `lane too close at ${z}: ${gap}`)
    assert.ok(gap + 3 <= valleyHalfWidth(z, seed), `lane off the floor at ${z}`)
  }
})

test('flood datum: 0 inside the village, continuous at its ends', () => {
  for (let z = -70; z <= 70; z += .5) assert.ok(Math.abs(floodLevel(z)) < 1e-12)
  for (const z of [70, -70]) assert.ok(Math.abs(floodLevel(z * 1.001) - floodLevel(z)) < 1e-3)
})

test('water: bed under the surface, banks above it, far up- and downstream', () => {
  assert.equal(waterLevel(10), waterLine(10))
  for (const seed of SEEDS) for (let a = 80; a <= 30000; a += 97) for (const z of [a, -a]) {
    const x = riverCourse(z, seed)
    assert.ok(worldHeight(x, z, seed) < waterLevel(z) - .1, `dry bed at ${z}`)
    assert.ok(worldHeight(x - 9, z, seed) > waterLevel(z) + .2, `flooded west bank at ${z}`)
    assert.ok(floodLevel(z) - waterLevel(z) >= .189 - 1e-9)
    if (a >= 250) assert.ok(Math.abs(floodLevel(z) - waterLevel(z) - .5) < 1e-9)
  }
})

test('continuous: no step over 1 m per 0.25 m anywhere outside the village', () => {
  // Lines through the seam band, the exit, the ring rims (where the drawn
  // mesh jumps up to ~55 m) and the far field, in all four quadrants.
  const lines = [[-300, 140, 300, 140], [-300, 175, 300, 175], [-191, -300, -191, 300], [0, 152, 0, 2500],
    [0, -152, 0, -2500], [-2000, 300, -300, 2000], [-1800, -200, -200, -1800], [250, -2600, 2600, -250],
    [-761 * Math.sin(218 * Math.PI / 180) * .9, 761 * Math.cos(218 * Math.PI / 180) * .9,
      -761 * Math.sin(218 * Math.PI / 180) * 1.1, 761 * Math.cos(218 * Math.PI / 180) * 1.1]]
  for (const [x0, z0, x1, z1] of lines) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / .25)
    let prev = worldHeight(x0, z0)
    for (let i = 1; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n, y = worldHeight(x, z)
      assert.ok(Math.abs(y - prev) < 1, `step ${y - prev} at ${x.toFixed(1)},${z.toFixed(1)}`)
      prev = y
    }
  }
})

test('mountains: equal to the drawn mesh away from rims and the carve', () => {
  // Inner part of each tier's top, well off the river: within 1 mm.
  let checked = 0
  for (let k = 0; k < 8000; k++) {
    const az = k * 2.39996, d = 250 + (k * 7.3) % 650
    const x = d * Math.sin(az), z = -d * Math.cos(az)
    if (Math.abs(x - riverCourse(z)) < 400 || carveDepth(x, z) !== 0) continue
    const r = ridgeBase(x, z)
    if (r.y !== r.mesh || d > 900) continue // beyond: far blend behind the outer crest
    assert.ok(Math.abs(mountainHeight(x, z) - meshRidgeHeight(x, z)) < .001)
    checked++
  }
  assert.ok(checked > 500, `only ${checked} samples`)
})

test('finite everywhere, negative and huge coordinates included', () => {
  for (const [x, z] of [[-0, -0], [-.5, -.5], [-1e4, 3e4], [5e5, -5e5], [-123456.7, -98765.4], [151, 152], [-151, -151], [192, -192]]) {
    for (const seed of SEEDS) {
      const y = worldHeight(x, z, seed)
      assert.ok(Number.isFinite(y), `${x},${z}`)
      assert.ok(Number.isFinite(baseHeight(x, z, seed)))
    }
  }
  assert.ok(Object.is(worldHeight(-0, 0), worldHeight(0, -0)))
  assert.equal(CARVE[0], 68)
})
