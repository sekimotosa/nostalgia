import { leaf } from './yard.js'
import { tone } from './mesh.js'

const white = 0xffffff

// A shallow chamfer and a recessed mortar bed keep the joint readable in both
// sunlight and shade. Runoff is sampled continuously across neighboring blocks.
function brick(f, x, y, tint, offset) {
  const w = 0.195 + f.rng() * 0.002
  const h = 0.096 + f.rng() * 0.001
  const depth = 0.074 + f.rng() * 0.002
  const bevel = 0.0035 + f.rng() ** 2 * 0.004
  for (const sign of [-1, 1]) {
    const pts = [[-1,-1],[1,-1],[1,1],[-1,1]]
    const rim = pts.map(([a,b]) => [x + a * w * sign, y + b * h, 0.064 * sign])
    const face = pts.map(([a,b]) => {
      const erosion = bevel + (f.rng() < 0.05 ? f.rng() * 0.022 : 0)
      return [x + a * (w - erosion) * sign, y + b * (h - erosion), depth * sign]
    })
    const uv = points => points.flatMap(p => [p[0] / 6.4 + offset, p[1] / 2])
    const front = sign > 0 ? tint : tone(tint, 0.88)
    f.face('block', front, ...face, uv(face))
    for (let k=0;k<4;k++) {
      const j = (k+1) % 4
      const edge = [rim[k],rim[j],face[j],face[k]]
      f.face('block', tone(front, k === 0 ? 0.64 : 0.92), ...edge, uv(edge))
    }
  }
}

// Open-work blocks use the familiar pair of four-sided voids. The openings are
// real openings, so late-afternoon light can reach the other side of the wall.
function screenBlock(f, x, y) {
  const trim = 0xd2cebd
  for (const s of [-1,1]) {
    f.box('block', trim, x + s * 0.182, y, 0, 0.028, 0.2, 0.146)
    f.box('block', trim, x, y + s * 0.087, 0, 0.341, 0.026, 0.146)
    for (const sy of [-1,1]) {
      f.beam('block', trim, [x + s * 0.165,y + sy * 0.08,0],
        [x + s * 0.057,y,0], 0.025, 0.136)
      f.beam('block', trim, [x + s * 0.057,y,0], [x,y + sy * 0.077,0], 0.021, 0.133)
    }
  }
}

function coping(f, x, y, w, shade) {
  const end = x + w
  const profile = [[-0.106,0],[-0.106,0.045],[-0.057,0.075],[0.052,0.075],[0.106,0.045],[0.106,0]]
  const uv = (p,q) => [x / 6.4,0.46+p, end / 6.4,0.46+p, end / 6.4,0.46+q, x / 6.4,0.46+q]
  for (let i=1;i<profile.length;i++) {
    const [a,b] = profile[i-1], [c,d] = profile[i]
    f.face('block', shade, [x,y+d,c],[end,y+d,c],[end,y+b,a],[x,y+b,a],uv(i*0.035,(i-1)*0.035))
  }
  f.box('block', tone(shade,0.7), x + w/2, y, 0, w + 0.002, 0.011, 0.192)
  // Each stone has its own exposed ends. No dark slit if the viewer looks down.
  for (const sx of [x,end]) {
    const verts = profile.map(([z,h]) => [sx,y+h,z])
    if (sx === x) verts.reverse()
    for (let j=2;j<verts.length;j++) f.face('block', tone(shade,0.76), verts[0],verts[j-1],verts[j])
  }
}

