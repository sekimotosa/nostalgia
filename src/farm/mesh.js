import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { oldWindow } from './window.js'
import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh,
  MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector2, Vector3,
} from 'three'
import { sheen, weather, glassy } from '../props/sheen.js'
import { engawaMaterial } from './tatami.js'

// Texture axes in metres. The second axis generally follows the length of a reed,
// plank, or sheet. Offsets are assigned once per timber, never per triangle.
const scales = { sugi: [1.4, 2.8], kaya: [4.1, 4.1], block: [6.4, 2], kawara: [2.4, 2.08], tin: [2.72, 2.72] }
const atlas = {
  dairy: [0, 0, 512, 640],
  caution: [512, 0, 512, 640],
  ice: [1024, 0, 512, 640],
  shop: [0, 640, 1024, 184],
  soda: [0, 824, 768, 200],
  family: [768, 824, 256, 128],
  address: [768, 952, 256, 72],
  calendar: [1024, 640, 256, 384],
  tobacco: [1280, 640, 256, 112],
  popsicle: [1280, 752, 256, 112],
  open: [1280, 864, 256, 160],
}

export function atlasUV(name, u, v) {
  const [x, y, w, h] = typeof name === 'number'
    ? [name % 8 * 192, 1024 + Math.floor(name / 8) * 256, 192, 256] : atlas[name]
  return [(x + 2 + (w - 4) * u) / 1536, 1 - (y + 2 + (h - 4) * (1 - v)) / 1536]
}

// tatami: imported veranda maps (tatami-assets.js) or null for the sugi boards.
export function materials(ctx, tatami = null) {
  const loader = new TextureLoader()
  // Build meshes while maps load, but don't render a partially loaded first frame.
  function load(file, color = false) {
    let tex
    const pending = new Promise((resolve, reject) => {
      tex = loader.load(import.meta.env.BASE_URL + 'farm/' + file + '.webp', resolve, undefined, reject)
    })
    ctx.ready.push(pending)
    if (color) tex.colorSpace = SRGBColorSpace
    tex.wrapS = tex.wrapT = RepeatWrapping
    tex.anisotropy = 4
    tex.name = file
    return tex
  }
  function base(name, params) {
    return new MeshStandardMaterial({ name: 'farm/' + name, vertexColors: true, ...params })
  }
  function mapped(name, strength) {
    return base(name, {
      map: load(name, true),
      normalMap: load(name + '-n'),
      roughnessMap: load(name + '-r'),
      normalScale: new Vector2(strength, strength),
    })
  }
  const enamel = load('enamel', true)
  // Weathering follows world height: splashed dirt at the foot of walls, rain
  // and rust streaks below eaves and sills, dust on what sits near the ground.
  const kaya = mapped('kaya', 0.94)
  // Old thatch weathers to a grey brown, darker than fresh straw.
  kaya.color.setRGB(0.8, 0.76, 0.72)
  const sugi = mapped('sugi', 0.76)
  const engawa = engawaMaterial(ctx, tatami, base, sugi)
  return {
    sugi: weather(sheen(sugi, 0.6), ctx, { splash: 0.35, streaks: 0.55 }),
    ...engawa && { engawa: weather(sheen(engawa, 0.6), ctx, { splash: 0.35, streaks: 0.55 }) },
    block: weather(sheen(mapped('block', 1.15)), ctx, { splash: 0.5, streaks: 0.85 }),
    kaya: sheen(kaya),
    kawara: sheen(mapped('kawara', 1.15), 0.9),
    tin: weather(sheen(mapped('tin', 0.93)), ctx, { splash: 0.2, streaks: 0.9, rust: 1 }),
    plain: weather(sheen(base('plaster', { roughness: 0.92 })), ctx, { splash: 0.55, streaks: 0.8 }),
    paint: weather(sheen(base('painted steel', { roughness: 0.3, metalness: 0.05 })), ctx, { splash: 0.25, streaks: 0.6, rust: 0.9 }),
    glazed: sheen(base('ceramic', { roughness: 0.1, metalness: 0 })),
    room: oldWindow(ctx,sheen(base('sliding window', { roughness:.095, metalness:0 }),.88)),
    pane: sheen(base('window', { roughness: 0.04, metalness: 0.3 })),
    glass: glassy(base('clear glass', { roughness: 0.03, transparent: true, opacity: 0.22, depthWrite: false })),
    sign: sheen(base('enamel', { map: enamel, roughness: 0.16, metalness: 0 })),
    flag: sheen(base('noren', { map: enamel, roughness: 0.84, side: DoubleSide })),
    cloth: sheen(base('cotton', { roughness: 0.92, side: DoubleSide })),
  }
}

