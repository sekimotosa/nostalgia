import { FarmBuilder } from './mesh.js'

const pi = Math.PI
const porcelain = 0xe2dcca
const straw = 0xc3985f
const varnish = 0x8c4b2e

function geta(f, strap) {
  f.box('sugi',0xc9a572,0,0.045,0,0.088,0.021,0.207)
  for (const s of [-1,1]) {
    f.box('sugi',0xb89867,0,0.016,s*0.055,0.079,0.035,0.016)
    f.rod('cloth',strap,[0,0.084,-0.051],[s*0.035,0.052,0.019],0.011,0.008,6)
  }
  f.rod('cloth',strap,[0,0.056,-0.061],[0,0.084,-0.051],0.007,0.009,6)
}

function strawHat(f) {
  const bands = [[0.003,0.187],[0.012,0.169],[0.025,0.134],[0.028,0.111],[0.09,0.101],
    [0.114,0.086],[0.123,0.052],[0.127,0]]
  f.lathe('sugi',straw,0,0,0,bands,25)
  f.lathe('plain',0x385264,0,0,0,[[0.029,0.112],[0.058,0.108]],25)
  for (let i=0;i<12;i++) {
    const radius = 0.188 - 0.006*i
    const y = 0.003 + 0.00255*i
    f.lathe('sugi',0xb28955,0,y,0,[[0,radius],[0.002,radius-0.0026]],25)
  }
  f.box('cloth',0x385264,0.071,0.042,0.085,0.061,0.028,0.013)
}

function slice(f) {
  const r = 0.122
  const point = (a,radius,z) => [Math.sin(a)*radius,r-Math.cos(a)*radius,z]
  const n = 14
  for (let i=0;i<n;i++) {
    const a = (i/n-0.5)*1.82, b = ((i+1)/n-0.5)*1.82
    const rind = i%3===0 ? 0x1e461f : 0x527832
    f.face('glazed',rind,point(a,r,-0.023),point(b,r,-0.023),point(b,r,0.023),point(a,r,0.023))
    for (const side of [-1,1]) {
      const z = 0.023*side
      const angle1 = a*side, angle2 = b*side
      f.face('glazed',0xd4392c,point(angle1,r-0.014,z),point(angle2,r-0.014,z),[0,r,z])
      f.face('plain',0xe4d6a5,point(angle1,r-0.003,z),point(angle2,r-0.003,z),
        point(angle2,r-0.014,z),point(angle1,r-0.014,z))
      f.face('glazed',rind,point(angle1,r,z),point(angle2,r,z),
        point(angle2,r-0.003,z),point(angle1,r-0.003,z))
    }
  }
  for (const s of [-1,1]) {
    const angle = 0.91*s
    f.face('glazed',0xc93423,point(angle,r,0.023*s),point(angle,r,-0.023*s),
      [0,r,-0.023*s],[0,r,0.023*s])
  }
  for (let i=0;i<10;i++) {
    const [x,y] = point((f.rng()-0.5)*1.47,0.052+f.rng()*0.045,0)
    f.oval('glazed',0x31180f,x,y,0.023,0.0021,0.004,0.0009,5,3)
  }
}

function summerTea(f) {
  // Two slices left on a ceramic dish and a pair of glasses of mugicha.
  f.lathe('glazed',porcelain,0,0,0,[[0,0.091],[0.014,0.135],[0.026,0.151],[0.027,0.142],
    [0.011,0.111],[0.01,0]],25)
  f.lathe('glazed',0x315177,0,0,0,[[0.022,0.147],[0.025,0.151]],25)
  slice(f.frame(-0.014,0.035,-0.246,0.012))
  slice(f.frame(0.013,-0.034,-0.069,0.011))
  const tray = f.frame(0.366,-0.046,0.085)
  tray.lathe('sugi',varnish,0,0,0,[[0,0.121],[0.018,0.133],[0.022,0.123],[0.01,0.115],[0.01,0]],20)
  for (const [x,z,h] of [[-0.05,0.023,0.092],[0.048,-0.023,0.065]]) {
    tray.lathe('glass',0xc8d9d1,x,0.013,z,[[0,0.028],[0.009,0.032],[0.114,0.04],
      [0.115,0.037],[0.011,0.028]],14)
    tray.rod('glazed',0x85441a,[x,0.023,z],[x,h,z],0.028,0.035,13)
    for (let i=0;i<2;i++) tray.box('glass',0xe6eff6,x-0.011+i*0.021,h+0.001,z,0.021,0.018,0.021)
  }
}

