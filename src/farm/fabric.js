import { FarmBuilder, atlasUV, tone } from './mesh.js'
import { windField } from '../wind.js'

const pi = Math.PI

// The clothes share one draw call. These few hundred vertices bend around
// their pegs. The hem lags the initial gust and rises as it swings out.
// wind (optional): (time, storm) → swing (rad) at this spot, replacing the
// shared sine gust; eased like a light strip of paper catching up with the air.
// storm: the strong wind of the weather (ctx.weather.wind, eased 0..1). It
// holds the cloth out and shakes it harder and faster; 0 (a calm day) adds
// nothing to the motion.
function fabric(ctx, mats, name, mat, x, z, wind = null) {
  const sheet = new FarmBuilder(ctx,mats,7921)
  const weights = []
  function panel({cx,cy,cz,width,height,shape = () => 1,drape = () => 0,
    tint = () => 0xf8efe0, horizontal = 14, vertical = 16, motif, phase = 0, fold = 0.016}) {
    sheet.grid(mat,0xffffff,horizontal,vertical,(u,v,i,j) => {
      const down = 1-v
      const size = width * shape(down)
      const a = (u-0.5)*size
      const wrinkle = Math.sin(phase + 20*u + 1.24*v)
      const b = cz + fold * (Math.sin(phase + 11*u + down*1.47) + 0.53*wrinkle)
      const y = cy - height*down + drape(u,down) + 0.007*wrinkle*down
      const uv = motif ? atlasUV(motif,u,v) : [u,v]
      weights.push(down,phase,height)
      return [cx+a,y,b,...uv,tone(tint(u,v,i,j),0.94 + wrinkle*0.06)]
    })
  }
  function finish() {
    const group = sheet.flush(name)
    const geometry = group.children[0].geometry
    const attr = geometry.getAttribute('position')
    const original = attr.array.slice()
    geometry.boundingSphere.radius += 0.44
    let lag = 0, seen = -Infinity, hurry = 0, last = -Infinity
    ctx.onUpdate((time,dt,camera) => {
      const range = (camera.position.x-x)**2 + (camera.position.z-z)**2
      if (range > 1800) return
      const storm = Math.min(1, Math.max(0, ctx.weather?.wind?.value || 0))
      // The flutter speeds up with the storm: its extra phase is integrated,
      // so an easing wind never makes the cloth jump.
      if (time < last) hurry = 0
      else hurry += Math.min(0.1, time - last)*2.4*storm
      last = time
      let gust = 0.16 + 0.19*Math.sin(time*0.82) + 0.11*Math.sin(time*2.7+1.94)
      if (storm) gust += storm*(0.3 + 0.12*Math.sin(time*1.37 + 0.6))
      if (wind) {
        const target = wind(time, storm)
        lag = time - seen > 0.5 ? target : lag + (target - lag)*(1 - Math.exp(-dt/0.22))
        seen = time
        gust = lag
      }
      const shake = 1 + 0.7*storm
      for (let k=0;k<original.length;k+=3) {
        const down = weights[k], phase = weights[k+1], length = down * weights[k+2]
        const t = time*2.96 + hurry - down*0.84 + phase
        const wave = Math.sin(t+original[k]*3.64)
        const swing = gust + shake*0.108*wave + shake*0.052*Math.sin(3.46*t+original[k]*6.3)
        attr.array[k] = original[k] + length * (0.059*Math.sin(t*0.82) - gust*0.05)
        attr.array[k+1] = original[k+1] + length*(1 - Math.cos(swing))
        attr.array[k+2] = original[k+2] + length*Math.sin(swing)
      }
      attr.needsUpdate = true
      geometry.computeVertexNormals()
    })
  }
  return {panel,finish}
}

export function iceFlag(f,x,y,z) {
  const pole = 0x6e573c
  f.rod('sugi',pole,[x-0.056,y,z],[x+0.82,y,z],0.016,0.013)
  f.rod('sugi',pole,[x-0.042,y+0.061,z-0.13],[x-0.042,y+0.061,z+0.031],0.025)
  for (let i=0;i<4;i++) {
    f.box('cloth',0xe6d7b7,x+0.047+i*0.207,y-0.021,z,0.047,0.079,0.037)
  }
  const [X,Y,Z] = f.world(x+0.353,y-0.042,z)
  const flag = fabric(f.ctx,f.materials,'氷旗','flag',X,Z)
  flag.panel({cx:X,cy:Y,cz:Z,width:0.689,height:0.83,motif:'ice',phase:2.42,fold:0.012})
  flag.finish()
}

function woodenHanger(f,x,y,z,w) {
  const color = 0x9a7854
  for (const s of [-1,1]) {
    f.rod('sugi',color,[x,y+0.066,z],[x+s*w,y-0.032,z],0.008,0.014,6)
  }
  const points = [[0,0.061],[0,0.107],[0.037,0.141],[0.024,0.167],[-0.01,0.178],[-0.035,0.15],[-0.035,0.133]]
  for (let i=1;i<points.length;i++) {
    const [a,b] = points[i-1], [c,d] = points[i]
    f.rod('paint',0x928f83,[x,y+b,z+a],[x,y+d,z+c],0.0036,0.0036,5,false)
  }
}

