import { range } from './geometry.js'
import { patch } from './materials.js'
import { bamboo, broadleaf, shrub } from './trees.js'
import { copse } from './woodland.js'
import { litter, panicle, sunflower, wildPatch } from './flowers.js'

function farmhouse(ctx, materials) {
  const rng = ctx.random(680814)
  const bed = patch(ctx, materials, 'kawase')
  // Leave the laundry line, pump, signs and bus stop clear.
  broadleaf(ctx, bed, rng, -19.27, -4.51, 4.86, 2.41, .13, { tint: 0xe1e3c1, lean: .47 })
  broadleaf(ctx, bed, rng, -3.68, -19.34, 4.21, 1.88, .104,
    { maple: true, tilt: .54, tint: 0xddeeb4, low: .39 })
  broadleaf(ctx, bed, rng, -14.03, -3.52, 2.94, 1.27, .091,
    { blossom: panicle, tint: 0xc2dff0, lean: .19, low: .16 })
  broadleaf(ctx, bed, rng, -17.31, -21.85, 10.94, 4.84, .267,
    { low: .5, tint: 0xe7ecbf, tilt: -.51 })
  for (const [x, z, h] of [[-21.91, -22.77, 11.92], [-19.96, -22.62, 9.83]]) {
    copse(ctx, bed, rng, x, z, h, true, 'garden')
  }
  for (let i = 0; i < 15; ++i) {
    const x = -22.77 + (i % 4) * .81 + rng() * .34
    const z = -18.24 - Math.floor(i / 4) * .92 + rng() * .29
    bamboo(ctx, bed, rng, x, z, range(rng, 6.34, 9.91))
  }
  for (const [x, z, w, h] of [
    [-21.1, -4.04, 1.24, 2.04], [-18.02, -3.81, .99, 1.75],
    [-16.93, -3.34, .61, 1.62], [-14.54, -3.41, .78, 1.36],
    [-13.33, -3.46, .91, 2.14], [-11.32, -3.56, .88, 1.34],
    [-9.58, -3.32, .69, 1.74], [-11.88, -3.46, .47, .68],
    [-15.56, -3.26, .47, .72], [-3.78, -10.02, .92, 1.77],
    [-3.71, -11.39, .76, 1.37], [-3.44, -15.82, .7, 1.59],
    [-3.86, -21.34, .91, 2.39], [-3.76, -22.74, .82, 2.09],
    [-6.87, -23.34, .82, 1.75], [-17.03, -20, 1.17, 2.1]
  ]) shrub(ctx, bed, rng, x, z, w, h, rng() < .5 ? 0xe9e7cb : 0xc3dece)
  for (const x of [-21.42, -19.9, -19.72, -19.36, -16.4, -15.9, -11.86]) {
    wildPatch(ctx, bed, rng, x, -2.52, .12, range(rng, .21, .51), 5)
  }
  for (const z of [-22.9, -21.84, -19.94, -18.63, -15.77, -14.93, -13.82, -9.47]) {
    wildPatch(ctx, bed, rng, -2.55, z, .086, range(rng, .16, .43), 6, rng() < .54 ? 12 : 13)
  }
  for (let i = 0; i < 18; i++) {
    wildPatch(ctx, bed, rng, range(rng, -22.78, -19.47), range(rng, -22.77, -18.22),
      .33, range(rng, .13, .58), 5, i % 4 ? 11 : 13)
  }
  litter(ctx, bed, rng, -20.46, -19.92, 2.6, 3.87, 121)
  litter(ctx, bed, rng, -3.66, -18.87, 1.22, 4.91, 71)
  litter(ctx, bed, rng, -17.11, -3.62, 5.58, 1.07, 89)
  bed.finish()
}