function thermos(f) {
  f.lathe('paint',0xa13a31,0,0,0,[[0,0.073],[0.033,0.076],[0.249,0.072],[0.272,0.047],
    [0.277,0.043],[0.281,0]],16)
  f.lathe('glazed',porcelain,0,0,0,[[0.029,0.077],[0.235,0.074]],16)
  f.lathe('paint',0x9f8b6b,0,0,0,[[0.267,0.049],[0.326,0.046],[0.33,0]],16)
  f.rod('paint',0x6e3727,[0.057,0.246,0],[0.112,0.241,0],0.013)
  f.rod('paint',0x6e3727,[0.112,0.241,0],[0.112,0.101,0],0.012,0.011)
  for (const x of [-0.266,-0.172]) {
    f.lathe('glazed',porcelain,x,0,0.146,[[0,0.027],[0.071,0.041],[0.079,0.04],
      [0.076,0.037],[0.021,0.032],[0.019,0]],13)
    f.lathe('glazed',0x24405f,x,0.047,0.146,[[0,0.038],[0.01,0.04]],13)
  }
}

function electricFan(f) {
  const green = 0x578d86
  const chrome = 0xb9b7a5
  f.lathe('paint',green,0,0,0,[[0,0.146],[0.024,0.157],[0.046,0.127],[0.059,0.049],
    [0.074,0.045],[0.082,0.039],[0.226,0.036],[0.279,0.024]],17)
  f.rod('paint',chrome,[0,0.274,0],[0,0.453,0],0.02,0.02,10)
  for (let i=0;i<4;i++) {
    f.box('paint',i ? porcelain : 0x9a3126,(i-1.5)*0.026,0.046,0.106,0.021,0.019,0.032)
  }
  const head = new FarmBuilder(f.ctx,f.materials,113)
  head.rod('paint',green,[0,0,-0.116],[0,0,0.047],0.062,0.071,13)
  head.rod('paint',porcelain,[0,0.055,-0.062],[0,0.084,-0.062],0.01)
  // Formed wire basket, with a narrow trim ring around the front badge.
  const ring = (radius,t) => [radius*Math.cos(t),radius*Math.sin(t)]
  for (let i=0;i<20;i++) {
    const a = 2*pi*i/20, b = 2*pi*(i+1)/20
    head.rod('paint',chrome,[...ring(0.025,a),0.126],[...ring(0.177,a),0.085],0.0028,0.0028,4,false)
    head.rod('paint',chrome,[...ring(0.182,a),0.076],[...ring(0.058,a),0.026],0.0024,0.0024,4,false)
    head.rod('paint',chrome,[...ring(0.179,a),0.084],[...ring(0.179,b),0.084],0.005,0.005,5,false)
    head.rod('paint',chrome,[...ring(0.099,a),0.106],[...ring(0.099,b),0.106],0.0021,0.0021,4,false)
  }
  head.rod('paint',green,[0,0,0.114],[0,0,0.136],0.043,0.039,13)
  head.rod('paint',chrome,[0,0,0.136],[0,0,0.139],0.025,0.025,13)
  const housing = head.flush('扇風機',false)
  housing.position.set(...f.world(0,0.448,0))
  const blades = new FarmBuilder(f.ctx,f.materials,114)
  for (let j=0;j<3;j++) {
    blades.grid('cloth',green,5,7,(u,v) => {
      const a = 2*pi*j/3 + (u-0.5)*(1.08-0.18*v) + v*0.53
      const r = 0.021 + 0.135*v*(1-0.62*(u-0.5)**2)
      return [r*Math.cos(a),r*Math.sin(a),0.059+u*0.025,u,v]
    })
  }
  const rotor = blades.flush('扇風機の羽根',false)
  housing.add(rotor)
  f.ctx.onUpdate(time => {
    housing.rotation.y = -0.36 + Math.sin(time*0.73)*0.84
    rotor.rotation.z = time * 32.47
  })
}

export function addEngawa(detail) {
  const f = detail.frame(-11.48,-13.26)
  for (const s of [-1,1]) geta(f.frame(0.078+s*0.064,5.059+s*0.017,-0.098+s*0.134,0.238),0x314754)
  summerTea(f.frame(-0.804,4.369,-0.04,0.475))
  strawHat(f.frame(0.752,4.292,0.061,0.473))
  thermos(f.frame(-1.219,2.241,0.12,0.829))
  electricFan(f.frame(0.49,2.863,0,0.474))
}