export function washingLine(root, detail) {
  const f = root.frame(-12.1,-5.78)
  const z = 0.09, y = 1.755
  f.block(0,0,4.105,0.392)
  for (const s of [-1,1]) {
    const p = s*1.905
    f.footprint(p,0,.319,.631,.57,.18)
    f.box('block',0xc5c1b7,p,0.06,0,0.319,0.168,0.631)
    f.box('block',0xcbcabd,p,0.149,0,0.236,0.132,0.226)
    f.rod('paint',0x737872,[p,0.169,0],[p,1.893,0],0.024,0.02,8)
    for (const direction of [-1,1]) {
      f.rod('paint',0x737872,[p,1.615,0],[p,1.831,direction*0.176],0.016,0.017,7)
    }
  }
  f.rod('sugi',0xbbac6e,[-2.159,y,z],[2.112,y,z],0.025,0.024,9)
  for (let i=0;i<11;i++) {
    const x = -2.066+i*0.396
    f.rod('sugi',0x93804f,[x,y,z],[x+0.021,y,z],0.027,0.027,7,false)
  }
  const clothes = fabric(f.ctx,f.materials,'夏の物干し','cloth',f.x,f.z)
  function towel(cx,w,h,tint,fringe,phase) {
    clothes.panel({cx:f.x+cx,cy:y+0.012,cz:f.z+z+0.013,width:w,height:h,phase,
      drape:u => -0.012*Math.sin(pi*u),
      tint:(u,v,i,j) => j===1 || j===3 ? fringe : tint})
    for (const s of [-1,1]) {
      const x = cx + s*(w/2-0.033)
      f.box('paint',0xf1dfbe,x,y+0.017,z+0.037,0.019,0.079,0.021)
    }
  }
  towel(-1.51,0.471,0.734,0xe7e5da,0x889da6,0.4)
  towel(-0.93,0.497,0.88,0xbbd6cf,0x54959b,0.97)
  towel(1.524,0.435,0.62,0xf4e5c7,0xd4776f,3.6)
  for (const [cx,w,h,phase] of [[-0.137,0.443,0.539,1.6],[0.671,0.516,0.616,2.38]]) {
    const anchor = y-0.14
    const center = f.x+cx
    woodenHanger(f,cx,anchor,z,w/2)
    clothes.panel({cx:center,cy:anchor+0.058,cz:f.z+z,width:w,height:h,phase,
      shape:down => down<0.1 ? 0.29+down*7.1 : down<=0.3125 ? 1.411 : 1.03-(0.074*Math.sin((down-0.3)*pi)),
      drape:(u,down) => {
        const x = Math.abs(2*u-1)
        return -Math.max(0,1-down*2.6)*0.052*x - 0.019*Math.max(0,1-x*5)*(1-down)
      },
      tint:(u,v,i,j)=>cx<0 ? (j%3===0 ? 0x5d84a6 : 0xeff0e6) : (j===0 ? 0xacc6bc : 0xeae8dd),
    })
  }
  clothes.finish()
  // A red plastic washbowl with a handful of wooden clothespins.
  const b = detail.frame(-14.395,-5.714)
  b.footprint(0,0,.23,.23,.57,.16)
  b.lathe('glazed',0xb04334,0,0,0,[[0,0.129],[0.092,0.192],[0.111,0.199],
    [0.113,0.183],[0.016,0.122],[0.016,0]],17)
  for (let i=0;i<7;i++) {
    const pin = b.frame((b.rng()-0.5)*0.152,(b.rng()-0.5)*0.147,b.rng()*pi)
    pin.box('sugi',0xc9a66c,0,0.024+i*0.007,0,0.016,0.02,0.066)
  }
}

export function windbell(root, detail) {
  const x = -10.28, z = -8.532
  const f = detail.frame(x,z)
  const y = 2.101
  f.rod('plain',0x3a3431,[0,2.456,0],[0,y,0],0.0028,0.0025,4,false)
  f.lathe('glass',0x80c3c1,0,y,0,[[0.002,0.043],[0.032,0.056],[0.066,0.049],
    [0.081,0.029],[0.095,0.007]],16)
  f.lathe('glazed',0xcc3943,0,y,0,[[0.001,0.045],[0.006,0.046]],16)
  for (let i=0;i<7;i++) {
    const angle = i*2*pi/7
    f.oval('glazed',i%2 ? 0xd73c32 : 0x2b596d,Math.cos(angle)*0.054,
      y+0.031,Math.sin(angle)*0.054,0.0067,0.007,0.0067,6,3)
  }
  f.rod('plain',0x4f3b29,[0,y+0.084,0],[0,y-0.058,0],0.0026,0.0026,4,false)
  f.oval('sugi',0x867352,0,y+0.007,0,0.014,0.018,0.014,7,4)
  // The 短冊 hangs in the paddy wind (wind.js, the same field as the 稲波 and
  // the bell's sound in audio/scape.js): it lifts downwind as a crest passes
  // the eaves and falls back in the lulls. Downwind is +z here (WIND.y ≈ .96).
  // A strong wind (the weather's squall, as the rice gets it) holds it well
  // up and still lifts it further with each crest.
  const noise = root.ctx.noiseTexture?.image?.data && root.ctx.noiseTexture
  const field = noise && windField(noise), at = {}
  const swing = field && ((time, storm = 0) => {
    field.gust(x,z,time,at,storm)
    return -0.03 + 0.5*Math.min(1,(at.s-0.1)/0.9) + 0.08*at.zone + 0.35*storm*(0.6 + 0.4*at.crest)
  })
  const tag = fabric(root.ctx,root.materials,'風鈴の短冊','cloth',x,z,swing)
  tag.panel({cx:x,cy:y-0.055,cz:z,width:0.042,height:0.19,phase:0.82,fold:0.001,
    tint:(u,v,i,j)=>j===3 || j===5 ? 0x364e6d : 0xacd5d2,horizontal:4,vertical:10})
  tag.finish()
}
