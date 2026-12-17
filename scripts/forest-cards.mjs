// Forest impostor fragment budget without a browser (node scripts/forest-cards.mjs).
// Rebuilds the same variants and planting as src/grove/woodland.js, replays
// the impostor vertex shader (src/grove/impostor.js) on the CPU and sums the
// screen area of the strip cards per LOD from the capture viewpoints. The
// area is the number of fragments the impostor shader runs (it writes
// gl_FragDepth in the near LOD, so there is no early depth rejection).
//   hidden: cards of trees inside the fade start (real trees stand there);
//           every fragment used to be dithered away after the atlas reads,
//           the vertex shader now drops them.
//   dither: cards in the fade ring; ditheredOut is the share discarded
//           (low quality discards it before the atlas reads).
// Also the far / wide static sun maps (render/far-shadow.js), whose shadow
// material now stops after the alpha test.
//
//   LOW=1          low quality planting and map sizes (ctx.low)
//   WIDTH/HEIGHT   screen size (1440×810)
//   OUT=<file>     write the JSON there as well
import * as T from 'three'
import { writeFileSync } from 'node:fs'
import { VARIANTS, parts, plant, GEOMETRY, FADE } from '../src/grove/woodland.js'
import { measure, profile, BANDS } from '../src/grove/impostor-bake.js'
import { ground } from '../src/land.js'

const low = !!process.env.LOW
const width = Number(process.env.WIDTH || 1440), height = Number(process.env.HEIGHT || 810)
const views = {
  start: [0, 22, .06, .044], lane: [-.7, 11.4, .21, .02], river: [3.27, 7, -.81, -.39],
  bridge: [6.7, .8, -2.97, -.19], reverse: [-.42, 7.7, 3.02, .045], path: [.89, 33, .11, .039],
  shop: [16.1, -1.36, -.46, .15], farmhouse: [-5.55, 2.42, .47, .12],
  // walkable spots near the valley edges, where the forest is close
  'edge-e': [50, 0, -Math.PI / 2, .05], 'edge-w': [-50, 0, Math.PI / 2, .05],
  'edge-n': [0, -60, 0, .05], 'edge-s': [-3, 62, Math.PI, .05]
}

export function build() {
  const models = VARIANTS.map(v => ({ ...v, parts: parts(v.make) }))
  const metas = models.map(v => {
    const m = measure(v.parts)
    const hh = (m.ymax - m.ymin) / 2
    const r = m.r, W = 2 * r * 1.03, H = 2 * Math.hypot(hh, r) * 1.03
    return { name: v.name, ymin: m.ymin, ymax: m.ymax, r, cy: (m.ymin + m.ymax) / 2, W, H, bands: profile(v.parts, m) }
  })
  const trees = plant({ low }, models)
  return { models, metas, trees }
}

// The vertex shader: card rows in tree space (unscaled) for an eye at camL.
// Returns { rows: [[halfWidth, y]...], right, toward, te, dist }.
export function card(meta, camL, strips = BANDS) {
  const { ymin, ymax, r, cy } = meta
  const tx = camL.x, ty = camL.y - cy, tz = camL.z
  const dist = Math.hypot(tx, ty, tz)
  const lxz = Math.hypot(tx, tz)
  const hx = tx / lxz, hz = tz / lxz
  const te = Math.min(Math.abs(ty / dist) / Math.max(lxz / dist, 1e-3), .7)
  const grow = 1 + r / Math.max(dist, 2 * r)
  const y0 = ymin - r * te, y1 = ymax + r * te
  const bands = meta.bands
  const rows = []
  for (let k = 0; k <= strips; k++) {
    const yl = y0 + (y1 - y0) * k / strips
    const bt = Math.min(Math.max((yl - ymin) / (ymax - ymin), 0), 1) * BANDS
    const bi = Math.floor(Math.min(bt, BANDS - 1))
    const hw = Math.max(bands[bi], bands[bi + 1]) * r
    rows.push([hw * grow, (yl - cy) * grow + cy])
  }
  return { rows, right: [hz, 0, -hx], toward: [hx, 0, hz], te, dist }
}

