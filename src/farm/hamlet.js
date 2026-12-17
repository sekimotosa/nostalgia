import { aerial, awning, dark, timber, windowFrame } from './architecture.js'
import { pitchedRoof } from './roofs.js'
import { tone } from './mesh.js'

// One approach road can be walked all the way to the outlying plots. Each plan
// has a complete back, gables, doors, window reveals and a stone foundation.
const plans = [
  { width:9.4,  depth:6.28, eave:4.37, rise:1.92, hip:0,    wall:0xccc2a3, tv:true },
  { width:8.74, depth:6.82, eave:2.64, rise:3.37, hip:2.54, wall:0xbfb194, roof:'tin', tint:0xaf7765 },
  { width:9.91, depth:6.75, eave:2.56, rise:3.35, hip:2.47, wall:0xcabc9f, roof:'kaya' },
  { width:8.14, depth:6.73, eave:4.61, rise:1.91, hip:1.34, wall:0xd0cbc2, tv:true, tint:0xabb9df },
  { width:7.97, depth:5.51, eave:4.73, rise:1.55, hip:0,    wall:0xe2ddcf, storehouse:true },
  { width:9.05, depth:6.84, eave:2.87, rise:2.07, hip:3.04, wall:0xcab293, tv:true },
  { width:8.69, depth:5.96, eave:3.38, rise:1.92, hip:0,    wall:0xaa9d7b, roof:'tin', tint:0x988877 },
  { width:9.91, depth:6.66, eave:2.71, rise:3.67, hip:2.86, wall:0xd5bd91, roof:'kaya', tint:0xc7b795 },
]

function outlyingRoof(f, plan) {
  const {width:w, depth:d, eave:y, rise, hip, roof, tint, wall:plaster} = plan
  const size = w+1.31, depth = d+1.52
  pitchedRoof(f,size,depth,y,rise,{hip,roof,tint,plaster})
  if (roof === 'kaya') {
    for (let i=0;i<4;i++) {
      const edge = f.frame(0,0,i*Math.PI/2)
      const length = i%2 ? depth : size
      const z = (i%2 ? size : depth)/2
      edge.box('kaya',0xb99566,0,y-0.09,z-0.11,length,0.302,0.221)
    }
    const l = size-2*hip+0.28
    f.box('kaya',0x8d7254,0,y+rise+0.11,0,l,0.362,0.48)
    f.box('sugi',dark,0,y+rise+0.303,0,l+0.169,0.072,0.079)
    for (const s of [-1,1]) {
      for (let i=-2;i<=2;i++) f.beam('sugi',timber,
        [l*i*0.221,y+rise-0.1,s*0.465],[l*i*0.221,y+rise+0.474,-s*0.157],0.083)
    }
  }
  if (plan.tv) aerial(f,0.196*w,y+rise+0.103,0)
}

function granary(f,w,d,y,plaster) {
  for (let i=0;i<4;i++) {
    const edge = f.frame(0,0,i*Math.PI/2)
    const width = i%2 ? d : w, z = (i%2 ? w : d)/2
    edge.box('sugi',0x64544a,0,0.814,z+0.002,width+0.1,1.141,0.118)
    edge.box('plain',0x5e5b56,0,1.401,z+0.062,width+0.163,0.097,0.181)
    edge.box('sugi',dark,0,y-0.09,z+0.094,width+0.399,0.245,0.212)
    const n = Math.ceil(width/0.47)
    for (let k=1;k<n;k++) edge.box('sugi',0x756556,(k/n-0.5)*width,0.84,z+0.066,0.042,1.009,0.046)
    if (i===2) continue
    for (let k=0;k<(i%2 ? 1 : 2);k++) {
      const x = i%2 ? 0 : (k-0.5)*3.56
      edge.box('plain',plaster,x,3.369,z+0.033,1.423,1.325,0.292)
      windowFrame(edge,x,3.371,z+0.184,1.023,0.881,{panels:1,rows:1,bars:6,frame:0x423c36})
      edge.box('plain',0x514e4d,x,4.109,z+0.153,1.625,0.114,0.483)
    }
  }
  f.box('plain',plaster,0,1.324,d/2+0.126,2.61,2.661,0.478)
  windowFrame(f,0,1.241,d/2+0.39,2.027,2.189,{panels:2,rows:1,mat:'sugi',color:0x564d47,bars:3,frame:dark})
  awning(f.frame(0,d/2+0.261),2.974,0.781,2.752,0.242,'kawara')
  f.block(0,d/2+0.29,2.61,0.66)
}

