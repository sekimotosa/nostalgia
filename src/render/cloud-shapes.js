// Procedural cumulus. A broad body and rising turrets are merged with a smooth
// union into one mass; cauliflower lobes then bud on its actual surface with hard
// creases, two generations, most on the sunlit crowns. Stored as a signed
// distance volume in horizontal voxels, + inside, 4 steps per voxel, 128 =
// surface; shapes are stacked along z in one atlas. A tiling RGBA noise volume
// adds finer lobes at runtime. Pure JS: runs in workers at load and in node.
export const CELL = 112, NOISE = 64
// kind, height of the main turret per unit body width
export const KINDS = [['tower', .95], ['tower', 1.05], ['tower', .85], ['congestus', .75], ['cumulus', .5], ['cumulus', .42], ['cumulus', .6], ['anvil', 1.05]]
export const SHAPES = KINDS.length
export const ANVIL = 7
// Everything here is a pure function of this seed: same shapes on every load.
export const SEED = 1931
const BAND = 3, BASE = .03

function random(seed) {
  let a = seed >>> 0
  return () => {
    a = a + 0x6D2B79F5 >>> 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

// Bubbles [x, y, z, r, flat, blend] in width units around x = z = .5, y up from
// the base. flat squashes a bubble vertically; blend > 0 merges it smoothly.
function bubbles(kind, height, rand) {
  const mass = [], out = []
  const big = kind !== 'cumulus'
  const add = (x, y, z, r, flat = 1, blend = 0) => { const b = [x, y, z, r, flat, blend]; (blend ? mass : out).push(b); return b }
  // Union of the smooth mass at a point (approximate distance, + inside).
  const field = (x, y, z) => {
    let f = -Infinity
    for (const [bx, by, bz, br, fl] of mass) f = Math.max(f, br - Math.hypot(x - bx, (y - by) * fl, z - bz))
    return f
  }
  const lean = (rand() - .5) * .1, lean0 = y => lean * y
  const axis = rand() * 3.1416, ax = Math.cos(axis), az = Math.sin(axis)
  const stretch = big ? 1.25 : 1.35, body = big ? .36 : .31
  // Broad body sitting on the condensation level: the widest part is at the base.
  for (let i = 0, n = big ? 16 : 10; i < n; i++) {
    const a = rand() * 6.283, d = Math.sqrt(rand())
    const u = Math.cos(a) * d * body * stretch, v = Math.sin(a) * d * body
    const r = (big ? .15 : .15) * (1 - .35 * d) * (.85 + .3 * rand())
    add(.5 + ax * u - az * v, BASE + r * (.1 + .25 * rand()), .5 + az * u + ax * v, r, 1.3, r * .45)
  }
  // A tapering core joins the turrets into one mass: no arches between them.
  if (big) for (let y = BASE + .1; y < height * .6; y += .05) {
    const r = .23 * (1 - .45 * y / height)
    add(.5 + lean0(y), y, .5, r, 1, r * .5)
  }
  // Turrets: dense, smoothly merged columns, narrowing upward, each with a dome.
  const turrets = kind === 'cumulus' ? 2 + Math.floor(rand() * 3) : kind === 'congestus' ? 3 + Math.floor(rand() * 2) : 4 + Math.floor(rand() * 3)
  const tops = []
  for (let k = 0; k < turrets; k++) {
    const main = k === 0
    const top = height * (main ? 1 : big ? .45 + .4 * rand() : .65 + .3 * rand())
    const a = rand() * 6.283, d = main ? .04 * rand() : (.45 + .55 * rand()) * body * .8
    const x0 = .5 + Math.cos(a) * d * stretch * .8, z0 = .5 + Math.sin(a) * d
    const r0 = big ? (main ? .16 : .09 + .05 * rand()) : (main ? .15 : .1 + .05 * rand())
    let y = BASE + r0 * .5, r = r0
    while (y < top - r * 1.6) {
      r = r0 * (1 - .3 * (y / top)) * (.95 + .1 * rand())
      add(x0 + lean * y + (rand() - .5) * r * .15, y, z0 + (rand() - .5) * r * .15, r, 1, r * .6)
      y += r * .3
    }
    // A cauliflower head wider than its stem: a crown and a ring of heads.
    const cx = x0 + lean * top, cy = top - r * 1.1
    // Towers only: a fair-weather dome is no wider than the body under it.
    tops.push(add(cx, cy, z0, r * (big ? 1.12 : 1), 1, r * .35))
    if (big) for (let h = 0, n = 3 + Math.floor(rand() * 3); h < n; h++) {
      const b = rand() * 6.283
      add(cx + Math.cos(b) * r * .6, cy - r * (.15 + .45 * rand()), z0 + Math.sin(b) * r * .6, r * (.55 + .2 * rand()), 1, r * .3)
    }
  }
  if (kind === 'anvil') {
    // The oldest tower spreads at the tropopause, mostly downwind (+x).
    const crown = tops[0]
    for (let i = 0; i < 12; i++) {
      const s = rand(), r = .1 + .07 * rand()
      add(crown[0] + s * .42 - .1, crown[1] + crown[3] * (.3 + .3 * rand()) - s * .04, crown[2] + (rand() - .5) * .3 * (.5 + s), r, 1.8, r * .5)
    }
  }
  // Cauliflower: buds on the real surface of the mass, more toward the top.
  const bud = (b, level) => {
    const tries = level ? 7 : Math.round(8 + 14 * Math.min(1, (b[1] - BASE) / height))
    for (let j = 0; j < tries; j++) {
      let x = rand() * 2 - 1, y = rand() * 2 - 1, z = rand() * 2 - 1
      y = y * .55 + Math.abs(y) * .45 + .3
      const l = Math.hypot(x, y, z) || 1
      const r = b[3] * (level ? .36 + .16 * rand() : .36 + .22 * rand())
      const reach = b[3] / b[4] ** (Math.abs(y / l)) * (.85 + .2 * rand())
      const c = [b[0] + x / l * reach, b[1] + y / l * reach / b[4], b[2] + z / l * reach, r, 1, 0]
      if (c[1] - r * .5 < BASE) continue
      const f = field(c[0], c[1], c[2])
      if (f < -r * .85 || f > r * .3) continue
      out.push(c)
      if (!level && r > .012) bud(c, 1)
    }
  }
  for (const b of mass.slice()) bud(b, 0)
  return mass.concat(out)
}

// Bubbles in voxels, filling the cell, and the cell's height in horizontal voxels
// (a): an instance box must be a times as tall as wide to keep the lobes round.
const SIDE = 5 / CELL, TOP = 4 / CELL
export function layout(index, seed = SEED) {
  const [kind, height] = KINDS[index]
  const list = bubbles(kind, height, random(seed * 977 + index * 7919))
  let lo = Infinity, hi = -Infinity, top = 0
  for (const [x, y, z, r, f] of list) {
    lo = Math.min(lo, x - r, z - r); hi = Math.max(hi, x + r, z + r); top = Math.max(top, y + r / f)
  }
  const width = 2 * Math.max(hi - .5, .5 - lo), k = (1 - 2 * SIDE) / width
  const a = (top - BASE) * k / (1 - TOP - BASE)
  return { a, list: list.map(([x, y, z, r, f, blend]) => [(.5 + (x - .5) * k) * CELL, (BASE + (y - BASE) * k / a) * CELL, (.5 + (z - .5) * k) * CELL, r * k * CELL, f, blend * k * CELL]) }
}

// Exact 1D squared distance transform (Felzenszwalb) with sample spacing w.
function line(f, n, w, d, v, z) {
  let k = -1
  for (let q = 0; q < n; q++) {
    if (f[q] === Infinity) continue
    let s = -Infinity
    while (k >= 0) {
      const p = v[k]
      s = (f[q] + (w * q) ** 2 - f[p] - (w * p) ** 2) / (2 * w * w * (q - p))
      if (s <= z[k]) k--
      else break
    }
    k++
    v[k] = q
    z[k] = k ? s : -Infinity
    z[k + 1] = Infinity
  }
  if (k < 0) { d.fill(Infinity, 0, n); return }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++
    d[q] = (w * (q - v[k])) ** 2 + f[v[k]]
  }
}

export function makeShape(index, seed = SEED) {
  const C = CELL, N = C * C * C
  const { a, list } = layout(index, seed) // a: vertical voxel in horizontal voxels
  const field = new Float32Array(N).fill(-Infinity)
  for (const [x, y, z, r, flat, blend] of list) {
    const e = r + BAND + blend, ey = e / (a * flat)
    const x0 = Math.max(0, Math.floor(x - e)), x1 = Math.min(C - 1, Math.ceil(x + e))
    const y0 = Math.max(0, Math.floor(y - ey)), y1 = Math.min(C - 1, Math.ceil(y + ey))
    const z0 = Math.max(0, Math.floor(z - e)), z1 = Math.min(C - 1, Math.ceil(z + e))
    for (let k = z0; k <= z1; k++) for (let j = y0; j <= y1; j++) {
      const dz = k + .5 - z, dy = (j + .5 - y) * a, row = C * (j + C * k)
      for (let i = x0; i <= x1; i++) {
        const dx = i + .5 - x
        const d = r - Math.sqrt(dx * dx + dy * dy * flat * flat + dz * dz), f = field[row + i]
        if (blend) {
          // Smooth union: neighbouring bubbles fill the crease between them.
          const h = Math.max(blend - Math.abs(f - d), 0) / blend
          field[row + i] = Math.max(f, d) + h * h * blend * .25
        } else if (d > f) field[row + i] = d
      }
    }
  }
  // Flat condensation level at the base.
  for (let k = 0; k < C; k++) for (let j = 0; j < C; j++) {
    const floor = ((j + .5) / C - BASE) * C * a, row = C * (j + C * k)
    for (let i = 0; i < C; i++) if (field[row + i] > floor) field[row + i] = floor
  }
  // Exact distance from the far field to the cloud, for empty space skipping.
  const g = new Float32Array(N)
  for (let i = 0; i < N; i++) g[i] = field[i] >= 0 ? 0 : Infinity
  const f = new Float64Array(C), d = new Float64Array(C), v = new Int32Array(C), zz = new Float64Array(C + 1)
  sweep(g, C, a, f, d, v, zz)
  const out = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    let s = field[i]
    if (s < -BAND + .5 || s === -Infinity) s = Math.min(-BAND + .5, .5 - Math.sqrt(g[i]))
    out[i] = Math.max(0, Math.min(255, Math.round(128 + s * 4)))
  }
  return out
}

