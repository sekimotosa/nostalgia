import * as T from 'three'

// Every insect is modelled in metres in its own frame: +Z is the head, +Y the back.
// Wing vertices carry their hinge so the shader can sweep, fold and beat them.
class Kit {
  a = { position: [], normal: [], color: [], tone: [], uv: [], wing: [], hinge: [], pulse: [] }
  index = []
  add(g, { at = [0, 0, 0], scale = [1, 1, 1], turn = [0, 0, 0], color = 0xffffff, tone = color,
    paint, side = 0, pair = 0, hinge = [0, 0, 0], pulse = 0 } = {}) {
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...at),
      new T.Quaternion().setFromEuler(new T.Euler(...turn)), new T.Vector3(...scale)))
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv
    const base = this.a.position.length / 3, a = this.a
    const c1 = new T.Color(color), c2 = new T.Color(tone)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      a.position.push(x, y, z)
      a.normal.push(n.getX(i), n.getY(i), n.getZ(i))
      const [k1, k2] = paint ? paint(x, y, z, n.getX(i), n.getY(i), n.getZ(i)) : [c1, c2]
      a.color.push(k1.r, k1.g, k1.b)
      a.tone.push(k2.r, k2.g, k2.b)
      a.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0)
      a.wing.push(side, pair)
      a.hinge.push(...hinge)
      a.pulse.push(typeof pulse === 'function' ? pulse(x, y, z) : pulse)
    }
    if (g.index) for (const i of g.index.array) this.index.push(base + i)
    else for (let i = 0; i < p.count; i++) this.index.push(base + i)
    g.dispose()
    return this
  }
  finish() {
    const g = new T.BufferGeometry(), size = { position: 3, normal: 3, color: 3, tone: 3, uv: 2, wing: 2, hinge: 3, pulse: 1 }
    for (const [k, v] of Object.entries(this.a)) g.setAttribute(k, new T.Float32BufferAttribute(v, size[k]))
    g.setIndex(this.index)
    g.computeBoundingSphere()
    return g
  }
}

const hex = c => new T.Color(c)
const ball = (w = 8, h = 6) => new T.SphereGeometry(1, w, h)
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// A tapered sweep along -Z with an elliptical section.
function sweep(z0, z1, radius, rings, sides, flat = 1, lift = () => 0) {
  const g = new T.BufferGeometry(), pos = [], nor = [], uv = [], idx = []
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, z = z0 + (z1 - z0) * t, r = Math.max(radius(t), 1e-5)
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2, s = Math.sin(a), c = Math.cos(a)
      pos.push(s * r, lift(t) + c * r * flat, z)
      const n = new T.Vector3(s * flat, c, 0).normalize()
      nor.push(n.x, n.y, n.z)
      uv.push(t, j / sides)
      if (i && j) {
        const k = i * (sides + 1) + j
        idx.push(k - sides - 2, k - 1, k - sides - 1, k - sides - 1, k - 1, k)
      }
    }
  }
  // End caps keep the silhouette closed when the tube is seen end-on.
  for (const t of [0, 1]) {
    const z = z0 + (z1 - z0) * t, r = Math.max(radius(t), 1e-5), centre = pos.length / 3
    pos.push(0, lift(t), z); nor.push(0, 0, t ? -1 : 1); uv.push(t, 0)
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2
      pos.push(Math.sin(a) * r, lift(t) + Math.cos(a) * r * flat, z); nor.push(0, 0, t ? -1 : 1); uv.push(t, 0)
      if (j) t ? idx.push(centre, centre + j, centre + j + 1) : idx.push(centre, centre + j + 1, centre + j)
    }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

function stick(kit, points, r, color, tone = color) {
  for (let i = 1; i < points.length; i++) {
    const a = new T.Vector3(...points[i - 1]), b = new T.Vector3(...points[i])
    const g = new T.CylinderGeometry(r * .8, r, a.distanceTo(b), 4, 1, true)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize()))
    kit.add(g, { at: a.lerp(b, .5).toArray(), color, tone })
  }
}

