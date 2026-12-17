import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VARIANTS, parts, plant, GEOMETRY, FADE } from '../src/grove/woodland.js'
import { ground } from '../src/land.js'
import { build, budget } from '../scripts/forest-cards.mjs'

// src/grove/impostor.js drops the card of every tree closer than the fade
// start (GEOMETRY - FADE) to the eye, in the vertex shader. Those cards were
// dithered away entirely before; the real tree must stand there instead, so
// nothing visible is lost: woodland.js nearTrees draws every tree within
// GEOMETRY metres (horizontally) of the eye among those within GEOMETRY + 2
// of the valley box.
test('every impostor dropped near the eye is drawn as a real tree', () => {
  for (const low of [false, true]) {
    const models = VARIANTS.map(v => ({ ...v, parts: parts(v.make) }))
    const trees = plant({ low }, models)
    let dropped = 0
    for (let x = -57; x <= 57; x += 3) for (let z = -68; z <= 68; z += 4) {
      const ey = ground(x, z) + 1.245
      for (let i = 0; i < trees.length / 8; i++) {
        const tx = trees[i * 8], ty = trees[i * 8 + 1], tz = trees[i * 8 + 2]
        if (Math.hypot(tx - x, ty - ey, tz - z) >= GEOMETRY - FADE) continue
        dropped++
        // the eye may move up to .5 m before nearTrees refreshes
        assert.ok(Math.hypot(tx - x, tz - z) + .5 <= GEOMETRY, `tree ${i} from ${x},${z}`)
        assert.ok(Math.max(Math.abs(tx) - 60, Math.abs(tz) - 70, 0) < GEOMETRY + 2, `tree ${i} not in the near list`)
      }
    }
    assert.ok(dropped > 1000, 'the valley edge sees dropped cards')
  }
})

test('the fragment budget drops only the faded-out cards', () => {
  const scene = build()
  const inside = budget(scene, [0, 22, .06, .044])
  assert.equal(inside.hidden, 0)
  assert.equal(inside.after, inside.before)
  const edge = budget(scene, [50, 0, -Math.PI / 2, .05])
  assert.ok(edge.hidden > 0)
  assert.equal(edge.before - edge.after, edge.hidden)
})
