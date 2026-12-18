// Which faces of the curve mirror's probe cube (render/daylight.js) an eye can
// see in the mirror (props/street.js). The mirror is a spherical cap that
// reflects each view ray about its normal and looks the result up in the
// cube, so from one eye it shows only part of the cube; the face behind the
// mirror is seen only at grazing angles. Faces follow CubeCamera's order:
// +X, -X, +Y, -Y, +Z, -Z (bit i is face i).
//
// daylight.js does NOT skip faces: the paddy water (water/paddy.js) reads the
// same cube in every direction, and wherever the mirror is on screen the
// paddy is too (test-results/r9/mirror/sweep-before.log: 13003 of 13003), so
// every face is always needed. It uses only frontVisible() below.
export const ALL_FACES = 63

// Whether the eye at (x, y, z) sees the reflecting side of the cap, directly
// or in one of the flat water sheets (THREE.Plane-like {normal, constant},
// the river and puddle reflections, water/reflection.js). From behind, only
// the back of the cap shows and nothing in it changes with the probe.
// `slack` (≥0, cosine) counts views just past grazing as seen, so a refresh
// starts before the face comes round.
export function frontVisible(samples, x, y, z, planes = [], slack = 0) {
  const sees = (ex, ey, ez) => {
    for (let i = 0; i < samples.length; i += 6) {
      const dx = samples[i] - ex, dy = samples[i + 1] - ey, dz = samples[i + 2] - ez
      const along = dx * samples[i + 3] + dy * samples[i + 4] + dz * samples[i + 5]
      if (along < slack * Math.hypot(dx, dy, dz)) return true
    }
    return false
  }
  if (sees(x, y, z)) return true
  for (const p of planes) {
    const n = p.normal, k = -2 * (n.x * x + n.y * y + n.z * z + p.constant)
    if (sees(x + n.x * k, y + n.y * k, z + n.z * k)) return true
  }
  return false
}

// World-space points and normals of the cap's vertices. The mirror never moves.
export function capSamples(mesh) {
  mesh.updateMatrixWorld()
  const { position: p, normal: n } = mesh.geometry.attributes
  const e = mesh.matrixWorld.elements, out = new Float64Array(p.count * 6)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const a = n.getX(i), b = n.getY(i), c = n.getZ(i)
    const nx = e[0] * a + e[4] * b + e[8] * c, ny = e[1] * a + e[5] * b + e[9] * c, nz = e[2] * a + e[6] * b + e[10] * c
    const l = Math.hypot(nx, ny, nz) || 1
    out.set([e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13],
      e[2] * x + e[6] * y + e[10] * z + e[14], nx / l, ny / l, nz / l], i * 6)
  }
  return out
}

export function faceOf(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
  return ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5)
}

// Face f holds the directions v with s·v[a] ≥ |v[b]| and s·v[a] ≥ |v[c]|.
function inFace(v, a, s, eps) {
  const m = s * v[a] + eps
  return m >= Math.abs(v[(a + 1) % 3]) && m >= Math.abs(v[(a + 2) % 3])
}

// Cosine of the angle from unit direction d to the nearest direction of face f.
export function cosToFace(d, f) {
  const a = f >> 1, s = f & 1 ? -1 : 1, b = (a + 1) % 3, c = (a + 2) % 3
  if (inFace(d, a, s, 0)) return 1
  let best = -1
  const v = [0, 0, 0]
  // The nearest direction lies on one of the four bounding great circles...
  for (const [k, sign] of [[b, 1], [b, -1], [c, 1], [c, -1]]) {
    // Plane s·v[a] = sign·v[k], normal (s·e_a − sign·e_k)/√2.
    const dn = (s * d[a] - sign * d[k]) / Math.SQRT2
    v[0] = d[0]; v[1] = d[1]; v[2] = d[2]
    v[a] -= dn * s / Math.SQRT2
    v[k] += dn * sign / Math.SQRT2
    const l = Math.hypot(v[0], v[1], v[2])
    if (l < 1e-9) continue
    v[0] /= l; v[1] /= l; v[2] /= l
    if (inFace(v, a, s, 1e-9)) best = Math.max(best, d[0] * v[0] + d[1] * v[1] + d[2] * v[2])
  }
  // ...or at one of its four corners.
  for (const sb of [1, -1]) for (const sc of [1, -1])
    best = Math.max(best, (s * d[a] + sb * d[b] + sc * d[c]) / Math.sqrt(3))
  return best
}

// Faces within `margin` radians of unit direction d.
export function facesNear(d, margin) {
  const limit = Math.cos(margin)
  let mask = 1 << faceOf(d[0], d[1], d[2])
  for (let f = 0; f < 6; f++) if (!(mask >> f & 1) && cosToFace(d, f) >= limit) mask |= 1 << f
  return mask
}

// Faces the eye at (x, y, z) can see in the cap, each widened by `margin`
// radians (motion between frames, filtering at face edges). 0 when the eye is
// behind the mirror.
export function mirrorFaces(samples, x, y, z, margin) {
  let mask = 0
  const r = [0, 0, 0]
  for (let i = 0; i < samples.length && mask !== ALL_FACES; i += 6) {
    const dx = samples[i] - x, dy = samples[i + 1] - y, dz = samples[i + 2] - z
    const nx = samples[i + 3], ny = samples[i + 4], nz = samples[i + 5]
    const along = dx * nx + dy * ny + dz * nz
    // The eye is behind this point's tangent plane: the point faces away.
    if (along >= 0) continue
    const l = Math.hypot(dx, dy, dz)
    const k = 2 * along / l
    r[0] = dx / l - k * nx; r[1] = dy / l - k * ny; r[2] = dz / l - k * nz
    mask |= facesNear(r, margin)
  }
  return mask
}
