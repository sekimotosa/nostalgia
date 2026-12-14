import {
  along, atlas, blade, polar, range, rgb, spray, stem, tau, up, vec, white
} from './geometry.js'

const stalk = rgb(0x798833)
const golden = [0xffad12, 0xffc410, 0xffd72e, 0xffdc4b, 0xffeba0].map(h => rgb(h))

function sunflowerHead(bed, rng, center, front, radius, wind) {
  const right = vec().crossVectors(up, front).normalize()
  const vertical = vec().crossVectors(front, right)
  const radial = a => right.clone().multiplyScalar(Math.cos(a)).addScaledVector(vertical, Math.sin(a))
  const petalCount = 26
  // The dark centre has a shallow dome. The outer ring slopes into the bracts.
  for (let i = 0; i <= 4; i++) {
    const r = i / 4
    for (let j = 0; j <= 28; j++) {
      const a = j / 28 * tau
      const d = radial(a)
      const p = center.clone().addScaledVector(d, radius * r)
        .addScaledVector(front, radius * (.27 - .33 * r * r))
      const n = front.clone().addScaledVector(d, r * r * .92).normalize()
      const k = atlas(bed.leaf, 15, p, n, white, 1.07,
        .5 + .465 * r * Math.cos(a), .5 + .465 * r * Math.sin(a), wind)
      if (i && j) bed.leaf.quad(k - 29, k, k - 30, k - 1)
    }
  }
  const throat = [0, -.035, -.13, -.39, -.52].map(t => center.clone().addScaledVector(front, t * radius))
  stem(bed.petal, throat, [.86, .99, 1, .66, .12].map(k => radius * k), rgb(0x708327), 13,
    { flex: throat.map(() => wind) })
  for (let i = 0; i < petalCount; i++) {
    const d = radial(i * tau / petalCount + rng() * .125)
    const side = vec().crossVectors(d, front)
    const length = radius * range(rng, .76, 1.48)
    const width = radius * range(rng, .17, .32)
    const turn = range(rng, -.26, .26)
    const droop = range(rng, -.47, .29)
    const twist = range(rng, -.51, .51)
    const layer = i % 2
    for (let k = 0; k <= 4; k++) {
      const t = k / 4
      const mid = center.clone().addScaledVector(d, .79 * radius + length * t)
        .addScaledVector(front, radius * (-.12 * layer + .33 * t + t * t * droop))
        .addScaledVector(side, turn * t * t * length)
      mid.y -= length * t * t * .15
      for (const sign of [-1, 0, 1]) {
        const scale = [.24, .82, 1, .79, .035][k]
        const p = mid.clone().addScaledVector(side, sign * width * scale)
          .addScaledVector(front, width * scale * (.38 * sign * sign + sign * t * twist))
        const n = front.clone().addScaledVector(d, -.13 - 2 * droop * t)
          .addScaledVector(side, -sign * .63 - t * twist).normalize()
        const j = bed.petal.add(p, n, golden[k], .99 - .14 * layer, 0, 0, wind + t * .006)
        if (sign > -1 && k) bed.petal.quad(j - 4, j - 3, j - 1, j)
      }
    }
    // Narrow green sepals remain visible from the other side of the lane.
    const tip = center.clone().addScaledVector(d, radius * range(rng, 1.13, 1.51))
      .addScaledVector(front, -radius * range(rng, .12, .53))
    const normal = d.clone().sub(front).normalize()
    const base = center.clone().addScaledVector(d, radius * .48).addScaledVector(front, -radius * .34)
    const a = bed.petal.add(base.clone().addScaledVector(side, width), normal, stalk, .61, 0, 0, wind)
    const b = bed.petal.add(base.clone().addScaledVector(side, -width), normal, stalk, .61, 0, 0, wind)
    const c = bed.petal.add(tip, normal, stalk, 1.08, 0, 0, wind)
    bed.petal.indices.push(a, b, c)
  }
}

export function sunflower(ctx, bed, rng, x, z, height, radius, angle, dip) {
  const root = vec(x, ctx.ground(x, z) - .037, z)
  const front = polar(angle, 1, dip).normalize()
  const bend = polar(tau * rng(), height * range(rng, .016, .104), height)
  const count = Math.max(8, Math.round(height * 8))
  const wind = .036 * height
  const path = [], widths = [], flex = []
  for (let i = 0; i <= count; ++i) {
    const t = i / count
    const p = root.clone().addScaledVector(bend, t)
      .addScaledVector(front, height * .065 * t ** 12)
    p.z += .02 * Math.sin(t * 8)
    path.push(p)
    widths.push((.007 + height * .004) * (1 - .32 * t))
    flex.push(t * t * wind)
    if (!i || i === count) continue
    const size = Math.min(.28, height * .19) * (1 - .73 * t ** 3) * range(rng, .76, 1.23)
    const a = i * 2.39996 + angle + range(rng, -.17, .17)
    const base = p.clone().add(polar(a, .45 * size, size * range(rng, .16, .53)))
    const sway = t * t * wind + .013
    stem(bed.petal, [p, base], [.0054, .0037], stalk, 4, { flex: [flex[i], sway] })
    const ray = polar(a, size, size * range(rng, -.87, .26))
    blade(bed.leaf, 14, base, ray, size * .83, rgb(0xf1ffd9, .74 + .41 * t),
      range(rng, -.68, .68), range(rng, .49, 1.59), sway, sway + .019)
  }
  stem(bed.petal, path, widths, stalk, 7, { flex, baseAO: .34 })
  sunflowerHead(bed, rng, path[count].clone().addScaledVector(front, radius * .45), front, radius, wind)
}

