import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { fieldEdge, ground, paddyLevel, riverX, riverRadius } from '../src/land.js'

// The paddy water is a flat sheet at paddyLevel on a .9 m grid; its shader
// drops pixels where the interpolated fieldEdge is below -.3 (water/paddy.js).
// Wherever it still draws outside a paddy, the ground must stand above the
// sheet, or the sheet shows through as a slab of water (REF_INFO4 川のふち).
test('the paddy sheet never lies over the stream bank', () => {
  let bad = []
  for (let z = -66; z < 66; z += .23) for (let x = -55; x < 55; x += .23) {
    const e = fieldEdge(x, z)
    if (e < -.3 || e > 0) continue
    if (ground(x, z) < paddyLevel - .004) bad.push([x.toFixed(2), z.toFixed(2), e.toFixed(2)])
  }
  assert.ok(bad.length === 0, `sheet over low ground at ${JSON.stringify(bad.slice(0, 5))} (${bad.length})`)
  // The stream's edge, below the sheet, is well outside the cut.
  for (let z = -60; z < 60; z += 1.7)
    for (const s of [-1, 1]) assert.ok(fieldEdge(riverX(z) + s * (riverRadius(z) + .4), z) < -.3)
})
