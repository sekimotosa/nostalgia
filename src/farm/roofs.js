import { roof as registerRoof } from './shelter.js'
import { tone } from './mesh.js'

const pi = Math.PI
const wood = 0x866849
const dark = 0x503e31
const tile = 0x50535a
const sideHalf = 5.35
const endHalf = 6.76
const shoulder = 19 / 24
const ridge = 4.04

// The four lower planes meet at the same coordinates along the hips. Only the
// longer two continue to the ridge, leaving the little smoke vents at each end.
function outline(t) {
  return [endHalf - (endHalf - ridge) * Math.min(t / shoulder, 1) + Math.max(t - shoulder,0)*0.38,
    sideHalf * (1-t)]
}
function thatchPoint(side,u,t) {
  const [x,z] = outline(t)
  const q = u*2 - 1, lateral = q * (side ? z : x)
  const forward = side ? x : z
  const edge = Math.pow(Math.abs(q),6)
  const warp = 0.016 * Math.cos(lateral*4.81) * (1 - edge)
    + 0.022 * Math.sin(lateral*1.61) * (1 - edge) + 0.011 * Math.sin(t*37)
  const y = 2.876 + t*4.04 - 0.157*Math.sin(t*pi) + (0.119 - 0.053*t)*edge + warp
  const U = lateral / 4.1 + 0.43 + 0.13 * Math.sin(lateral*0.57+t*1.2)
  const V = t*1.62 + 0.017 * Math.sin(lateral*1.44)
  return [lateral, y, forward, U, V]
}

function roofFace(f, side) {
  const n = side ? 50 : 68
  const m = side ? 19 : 24
  const shade = f.vary(0xf0ede8,0.058)
  f.grid('kaya',shade,n,m,(u,v) => {
    const t = v * (side ? shoulder : 1)
    const p = thatchPoint(side,u,t)
    const wear = 0.9 + 0.092 * Math.sin(3.92*p[0]+t*3) + 0.114 * Math.cos(2.84*p[0]-t*4)
      + ((f.rng() - 0.5) * 0.275) - 0.26 * Math.pow(t,8)
    p[5] = tone(shade, wear)
    return p
  })
  // The cut end of the thatch is a deep rounded lip. Feet of the rafters and
  // narrow strips of cane sit on its underside and remain visible from the yard.
  f.grid('kaya',0xceaa76,n,4,(u,v) => {
    const [x,y,z] = thatchPoint(side,u,0)
    const rim = (u * 2 - 1) * 0.38 * (1-v) ** 1.7
    const cut = 0.38 * (1-v) ** 1.7
    return [x - rim,y - (1-v)*0.42,z - cut,x*0.4,v*0.092,
      f.vary(tone(0xffe2b5,0.35+v*0.54),0.18)]
  })
  const under = side ? [sideHalf,endHalf] : [endHalf,sideHalf]
  const [a,d] = under
  f.grid('kaya',0x594732,n,1,(u,v) => {
    const [x,y,z] = thatchPoint(side,u,0)
    const dt = 1 + (1-v)*1.5
    return [x - (2*u-1)*dt*0.38,y - 0.42 + (1-v)*0.33,z - dt*0.38,x*0.32,v*0.15]
  })
  // Stray bundles catch the low grazing angle near the uneven cut.
  const count = side ? 520 : 655
  for (let i=0;i<count;i++) {
    const u = f.rng()
    const [x,y,z] = thatchPoint(side,u,0)
    const w = 0.004 + 0.016 * f.rng()
    const loose = 0.034 + 0.094 * f.rng()
    const left = [x-w,y+0.055,z-0.023]
    const right = [x+w*0.71,y+0.039,z-0.012]
    const tip = [x + (f.rng()-0.5)*0.055,y-loose,z + f.rng()*0.059]
    f.face('plain',f.vary(i % 4 === 3 ? 0x654a2f : 0x9c7a55,0.57),tip,right,left)
  }
  const num = Math.round((a-0.55)*2/0.34)
  for (let i=0;i<=num;i++) {
    const x = (i/num*2-1)*(a-0.55)
    const offset = Math.pow(Math.abs(i/num*2-1),6)*0.105
    const front = [x,2.415+offset,d-0.425]
    const back = [x - x / a * 0.29,2.967+offset,d-1.875]
    f.beam('sugi',f.vary(wood,0.23),front,back,0.086,0.12)
  }
  f.box('sugi',0x634932,0,2.472,d-0.684,a*2-1.2,0.127,0.1)
  f.box('sugi',0x594532,0,2.54,d-0.835,a*2-1.38,0.171,0.14)
}

