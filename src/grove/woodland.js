import { Color, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three'
import { Batch, along, polar, range, rgb, spray, stem, tau, vec } from './geometry.js'
import { patch } from './materials.js'
import { broadleaf } from './trees.js'
import { random, smooth, noise } from '../land.js'
import { surfaceHeight, forestMap, MAP_SPAN, MAP_SIZE } from '../ridges.js'
import { bakeImpostors } from './impostor-bake.js'
import { impostorField } from './impostor.js'

// Village windbreaks are seen from below. Run a short, woody limb through
// the crown, then distribute smaller sprays along and to either side of it.
// On cedars the lowest boughs sag, with pendent side shoots and a rising tip.
// The outer two rows of woodland use fewer forks, but still have a folded
// midrib on every spray, so that turning sideways never loses a whole limb.
function bough(bed, base, a, ray, width, roll, color, k, radius, cedar, village, index) {
  const length = ray.length()
  const side = polar(a + Math.PI / 2, 1)
  const fork = ray.clone().multiplyScalar(.49)
  fork.y += length * (cedar ? -.11 * (1 - k) : .11)
  const elbow = base.clone().add(fork)
  const solid = village || index % 5 === 0
  if (solid) {
    const thick = radius * (cedar ? .16 : .25) * (1 - .84 * k)
    stem(bed.wood, [base, elbow], [thick, thick * .38], rgb(0xab9271), 3,
      { phase: roll, baseAO: .52 })
  }
  const span = Math.min(width, length * 1.18)
  const branch = (origin, direction, w, rotation, light, tile) => {
    spray(bed.leaf, tile, origin, direction, w, color.clone().multiplyScalar(light),
      rotation, { fold: w * .19, flex: .04, lift: 1.12 })
  }
  const tilt = Math.sin(roll)
  if (cedar) {
    if (!village) {
      branch(base, ray, span, tilt * 1.12, 1, 6)
      return
    }
    // Older lateral sprays point down, the younger ones point up and out.
    const tip = ray.clone().sub(fork)
    tip.y += length * (.04 + .12 * k)
    branch(elbow, tip, span * .64, tilt * .7, 1.09, 6)
    for (const s of [-1, 1]) {
      const start = along(base, elbow, .46 + s * .2 * tilt)
      const lateral = ray.clone().multiplyScalar(.5).addScaledVector(side, s * .32 * span)
      lateral.y += length * (-.24 + .29 * k + .12 * s * tilt)
      branch(start, lateral, span * .66, s * .93 + .39 * tilt, .92 + s * tilt * .1, 6)
    }
  } else {
    // Stagger the shoots along the limb to break up the canopy in profile.
    for (const s of [-1, 1]) {
      const start = solid ? along(base, elbow, .54 + s * .28) : base
      const outer = ray.clone().multiplyScalar(solid ? .63 : .84).addScaledVector(side, s * span * .27)
      outer.y += length * (s * .18 + tilt * .14)
      branch(start, outer, span * .7, s * .73 + tilt, 1 + .11 * s, s < 0 ? 4 : 5)
    }
    if (village) {
      const outer = ray.clone().sub(fork).addScaledVector(side, tilt * .29 * span)
      outer.y += length * .29
      branch(elbow, outer, span * .63, tilt * .7, 1.16, index % 3)
    }
  }
}

// A complete 3D tree at the forest edge and around the secondary farmsteads.
// A dark, denser lower crown avoids a row of brightly lit trunks in the distance.
export function copse(ctx, bed, rng, x, z, height, conifer, kind = 'edge') {
  const village = kind === 'garden', model = kind === 'model'
  const root = vec(x, ctx.ground(x, z) - .09, z)
  const top = root.clone().add(polar(rng() * tau, height * rng() * (conifer ? .042 : .13), height))
  const radius = height * (conifer ? .014 : .024)
  const tint = rgb(conifer ? 0xc7d7da : (rng() < .53 ? 0xe1f6d2 : 0xd1e7ef), range(rng, .61, 1.02))
  const lower = range(rng, .13, .33)
  stem(bed.wood, [root, along(root, top, lower), along(root, top, conifer ? .97 : .78)],
    [radius * 1.28, radius, radius * .05], rgb(0xcab794), village ? 11 : model ? 7 : 5, { baseAO: .28 })
  if (village) {
    const atHeight = h => {
      const t = (h + .09) / height
      const p = along(root, top, t)
      p.radius = t <= lower ? radius * (1.28 - .28 * t / lower)
        : radius * Math.max(.05, 1 - .95 * (t - lower) / ((conifer ? .97 : .78) - lower))
      return p
    }
    ctx.trunks.push({ x, z, radius, atHeight })
    ctx.block(x, z, radius * 2, radius * 2)
  }
  const count = (conifer ? 40 : 23) * (village || model ? 2 : 1)
  const spread = height * (conifer ? range(rng, .13, .22) : range(rng, .34, .55))
  // Keep the six models shared between the outer forest and its baked atlas
  // unchanged. These trees always stand outside the walkable valley.
  if (conifer && model) {
    const base = along(root, top, lower - .034)
    const crown = top.clone().sub(base)
    for (let i = 0; i < 3; ++i) {
      spray(bed.leaf, 6, base, crown, spread * 1.67,
        tint.clone().multiplyScalar(.69), i * 1.047, { lift: 1.1 })
    }
  }
  for (let i = 0; i < count; ++i) {
    const a = i * 2.39996, k = i / count
    const base = along(root, top, conifer ? lower + (.95 - lower) * k : lower + (.81 - lower) * k)
    const l = spread * (conifer ? (1 - k) ** .67 : 1 - k ** 4) * range(rng, .68, 1.16)
    const direction = polar(a, l, height * (conifer ? range(rng, -.06, .086) + .057 * k : range(rng, .07, .26)))
    const color = tint.clone().multiplyScalar(.43 + .85 * k)
    // Keep the scene RNG sequence identical down to the last garden shrub.
    const width = direction.length() * range(rng, .81, 1.24), roll = rng() * tau
    if (model) {
      spray(bed.leaf, conifer ? 6 : 4 + (i % 2), base, direction, width, color, roll,
        { arch: !conifer ? .36 : 0, flex: .042, lift: 1.35 })
    } else {
      bough(bed, base, a, direction, width, roll, color, k, radius, conifer, village, i)
    }
  }
  return root
}

// ---------------------------------------------------------------------------
// The forest beyond the first two rows: instances of a few baked variants.
// Within GEOMETRY metres of the eye they are real instanced geometry with the
// grove materials; further out, octahedral impostors baked from the very same
// meshes (impostor*.js) dither in over the last FADE metres.
export const GEOMETRY = 64, FADE = 12
const bench = { ground: () => 0, trunks: [], block() {}, random }
export const parts = make => { const b = { wood: new Batch(), leaf: new Batch(), petal: new Batch() }; make(b); return b }
// Sugi plantation trees: dense narrow cones, the trunk bare below.
// Broadleaf: konara/kunugi-like secondary woodland, and the woodland copse.
export const VARIANTS = [
  { name: 'sugi-a', cedar: true, height: 20, make: b => copse(bench, b, random(31), 0, 0, 20, true, 'model') },
  { name: 'sugi-b', cedar: true, height: 23, make: b => copse(bench, b, random(57), 0, 0, 23, true, 'model') },
  { name: 'sugi-c', cedar: true, height: 17, make: b => copse(bench, b, random(83), 0, 0, 17, true, 'model') },
  { name: 'nara', cedar: false, height: 12, make: b => broadleaf(bench, b, random(301), 0, 0, 12, 6.4, .27, { detail: false, tint: 0xd7eed5, low: .36 }) },
  { name: 'kunugi', cedar: false, height: 10.5, make: b => broadleaf(bench, b, random(977), 0, 0, 10.5, 5.6, .24, { detail: false, tint: 0xeaffce, low: .3 }) },
  { name: 'zoki', cedar: false, height: 10, make: b => copse(bench, b, random(4242), 0, 0, 10, false, 'model') }
]
const CEDARS = [0, 1, 2], BROADLEAVES = [3, 4, 5]

// Heights of the coarse forest map, for the line of sight test.
function sightline(map) {
  const n = MAP_SIZE, cell = MAP_SPAN / n, h = map.heights
  const at = (x, z) => {
    const fx = Math.min(n - 1.001, Math.max(0, (x + MAP_SPAN / 2) / cell - .5))
    const fz = Math.min(n - 1.001, Math.max(0, (z + MAP_SPAN / 2) / cell - .5))
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j
    const g = (a, b) => { const v = h[(j + b) * n + i + a]; return Number.isFinite(v) ? v : -50 }
    return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - w) + (g(0, 1) * (1 - u) + g(1, 1) * u) * w
  }
  const eyes = [[0, 22], [0, -55], [-48, 0], [48, 0], [0, 60], [-40, -50], [40, 50]]
  return (x, y, z) => eyes.some(([ex, ez]) => {
    const ey = 1.4, steps = 28
    for (let k = 1; k < steps; k++) {
      const t = k / steps
      const px = x + (ex - x) * t, pz = z + (ez - z) * t
      if (Math.max(Math.abs(px) - 57, Math.abs(pz) - 68) < 0) return true
      if (y + (ey - y) * t < at(px, pz) - .5) return false
    }
    return true
  })
}