function shop(ctx, materials) {
  const bed = patch(ctx, materials, 'morita')
  const rng = ctx.random(551030)
  broadleaf(ctx, bed, rng, 15.94, -12.64, 5.81, 2.59, .123,
    { low: .32, tilt: -.7, tint: 0xb8e1e2 })
  broadleaf(ctx, bed, rng, 29.26, -8.65, 6.73, 3.27, .176, { lean: .73, tint: 0xf2fac7 })
  for (const [x, z, h, cedar] of [
    [16.63, -17.69, 9.86, true], [19.16, -17.8, 12.61, true], [21.33, -18.18, 9.79, true],
    [27.8, -17.68, 8.12, false], [30.46, -16.17, 7.76, false]
  ]) copse(ctx, bed, rng, x, z, h, cedar, 'garden')
  for (let i = 0; i < 12; i++) {
    const h = range(rng, 1.04, 2.16)
    shrub(ctx, bed, rng, 15.37 + rng() * .84, -5.53 - i * 1.02, h * .59, h, 0xe3e7cd, 13)
  }
  for (let i = 0; i < 10; i++) {
    shrub(ctx, bed, rng, 30.17 + rng() * .68, -5.06 - 1.34 * i, 1.15, range(rng, 1.31, 2.45))
  }
  for (const [x, z] of [[27.54,-4.73],[28.07,-4.99],[28.65,-4.52],[29.19,-4.76]]) {
    sunflower(ctx, bed, rng, x, z, range(rng, 1.17, 2.09), range(rng, .052, .086),
      range(rng, .73, 2.29), range(rng, -.43, .15))
    wildPatch(ctx, bed, rng, x, z, .26, .46, 8)
  }
  for (let i = 0; i < 14; ++i) {
    wildPatch(ctx, bed, rng, i % 2 ? 16.64 : 29.72, -5.22 - .91 * i, .39,
      range(rng, .15, .32), 8, i % 5 ? 11 : 12)
  }
  litter(ctx, bed, rng, 16.24, -9.14, 1.29, 5.57, 106)
  litter(ctx, bed, rng, 29.52, -8.37, 1.95, 5.29, 118)
  bed.finish()
}

function farmsteads(ctx, materials) {
  // Rotate each garden with its house. Grow a loose windbreak behind the
  // building, a smaller tree at one corner, and leave the front path open.
  const quadrants = new Map()
  for (const [index, lot] of ctx.hamlet.entries()) {
    const quadrant = (lot.x < 0 ? 0 : 1) + (lot.z < 0 ? 0 : 2)
    if (!quadrants.has(quadrant)) quadrants.set(quadrant, patch(ctx, materials, 'homesteads-' + quadrant))
    const bed = quadrants.get(quadrant)
    const rng = ctx.random(1960 + index)
    const c = Math.cos(lot.rotation), s = Math.sin(lot.rotation)
    const world = (x, z) => [lot.x + x * c + z * s, lot.z - x * s + z * c]
    const side = rng() < .5 ? 1 : -1
    for (let i = 0; i < 5; ++i) {
      const [x, z] = world(5.63 - i * 2.81 + rng() * .46, -4.85 - rng() * .64)
      if (ctx.fieldEdge(x, z) > -.06) continue
      const evergreen = rng() > .38
      copse(ctx, bed, rng, x, z, range(rng, 7.19, evergreen ? 13.37 : 10.1), evergreen, 'garden')
    }
    const [x, z] = world(side * 6.44, 1.57)
    copse(ctx, bed, rng, x, z, range(rng, 4.41, 7.63), false, 'garden')
    for (let i = 0; i < 12; i++) {
      const [x, z] = world((i % 2 ? 1 : -1) * (6.21 + rng() * .62), i * .85 - 4.73)
      if (ctx.fieldEdge(x, z) > -.04 || rng() < .22) continue
      shrub(ctx, bed, rng, x, z, range(rng, .79, 1.4), range(rng, .83, 2.37), 0xcbdeb0, 8)
    }
  }
  for (const bed of quadrants.values()) bed.finish()
}

export function gardens(ctx, materials) {
  farmhouse(ctx, materials)
  shop(ctx, materials)
  farmsteads(ctx, materials)
}
