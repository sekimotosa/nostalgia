import {
  along, blade, offset, polar, range, rgb, spray, stem, tau, vec
} from './geometry.js'

const treeBark = rgb(0xfff7e9)
const barkBase = rgb(0xc4ce93)
const leafTints = [0xd7eed5, 0xf8ffdd, 0xd7f0ff, 0xeaffce, 0xc1edfb]

// Return positions along the actual centreline, including its slight lean.
// Other systems can use these to attach insects to the lower trunk.
function centreline(ctx, bed, rng, root, height, radius, hero, tilt, lean) {
  const phase = rng() * tau
  const path = [], radii = []
  const knots = hero
    ? [-.12, .035, .17, .37, .7, 1.15, 1.64, 1.93, 2.11, 2.34, 2.68, 3.2, 3.9, 4.85, 5.7, 6.6, 7.37]
    : [-.09, .025, .06, .18, .27, .35, .47, .60, .74, .84].map(h => h < 0 ? h : h * height)
  for (const h of knots) {
    const t = h / height, lift = Math.max(0, t)
    const drift = Math.min(1, lift * 5) * radius
    path.push(offset(root,
      .59 * drift * Math.sin(t * 10 + phase) + tilt * t * t, h,
      .41 * drift * Math.sin(t * 15 - phase) + lean * t * t))
    radii.push(radius * (1 + .43 * Math.exp(-lift * 39) - .36 * lift
      - .70 * Math.max(0, lift - .19) - .69 * Math.max(0, lift - .59)))
  }
  function anchor(h) {
    let i = 1
    while (i < knots.length - 1 && knots[i] < h) ++i
    const t = Math.min(1, Math.max(0, (h - knots[i - 1]) / (knots[i] - knots[i - 1])))
    const p = along(path[i - 1], path[i], t)
    p.radius = radii[i - 1] * (1 - t) + radii[i] * t
    return p
  }
  stem(bed.wood, path, radii, treeBark, hero ? 29 : 12, {
    baseAO: .41, uv: hero ? .95 : 1.32, phase, rib: .064
  })
  ctx.trunks.push({ x: root.x, z: root.z, radius, atHeight: anchor })
  ctx.block(root.x, root.z, radius * 2, radius * 2)
  // Buttress roots follow the ground profile as they surface and disappear.
  for (let i = 0; i < (hero ? 12 : 6); i++) {
    const a = i * 2.39996 + phase
    const length = range(rng, 2.1, 4.65) * radius
    const base = radius * range(rng, .24, .48)
    const points = [anchor(radius * range(rng, .9, 2.2))]
    for (const t of [.29, .53, .76, 1]) {
      const p = root.clone().add(polar(a + .12 * Math.sin(t * 7), radius * .67 + length * t))
      p.y = ctx.ground(p.x, p.z) + base * (.66 - t * t) - .026
      points.push(p)
    }
    stem(bed.wood, points, [1.45, 1, .73, .49, .13].map(k => base * k), barkBase,
      hero ? 9 : 5, { rib: .065, phase: rng(), baseAO: .38, uv: 2 })
  }
  return anchor
}

// How far each fine branch's joints sway with the wind (the leaves' flex,
// grove/materials.js), keyed by the point objects the shoots and sprays are
// grown from, so whatever grows on a branch tip moves with it.
const flexAt = new WeakMap()
const swayOf = point => flexAt.get(point) ?? .004

// Thin branches bend: their tips whip in the gusts and, in a strong wind,
// lean downwind (REF_INFO4 強風). The joint with the limb stays put; the
// fork in the middle moves as little as the shoots grown there.
function fineBranch(bed, rng, a, b, radius) {
  const mid = along(a, b, .49).add(polar(tau * rng(), radius * 2.5, range(rng, -.11, .1)))
  const reach = a.distanceTo(b), thin = 1 - Math.min(1, radius / .045)
  const tip = .006 + .016 * Math.min(1, reach) * (.5 + .5 * thin)
  stem(bed.wood, [a, mid, b], [radius, radius * .71, radius * .18], treeBark, 4, { phase: rng(), flex: [0, .004, tip] })
  flexAt.set(mid, .004)
  flexAt.set(b, tip)
  return mid
}