const colors = new Map()
const white = new Color()
export function colorOf(c) {
  if (c?.isColor) return c
  if (!colors.has(c)) colors.set(c, new Color(c))
  return colors.get(c)
}

export function tone(c, intensity) {
  return colorOf(c).clone().multiplyScalar(intensity)
}

const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
const yUp = new Vector3(0, 1, 0)
const xRight = new Vector3(1, 0, 0)
const zFront = new Vector3(0, 0, 1)

class Batch {
  constructor() {
    this.positions = []
    this.uvs = []
    this.tints = []
    this.indices = []
    this.seams = []
    this.rounded = []
  }
  vertex(frame, [x, y, z], color, u, v) {
    this.positions.push(frame.x + x * frame.cos + z * frame.sin, y + frame.y,
      frame.z - x * frame.sin + z * frame.cos)
    this.tints.push(color.r, color.g, color.b)
    this.uvs.push(u, v)
  }
  mesh(material, shadows) {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new Float32BufferAttribute(this.tints, 3))
    geo.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2))
    if(this.rooms)geo.setAttribute('room',new Float32BufferAttribute(this.rooms,4))
    geo.setIndex(this.indices)
    geo.computeVertexNormals()
    // The end of a turned profile repeats its UV coordinate, but its lighting
    // must meet smoothly where the two ends of the texture are stitched.
    const normals = geo.getAttribute('normal')
    const a = new Vector3(), b = new Vector3()
    for (const [first,last] of this.seams) {
      a.fromBufferAttribute(normals,first)
      b.fromBufferAttribute(normals,last)
      a.add(b).normalize()
      normals.setXYZ(first,a.x,a.y,a.z)
      normals.setXYZ(last,a.x,a.y,a.z)
    }
    // The formed metal pieces carry their own analytic normals, including
    // the transition from the flat face to the lip.
    for (const [start, field, sin, cos] of this.rounded) {
      for (let i=0; i<field.count; i++) {
        const x=field.getX(i), z=field.getZ(i)
        normals.setXYZ(start+i,x*cos+z*sin,field.getY(i),z*cos-x*sin)
      }
    }
    geo.computeBoundingSphere()
    const mesh = new Mesh(geo, material)
    mesh.name = material.name
    mesh.castShadow = shadows && !material.transparent
    mesh.receiveShadow = true
    return mesh
  }
}