// Separable EDT over x, then y (spacing = aspect), then z.
function sweep(g, C, a, f, d, v, z) {
  const run = (base, stride, w) => {
    for (let q = 0; q < C; q++) f[q] = g[base + q * stride]
    line(f, C, w, d, v, z)
    for (let q = 0; q < C; q++) g[base + q * stride] = d[q]
  }
  for (let k = 0; k < C; k++) for (let j = 0; j < C; j++) run(C * (j + C * k), 1, 1)
  for (let k = 0; k < C; k++) for (let i = 0; i < C; i++) run(i + C * C * k, C, a)
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) run(i + C * j, C * C, 1)
}

// Tiling noise, RGBA: billowy cells (4 + 8 per tile), fine cells (16), value noise (4, 8).
export function makeNoise(seed = 77) {
  const S = NOISE, out = new Uint8Array(S * S * S * 4)
  const hash = (x, y, z, s) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s + seed, 1274126177)
    h = Math.imul(h ^ h >>> 13, 1103515245); h ^= h >>> 16
    return (h >>> 0) / 4294967296
  }
  const cells = (x, y, z, n, s) => {
    const px = x * n, py = y * n, pz = z * n
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz)
    let best = 9
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = cx + i, Y = cy + j, Z = cz + k
      const wx = (X % n + n) % n, wy = (Y % n + n) % n, wz = (Z % n + n) % n
      const dx = X + hash(wx, wy, wz, s) - px, dy = Y + hash(wx, wy, wz, s + 1) - py, dz = Z + hash(wx, wy, wz, s + 2) - pz
      best = Math.min(best, dx * dx + dy * dy + dz * dz)
    }
    return Math.max(0, 1 - Math.sqrt(best))
  }
  const smooth = t => t * t * (3 - 2 * t)
  const value = (x, y, z, n, s) => {
    const px = x * n, py = y * n, pz = z * n
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz)
    const u = smooth(px - cx), v = smooth(py - cy), w = smooth(pz - cz)
    const at = (i, j, k) => hash((cx + i) % n, (cy + j) % n, (cz + k) % n, s)
    const lerp = (a, b, t) => a + (b - a) * t
    return lerp(lerp(lerp(at(0, 0, 0), at(1, 0, 0), u), lerp(at(0, 1, 0), at(1, 1, 0), u), v),
      lerp(lerp(at(0, 0, 1), at(1, 0, 1), u), lerp(at(0, 1, 1), at(1, 1, 1), u), v), w)
  }
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + .5) / S, v = (y + .5) / S, w = (z + .5) / S, o = 4 * (x + S * (y + S * z))
    out[o] = Math.round(255 * Math.min(1, cells(u, v, w, 4, 10) * .68 + cells(u, v, w, 8, 20) * .38))
    out[o + 1] = Math.round(255 * cells(u, v, w, 16, 30))
    out[o + 2] = Math.round(255 * value(u, v, w, 4, 40))
    out[o + 3] = Math.round(255 * value(u, v, w, 8, 50))
  }
  return out
}
