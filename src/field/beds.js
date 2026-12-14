import * as T from 'three'
import { eyeOnly } from '../render/layers.js'

// The draw lists live a little longer than a single frame. Inflate the actual
// camera frustum to include all the motion possible before the next refresh.
const MOVE = .36, TURN = .066
const ROTATION_CHORD = 2 * Math.sin(TURN / 2)
const CELL_RADIUS = Math.SQRT2 * 2.5
const LOD_MARGIN = MOVE + .4 // covers per-hill transition jitter in rice.js

function bindPlants(list, stride) {
  const data = new T.InstancedInterleavedBuffer(list.array, stride)
  data.setUsage(T.DynamicDrawUsage)
  let offset = 0
  for (const [name, size] of list.attributes) {
    list.g.setAttribute(name, new T.InterleavedBufferAttribute(data, size, offset))
    offset += size
  }
  list.buffer = data
}

// Seeds are bucketed into 5 m cells. The vertex shaders gate the distance
// bands exactly. A wide viewport may exceed an initial buffer reservation,
// so grow that list and keep every visible plant.
export class Beds {
  cells = new Map()
  constructor(stride) { this.stride = stride }
  plant(...values) {
    const i = Math.floor(values[0] / 5), j = Math.floor(values[2] / 5), key = i + j * 1000
    let cell = this.cells.get(key)
    if (!cell) this.cells.set(key, cell = { x: i * 5 + 2.5, z: j * 5 + 2.5, seed: [] })
    for (const v of values) cell.seed.push(v)
  }
  get count() {
    let n = 0
    for (const c of this.cells.values()) n += c.seed.length
    return n / this.stride
  }
  // outputs: [{ geometry, material, near, far, limit, label, attributes: [[name, size], ...], keep?(values, k, d) }]
  install(ctx, outputs) {
    const stride = this.stride
    for (const cell of this.cells.values()) cell.seed = new Float32Array(cell.seed)
    const lists = outputs.map(o => {
      const g = new T.InstancedBufferGeometry()
      g.index = o.geometry.index
      for (const [name, data] of Object.entries(o.geometry.attributes)) g.setAttribute(name, data)
      const list = { ...o, g, array: new Float32Array(o.limit * stride), write: 0 }
      bindPlants(list, stride)
      g.instanceCount = 0
      const mesh = new T.Mesh(g, o.material)
      mesh.name = o.label
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      ctx.scene.add(eyeOnly(mesh))
      list.mesh = mesh
      return list
    })
    const far = Math.max(...outputs.map(o => o.far)) + LOD_MARGIN
    const previous = new T.Vector3(Infinity, 0, 0), heading = new T.Quaternion()
    const projection = new T.Matrix4(), vp = new T.Matrix4(), frustum = new T.Frustum()
    const bounds = new T.Sphere()
    ctx.onUpdate((t, dt, camera) => {
      const x = camera.position.x, z = camera.position.z
      if (camera.position.distanceToSquared(previous) < MOVE ** 2 &&
        camera.quaternion.angleTo(heading) < TURN && projection.equals(camera.projectionMatrix)) return
      previous.copy(camera.position)
      heading.copy(camera.quaternion)
      projection.copy(camera.projectionMatrix)
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(projection, camera.matrixWorldInverse))
      for (const l of lists) l.write = 0
      for (const cell of this.cells.values()) {
        const cx = cell.x - x, cz = cell.z - z, cd = Math.hypot(cx, cz)
        if (cd > far + CELL_RADIUS) continue
        bounds.center.set(cell.x, .25, cell.z)
        bounds.radius = CELL_RADIUS + 2.5 + MOVE + (cd + 6) * ROTATION_CHORD
        if (!frustum.intersectsSphere(bounds)) continue
        const v = cell.seed
        for (let k = 0; k < v.length; k += stride) {
          const ex = v[k] - x, ez = v[k + 2] - z, d = Math.sqrt(ex * ex + ez * ez)
          if (d > far) continue
          // Include the outermost arched tip in a strong gust, even if its
          // root is behind the eye or just outside the side of the screen.
          bounds.center.set(v[k], v[k + 1] + .5 * v[k + 3], v[k + 2])
          bounds.radius = 1.55 * v[k + 3] + .16 + MOVE + (d + 2) * ROTATION_CHORD
          if (!frustum.intersectsSphere(bounds)) continue
          for (const l of lists) {
            if (d < l.near - LOD_MARGIN || d > l.far + LOD_MARGIN || (l.keep && !l.keep(v, k, d))) continue
            if (l.write === l.array.length) {
              const grown = new Float32Array(Math.max(stride, l.write * 2))
              grown.set(l.array)
              l.array = grown
            }
            l.array.set(v.subarray(k, k + stride), l.write)
            l.write += stride
          }
        }
      }
      for (const l of lists) {
        if (l.buffer.array !== l.array) {
          l.g.dispose()
          bindPlants(l, stride)
        }
        l.g.instanceCount = l.write / stride
        l.buffer.clearUpdateRanges()
        l.buffer.addUpdateRange(0, l.write)
        l.buffer.needsUpdate = true
      }
    })
    return lists.map(l => l.mesh)
  }
}