// A flat membrane: span along +X from the hinge, leading edge towards +Z.
// uv.x runs root to tip and uv.y leading to trailing edge.
function membrane(steps, outline) {
  const g = new T.BufferGeometry(), pos = [], uv = [], idx = []
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, [x, front, back] = outline(u)
    for (let j = 0; j <= 2; j++) {
      const v = j / 2
      pos.push(x, 0, front + (back - front) * v)
      uv.push(u, v)
      if (i && j) {
        const k = i * 3 + j
        idx.push(k - 4, k - 1, k - 3, k - 3, k - 1, k)
      }
    }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

function mirrored(kit, side, g, opts) {
  if (side < 0) {
    g.scale(-1, 1, 1)
    const idx = g.index.array
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]
  }
  kit.add(g, { ...opts, side })
}

// シオカラトンボ in color, ウスバキトンボ / アキアカネ in tone. About 52 mm long.
export function dragonflyBody() {
  const kit = new Kit()
  const eye = [hex(0x27434c), hex(0x6b2c1a)], face = [hex(0x3c4a4c), hex(0xb98a46)]
  kit.add(ball(10, 8), { at: [.0021, .0013, .0196], scale: [.0031, .003, .0029], color: eye[0], tone: eye[1] })
  kit.add(ball(10, 8), { at: [-.0021, .0013, .0196], scale: [.0031, .003, .0029], color: eye[0], tone: eye[1] })
  kit.add(ball(8, 6), { at: [0, -.0004, .0216], scale: [.0026, .0021, .0017], color: face[0], tone: face[1] })
  kit.add(ball(10, 8), { at: [0, .0004, .0104], scale: [.003, .0039, .0058], turn: [-.35, 0, 0],
    paint: (x, y, z, nx, ny) => {
      const stripe = Math.abs(Math.sin((z * 900 + y * 500))) > .8
      return [hex(stripe ? 0x121212 : ny > .3 ? 0x3a3f40 : 0x2c2a25), hex(stripe ? 0x5a3a18 : 0xa8783a)]
    } })
  const radius = t => .0024 * (1 - .4 * smooth(.05, .25, t)) + .0003 * Math.exp(-(((t - .78) / .08) ** 2)) - .0012 * smooth(.82, 1, t)
  kit.add(sweep(.0045, -.0335, radius, 18, 7, .86, t => .0002 * Math.sin(t * Math.PI)), {
    paint: (x, y, z, nx, ny) => {
      const t = (.0045 - z) / .038, joint = (t * 10) % 1 < .07 && t > .1
      const pruinose = t > .09 && t < .72
      const blue = pruinose ? (ny < -.4 ? 0x4c5660 : 0x93abbf) : 0x121313
      const back = ny > .75 && Math.abs(nx) < .35 && t > .25
      const orange = t > .9 ? 0x6b3412 : back ? 0x5a2c12 : ny < -.4 ? 0x9a6a2c : 0xc98a33
      return [hex(joint ? 0x1d2024 : blue), hex(joint ? 0x6a4520 : orange)]
    } })
  stick(kit, [[.0004, 0, -.0335], [.0006, .0002, -.0352]], .00025, 0x101010, 0x3a2410)
  stick(kit, [[-.0004, 0, -.0335], [-.0006, .0002, -.0352]], .00025, 0x101010, 0x3a2410)
  for (const s of [-1, 1]) for (const [z, reach] of [[.0135, .004], [.0112, .001], [.009, -.0025]]) {
    stick(kit, [[s * .0012, -.0028, z], [s * .0042, -.0045, z + .0015], [s * .0055, -.0068, z + reach]],
      .00032, 0x151515, 0x2a1d12)
  }
  return kit.finish()
}

export function dragonflyWings() {
  const kit = new Kit()
  for (const side of [-1, 1]) {
    for (const pair of [0, 1]) {
      const length = pair ? .0365 : .0385
      const hinge = [side * .0012, .0036, pair ? .0074 : .0124]
      const g = membrane(10, u => {
        const tip = Math.sqrt(Math.max(0, 1 - u ** 5))
        const width = (pair ? .0125 - .0042 * smooth(0, .45, u) : .0046 + .0036 * smooth(0, .3, u)) * (.25 + .75 * tip)
        const front = .0006 + .0012 * u - (1 - tip) * width * .3
        return [u * length, front, front - width]
      })
      g.translate(0, 0, 0)
      mirrored(kit, side, g, { at: hinge, pair, hinge, color: 0xffffff })
    }
  }
  return kit.finish()
}