export function plant(ctx, models) {
  const rng = random(9071)
  const map = forestMap()
  const visible = sightline(map)
  const out = []
  const first = (ctx.low ? 4.74 : 4.1) * 2 + 1
  const dense = ctx.low ? 1.35 : 1
  let tested = 0
  for (let d = 58; d < 1400;) {
    const s = dense * 3.5 * (1 + Math.max(0, d - 160) / 520)
    const n = Math.floor(2 * Math.PI * d / s)
    const phase = rng()
    for (let k = 0; k < n; k++) {
      const az = (k + phase + (rng() - .5) * .8) / n * tau
      const dd = d + (rng() - .5) * s * .9
      const x = dd * Math.sin(az), z = -dd * Math.cos(az)
      const inner = Math.max(Math.abs(x) - 57, Math.abs(z) - 68)
      if (inner < first) continue
      const { y } = surfaceHeight(x, z)
      if (!Number.isFinite(y)) continue
      const [cedarStand, density, bare, young] = map.sample(x, z)
      if (rng() > density) continue
      const cedar = rng() < (cedarStand > .5 ? .94 : .07)
      const variant = cedar ? CEDARS[Math.floor(rng() * 3)] : BROADLEAVES[Math.floor(rng() * 3)]
      const belt = smooth(150, 40, inner)
      let height = cedar ? range(rng, 14, 21) - 3 * belt : range(rng, 8, 13) - belt
      if (cedar && young > .5) height *= range(rng, .45, .65)
      // A low gap where the path and stream run out of the valley.
      if (Math.abs(z) > 68 && Math.abs(x) < 60) height *= .62 + .38 * smooth(4, 29, Math.abs(x + 3))
      height *= .85 + .3 * (noise(x * .05, z * .05) * .5 + .5)
      tested++
      if (dd > 140 && !visible(x, y + height * .75, z)) continue
      const tint = (cedar ? range(rng, .8, 1.08) : range(rng, .82, 1.2)) * (1 - .25 * bare)
      out.push(x, y - .12, z, height / models[variant].height, rng() * tau, variant, tint, rng())
    }
    d += s * .92
  }
  let cedars = 0
  for (let i = 5; i < out.length; i += 8) cedars += out[i] < 3
  console.info(`forest: ${out.length / 8} trees placed (${tested} on stocked ground), ${(100 * cedars / (out.length / 8)).toFixed(0)}% sugi`)
  return new Float32Array(out)
}