function foxtail(bed, rng, root, height) {
  const a = tau * rng()
  const reach = height * range(rng, .06, .53)
  const bend = root.clone().add(polar(a, reach, height))
  const path = [root, root.clone().add(polar(a, reach * .39, height * .54)), bend]
  const angle = a + range(rng, -.7, .7)
  const down = range(rng, -.04, .096)
  const length = range(rng, .07, .157)
  const head = [0, .14, .36, .65, .86, 1].map(t =>
    bend.clone().add(polar(angle, length * t, t * down + Math.sin(t * Math.PI) * length * .24)))
  stem(bed.petal, path, [.0027, .0018, .0012], rgb(0x93a348), 3, { flex: [0, .014, .04] })
  const hue = rgb(rng() > .6 ? 0xd4c083 : 0xbcc76f, range(rng, .84, 1.23))
  stem(bed.petal, head, [.002, .007, .008, .0074, .0049, .001], hue, 5,
    { flex: head.map(() => .04) })
  for (let i = 0; i < 30; i++) {
    const t = i / 30 * 5, j = Math.floor(t)
    const p = along(head[j], head[j + 1], t - j)
    const dir = polar(angle + Math.PI / 2, Math.cos(i * 2.4), Math.sin(i * 2.4))
    const tip = p.clone().addScaledVector(dir, .012).add(polar(angle, .008))
    const a = bed.petal.add(p, dir, hue, .58, 0, 0, .04)
    const b = bed.petal.add(p.clone().add(polar(angle, .005)), dir, hue, 1, 0, 0, .04)
    const c = bed.petal.add(tip, dir, hue, 1.59, 0, 0, .04)
    bed.petal.indices.push(a, b, c)
  }
}

function grassFan(bed, rng, root, h) {
  const color = rgb(rng() > .89 ? 0xb09c49 : 0x839335, range(rng, .58, 1.36))
  for (let j = 0; j < 8; j++) {
    const a = rng() * tau, reach = range(rng, .25, .82)
    const height = h * range(rng, .55, 1.37)
    const width = range(rng, .004, .013)
    const roll = rng() * 1.6
    const side = polar(a + Math.PI * .5, 1, roll).normalize()
    for (let i = 0; i <= 5; i++) {
      const t = i / 5
      const p = root.clone().add(polar(a, height * reach * t * t,
        height * (t * 1.36 - reach * 1.56 * t ** 3)))
      const normal = polar(a, -1, reach * t * 4).normalize()
      for (const sign of [-1, 1]) {
        const k = bed.petal.add(p.clone().addScaledVector(side, width * sign * (1 - t ** 4)),
          normal, color, .27 + .89 * t, 0, 0, .036 * t)
        if (sign === 1 && i) bed.petal.quad(k - 3, k - 2, k - 1, k)
      }
    }
  }
}

export function wildPatch(ctx, bed, rng, x, z, radius, height, count, tile = 12, tails = 0) {
  for (let i = 0; i < count; i++) {
    const p = vec(x, 0, z).add(polar(tau * rng(), radius * Math.sqrt(rng())))
    p.y = ctx.ground(p.x, p.z) - .029
    const h = height * range(rng, .53, 1.19)
    const ray = polar(tau * rng(), range(rng, .01, h * .48), h)
    spray(bed.leaf, i % 2 ? 11 : tile, p, ray, h * range(rng, .63, 1.04),
      white, rng() * tau, { arch: .038, flex: h * .085 })
    if (i < tails) {
      foxtail(bed, rng, p, h * 1.63)
      grassFan(bed, rng, p, h * 1.22)
    }
  }
}

// Small pink flower clusters on the tips of the crape myrtle branches.
export function panicle(bed, rng, base, a, size) {
  const neck = base.clone().add(polar(a, size * .37, size * .41))
  stem(bed.petal, [base, neck], [.005, .002], rgb(0x6f7837), 3, { flex: [0, .014] })
  for (let i = 0; i < 3; ++i) {
    const ray = polar(a + i * 2.4, range(rng, .09, .22), range(rng, .18, .37))
    spray(bed.leaf, 7, neck, ray, range(rng, .19, .31), white, rng() * tau,
      { base: .014, flex: .04, arch: .048, lift: .54 })
  }
}

// Ground-following, folded leaves. Avoid the field floor and puddles.
export function litter(ctx, bed, rng, x, z, sx, sz, count) {
  for (let i = 0; i < count; ++i) {
    const px = x + sx * (rng() - rng()), pz = z + sz * (rng() - rng())
    if (ctx.fieldEdge(px, pz) > -.17) continue
    if (ctx.puddles.some(p => ctx.puddleDistance(px, pz, p) < 1.1)) continue
    const direction = polar(tau * rng(), range(rng, .057, .131))
    const side = vec().crossVectors(direction, up).multiplyScalar(range(rng, .17, .36))
    const c = rgb(rng() < .56 ? 0xffad82 : 0xff9245, range(rng, .66, 1.74))
    for (let j = 0; j <= 2; ++j) {
      const t = .5 * j
      for (const k of [-1, 1]) {
        const p = vec(px, 0, pz).addScaledVector(direction, t - .5).addScaledVector(side, k)
        p.y = ctx.ground(p.x, p.z) + (j === 1 ? .011 : .004)
        const n = atlas(bed.leaf, 10, p, up, c, .91 + k * .12, (k + 1) * .5, t, 0)
        if (j && k === 1) bed.leaf.quad(n - 3, n - 2, n - 1, n)
      }
    }
  }
}