// アブラゼミ in color, ミンミンゼミ in tone, belly on the bark at y = 0.
export function cicadaBody() {
  const kit = new Kit()
  const dark = [hex(0x2b2219), hex(0x141613)]
  kit.add(ball(10, 7), { at: [0, .0058, .0312], scale: [.0062, .0033, .0031],
    paint: (x) => [dark[0], hex(Math.abs(x) < .002 ? 0x3d6a36 : 0x121411)] })
  for (const s of [-1, 1]) kit.add(ball(8, 6), { at: [s * .0063, .0064, .0316], scale: [.0021, .0021, .0021], color: 0x3a2c1f, tone: 0x56584a })
  kit.add(ball(10, 7), { at: [0, .0066, .0262], scale: [.0074, .0046, .0046],
    paint: (x, y, z, nx, ny) => [hex(Math.abs(nx) > .8 ? 0x5a4630 : 0x2e251b), hex(Math.abs(nx) > .7 || z > .0295 ? 0x4c8a42 : 0x171a14)] })
  kit.add(ball(10, 7), { at: [0, .0064, .0188], scale: [.0068, .0053, .0062],
    paint: (x, y, z) => {
      const w = Math.abs(Math.abs(x) - .0025 - (z - .0188) * .3) < .0009 && y > .009
      return [hex(w ? 0x4a3a2a : 0x231c15), hex(w ? 0x5c9a4c : 0x131512)]
    } })
  const pulse = (x, y, z) => smooth(.0125, -.006, z)
  kit.add(sweep(.0135, -.0075, t => .0066 * Math.sqrt(Math.max(0, 1 - t ** 2.6)) * (1 - .15 * t), 10, 9, .82, t => .0056 - .0012 * t * t), {
    pulse,
    paint: (x, y, z, nx, ny) => {
      const t = (.0135 - z) / .021, band = (t * 7) % 1 < .14
      const frost = ny < .2 && t < .45
      return [hex(band ? 0x15110c : frost ? 0x6a6458 : 0x2a2017), hex(band ? 0x0e0f0c : frost ? 0x7f8478 : 0x1a1c17)]
    } })
  for (const s of [-1, 1]) {
    stick(kit, [[s * .0028, .0022, .026], [s * .0062, .0036, .0285], [s * .0068, .0002, .0322]], .0006, 0x2a2016, 0x1e2a1a)
    stick(kit, [[s * .0034, .0022, .021], [s * .008, .0045, .0205], [s * .0098, 0, .019]], .00045, 0x2a2016, 0x1e2a1a)
    stick(kit, [[s * .0032, .0024, .0155], [s * .0082, .0046, .012], [s * .0098, 0, .0065]], .00045, 0x2a2016, 0x1e2a1a)
  }
  folded(kit, 0x5b3d22)
  return kit.finish()
}

// Forewings at rest form a roof with the costa along the lower outer edge.
function folded(kit, color, pulse = 0) {
  for (const side of [-1, 1]) {
    const hinge = [side * .0056, .0098, .0212]
    const g = new T.BufferGeometry(), pos = [], uv = [], idx = []
    const steps = 10
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, z = .0212 - .0455 * u, tip = Math.sqrt(Math.max(0, 1 - u ** 4))
      const outer = .0054 + .0068 * Math.sin(Math.PI / 2 * Math.min(1, u * 1.4)) * tip + (1 - tip) * .002
      const inner = .0046 * (1 - smooth(0, .3, u)) + .0045 * (1 - tip)
      const yOut = .0092 - .0058 * smooth(0, .4, u) + .0026 * (1 - tip)
      const yIn = .0118 - .0028 * smooth(.3, 1, u)
      for (let j = 0; j <= 2; j++) {
        const v = j / 2, x = outer + (inner - outer) * v
        const y = yOut + (yIn - yOut) * v + .0011 * Math.sin(Math.PI * v)
        pos.push(side * x, y, z)
        uv.push(u, v)
        if (i && j) {
          const k = i * 3 + j
          side < 0 ? idx.push(k - 4, k - 3, k - 1, k - 3, k, k - 1) : idx.push(k - 4, k - 1, k - 3, k - 3, k - 1, k)
        }
      }
    }
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    g.computeVertexNormals()
    kit.add(g, { side, pair: 0, hinge, color, pulse })
  }
}