function crownTips(bed, rng, root, radius, azimuth, tint, count, detail, maple = false) {
  for (let j = 0; j < count; j++) {
    const a = azimuth + j * 2.39996 + rng() * .44
    const reach = radius * range(rng, .67, 1.16)
    const rise = range(rng, -.56, .96)
    const ray = polar(a, reach * Math.sqrt(1 - rise * rise), reach * rise)
    const tile = maple ? 3 : (detail ? Math.floor(rng() * 3) : 4 + Math.floor(rng() * 2))
    const brightness = range(rng, .70, 1.27) * (1 + rise * .25)
    spray(bed.leaf, tile, root, ray, reach * range(rng, .83, 1.34),
      tint.clone().multiplyScalar(brightness), range(rng, -1.42, 1.42), {
        base: swayOf(root), flex: Math.max(swayOf(root) + .012, range(rng, .025, .07) * Math.min(1, radius * 2)),
        arch: detail || radius < 1.35 ? reach * range(rng, .1, .26) : 0, lift: 1.0
      })
  }
}

function nearShoot(bed, rng, root, a, tint) {
  const length = range(rng, .27, .58)
  const ray = polar(a, length, range(rng, -.24, .19))
  const end = root.clone().add(ray)
  const middle = along(root, end, .48)
  middle.y += range(rng, .02, .14)
  const sway = swayOf(root)
  stem(bed.petal, [root, middle, end], [.006, .004, .001], rgb(0x55452a), 4,
    { flex: [sway, sway + .008, sway + .018] })
  const count = 8 + Math.floor(rng() * 6)
  for (let i = 1; i <= count; i++) {
    const t = i / count
    const base = t < .5 ? along(root, middle, 2 * t) : along(middle, end, t * 2 - 1)
    const angle = a + (i % 2 ? 1 : -1) * range(rng, .61, 1.73)
    const size = range(rng, .119, .211)
    const leaf = polar(angle, size, size * range(rng, -.91, .51))
    const color = tint.clone().multiplyScalar(range(rng, .76, 1.42))
    blade(bed.leaf, 10, base, leaf, size * range(rng, .54, .74), color,
      range(rng, -.93, .93), range(rng, .31, .94), sway + .018 * t, Math.max(.029, sway + .018 * t + .008))
  }
}

