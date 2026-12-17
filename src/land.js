// One unit is one metre. X points across the bridge. The stream runs towards +Z.
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(x, b))
export const mix = (a, b, t) => a + (b - a) * t
export function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000
  }
}
export function hash(x, z) {
  let h = Math.imul(x, 0x159a55e5) ^ Math.imul(z, 0x9e3779b9)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1
}
export function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z)
  const s = smooth(0, 1, x - i), t = smooth(0, 1, z - j)
  return mix(mix(hash(i, j), hash(i + 1, j), s), mix(hash(i, j + 1), hash(i + 1, j + 1), s), t)
}
export function fractal(x, z, count = 5, persistence = 0.5) {
  let f = 0, a = 1
  for (let k = 0; k < count; ++k) {
    f += a * noise(x, z)
    const u = x * 1.896 + z * 0.737
    z = z * 1.896 - x * 0.737 + 8.33
    x = u + 73.73
    a *= persistence
  }
  return f
}

export const hamlet = [
  [-35, -11, 0.14], [-14, -43, -0.2], [-28, -51, 0.08], [31, 41, -2.85],
  [46, 39, 3.15], [-43, 33, -1.9], [46, -32, -0.4], [18, -47, 0.4]
].map(([x, z, rotation]) => ({ x, z, rotation }))

export function pathX(z) {
  if (z < -24) {
    const s = -z - 24
    return -3.25 * (1 - Math.cos(s * .103)) + Math.max(0, s - 39) * .07
  }
  if (z <= 0) return 0
  if (z < 22) return -.86 * Math.sin(z / 22 * Math.PI) ** 2
  return 1.38 * (1 - Math.cos((z - 22) * .149)) - .045 * Math.max(0, z - 35)
}

export function riverX(z) {
  return 6.5 + pathX(z) * .92 + (.48 * Math.sin(z * .275 + .2) + .37 * Math.sin(z * .171)) * smooth(3, 12, Math.abs(z))
}
export const pathRadius = z => 1.17 + .83 * smooth(6.5, 2.7, z)
export const waterSlope = .0028
export const waterLine = z => -.385 - z * waterSlope
export const riverRadius = z => 2.21 + .15 * Math.sin(z * .375 + .1) + .13 * noise(.16 * z, 9) + .09 * noise(.73 * z, 5)
export const crossZ = x => x > 14 ? 1.5 * (1 - Math.cos((x - 14) * .095)) : x < -24 ? -1.15 * (1 - Math.cos((x + 24) * .145)) : 0
export const overBridge = (x, z) => x >= 2.79 && x <= 10.21 && Math.abs(z) <= 1.86

// Rectangles share their bounds with the architecture, colliders and planting masks.
export function plotDistance(x, z) {
  let d = Math.min(Math.max(Math.abs(x + 12.87) - 10.22, Math.abs(z + 13.37) - 10.72),
                   Math.max(Math.abs(x - 23) - 8.15, Math.abs(z + 11.5) - 7.65))
  for (const lot of hamlet) {
    const dx = Math.abs(x - lot.x), dz = Math.abs(z - lot.z)
    if (dx > 8 + d || dz > 8 + d) continue
    d = Math.min(d, Math.max(dx - (lot.rotation === -1.9 ? 6.2 : 7.4), dz - (lot.rotation === -1.9 ? 7.4 : 5.75)))
  }
  return d
}

// Signed distance to the foot of a levee (positive inside a paddy).
export function fieldEdge(x, z) {
  const edgeX = x < riverX(z) ? pathX(z) - x - pathRadius(z) - .88 : x - riverX(z) - 3.73
  const side = x < 0 ? 0 : 1
  // The planted rows stay straight. The hand-packed banks bend within
  // their own half-width so their centres never cross into another crop.
  const dx = .43 * noise(x * .045, z * .144) + .07 * noise(33, z * .55)
  const dz = .4 * noise(x * .133, z * .04 + 17) + .07 * noise(x * .59, 18)
  const shoulder = .075 * noise(x * .38, z * .41)
  const fx = Math.abs(((x + dx + 122.6 + z * .032) / 20.7 + side * .26 + .5) % 1 - .5) * 20.7
  const fz = Math.abs(((z + dz + 102.4 + x * .023) / 24.8 + side * .22 + .5) % 1 - .5) * 24.8
  return Math.min(edgeX, Math.abs(z - crossZ(x)) - 2.72, plotDistance(x,z) - .66, fx - .58 - shoulder, fz - .55 - shoulder,
    (Math.hypot((x + 4.09) * 1.4, (z - 21) * .79) - 4.02) * .9,
    55 - Math.abs(x) + noise(z * .1, 1) * 2, 66 - Math.abs(z) + noise(x * .07, 2) * 3)
}

