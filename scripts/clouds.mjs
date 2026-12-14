// Bake the cloud shapes in node and print when the sun is hidden at a few
// places: the timing of the first cloud shadow over the start view.
//   npm run clouds [-- seconds]
import { makeShape, SHAPES } from '../src/render/cloud-shapes.js'
import { makeField, cloudsAt, sunVisibility } from '../src/render/cloud-field.js'

const sun = { x: -.46, y: .86, z: .32 }
const n = Math.hypot(sun.x, sun.y, sun.z)
sun.x /= n; sun.y /= n; sun.z /= n
let time = performance.now()
const parts = Array.from({ length: SHAPES }, (_, i) => makeShape(i))
const atlas = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
parts.forEach((p, i) => atlas.set(p, i * p.length))
console.log(`${SHAPES} shapes in ${Math.round(performance.now() - time)} ms`)
const field = makeField()
const places = { start: [0, 22], bridge: [6, 1], ridge0: [0, -180], ridge1: [-100, -400], ridge2: [150, -700], ridge3: [0, -1100] }
const end = Number(process.argv[2] || 240)
console.log('t     ' + Object.keys(places).map(k => k.padStart(7)).join(''))
for (let t = 0; t <= end; t += 5) {
  const list = cloudsAt(field, t)
  console.log(String(t).padEnd(6) + Object.values(places).map(([x, z]) =>
    sunVisibility(list, atlas, { x, y: 1.2, z }, sun).toFixed(2).padStart(7)).join(''))
}