function gable(f) {
  const half = (1-shoulder)*sideHalf
  const y = thatchPoint(true,0.5,shoulder)[1]
  const peak = 6.927
  const z = ridge
  f.face('sugi',0x493526,[-half,y-0.13,z-0.16],[half,y-0.13,z-0.16],[0,peak,z-0.16])
  f.box('sugi',dark,0,y-0.01,z-0.036,half*2+0.092,0.21,0.39)
  f.box('sugi',wood,0,y+0.088,z+0.039,half*2,0.086,0.107)
  for (let i=-6;i<=6;i++) {
    const x = i * 0.14
    const h = Math.max(0.07, (peak - y - 0.24) * (1-Math.abs(x)/half))
    f.box('sugi',f.vary(wood),x,y+0.08+h/2,z-0.07,0.071,h,0.06)
  }
  for (const s of [-1,1]) {
    f.beam('sugi',dark,[s*half,y-0.083,z],[0,peak-0.109,z+0.062],0.141,0.22)
    f.beam('sugi',0xad875e,[s*half,y-0.048,z+0.12],[0,peak-0.099,z+0.188],0.088,0.075)
    f.grid('kaya',0xf0d19e,12,2,(u,v) => {
      const t = shoulder + (1 - shoulder) * (s === -1 ? u : (1-u))
      const [X,Z] = outline(t)
      const py = thatchPoint(false,1,t)[1]
      return [s*Z,py - 0.315*(1-v),X-0.11*(1-v),u*0.51,v*0.11]
    })
  }
  f.box('sugi',wood,0,peak-0.439,z+0.143,0.16,0.425,0.077)
  f.box('sugi',dark,0,peak-0.59,z+0.14,0.34,0.164,0.085)
  f.rod('sugi',0xb99863,[0,peak-0.68,z+0.162],[0,peak-0.68,z+0.216],0.121,0.1,8)
}

export function thatchedRoof(f) {
  registerRoof(f,13.03,10.21,2.54)
  for (let i=0;i<4;i++) {
    const side = f.frame(0,0,i * pi/2)
    roofFace(side,!!(i % 2))
    if (i % 2) gable(side)
  }
  // Shadowed timber ceiling. The dark returns keep the eaves from looking hollow.
  f.box('sugi',dark,0,2.916,0,12.12,0.205,9.42)
  f.box('kaya',0xa78c62,0,7.065,0,8.59,0.373,0.724)
  for (const s of [-1,1]) {
    f.rod('sugi',wood,[-4.48,7.153,s*0.316],[4.48,7.153,s*0.316],0.084,0.075)
    f.rod('sugi',dark,[-4.42,6.916,s*0.401],[4.42,6.916,s*0.401],0.073,0.076)
  }
  f.rod('sugi',0xb69970,[-4.53,7.323,0],[4.53,7.323,0],0.083,0.083)
  for (let i=-3;i<=3;i++) {
    const x = 1.332 * i
    for (const s of [-1,1]) {
      f.beam('sugi',f.vary(0xaa916d),[x+s*0.042,6.775,s*0.609],
        [x+s*0.042,7.567,-s*0.208],0.089,0.093)
      f.rod('plain',0xc0a26f,[x,7.213,s*0.348],[x,6.965,s*0.512],0.058,0.058)
    }
  }
}