export const puddles = [
  // centre, radii, water height
  [-.86, 19.22, .37, .86, -.028], [.17, 16.95, .26, .48, -.026],
  [-1.32, 8.3, .33, 1.21, -.024], [1.44, -3.55, .45, .84, -.017],
  [-6.72, .95, .83, .32, -.018], [-1.38, -14.6, .44, .85, -.016],
  [1.73, 32, .28, .98, -.024]
]
export function puddleDistance(x, z, p) {
  const dx = (x - p[0]) / p[2], dz = (z - p[1]) / p[3]
  return Math.hypot(dx, dz) + noise(x * 5.3, z * 6.1) * .25 + noise(x * 13, z * 16) * .15
}

export function ground(x, z) {
  const hills = Math.max(Math.abs(x) - 57, Math.abs(z) - 68)
  if (hills > 5) return -.02 + .065 * noise(x, z) +
    smooth(5, 57, hills) * (6.1 + 4 * fractal(x * .034, z * .034, 4)) + Math.max(hills - 38, 0) * .085
  const side = Math.abs(x - riverX(z)), w = waterLine(z)
  const channel = side - riverRadius(z)
  if (channel < 0) {
    const bed = .31 + .07 * Math.sin(z * 1.05 - x * .74) + .092 * noise(x * 2, z * 1.34) + .031 * noise(x * 8, z * 8)
    return w - bed * smooth(0, -.64, channel)
  }
  if (channel < 1.15) {
    const top = -.027 + .073 * noise(.8 * x, z * .7) + .03 * noise(5 * x, z * 6)
    return mix(w, top, smooth(-.065, 1.135, channel))
  }
  const lot = plotDistance(x, z)
  if (lot <= .05) return 0
  const verge = Math.abs(x - pathX(z)), lane = Math.abs(z - crossZ(x))
  const rd = Math.min(verge - pathRadius(z), lane - 1.85)
  if (rd < .52) {
    const dirt = smooth(3, 7.5, z) * smooth(2, 3, lane)
    const rut = Math.abs(verge - .61)
    let surface = .006 * noise(x * 6.5, z * 7) + .009 * noise(x * 1.4, z * 2.3) - .003
    surface += dirt * (.024 * noise(x * 3, z * 1.4) + .015 * noise(x * .81, z * .46) +
      .021 * smooth(.31, .52, rut) - .011 * smooth(.32, .05, rut))
    surface *= smooth(0, .5, lot)
    surface = mix(surface, -.045 + noise(x, z) * .066 + noise(x * 7, z * 6) * .017, smooth(0, .52, rd))
    for (const p of puddles) {
      if (Math.abs(z - p[1]) > p[3] * 1.7 || Math.abs(x - p[0]) > p[2] * 1.7) continue
      const d = puddleDistance(x, z, p)
      surface = mix(surface, p[4] + (d - 1) * .043, smooth(1.57, 1.08, d))
    }
    return surface
  }
  const edge = fieldEdge(x, z)
  const bund = -.05 + .028 * noise(x * .45, z * .38) + .04 * noise(x, z) + .015 * noise(x * 5, z * 5)
  return mix(0, mix(bund, -.283 + .008 * noise(x * 4, z * 4), smooth(-.25, .18, edge)), smooth(.05, .39, lot))
}

export const paddyLevel = -.217
export function paddyDepth(x, z) {
  return fieldEdge(x, z) > 0 ? Math.max(0, paddyLevel - ground(x, z)) : 0
}

export function walkHeight(x, z) {
  if (overBridge(x, z)) return .055
  const floor = ground(x,z)
  return floor < paddyLevel && fieldEdge(x,z) > 0 ? floor : Math.max(floor, waterLine(z) - .045)
}