// The free camera can travel past the valley. A disc of radius GEOMETRY
// intersects at most 3 x 3 cells. Sum the nine largest cells per variant
// for a safe bound on instance count without allocating the entire forest.
export function forestGrid(trees, variants) {
  const cells = new Map()
  const key = (x, z) => x + z * 1024
  for (let i = 0; i < trees.length / 8; i++) {
    const o = i * 8
    const id = key(Math.floor(trees[o] / GEOMETRY), Math.floor(trees[o+2] / GEOMETRY))
    if (!cells.has(id)) cells.set(id, { ids: [], counts: new Uint32Array(variants) })
    const cell = cells.get(id)
    cell.ids.push(i)
    cell.counts[trees[o+5]]++
  }
  const sizes = [...cells.values()]
  const capacity = Array.from({ length: variants }, (_, v) =>
    Math.max(1, sizes.map(c => c.counts[v]).sort((a,b) => b-a).slice(0,9).reduce((a,b) => a+b,0)))
  function visit(position, add) {
    const x = Math.floor(position.x / GEOMETRY), z = Math.floor(position.z / GEOMETRY)
    for (let i = x-1; i <= x+1; i++) for (let j = z-1; j <= z+1; j++) {
      const cell = cells.get(key(i,j))
      if (!cell) continue
      for (const id of cell.ids) {
        const o = id * 8, dx = trees[o] - position.x, dz = trees[o+2] - position.z
        if (dx*dx + dz*dz <= GEOMETRY*GEOMETRY) add(o)
      }
    }
  }
  return { capacity, visit }
}