// Screen area (px) of a convex polygon given in world space, clipped to the
// near plane and the screen.
function area(points, camera) {
  let poly = points.map(p => p.clone().applyMatrix4(camera.matrixWorldInverse))
  poly = clip(poly, p => -p.z - camera.near)
  if (poly.length < 3) return 0
  const s = poly.map(p => {
    const q = p.clone().applyMatrix4(camera.projectionMatrix)
    return [(q.x + 1) * width / 2, (q.y + 1) * height / 2]
  })
  let pp = s
  for (const [axis, lim, sign] of [[0, 0, 1], [0, width, -1], [1, 0, 1], [1, height, -1]]) {
    pp = clip2(pp, q => sign * (q[axis] - lim))
    if (pp.length < 3) return 0
  }
  let a = 0
  for (let i = 0; i < pp.length; i++) {
    const [x0, y0] = pp[i], [x1, y1] = pp[(i + 1) % pp.length]
    a += x0 * y1 - x1 * y0
  }
  return Math.abs(a) / 2
}
function clip(poly, f) {
  const out = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b)
    if (fa >= 0) out.push(a)
    if ((fa >= 0) !== (fb >= 0)) out.push(a.clone().lerp(b, fa / (fa - fb)))
  }
  return out
}
function clip2(poly, f) {
  const out = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b)
    if (fa >= 0) out.push(a)
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) }
  }
  return out
}

// Same chunks as impostorField: sectors × distance rings, LOD by box distance.
function chunks(metas, trees) {
  const count = trees.length / 8, SECTORS = 32, RINGS = [0, 130, 260, 480, 800, 1200, 4000]
  const bins = new Map()
  let maxScale = 0
  for (let i = 0; i < count; i++) {
    const x = trees[i * 8], z = trees[i * 8 + 2], d = Math.hypot(x, z)
    const ring = RINGS.findIndex((r, k) => d >= r && d < RINGS[k + 1])
    const sectors = ring < 2 ? SECTORS / 2 : SECTORS
    const key = ring * 100 + Math.floor(((Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1) * sectors)
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key).push(i)
    maxScale = Math.max(maxScale, trees[i * 8 + 3])
  }
  const maxR = Math.max(...metas.map(v => v.r)) * maxScale, maxH = Math.max(...metas.map(v => v.ymax)) * maxScale
  return [...bins.values()].map(list => {
    const box = new T.Box3()
    for (const t of list) box.expandByPoint(new T.Vector3(trees[t * 8], trees[t * 8 + 1], trees[t * 8 + 2]))
    box.min.x -= maxR; box.min.z -= maxR; box.max.x += maxR; box.max.z += maxR
    box.min.y -= 2; box.max.y += maxH
    return { list, box }
  })
}

