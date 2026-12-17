import {
  BufferGeometry, Color, Float32BufferAttribute, Vector3
} from 'three'

export const tau = 2 * Math.PI
export const vec = (x, y, z) => new Vector3(x, y, z)
export const up = vec(0, 1, 0)
export const polar = (a, r, h = 0) => vec(Math.cos(a) * r, h, Math.sin(a) * r)
export const offset = (p, x, y, z) => vec(p.x + x, p.y + y, p.z + z)
export const along = (a, b, t) => a.clone().lerp(b, t)
export const rgb = (hex, f = 1) => new Color(hex).multiplyScalar(f)
export const white = rgb(0xffffff)
export const range = (rng, a, b) => a + (b - a) * rng()

// Keep vertices in world coordinates. This lets adjacent leaf sprays sample the
// same gust even when the stems and foliage use different materials.
export class Batch {
  positions = []
  normals = []
  colors = []
  uv = []
  wind = []
  indices = []

  add(p, n, color, light, u = 0, v = 0, wind = 0) {
    this.positions.push(p.x, p.y, p.z)
    this.normals.push(n.x, n.y, n.z)
    this.colors.push(color.r * light, color.g * light, color.b * light)
    this.uv.push(u, v)
    this.wind.push(wind)
    return this.wind.length - 1
  }

  // Left and right corners of one row, then left and right of the next.
  quad(a, b, c, d) {
    this.indices.push(a, b, c, b, d, c)
  }

  finish() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normals, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    g.setAttribute('flex', new Float32BufferAttribute(this.wind, 1))
    g.setIndex(this.indices)
    g.computeBoundingSphere()
    return g
  }
}

// Sweep tapered branch rings using a transported frame. Keeping the same
// angular phase down each trunk prevents the bark ridges from spiralling.
export function stem(batch, path, radii, tint, sides, {
  rib = 0, uv = 1, phase = 0, baseAO = 1, flex, node
} = {}) {
  const initial = path[1].clone().sub(path[0]).normalize()
  let axis = Math.abs(initial.y) > .91 ? vec(1, 0, 0) : up.clone()
  let height = phase
  for (let k = 0; k < path.length; k++) {
    const p = path[k]
    const dir = path[Math.min(k + 1, path.length - 1)].clone()
      .sub(path[Math.max(k - 1, 0)]).normalize()
    axis = axis.addScaledVector(dir, -axis.dot(dir)).normalize()
    const side = vec().crossVectors(dir, axis)
    if (k) height += p.distanceTo(path[k - 1]) * uv
    const light = (1 - (1 - baseAO) / (1 + k * k * .5)) * (node?.[k] ?? 1)
    const radius = radii[k]
    for (let i = 0; i <= sides; i++) {
      const a = i / sides * tau
      const n = axis.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a))
      const shape = Math.sin(a * 5 + phase) + .6 * Math.sin(3 * a + height * .8)
        + .47 * Math.cos(a * 11 - height * .78)
      const point = p.clone().addScaledVector(n, radius * (1 + rib * shape))
      const slope = (radii[Math.max(k - 1, 0)] - radii[Math.min(k + 1, path.length - 1)])
      n.addScaledVector(dir, slope * 1.7).normalize()
      const top = batch.add(point, n, tint, light * (1 + rib * shape),
        phase + i / sides, height, flex?.[k])
      if (i && k) batch.quad(top - sides - 2, top - sides - 1, top - 1, top)
    }
  }
}

// Map one of the 4 x 4 sprays. The stem starts in the middle of the bottom edge.
export function atlas(batch, tile, p, n, color, light, u, v, wind) {
  return batch.add(p, n, color, light,
    ((tile % 4) + .004 + .992 * u) * .25,
    (3 - (tile >> 2) + .004 + .992 * v) * .25, wind)
}

export function spray(batch, tile, root, direction, width, color, roll, {
  flex = .03, base = 0, arch = 0, lift = .4, fold = 0
} = {}) {
  const axis = direction.clone().normalize()
  const across = Math.abs(axis.y) < .985 ? vec().crossVectors(axis, up).normalize() : vec(1, 0, 0)
  across.applyAxisAngle(axis, roll)
  const flat = vec().crossVectors(across, axis).normalize()
  if (flat.y < 0) flat.negate()

  // A short spray can bend across its midrib without another row of vertices.
  const rows = arch ? 2 : 1, cols = fold ? 2 : rows
  for (let k = 0; k <= rows; k++) {
    const t = k / rows
    const center = root.clone().addScaledVector(direction, t)
    center.y += arch * 4 * t * (1 - t)
    for (let j = 0; j <= cols; j++) {
      const s = 2 * j / cols - 1
      const p = center.clone().addScaledVector(across, s * width * .5)
      p.addScaledVector(flat, arch * (.8 * s * (t - .6) - .86 * s * s))
      if (fold) p.addScaledVector(flat, -fold * (s * s + .8 * s * (t - .5)))
      const n = flat.clone().addScaledVector(across, s * .71)
        .addScaledVector(axis, (t - .35) * .94).addScaledVector(up, lift).normalize()
      const i = atlas(batch, tile, p, n, color, .67 + .4 * t, j / cols, t,
        base + (flex - base) * t)
      if (j && k) batch.quad(i - 2 - cols, i - 1 - cols, i - 1, i)
    }
  }
}

// A physical centre fold matters on the individual leaves closest to the eye.
export function blade(batch, tile, root, ray, width, color, roll, curl, base, end) {
  const flat = ray.clone().normalize()
  const side = vec().crossVectors(flat, up).normalize().applyAxisAngle(flat, roll)
  const normal = vec().crossVectors(side, flat)
  const height = ray.length()
  const steps = tile === 14 ? 7 : 3
  for (let i = 0; i <= steps; ++i) {
    const t = i / steps
    const center = root.clone().addScaledVector(ray, t)
    center.y += height * curl * t * (1 - t)
    const tangent = ray.clone().addScaledVector(up, curl * height * (1 - 2 * t)).normalize()
    for (const s of [-1, 0, 1]) {
      const p = center.clone().addScaledVector(side, width * s * .5)
        .addScaledVector(normal, width * (.12 * s * s + .19 * s * (t - .5)))
      const n = vec().crossVectors(side, tangent).addScaledVector(side, -.34 * s).normalize()
      const j = atlas(batch, tile, p, n, color, .88 + .14 * t, .5 + .5 * s, t,
        base + t * (end - base))
      if (i && s > -1) batch.quad(j - 4, j - 3, j - 1, j)
    }
  }
}