// Roofs below share the same tile map, with physical rows of eave tiles,
// exposed end caps and fascia returns for the two buildings nearest the road.
export function pitchedRoof(f, w, d, y, rise, {
  hip = 0, roof = 'kawara', tint = 0xffffff, detail = false, plaster = 0xc7b99e,
} = {}) {
  registerRoof(f,w-.15,d-.15,y-.057)
  const L = w/2, R = d/2, top = y + rise, ridgeL = L - hip
  const bw = roof === 'kawara' ? 2.4 : 2.72
  const bh = roof === 'kawara' ? 2.08 : 2.72
  // The loft floor seals the gap above the plaster and the underside of both
  // pitches. It can be seen through the projecting timberwork at child height.
  f.box('sugi',dark,0,y-0.011,0,w-0.211,0.113,d-0.216)
  for (const angle of [0,pi]) {
    const pitch = f.frame(0,0,angle)
    const n = detail ? 14 : 1
    const m = detail ? 4 : 1
    const bend = u => detail && roof === 'kawara' ? 0.09 * Math.pow(Math.abs(u*2-1),5) : 0
    pitch.grid(roof,tint,n,m,(u,v) => {
      const x = (2*u-1) * (L-hip*v)
      const dy = bend(u)*(1-v) - (detail ? 0.04*Math.sin(v*pi) : 0)
      return [x,y+v*rise+dy,(1-v)*R,x/bw,v*Math.hypot(R,rise)/bh]
    })
    pitch.face('plain',dark,[-L,y-0.12,R],[-ridgeL,top-0.12,0],[ridgeL,top-0.12,0],[L,y-0.12,R])
    pitch.box('sugi',dark,0,y-0.086,R-0.102,w,0.15,0.123)
    pitch.box('sugi',wood,0,y-0.025,R-0.061,w+0.035,0.074,0.08)
    const end = f.frame(0,0,angle+pi/2)
    if (hip > 0) {
      const C = [0,top,ridgeL]
      const uv = [0,0,d/bw,0,R/bw,Math.hypot(hip,rise)/bh]
      end.face(roof,tint,[-R,y,L],[R,y,L],C,undefined,uv)
      end.face('plain',dark,[-R,y-0.12,L],[0,top-0.12,ridgeL],[R,y-0.12,L])
      end.box('sugi',wood,0,y-0.057,L-0.057,d,0.126,0.114)
      for (const s of [-1,1]) {
        end.beam('plain',tile,[s*R,y+0.053,L],[0,top+0.043,ridgeL],0.15,0.138)
      }
    } else {
      const depth = L - Math.min(0.67,L*0.19)
      end.face('plain',tone(plaster,0.7),[-R,y-0.07,depth],[R,y-0.07,depth],[0,top,depth])
      for (const s of [-1,1]) {
        end.beam('sugi',wood,[s*R,y-0.067,L-0.074],[0,top-0.04,L-0.074],0.092,0.165)
        end.beam('plain',tile,[s*R,y+0.032,L-0.025],[0,top+0.053,L-0.025],0.091,0.116)
      }
      end.box('sugi',dark,0,y+rise*0.42,depth+0.031,0.129,rise*0.94,0.092)
      end.box('sugi',dark,0,y-0.02,depth+0.023,d-0.33,0.141,0.077)
      if (detail && rise > 1) {
        for (const s of [-1,1]) {
          end.box('sugi',0x3d3126,s*0.516,y+0.545,depth+0.044,0.637,0.456,0.064)
          for (let j=0;j<5;j++) end.box('sugi',wood,s*0.516,y+0.357+j*0.086,depth+0.105,0.638,0.046,0.07)
        }
      }
    }
    if (detail && roof === 'kawara') {
      const tiles = Math.round(w / 0.3)
      for (let i=0;i<=tiles;i++) {
        const u = i / tiles, x = -L + u * w
        const base = y + bend(u) * 0.78
        pitch.rod('glazed',pitch.vary(tile),[x,base+0.101,R-0.28],[x,base+0.004,R+0.071],0.06,0.058,7,false)
        pitch.rod('glazed',tile,[x,base+0.003,R+0.04],[x,base+0.003,R+0.081],0.063,0.061,8)
      }
    }
  }
  f.box('plain',tile,0,top+0.065,0,ridgeL*2+0.186,0.153,0.223)
  if (roof === 'kawara') f.rod('glazed',tile,[-ridgeL-0.187,top+0.145,0],[ridgeL+0.187,top+0.145,0],0.092,0.09)
}