export function cicadaWings() {
  const kit = new Kit()
  folded(kit, 0xffffff)
  return kit.finish()
}

// 抜け殻: a hollow nymph skin, split along the back, gripping with its forelegs.
export function cicadaShell() {
  const kit = new Kit()
  const amber = (x, y, z, nx, ny) => {
    const split = ny > .93 && z > .014
    return [hex(split ? 0xb58040 : 0x6a3c18), hex(0)]
  }
  kit.add(ball(10, 7), { at: [0, .0052, .0305], scale: [.0056, .0042, .0042], paint: amber })
  for (const s of [-1, 1]) kit.add(ball(6, 5), { at: [s * .0052, .0062, .031], scale: [.0018, .0018, .0018], color: 0x6a3a16 })
  kit.add(ball(10, 7), { at: [0, .0066, .0205], scale: [.0068, .0068, .0088], paint: amber })
  for (const s of [-1, 1]) kit.add(ball(8, 6), { at: [s * .0058, .0062, .0158], scale: [.0026, .0016, .0062], turn: [0, s * .25, 0], color: 0x7a4820 })
  kit.add(sweep(.0135, -.0072, t => .0066 * Math.sqrt(Math.max(0, 1 - t ** 2.2)), 10, 9, .85, t => .006 - .0014 * t), {
    paint: (x, y, z) => [hex(((.0135 - z) / .0207 * 7) % 1 < .18 ? 0x4a2a10 : 0x744420), hex(0)] })
  for (const s of [-1, 1]) {
    stick(kit, [[s * .0035, .0028, .0262], [s * .0075, .0042, .0318], [s * .006, .0003, .0372]], .0011, 0x7a4519)
    stick(kit, [[s * .0036, .0026, .0205], [s * .0085, .0042, .0185], [s * .0102, .0001, .0175]], .0005, 0x80501f)
    stick(kit, [[s * .0034, .0028, .0145], [s * .0085, .0042, .0105], [s * .0102, .0001, .0055]], .0005, 0x80501f)
  }
  return kit.finish()
}

// モンシロチョウ: a dark body under four broad white wings, about 50 mm across.
export function butterfly() {
  const kit = new Kit()
  kit.add(ball(8, 6), { at: [0, 0, .0088], scale: [.0016, .0016, .0016], color: 0x222222 })
  kit.add(ball(8, 6), { at: [0, 0, .0042], scale: [.0021, .0022, .0042], color: 0x3a3a38 })
  kit.add(sweep(.001, -.0125, t => .0015 * (1 - .5 * t), 8, 6), { color: 0x4a4a46 })
  for (const s of [-1, 1]) stick(kit, [[s * .0006, .0008, .0098], [s * .0035, .0045, .0195]], .00018, 0x202020)
  const shape = (pair, side) => {
    const outline = pair ? [[0, .0005], [.006, .0012], [.0125, -.0008], [.0172, -.0055], [.0165, -.0115], [.0112, -.0158], [.0045, -.0162], [.0008, -.0095]]
      : [[0, .0016], [.008, .0046], [.0158, .0063], [.0222, .0052], [.0252, .0018], [.0242, -.0042], [.0198, -.0092], [.0118, -.0108], [.0042, -.0068], [.0004, -.0012]]
    const g = new T.BufferGeometry(), pos = [0, 0, 0], uv = [0, 0], idx = []
    outline.forEach(([x, z], i) => {
      pos.push(x, 0, z); uv.push(x / .025, z / .025)
      if (i) idx.push(0, i + 1, i)
    })
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    const hinge = [side * .001, .0012, pair ? .0022 : .0052]
    mirrored(kit, side, g, { at: hinge, pair, hinge, color: 0xf2f1ea })
  }
  for (const side of [-1, 1]) for (const pair of [0, 1]) shape(pair, side)
  return kit.finish()
}
