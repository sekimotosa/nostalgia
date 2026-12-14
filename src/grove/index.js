import { range } from './geometry.js'
import { gardens } from './garden.js'
import { woodland } from './woodland.js'
import { makeMaterials, patch } from './materials.js'
import { broadleaf, shrub } from './trees.js'
import { litter, sunflower, wildPatch } from './flowers.js'

function riverbend(ctx, mats) {
  const bed = patch(ctx, mats, 'levee')
  broadleaf(ctx, bed, ctx.random(19770807), -2.93, 19.19, 8.92, 4.7, .196,
    { hero: true, tint: 0xf6ffc9 })
  broadleaf(ctx, bed, ctx.random(122), 9.46, 10.3, 3.88, 2.38, .121,
    { tilt: .43, lean: -.33, tint: 0xd7f8eb })
  const rng = ctx.random(730814)
  for (const plant of [
    [-2.78, 18.45, 1.59, .076, 1.04, -.13],
    [-2.51, 18.09, 1.91, .068, .65, .046],
    [-2.34, 17.72, 1.09, .052, .98, -.25],
    [-2.07, 17.98, .85, .039, .77, -.27],
    [-2.86, 18.18, .94, .051, 1.84, -.48]
  ]) sunflower(ctx, bed, rng, ...plant)
  for (const [x, z, w, h] of [
    [-4.34, 19.64, .81, .71], [-4.79, 22, .94, 1.07], [-3.67, 22.85, .73, .96],
    [9.74, 8.91, .97, 1.08], [9.38, 10.61, .66, .67], [9.81, 12.31, .62, .81],
    [9.39, 13.01, .83, 1.22], [9.68, 17.89, .69, .96]
  ]) shrub(ctx, bed, rng, x, z, w, h)
  bed.finish()

  const verge = patch(ctx, mats, 'wildflowers')
  for (const [x, z, size, h, n, tile, tails] of [
    [-2.61, 19.73, .52, .54, 17, 11, 8], [-3.47, 19.84, .77, .47, 17, 11, 3],
    [-2.08, 18.72, .37, .39, 11, 13, 2], [-2.6, 17.73, .59, .36, 16, 12, 4],
    [-3.2, 17.29, .75, .49, 13, 11, 2], [1.89, 18.4, .49, .43, 8, 12, 5],
    [1.82, 16.7, .29, .36, 7, 12, 2], [1.54, 21.9, .34, .48, 8, 13, 3],
    [9.21, 10.7, .72, .43, 12, 13, 3], [9.14, 13.43, .65, .48, 16, 12, 3]
  ]) wildPatch(ctx, verge, rng, x, z, size, h, n, tile, tails)
  wildPatch(ctx, verge, rng, -2.17, 20.02, .32, .67, 12, 11, 9)
  litter(ctx, verge, rng, -2.87, 19.36, 2.15, 2.73, 110)
  litter(ctx, verge, rng, -.37, 18.93, 1.67, 2.41, 24)
  verge.finish()
}

function roadside(ctx, mats) {
  const rng = ctx.random(70903)
  for (const sign of [-1, 1]) {
    const bed = patch(ctx, mats, sign < 0 ? 'north' : 'south')
    const alongRoad = sign < 0 ? [-27.1, -52.93] : [38.52, 60.1]
    const alongWater = sign < 0 ? [-17.36, -43.72] : [32.71, 48.24]
    const trees = [
      ...alongRoad.map(z => [ctx.pathX(z) - ctx.pathRadius(z) - .54, z]),
      ...alongWater.map(z => [ctx.riverX(z) + 3.47, z]),
      [sign * 42.4, ctx.crossZ(sign * 42.4) + 2.46]
    ]
    for (const [x, z] of trees) {
      const h = range(rng, 4.79, 7.53)
      broadleaf(ctx, bed, rng, x, z, h, h * range(rng, .44, .65), h * .026,
        { detail: false, tilt: .24, lean: -.45, low: .41 })
      for (let i = 0; i < 3; ++i) {
        const px = x + range(rng, -.26, .24), pz = z + range(rng, -1.3, 1.45)
        if (ctx.fieldEdge(px, pz) > -.11 || Math.abs(pz - ctx.crossZ(px)) < 2.14) continue
        shrub(ctx, bed, rng, px, pz, range(rng, .43, .92), range(rng, .54, 1.43), 0xddf3d2, 10)
      }
    }
    for (let i = 0; i < 14; ++i) {
      const z = range(rng, 5.2, 63.84) * sign
      if (sign > 0 && z > 8 && z < 20) continue
      shrub(ctx, bed, rng, ctx.riverX(z) + range(rng, 3.02, 3.47), z, range(rng, .44, 1.21),
        range(rng, .53, 1.44), rng() > .44 ? 0xc2e3e5 : 0xe7ecc4, 8)
    }
    bed.finish({ shadowDistance: 29 })
  }

  const blooms = patch(ctx, mats, 'wayside')
  for (let i = 0; i < 87; ++i) {
    const z = range(rng, -57.4, 61.6), side = rng() < .53 ? -1 : 1
    if (Math.abs(z) < 3.6 || (z < 0 && z > -23.6 && side < 0)) continue
    const x = ctx.pathX(z) + side * (ctx.pathRadius(z) + range(rng, .22, .61))
    if (ctx.fieldEdge(x, z) > -.17 || (side < 0 && Math.abs(z - 35) < 1.21)) continue
    wildPatch(ctx, blooms, rng, x, z, range(rng, .13, .29), range(rng, .22, .59),
      4 + Math.floor(rng() * 7), i % 3 ? 12 : 13, i % 5 ? 0 : 2)
  }
  for (let i = 0; i < 32; ++i) {
    const x = range(rng, -54, 54)
    if (x > -24 && x < 12) continue
    const z = ctx.crossZ(x) + (i % 2 ? -2.24 : 2.27)
    wildPatch(ctx, blooms, rng, x, z, .26, range(rng, .17, .43), 9, i % 3 ? 11 : 12)
  }
  blooms.finish()
}

export function buildGrove(ctx) {
  const mats = makeMaterials(ctx)
  riverbend(ctx, mats)
  gardens(ctx, mats)
  roadside(ctx, mats)
  woodland(ctx, mats)
}