// A frame's local +z is its facade. Geometry is written directly into material
// batches in world space, keeping the slats, rafter tails and bricks inexpensive.
export class FarmBuilder {
  constructor(ctx, mats, seed, group, x = 0, y = 0, z = 0, angle = 0) {
    this.ctx = ctx
    this.materials = mats
    this.rng = ctx.random(seed)
    this.group = group || new Map()
    this.x = x
    this.y = y
    this.z = z
    this.angle = angle
    this.sin = Math.sin(angle)
    this.cos = Math.cos(angle)
  }
  world(x, y, z) {
    return [this.x + x * this.cos + z * this.sin, this.y + y, this.z - x * this.sin + z * this.cos]
  }
  frame(x, z, angle = 0, y = 0) {
    const frame = new FarmBuilder(this.ctx, this.materials, 0, this.group,
      ...this.world(x, y, z), this.angle + angle)
    frame.rng = this.rng
    return frame
  }
  block(x, z, w, d) {
    const [px, , pz] = this.world(x, 0, z)
    this.ctx.block(px, pz, w, d, this.angle)
  }
  // Ground contact is separate from collision. For example the clothesline
  // blocks an entire bay but touches the yard only at its two concrete feet.
  footprint(x, z, w, d, strength = .55, falloff = .5) {
    const [px, , pz] = this.world(x, 0, z)
    this.ctx.footprints ??= []
    this.ctx.footprints.push({ x:px, z:pz, w, d, angle:this.angle, strength, falloff })
  }
  flush(name, cast = true) {
    const result = new Group()
    result.name = name
    for (const [key, batch] of this.group) result.add(batch.mesh(this.materials[key], cast))
    this.ctx.scene.add(result)
    this.group.clear()
    return result
  }
  vary(c, amount = 0.16) {
    return tone(c, 1 + amount * (this.rng() * 2 - 1))
  }
  batch(key) {
    if (!this.group.has(key)) this.group.set(key, new Batch())
    return this.group.get(key)
  }
  // Parametric surface. Vertex callback returns [x,y,z,u,v,optionalTint].
  grid(mat, color, nx, ny, sample, loop = false) {
    const batch = this.batch(mat)
    const origin = batch.positions.length / 3
    const tint = colorOf(color)
    for (let j = 0; j <= ny; j++) {
      if (loop) {
        const row = origin + j * (nx + 1)
        batch.seams.push([row, row + nx])
      }
      for (let i = 0; i <= nx; i++) {
        const p = sample(i / nx, j / ny, i, j)
        batch.vertex(this, p, p[5] === undefined ? tint : colorOf(p[5]), p[3], p[4])
        if (j && i) {
          const k = origin + j * (nx + 1) + i
          batch.indices.push(k - nx - 2, k - nx - 1, k, k - nx - 2, k, k - 1)
        }
      }
    }
  }
  face(mat, color, a, b, c, d, uv, shades) {
    const batch = this.batch(mat)
    const i = batch.positions.length / 3
    const tint = colorOf(color)
    batch.vertex(this, a, shades?.[0] || tint, uv?.[0] ?? 0, uv?.[1] ?? 0)
    batch.vertex(this, b, shades?.[1] || tint, uv?.[2] ?? 1, uv?.[3] ?? 0)
    batch.vertex(this, c, shades?.[2] || tint, uv?.[4] ?? 1, uv?.[5] ?? 1)
    batch.indices.push(i, i + 1, i + 2)
    if (d) {
      batch.vertex(this, d, shades?.[3] || tint, uv?.[6] ?? 0, uv?.[7] ?? 1)
      batch.indices.push(i, i + 2, i + 3)
    }
  }
  panel(mat, color, x, y, z, w, h, uv) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2
    this.face(mat, color, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], uv)
  }
  sign(name, x, y, z, w, h) {
    const uv = [0, 1, 2, 3].flatMap(i => atlasUV(name, +(i === 1 || i === 2), +(i >= 2)))
    this.panel('sign', white, x, y, z, w, h, uv)
  }
  // Vector edges point from the center to the positive corners of the cuboid.
  prism(mat, color, x, y, z, e1, e2, e3) {
    const p = (a, b, c) => [
      x + a * e1.x + b * e2.x + c * e3.x,
      y + a * e1.y + b * e2.y + c * e3.y,
      z + a * e1.z + b * e2.z + c * e3.z,
    ]
    const A = p(-1, -1, 1), B = p(1, -1, 1), C = p(1, 1, 1), D = p(-1, 1, 1)
    const E = p(-1, -1, -1), F = p(1, -1, -1), G = p(1, 1, -1), H = p(-1, 1, -1)
    // Imported maps carry their tile size (tatami.js); sugi's grain runs down v.
    const own = this.materials?.[mat]?.userData
    const dims = scales[mat] ?? own?.metres
    const alongV = mat === 'sugi' || own?.grainAlongV
    const u = dims ? this.rng() : 0
    const v = mat === 'block' ? 0.24 : dims ? this.rng() : 0
    const plane = (a,b,c,d) => {
      let uv
      if (dims) {
        const w = distance(a,b), h = distance(b,c)
        if (alongV && w > h) {
          const U = u + h / dims[0], V = v + w / dims[1]
          uv = [u,v,u,V,U,V,U,v]
        } else {
          const U = u + w / dims[0], V = v + Math.min(h / dims[1], mat === 'block' ? 0.73 : Infinity)
          uv = [u,v,U,v,U,V,u,V]
        }
      }
      this.face(mat, color, a,b,c,d,uv)
    }
    plane(A,B,C,D)
    plane(F,E,H,G)
    plane(E,A,D,H)
    plane(B,F,G,C)
    plane(D,C,G,H)
    plane(E,F,B,A)
  }
  box(mat, color, x, y, z, w, h, d) {
    this.prism(mat, color, x,y,z, new Vector3(w/2,0,0),new Vector3(0,h/2,0),new Vector3(0,0,d/2))
  }
  // Preserve the existing batches, weathering, reflections and cast shadows.
  rounded(mat, color, x, y, z, w, h, d, radius, segments=1) {
    const geo = new RoundedBoxGeometry(w,h,d,segments,radius)
    const {position,normal,uv} = geo.attributes
    const batch = this.batch(mat), tint = colorOf(color)
    const base = batch.positions.length / 3
    batch.rounded.push([base,normal,this.sin,this.cos])
    for (let i=0; i<position.count; i++) {
      batch.vertex(this,[x+position.getX(i), y+position.getY(i), z+position.getZ(i)],tint,uv.getX(i),uv.getY(i))
      batch.indices.push(base+i)
    }
    geo.dispose()
  }
  beam(mat, color, a, b, w, d = w) {
    const along = new Vector3().fromArray(b).sub(new Vector3().fromArray(a)).multiplyScalar(0.5)
    const wide = new Vector3().crossVectors(along, Math.abs(along.z) < 0.97 * along.length() ? zFront : xRight)
      .normalize().multiplyScalar(w / 2)
    const deep = new Vector3().crossVectors(wide, along).normalize().multiplyScalar(d / 2)
    this.prism(mat, color, a[0] + along.x, a[1] + along.y, a[2] + along.z, wide, along, deep)
  }
  rod(mat, color, a, b, r, r2 = r, n = 8, caps = true) {
    const axis = new Vector3().fromArray(b).sub(new Vector3().fromArray(a))
    const len = axis.length()
    const wide = new Vector3().crossVectors(axis, Math.abs(axis.y) < len * 0.95 ? yUp : zFront).normalize()
    const side = new Vector3().crossVectors(wide, axis).normalize()
    const circle = (u, v) => {
      const theta = u * 2 * Math.PI, radius = r + v * (r2 - r)
      const x = Math.cos(theta) * radius, z = Math.sin(theta) * radius
      return [a[0] + axis.x * v + wide.x * x + side.x * z, a[1] + axis.y * v + wide.y * x + side.y * z,
        a[2] + axis.z * v + wide.z * x + side.z * z, u * Math.PI * r * 2, v * len / 2]
    }
    this.grid(mat, color, n, 1, (u,v) => circle(1-u,v),true)
    if (caps) {
      for (const end of [0, 1]) {
        const center = end ? b : a
        let previous = circle(0, end)
        for (let i=1;i<=n;i++) {
          const next = circle((end ? -i : i) / n, end)
          this.face(mat, color, center, previous, next)
          previous = next
        }
      }
    }
  }
  lathe(mat, color, x, y, z, profile, n = 12) {
    this.grid(mat, color, n, profile.length - 1, (u,v,i,j) => {
      const [h, r] = profile[j]
      const a = 2 * Math.PI * u
      return [x + Math.sin(a) * r, y + h, z + Math.cos(a) * r, u, v]
    },true)
  }
  oval(mat, color, x,y,z, w,h,d, n = 10, rows = 6) {
    this.grid(mat, color, n, rows, (u,v) => {
      const a = u * 2 * Math.PI, b = (v - 0.5) * Math.PI
      const s = Math.cos(b)
      return [x + w * s * Math.sin(a), y + h * Math.sin(b), z + d * s * Math.cos(a), u,v]
    },true)
  }
}