export function budget({ metas, trees }, [x, z, yaw, pitch]) {
  const camera = new T.PerspectiveCamera(61, width / height, .035, 1850)
  camera.position.set(x, ground(x, z) + 1.245, z)
  const dir = new T.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
  camera.lookAt(camera.position.clone().add(dir))
  camera.updateMatrixWorld()
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
  const frustum = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
  const fade0 = GEOMETRY - FADE, fade1 = GEOMETRY
  const sum = { near: 0, mid: 0, far: 0, quad: 0, hidden: 0, dither: 0, ditheredOut: 0, trees: 0, cards: 0 }
  const cam = camera.position, v = new T.Vector3()
  for (const { list, box } of chunks(metas, trees)) {
    if (!frustum.intersectsSphere(box.getBoundingSphere(new T.Sphere()))) continue
    const d = box.distanceToPoint(cam)
    const lod = d >= 900 ? 'quad' : d < 220 ? 'near' : d < 520 ? 'mid' : 'far'
    for (const t of list) {
      const o = t * 8, s = trees[o + 3], c = Math.cos(trees[o + 4]), sn = Math.sin(trees[o + 4])
      const meta = metas[trees[o + 5]]
      const rx = (cam.x - trees[o]) / s, ry = (cam.y - trees[o + 1]) / s, rz = (cam.z - trees[o + 2]) / s
      const camL = { x: c * rx - sn * rz, y: ry, z: sn * rx + c * rz }
      const k = card(meta, camL, lod === 'quad' ? 1 : BANDS)
      const world = (lx, ly, lz) => {
        lx += k.toward[0] * meta.r * .35; lz += k.toward[2] * meta.r * .35
        return v.set((c * lx + sn * lz) * s + trees[o], ly * s + trees[o + 1], (-sn * lx + c * lz) * s + trees[o + 2]).clone()
      }
      let px = 0
      for (let j = 0; j < k.rows.length - 1; j++) {
        const [w0, y0] = k.rows[j], [w1, y1] = k.rows[j + 1], R = k.right
        px += area([world(-R[0] * w0, y0, -R[2] * w0), world(R[0] * w0, y0, R[2] * w0),
          world(R[0] * w1, y1, R[2] * w1), world(-R[0] * w1, y1, -R[2] * w1)], camera)
      }
      if (!px) continue
      sum.cards++
      const fade = smoothstep(fade0, fade1, Math.hypot(cam.x - trees[o], cam.y - trees[o + 1], cam.z - trees[o + 2]))
      if (fade <= 0) { sum.hidden += px; continue }
      if (fade < 1) { sum.dither += px; sum.ditheredOut += px * (1 - fade) }
      sum[lod] += px
      sum.trees++
    }
  }
  const shaded = sum.near + sum.mid + sum.far + sum.quad
  // before: every card rasterised; after: without the faded-out cards
  return { ...round(sum), before: Math.round(shaded + sum.hidden), after: Math.round(shaded) }
}
// The far (230 m) and wide (2.9 km) static sun maps of render/far-shadow.js:
// every impostor chunk inside the light's box draws its strip card turned to
// the sun with the shadow material. Returns texels drawn per map.
export function shadowBudget({ metas, trees }, sun = new T.Vector3(-.46, .86, .32).normalize()) {
  const FAR = 230, WIDE = 2900
  const maps = {
    far: [new T.Box3(new T.Vector3(-FAR / 2, -8, -6 - FAR / 2), new T.Vector3(FAR / 2, 45, -6 + FAR / 2)), low ? 2048 : 3072],
    wide: [new T.Box3(new T.Vector3(-WIDE / 2, -12, -WIDE / 2), new T.Vector3(WIDE / 2, 520, WIDE / 2)), low ? 1536 : 2048]
  }
  const out = {}
  for (const [name, [box, size]] of Object.entries(maps)) {
    const c = box.getCenter(new T.Vector3()), reach = box.getSize(new T.Vector3()).length()
    const cam = new T.OrthographicCamera()
    cam.position.copy(c).addScaledVector(sun, reach); cam.lookAt(c); cam.updateMatrixWorld()
    const inv = cam.matrixWorld.clone().invert(), lo = new T.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate(), v = new T.Vector3()
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv)
      lo.min(v); hi.max(v)
    }
    const texel = Math.max(hi.x - lo.x, hi.y - lo.y) / size
    let px = 0, n = 0
    const P = cam.position, w = new T.Vector3()
    for (let t = 0; t < trees.length / 8; t++) {
      const o = t * 8, s = trees[o + 3], co = Math.cos(trees[o + 4]), sn = Math.sin(trees[o + 4]), meta = metas[trees[o + 5]]
      const rx = (P.x - trees[o]) / s, ry = (P.y - trees[o + 1]) / s, rz = (P.z - trees[o + 2]) / s
      const k = card(meta, { x: co * rx - sn * rz, y: ry, z: sn * rx + co * rz }, BANDS)
      const pts = []
      let a = 0
      const proj = (lx, ly, lz) => {
        lx += k.toward[0] * meta.r * .35; lz += k.toward[2] * meta.r * .35
        w.set((co * lx + sn * lz) * s + trees[o], ly * s + trees[o + 1], (-sn * lx + co * lz) * s + trees[o + 2]).applyMatrix4(inv)
        return [w.x, w.y]
      }
      for (let j = 0; j < k.rows.length - 1; j++) {
        const [w0, y0] = k.rows[j], [w1, y1] = k.rows[j + 1], R = k.right
        const q = [proj(-R[0] * w0, y0, -R[2] * w0), proj(R[0] * w0, y0, R[2] * w0), proj(R[0] * w1, y1, R[2] * w1), proj(-R[0] * w1, y1, -R[2] * w1)]
        if (j === 0) pts.push(q[0])
        for (let i = 0; i < 4; i++) { const [x0, y0_] = q[i], [x1, y1_] = q[(i + 1) % 4]; a += (x0 * y1_ - x1 * y0_) / 2 }
      }
      const [qx, qy] = pts[0]
      if (qx < lo.x || qx > hi.x || qy < lo.y || qy > hi.y) continue
      px += Math.abs(a) / (texel * texel); n++
    }
    out[name] = { size, texel: +texel.toFixed(3), trees: n, texels: Math.round(px) }
  }
  return out
}
const smoothstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t) }
const round = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]))

if (import.meta.url === `file://${process.argv[1]}`) {
  const scene = build()
  const out = { low, width, height, trees: scene.trees.length / 8, views: {} }
  for (const [name, spec] of Object.entries(views)) {
    const r = out.views[name] = budget(scene, spec)
    const pct = r.before ? (100 * (r.after - r.before) / r.before).toFixed(1) + '%' : '-'
    console.log(`${name.padEnd(9)} before ${r.before}  after ${r.after} (${pct})  faded-out ${r.hidden}  fade ring ${r.dither} (discarded ${r.ditheredOut})  near/mid/far/quad ${r.near}/${r.mid}/${r.far}/${r.quad}`)
  }
  out.shadow = shadowBudget(scene)
  console.log('shadow maps (sun at 13:00, card texels = shadow pass fragments)', JSON.stringify(out.shadow))
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 1))
}
