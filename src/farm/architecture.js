import { colorOf, tone } from './mesh.js'

export const timber = 0x776153
export const dark = 0x523e31
export const light = 0xb9966c

// Cladding is recessed below the face of the posts. The narrow strips over
// the board joints throw thin shadows in the slanting light.
export function siding(f, x, y, z, w, h, wood = timber, battens = true) {
  const count = Math.ceil(w / 0.18)
  const width = w / count
  f.box('sugi',tone(wood,0.54),x,y,z-0.032,w,h,0.055)
  for (let i=0;i<count;i++) {
    const c = x - w*0.5 + width*(i+0.5)
    f.box('sugi',f.vary(wood,0.24),c,y,z,width*0.977,h,0.025)
    if (battens && i) {
      f.box('sugi',f.vary(wood),c-width*0.5,y,z+0.021,0.033,h,0.024)
    }
  }
}

export function windowFrame(f, x, y, z, w, h, {
  panels = 2, rows = 2, bars = 0, color = 0x364041, mat = 'pane', frame = timber,
} = {}) {
  const u = w/panels
  // Same style across the full opening. No extra calls to the builder RNG,
  // so changing a window doesn't rearrange timber grain elsewhere.
  const seed = Math.sin(f.x*.135+f.z*.37+x*31.25+y*62.49+f.angle)*1572.53
  const style = seed-Math.floor(seed)
  for (let i=0;i<panels;i++) {
    const x0 = x - w/2 + u*i, x1 = x0 + u
    const dz = z + (i%2)*0.018
    const low = f.vary(tone(color,0.91),0.112)
    const high = tone(low,0.68)
    const closed = mat==='pane'
    const a=i/panels, b=(i+1)/panels
    f.face(closed?'room':mat,low,[x0,y-h/2,dz],[x1,y-h/2,dz],[x1,y+h/2,dz],[x0,y+h/2,dz],
      closed?[a,0,b,0,b,1,a,1]:undefined,[low,low,high,high])
    if(closed){
      const batch=f.batch('room')
      batch.rooms ??= []
      const haze=colorOf(color).g>.25?1:0
      for(let j=0;j<4;j++)batch.rooms.push(w,h,style,haze)
    }
    f.box('sugi',frame,x0,y,dz+0.016,0.045,h,0.052)
    f.box('sugi',frame,x1,y,dz+0.016,0.045,h,0.052)
    for (let j=1;j<rows;j++) {
      f.box('sugi',frame,x0+u/2,y-h/2+j*h/rows,dz+0.017,u-0.036,0.027,0.03)
    }
    for (let j=1;j<=bars;j++) {
      f.box('sugi',frame,x0+u*j/(bars+1),y,dz+0.014,0.018,h,0.021)
    }
  }
  for (const dy of [-h/2,h/2]) f.box('sugi',frame,x,y+dy,z+0.025,w+0.11,0.073,0.127)
}

// Shallow mono-pitch canopy. The underside hides corrugation backfaces when
// looking up while walking along the shop front.
export function awning(f, width, depth, y, drop, mat = 'tin', tint = 0xe8d7cd) {
  const w = width/2, y0 = y - drop
  f.face(mat,tint,[-w,y0,depth],[w,y0,depth],[w,y,0],[-w,y,0],
    [0,0,width/2.72,0,width/2.72,depth/2.72,0,depth/2.72])
  f.face('plain',0x67554b,[-w,y0-0.044,depth],[-w,y-0.044,0],[w,y-0.044,0],[w,y0-0.044,depth])
  const count = Math.ceil(width / 0.66)
  for (let i=0;i<=count;i++) {
    const x = (w-0.043)*(i/count*2-1)
    f.beam('sugi',f.vary(timber),[x,y0-0.051,depth],[x,y-0.051,0],0.075,0.095)
  }
  f.box('sugi',timber,0,y0-0.103,depth-0.071,width,0.128,0.104)
  f.box('paint',0x5a5044,0,y0-0.037,depth,width,0.082,0.043)
}

export function aerial(f, x, y, z) {
  const mast = f.frame(x,z,0.52,y)
  mast.rod('paint',0x706c63,[0,-0.28,0],[0,1.93,0],0.026,0.022,6)
  mast.rod('paint',0x716d66,[0,1.85,-0.91],[0,1.85,0.59],0.017,0.017,5)
  for (let i=0;i<7;i++) {
    const R = i === 0 ? 0.66 : 0.38 - 0.02*i
    const l = 0.566 - i*0.238
    mast.rod('paint',0x9c9a86,[-R,1.87,l],[R,1.87,l],0.011,0.011,4,false)
  }
  for (let i=0;i<3;i++) {
    const half = 0.88 - i*0.065
    const u = 0.48 - i*0.47
    mast.rod('paint',0xb9b5a7,[-half,1.34,u],[half,1.34,u],0.012,0.012,4,false)
  }
  mast.rod('paint',0x898479,[0,1.32,-0.535],[0,1.32,0.53],0.015,0.015,5,false)
  for (const s of [-1,1]) {
    mast.rod('paint',0x464339,[0,1.12,0],[s*1.265,-0.44,0],0.006,0.006,4,false)
  }
}

export function downpipe(f,x,y,z,rainX,rainY,rainZ) {
  const points = [[x,0.05,z + 0.17],[x,0.155,z],[x,y,z],[rainX,rainY-0.1,rainZ],[rainX,rainY,rainZ]]
  const metal = 0x655c4f
  for (let i=1;i<points.length;i++) f.rod('paint',metal,points[i-1],points[i],0.043,0.043,9)
  for (const h of [0.37,1.71,y-0.03]) {
    f.rod('paint',0x918576,[x,h,z],[x,h+0.036,z],0.052,0.052,9)
    f.box('paint',0x757164,x,h+0.018,z-0.071,0.038,0.03,0.12)
  }
}