function lowLimb(bed, rng, root, anchor, tint) {
  // The nearest limb crosses the sunlit lane. Give it a few irregular low forks
  // and pendent shoots instead of filling the entire canopy with leaf clusters.
  const p = (x, y, z) => offset(root, x, y + .14, z)
  const path = [anchor(1.82), p(.13, 2.06, -.08), p(.32, 2.3, -.18),
    p(.60, 2.44, -.26), p(.96, 2.62, -.37), p(1.36, 2.88, -.53),
    p(1.97, 3.02, -.67), p(2.44, 3.23, -.88), p(3.08, 3.48, -.97)]
  stem(bed.wood, path, [.165, .157, .138, .119, .098, .078, .059, .039, .008],
    treeBark, 13, { phase: .48, uv: 1.31, rib: .077 })
  const tips = [
    [2, -.12, 2.46, -1.13], [3, .39, 2.48, -1.68], [3, .83, 2.84, -1.21],
    [4, 1.18, 2.51, -1.54], [4, .97, 3.29, .12], [5, 1.55, 2.84, -1.23],
    [6, 1.85, 3.26, -1.6], [6, 2.09, 2.99, -1.33], [7, 2.64, 3.57, -1.4],
    [8, 2.81, 3.41, -1.37], [8, 3.21, 3.82, -1.53], [4, 1.52, 3.52, -.14]
  ]
  for (const [index, x, y, z] of tips) {
    const end = p(x, y, z)
    const fork = fineBranch(bed, rng, path[index], end, .043 - .0038 * index)
    nearShoot(bed, rng, fork, rng() * tau, tint)
    nearShoot(bed, rng, end, -rng() * 2, tint)
    nearShoot(bed, rng, end, -rng() * 3, tint)
  }
  const upper = [anchor(2.46), p(.18, 2.79, -.32), p(.66, 2.96, -.68),
    p(1.41, 3.22, -1.06), p(2.28, 3.49, -1.29)]
  stem(bed.wood, upper, [.085, .075, .053, .032, .011], treeBark, 8, { rib: .08 })
  for (let i = 0; i < 12; i++) {
    const base = upper[1 + i % 4]
    const tip = offset(base, range(rng, -.32, .39), range(rng, -.11, .43), range(rng, -.61, .23))
    fineBranch(bed, rng, base, tip, range(rng, .009, .026))
    nearShoot(bed, rng, tip, i * 2.39996, tint)
    crownTips(bed, rng, tip, .63, rng() * tau, tint, 3, true)
  }
  const hanging = [anchor(2.18), p(.04, 2.34, .19), p(.28, 2.51, .56),
    p(.63, 2.46, .71), p(1.04, 2.42, .74), p(1.36, 2.35, .88)]
  stem(bed.wood, hanging, [.058, .052, .039, .028, .018, .005], treeBark, 7, { rib: .06 })
  for (let i = 1; i < hanging.length; ++i) {
    const base = hanging[i]
    nearShoot(bed, rng, base, -.5 - i * .94, tint)
    if (i > 1 && i < 5) crownTips(bed, rng, base, .47, i * 1.7, tint, 3, true)
  }
  const left = [anchor(1.94), p(-.21, 2.18, .02), p(-.67, 2.51, .49), p(-1.07, 2.76, .92)]
  stem(bed.wood, left, [.151, .136, .105, .069], treeBark, 10, { rib: .089 })
  crownTips(bed, rng, left[3], 1.13, -.4, tint, 12, true)
}

export function broadleaf(ctx, bed, rng, x, z, height, spread, radius, {
  hero = false, maple = false, tilt = 0, lean = 0, tint, low = .32, detail = true, blossom
} = {}) {
  const root = vec(x, ctx.ground(x, z), z)
  const anchor = centreline(ctx, bed, rng, root, height, radius, hero, tilt, lean)
  const baseColor = rgb(tint ?? leafTints[Math.floor(rng() * leafTints.length)])
  if (hero) lowLimb(bed, ctx.random(728), root, anchor, baseColor)
  const arms = hero ? 13 : detail ? 9 : 7
  const phase = rng() * tau
  for (let i = 0; i < arms; i++) {
    const t = i / (arms - 1)
    const angle = phase + i * 2.39996 + rng() * .57
    const point = anchor(height * (low + t * (.82 - low)))
    const extent = spread * (1 - .76 * t * t) * range(rng, .44, .79)
    const to = root.clone().add(polar(angle, extent, height * (low + .124 + (.76 - low) * t)))
    to.x += tilt * t
    to.z += lean * t
    if (hero) to.x = Math.min(-2.02, to.x)
    const tint = baseColor.clone().multiplyScalar(range(rng, .76, 1.19) * (.73 + .43 * t))
    const steps = [point, along(point, to, .26), along(point, to, .6), to]
    steps[1].y += spread * range(rng, -.055, .12)
    steps[2].add(polar(angle + Math.PI * .5, spread * range(rng, -.14, .13), .04))
    const width = Math.max(radius * .083, point.radius * .68)
    stem(bed.wood, steps, [1.06, .81, .52, .22].map(k => k * width), treeBark, hero ? 10 : 6,
      { uv: 1.74, phase: rng(), rib: .07 })
    const forks = hero ? 6 : detail ? 4 : 3
    for (let k = 0; k < forks; k++) {
      const a = angle + k * 2.39996
      const anchor = k === 0 ? steps[2] : to
      const tip = anchor.clone().add(polar(a,
        spread * range(rng, .13, .37), height * range(rng, -.05, .103)))
      if (hero) {
        tip.x = Math.min(-1.28, tip.x)
        // A gap in the crown lets afternoon light reach the flower patch.
        const dx = tip.x + .535 * tip.y + 1.63, dz = tip.z - .372 * tip.y - 17.61
        const dist = Math.max(.001, Math.hypot(dx, dz))
        const spread = Math.max(0, 1.81 - dist) / dist
        tip.x += spread * dx
        tip.z += spread * dz
      }
      const node = fineBranch(bed, rng, anchor, tip, Math.max(radius * .037, width * .21))
      if (hero && k === 0) crownTips(bed, rng, node, .81, a, tint, 2, true)
      const size = Math.min(hero ? .99 : 1.42, spread * (detail ? range(rng, .23, .41) : range(rng, .4, .61)))
      crownTips(bed, rng, tip, size, a, tint, hero ? 3 : 4, detail && size < .9, maple)
      if (blossom && rng() > .22) blossom(bed, rng, tip, a, size)
    }
  }
}