// Real geometry for the trees near the eye, refreshed as the walker moves.
function nearTrees(ctx, materials, models, trees) {
  const grid = forestGrid(trees, models.length)
  const meshes = models.map((m, v) => {
    const capacity = grid.capacity[v]
    return Object.entries(m.parts).filter(([, b]) => b.indices.length).map(([part, b]) => {
      const mesh = new InstancedMesh(b.finish(), materials[part], capacity)
      mesh.name = 'grove/forest/' + m.name + '/' + part
      mesh.castShadow = mesh.receiveShadow = true
      if (materials[part + 'Depth']) mesh.customDepthMaterial = materials[part + 'Depth']
      mesh.frustumCulled = false
      mesh.count = 0
      mesh.visible = false
      mesh.setColorAt(0, new Color(1, 1, 1))
      ctx.scene.add(mesh)
      return mesh
    })
  })
  const matrix = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), tint = new Color()
  const axis = new Vector3(0, 1, 0), last = new Vector3(Infinity, 0, 0)
  ctx.onUpdate((t, dt, camera) => {
    if (camera.position.distanceToSquared(last) < .25) return
    last.copy(camera.position)
    const counts = models.map(() => 0)
    grid.visit(camera.position, o => {
      const v = trees[o + 5]
      p.set(trees[o], trees[o + 1], trees[o + 2])
      q.setFromAxisAngle(axis, trees[o + 4])
      s.setScalar(trees[o + 3])
      matrix.compose(p, q, s)
      tint.setScalar(trees[o + 6])
      for (const mesh of meshes[v]) { mesh.setMatrixAt(counts[v], matrix); mesh.setColorAt(counts[v], tint) }
      counts[v]++
    })
    meshes.forEach((list, v) => list.forEach(mesh => {
      mesh.count = counts[v]
      mesh.visible = counts[v] > 0
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
    }))
  })
}

function forest(ctx, materials) {
  const models = VARIANTS.map(v => ({ ...v, parts: parts(v.make) }))
  const trees = plant(ctx, models)
  nearTrees(ctx, materials, models, trees)
  const pending = [...ctx.ready]
  ctx.ready.push(Promise.all(pending).then(() => {
    const atlas = bakeImpostors(ctx.renderer, models, {
      views: 8, frameHeight: ctx.low ? 64 : 128, leafMap: materials.leaf.map,
      barkTone: new Color(.3, .25, .2)
    })
    console.info(`impostors: baked ${models.length} variants × ${atlas.views}² views into ${atlas.width}×${atlas.height} in ${atlas.ms.toFixed(0)} ms (${(atlas.bytes / 1048576).toFixed(1)} MB)`)
    ctx.forest = { atlas, trees, map: forestMap(), ...impostorField(ctx, atlas, trees, { coverage: !ctx.low, fade: [GEOMETRY - FADE, GEOMETRY] }) }
  }))
}

export function woodland(ctx, materials) {
  const rng = ctx.random(2205)
  const step = ctx.low ? 4.74 : 4.1
  for (let side = 0; side < 4; ++side) {
    const alongX = side < 2, sign = side % 2 ? 1 : -1
    // Tighter culling across the long tree lines, with one bed for both
    // rows at a given position. Keep whole crowns together for shadows.
    const beds = [0,1,2,3].map(i => patch(ctx, materials, 'woodland-' + side + '-' + i))
    const extent = alongX ? 68 : 57
    for (let row = 0; row < 2; row++) {
      const half = (alongX ? 57 : 68) + row * step
      for (let i = -half; i < half; i += step * range(rng, .76, 1.17)) {
        const edge = i + rng() * step
        const bed = beds[edge < -33 ? 0 : edge < 0 ? 1 : edge < 33 ? 2 : 3]
        const dist = extent + row * step + range(rng, .61, 4.31)
        const x = alongX ? edge : dist * sign, z = alongX ? dist * sign : edge
        const conifer = rng() < .49 + .44 * ctx.noise(x * .061, z * .067)
        const gap = alongX ? ctx.smooth(4, 29, Math.abs(x + 3)) : 1
        const stand = 1 + ctx.noise(.047 * edge, side * 19 + 1.2) * .52
        const h = (conifer ? range(rng, 7.2, 16.4) : range(rng, 6.1, 12.9)) *
          (.62 + gap * .38) * stand
        const root = copse(ctx, bed, rng, x, z, h, conifer)
        for (let j = 0; j < 5; j++) {
          const v = polar(j * 2.39, range(rng, 1.2, 3.6), range(rng, 1.3, 4.04))
          // Three-dimensional undergrowth at the player's eye height.
          const color = rgb(0xb2cdb9, range(rng, .45, .99)), roll = rng() * tau
          spray(bed.leaf, 5, root, v, 2.4, color, roll, { arch: .37, lift: 1.07 })
          const low = v.clone().multiplyScalar(.49).add(polar(roll, .95))
          spray(bed.leaf, 4, root, low, 1.71, color, roll + 1.46, { fold: .28, lift: .9 })
        }
      }
    }
    for (const bed of beds) bed.finish({ shadowDistance: 28 })
  }
  forest(ctx, materials)
}