export function addHamlet(root, locations) {
  locations.forEach(({x,z,rotation}, index) => {
    const plan = plans[index % plans.length]
    const {width:w, depth:d, eave:y, wall} = plan
    const f = root.frame(x,z,rotation,root.ctx.ground(x,z))
    f.block(0,0,w+0.111,d+0.122)
    f.footprint(0,0,w+.118,d+.133,.58,.63)
    f.box('block',0xb3ada0,0,0.107,0,w+0.118,0.472,d+0.133)
    f.box('plain',wall,0,(y+0.247)/2,0,w,y-0.212,d)
    outlyingRoof(f,plan)
    if (plan.storehouse) {
      granary(f,w,d,y,wall)
      return
    }
    const double = y>4
    const paint = f.vary(index===6 ? 0x584638 : 0x836e5b)
    const door = (index%2 ? 1 : -1)*w/5
    for (let i=0;i<4;i++) {
      const b = f.frame(0,0,i*Math.PI/2)
      const width = i%2 ? d : w, depth = (i%2 ? w : d)/2
      const n = i%2 ? 3 : 5
      const size = width/n
      const e = b.frame(0,depth)
      e.box('sugi',dark,0,y-0.145,0,width+0.21,0.204,0.169)
      e.box('sugi',paint,0,0.595,0,width+0.059,0.732,0.086)
      e.box('sugi',dark,0,0.919,0.024,width+0.087,0.095,0.119)
      if (double) e.box('sugi',dark,0,2.482,0,width+0.162,0.177,0.157)
      for (let k=0;k<=n;k++) {
        const p = k*size-width/2
        e.box('sugi',paint,p,y/2,0,0.121,y,0.127)
        if (k===n) break
        const cx = p + size/2
        if (i === 0 && Math.abs(cx-door)<0.05) {
          // A bare bulb over the door, lit at dusk (render/lamps.js).
          ;(root.ctx.lampSpots ??= []).push({ kind: 'porch', position: e.world(cx, 2.36, 0.24) })
          windowFrame(e,cx,1.203,0.12,size*0.912,2.076,{rows:3,bars:4,frame:paint})
          e.box('block',0xaba59a,cx,0.042,0.36,size,0.184,0.644)
          e.block(cx,0.34,size,0.73)
        } else if ((index + i + k) % 4 === 0) {
          e.box('sugi',paint,cx,1.603,0.022,size-0.128,1.311,0.066)
          for (let r=0;r<5;r++) {
            e.box('sugi',dark,cx+(r-2)*size/5.63,1.604,0.052,0.029,1.284,0.034)
          }
        } else if (i===0 || (k+index)%2) {
          const paper = i===0 && k<2
          windowFrame(e,cx,1.558,0.031,size*0.87,1.194,{
            mat:paper?'plain':'pane',color:paper?0xc4c1aa:0x4c5454,rows:paper?5:2,bars:paper?2:0,frame:paint,
          })
        }
        if (double && (i===0 || (index+i+k)%3===1)) {
          windowFrame(e,cx,3.358,0.023,size*0.811,1.071,{rows:2,bars:1,frame:paint})
        }
      }
    }
    if (double || index===6) {
      const porch = f.frame(0,d/2)
      awning(porch,w+0.51,1.259,2.65,0.401,index%2 ? 'tin':'kawara')
      for (const s of [-1,1]) {
        porch.box('sugi',paint,s*(w/2-0.123),1.104,1.092,0.114,2.319,0.114)
        porch.block(s*(w/2-0.123),1.092,0.148,0.148)
      }
    }
  })
}