function wall(f, count, courses, offset) {
  const length = count * 0.4, top = 0.1 + courses * 0.2
  f.block(length / 2,0,length,0.17)
  f.footprint(length/2,0,length,.19,.64,.38)
  const base = 0xb6b7a0
  f.box('block',base, length/2,0.011,0,length,0.174,0.197)
  f.panel('block',0xfefde1,length/2,0.049,0.099,length,0.1,
    [0,0.002,length/6.4,0.002,length/6.4,0.052,0,0.052])
  f.box('block',0x969489,length/2,(top-0.1)/2,0,length,top-0.3,0.131)
  for (let i=0;i<count;i++) {
    const x = 0.4 * i + 0.2
    for (let row=0;row<courses;row++) {
      const y = 0.2 + row * 0.2
      if (row === courses-1) {
        if (i > 1 && i < count-2 && (i % 4 === 2 || (i % 4 === 3 && i % 12 < 8))) {
          screenBlock(f,x,y)
          continue
        }
        f.box('block',0x969489,x,y,0,0.4,0.2,0.131)
      }
      const shade = 0.73 + 0.19 * f.rng() - (row === courses-1 ? 0.13 : 0)
      brick(f,x,y,tone(white,shade),offset)
    }
    coping(f, 0.4 * i + 0.002, top - f.rng() * 0.002, 0.396, f.vary(0xdad6c6))
    if (i % 7 === 3 && i < count - 2) {
      f.box('block', base, x, top / 2 - 0.055,-0.149,0.15,top - 0.05,0.17)
      f.block(x,-0.15,0.15,0.19)
    }
  }
  for (const x of [0.045, length - 0.045]) {
    f.box('block',0xcdcaba,x,top/2,0,0.21,top + 0.13,0.207)
    f.box('block',0xb9b6a8,x,top + 0.062,0,0.24,0.06,0.246)
    f.box('block',0xd6d1c0,x,top + 0.113,0,0.265,0.053,0.266)
  }
}

function plate(f, type, x, y, z, w, h) {
  f.box('paint',0x524e42,x,y,z,w+0.004,h+0.004,0.018)
  f.sign(type,x,y,z+0.0095,w,h)
  for (const a of [-1,1]) {
    for (const b of [-1,1]) {
      const sx = x + a*(w/2-0.026), sy = y + b*(h/2-0.026)
      f.rod('paint',0x694831,[sx,sy,z+0.008],[sx,sy,z+0.014],0.007,0.006,6)
    }
  }
}

// Small plants creeping out of the joints. These are fixed to the wall rather
// than to the terrain so that their stems can climb all the way over the cap.
function ivy(f, start, height, count) {
  for (let i=0;i<count;i++) {
    let x = start + 0.33 * (f.rng() - 0.5)
    const h = height * (0.47 + 0.54 * f.rng())
    let z = 0.118
    let y = 0.017
    const dir = f.rng() - 0.5
    while (y < h) {
      const prev = [x, y, z]
      x += (f.rng()-0.5) * 0.088 + dir * 0.039
      y += 0.043 + f.rng() * 0.063
      z = 0.086 + f.rng() * 0.039 + (y > height - 0.12 ? 0.03 : 0)
      f.rod('plain',0x616432,prev,[x,y,z],0.0035,0.0028,4,false)
      for (const s of [-1,1]) {
        const size = 0.062 + f.rng() * 0.079
        const color = f.rng() > 0.8 ? 0x748436 : 0x405c2d
        leaf(f,x,y,z,s*(1.05+f.rng()*0.314),size,0.21+f.rng()*0.67,color)
      }
    }
  }
}

export function addWalls(root, detail) {
  const front = root.frame(-22,-2.8)
  const side = root.frame(-2.8,-9,Math.PI/2)
  wall(front,37,5,0.11)
  wall(side,35,6,0.49)
  plate(front,'dairy',13.92,0.561,0.085,0.54,0.675)
  plate(side,'caution',0.86,0.754,0.085,0.49,0.6125)
  plate(side,'address',0.048,1.151,0.119,0.185,0.082)
  const street = detail.frame(-22,-2.8)
  const lane = detail.frame(-2.8,-9,Math.PI/2)
  ivy(street,7.42,1.15,5)
  ivy(street,11.68,0.62,3)
  ivy(lane,3.96,1.37,5)
  ivy(lane,10.23,1.37,5)
}
