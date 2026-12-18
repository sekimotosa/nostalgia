import { CELL, SHAPES, ANVIL, layout } from './cloud-shapes.js'

// The cloud layer as a pure function of time, so a capture can jump to any
// second. Wind at cloud level blows from the mountains in front of the start
// view toward the walker (+Z), so the shade comes over the ridges and paddies.
export const WIND = [2.3, 8.4]
export const SIGMA = .045 // extinction per metre at full density
export const MAX_CLOUDS = 64
// Height of each shape's box per unit width.
const ASPECT = Array.from({ length: SHAPES }, (_, i) => layout(i).a)
const TOWER_DRIFT = .3, BASE = 1460

function random(seed) {
  let a = seed >>> 0
  return () => {
    a = a + 0x6D2B79F5 >>> 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
const hash = (...n) => random(n.reduce((h, v) => Math.imul(h ^ v, 2654435761) + 1013904223 | 0, 977))()

// 入道雲 over the mountains: azimuth from -Z toward +X (deg), distance, width, shape, age at t=0.
const TOWERS = [
  [-21, 25e3, 9.5e3, 0, .34], [32, 26e3, 11e3, ANVIL, .5], [60, 20e3, 8e3, 1, .3],
  [-74, 28e3, 8.5e3, 1, .5], [112, 24e3, 8e3, 2, .4], [-142, 27e3, 9e3, 0, .3],
  [176, 34e3, 10e3, 3, .55], [-47, 38e3, 7e3, 3, .62]
]
// The hero: its shade crosses the ridges and reaches the start view about a minute in.
const HERO = { x: -1250, z: -140, width: 1700, depth: 1100, aspect: ASPECT[5] * .9, shape: 5, angle: -.27, age: .42, life: 1500 }
const CUMULUS = 55

// session: 0 keeps every cycle as authored (captures, tests); any other
// value re-rolls each cloud born after the start (REF_INFO4 雲: the opening
// sky stays fixed, the clouds that form later differ from visit to visit).
export function makeField(seed = 5, session = 0) {
  const r = random(seed)
  const towers = TOWERS.map(([az, dist, width, shape, age], i) => {
    const a = az * Math.PI / 180
    return { tower: true, x: Math.sin(a) * dist, z: -Math.cos(a) * dist, width, depth: width * (.85 + .3 * r()),
      // The anvil spreads downwind.
      aspect: ASPECT[shape] * (.92 + .16 * r()), shape, angle: shape === ANVIL ? Math.atan2(WIND[1], WIND[0]) : r() * 6.283,
      mirror: shape !== ANVIL && r() < .5,
      life: (70 + 30 * r()) * 60, age, seed: r() }
  })
  const small = Array.from({ length: CUMULUS }, (_, i) => ({ index: i, life: (12 + 12 * r()) * 60, age: r(), seed: r() }))
  return { towers, small, session: session >>> 0 }
}

// Growth: flat and eroded at birth, full in mid life, evaporating at the end.
function stage(u, grow, decay) {
  const g = Math.min(1, u / grow), e = Math.max(0, (u - 1 + decay) / decay)
  const s = g * g * (3 - 2 * g)
  return { height: .5 + .5 * s, bias: -22 * (1 - s) ** 2 - 24 * e ** 1.4 }
}

export function cloudsAt(field, t) {
  const out = []
  const session = field.session || 0
  field.towers.forEach((c, i) => {
    const cycle = t / c.life + c.age, k = Math.floor(cycle), u = cycle - k
    const { height, bias } = stage(u, .38, .16)
    const drift = (u - c.age) * c.life * TOWER_DRIFT
    let { x, z, width, depth, aspect, angle, mirror, shape, seed } = c
    if (session && k > 0) {
      // A new tower over the mountains: somewhere else along the same
      // stretch of horizon, its own size and build.
      const q = n => hash(session, i, k, n)
      const az = Math.atan2(x, -z) + (q(1) - .5) * .7, dist = Math.hypot(x, z) * (.85 + .3 * q(2))
      x = Math.sin(az) * dist; z = -Math.cos(az) * dist
      width *= .8 + .4 * q(3); depth = width * (.85 + .3 * q(4))
      if (shape !== ANVIL) { shape = Math.floor(q(5) * 4); angle = q(6) * 6.283; mirror = q(7) < .5 }
      aspect = ASPECT[shape] * (.88 + .24 * q(8)); seed = q(9)
    }
    out.push(instance(x + WIND[0] * drift, z + WIND[1] * drift, BASE - 120 + 60 * seed, width, depth,
      width * aspect * height, angle, mirror, shape, bias, seed, true))
  })
  {
    const h = HERO, u = h.age + t / h.life
    const { height, bias } = stage(u, .15, .2)
    out.push(instance(h.x + WIND[0] * t, h.z + WIND[1] * t, BASE, h.width, h.depth, h.width * h.aspect * height,
      h.angle, false, h.shape, bias, .37, false))
  }
  for (const c of field.small) {
    const cycle = t / c.life + c.age, k = Math.floor(cycle), u = cycle - k
    const { height, bias } = stage(u, .2, .25)
    // The cumulus overhead at the start stay as authored; later ones re-roll.
    const q = session && k > 0 ? (n) => hash(session, c.index, k, n) : (n) => hash(c.index, k, n)
    // Spawn so the whole life drifts across the layer around the valley.
    const width = 900 + 2100 * q(3) ** 1.3, shape = 3 + Math.floor(q(4) * 4)
    let x = (q(1) - .5) * 15e3, z = (q(2) - .5) * 15e3
    // Keep the sun over the start view for the hero's first minutes: a whole
    // cycle that would shade it then moves aside (decided per cycle: no jumps).
    const born = (k - c.age) * c.life
    for (let s = Math.max(0, born); s < Math.min(200, born + c.life); s += 10) {
      const d = ((s - born) / c.life - .5) * c.life
      if (Math.hypot(x + WIND[0] * d + 950, z + WIND[1] * d - 700) < 500 + width * .6) { x += 4000; break }
    }
    const drift = (u - .5) * c.life
    x += WIND[0] * drift; z += WIND[1] * drift
    out.push(instance(x, z, BASE - 50 + 100 * q(5), width, width * (.7 + .5 * q(6)),
      width * ASPECT[shape] * (.8 + .3 * q(7)) * height, q(8) * 6.283, q(9) < .5, shape, bias, q(10), false))
  }
  return out
}

function instance(x, z, base, width, depth, height, angle, mirror, shape, bias, seed, tower) {
  return { x, y: base, z, hx: width / 2 * (mirror ? -1 : 1), h: height, hz: depth / 2, c: Math.cos(angle), s: Math.sin(angle),
    shape, bias, seed, tower, vox: width / CELL, bound: Math.hypot(width / 2, height / 2, depth / 2) * 1.08 }
}

// Project the oriented box onto any axis. A negative half width mirrors
// the density in that cell, without changing its world-space support.
function radius(c, x, y, z) {
  return Math.abs((c.c * x + c.s * z) * c.hx) + Math.abs(y) * c.h * .5 + Math.abs(c.c * z - c.s * x) * c.hz
}

// Only the four side planes apply. The sky is projected at infinity, so
// the scene far plane must not clip the towers beyond the mountains.
export function inSkyView(c, planes) {
  for (let i = 0; i < 4; i++) {
    const { normal: { x, y, z }, constant } = planes[i]
    if (x * c.x + y * (c.y + c.h * .5) + z * c.z + constant < -radius(c, x, y, z)) return false
  }
  return true
}

// The eye may look away from a cloud whose shadow is crossing the valley.
// Project the whole box onto the ground along the sunlight for this pass.
export function castsOnMap(c, origin, span, sun) {
  const sx = -sun.x / sun.y, sz = -sun.z / sun.y, y = c.y + c.h * .5
  return Math.abs(c.x + sx * y - origin.x) <= span * .5 + radius(c, 1, sx, 0)
    && Math.abs(c.z + sz * y - origin.y) <= span * .5 + radius(c, 0, sz, 1)
}

// Pack nearest first into uniform arrays (THREE.Vector4 lists).
export function pack(list, eye, A, B, C) {
  const sorted = list.filter(c => c.bias > -21)
    .map(c => [c, Math.hypot(c.x - eye.x, c.y + c.h / 2 - eye.y, c.z - eye.z) - c.bound])
    .sort((a, b) => a[1] - b[1]).slice(0, MAX_CLOUDS)
  sorted.forEach(([c], i) => {
    A[i].set(c.x, c.y, c.z, c.bound)
    // Towers carry a negative depth, a mirrored cloud a negative width.
    B[i].set(c.hx, c.h, c.tower ? -c.hz : c.hz, c.vox)
    C[i].set(c.c, c.s, c.bias, c.shape + c.seed * .98)
  })
  return sorted.length
}

// Signed distance in horizontal voxels from the atlas (no noise), trilinear.
export function shapeField(atlas, shape, u, v, w) {
  const S = CELL
  const x = Math.min(S - 1.001, Math.max(0, u * S - .5)), y = Math.min(S - 1.001, Math.max(0, v * S - .5)), z = Math.min(S - 1.001, Math.max(0, w * S - .5))
  const i = x | 0, j = y | 0, k = z | 0, fx = x - i, fy = y - j, fz = z - k
  const o = i + S * (j + S * (k + S * shape))
  const at = (n) => atlas[n]
  const lerp = (a, b, t) => a + (b - a) * t
  const plane = (n) => lerp(lerp(at(n), at(n + 1), fx), lerp(at(n + S), at(n + S + 1), fx), fy)
  return lerp(plane(o), plane(o + S * S), fz) / 4 - 32
}

// Sunlight reaching p through the clouds (no fine noise): 0..1.
export function sunVisibility(list, atlas, p, sun) {
  let od = 0
  for (const c of list) {
    if (c.bias < -21) continue
    const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z
    const ox = c.c * dx + c.s * dz, oz = -c.s * dx + c.c * dz
    const sx = c.c * sun.x + c.s * sun.z, sz = -c.s * sun.x + c.c * sun.z
    const hx = Math.abs(c.hx)
    let t0 = 0, t1 = Infinity
    for (const [o, d, lo, hi] of [[ox, sx, -hx, hx], [dy, sun.y, 0, c.h], [oz, sz, -c.hz, c.hz]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) t1 = -1; continue }
      const a = (lo - o) / d, b = (hi - o) / d
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b))
    }
    if (t1 <= t0) continue
    const step = c.vox * .8
    for (let t = t0 + step * .5; t < t1; t += step) {
      const lx = ox + sx * t, ly = dy + sun.y * t, lz = oz + sz * t
      const d = shapeField(atlas, c.shape, lx / (2 * c.hx) + .5, ly / c.h, lz / (2 * c.hz) + .5) + c.bias
      const k = Math.min(1, Math.max(0, d / 1.6))
      od += k * k * (3 - 2 * k) * step * SIGMA
    }
    if (od > 12) break
  }
  return Math.exp(-od)
}