export function shrub(ctx, bed, rng, x, z, spread, height, tint = 0xe2fad3, sprays = 16) {
  const base = vec(x, ctx.ground(x, z) - .016, z)
  const color = rgb(tint)
  // Shorter basal shoots make the transition to bare soil under the hedge.
  for (let j = 0; j < 4; j++) {
    const a = j * 2.4, h = Math.min(.69, height * .42)
    const v = polar(a, spread * .79, h)
    spray(bed.leaf, 11, base, v, spread * .8, color.clone().multiplyScalar(.58),
      a * 3.7, { flex: .018 })
  }
  for (let i = 0; i < sprays; ++i) {
    const t = i / sprays
    const a = i * 2.39996 + rng() * .31
    const v = polar(a, t * spread, height * range(rng, .78, 1.19) * (1 - t * t * .69))
    const tile = height < .9 ? (rng() < .5 ? 0 : 11) : (rng() < .5 ? 5 : 4)
    spray(bed.leaf, tile, base, v, spread * range(rng, .72, 1.13),
      color.clone().multiplyScalar(range(rng, .58, 1.1)), rng() * tau,
      { arch: height * .19 * t, flex: .029, lift: .8 })
  }
}

// Bamboo culms arch progressively towards gaps in the canopy.
export function bamboo(ctx, bed, rng, x, z, height) {
  const ground = ctx.ground(x, z)
  const direction = rng() * tau
  const lean = height * range(rng, .05, .26)
  const node = t => vec(x, ground + height * t, z).add(polar(direction, lean * t * t))
  const path = [], radii = [], lights = []
  const radius = .0059 * height
  ctx.block(x, z, radius * 2, radius * 2)
  const count = Math.round(height / .376)
  for (let i = 0; i <= count; i++) {
    const t = i / count, r = radius * (1 - t * t * .93)
    path.push(node(t - .006), node(t - .003), node(t))
    radii.push(r * .97, r * 1.13, r)
    lights.push(.77, 1.23, .59)
    if (t < .37 || rng() < .37) continue
    const azimuth = i * 2.4 + direction
    const point = node(t)
    const tip = point.clone().add(polar(azimuth, range(rng, .45, 1.46), range(rng, .04, .92)))
    fineBranch(bed, rng, point, tip, .012)
    for (let j = 0; j < 5; j++) {
      spray(bed.leaf, j % 2 + 8, tip,
        polar(azimuth + j * 1.87, range(rng, .57, 1.29), range(rng, -.43, .54)),
        range(rng, .68, 1.46), rgb(0xfcfac3, range(rng, .82, 1.34)), rng() * tau,
        { arch: .125, flex: .1, base: swayOf(tip) })
    }
  }
  stem(bed.petal, path, radii, rgb(0x89915b, range(rng, .62, 1.28)), 6, { node: lights })
}
