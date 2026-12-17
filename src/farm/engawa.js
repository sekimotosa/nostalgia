import { Color, Vector3 } from 'three'
import { eyeOnly } from '../render/layers.js'
import { FarmBuilder } from './mesh.js'
import { cardMaterial, coilSmoke, pixelScale, cardPixels, CARD_LEAST } from './engawa-summer.js'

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

// A mosquito coil (katori senkō) burnt down to its inner two and a half turns,
// on a tin pin over a small glazed dish. The burnt outer turns lie beneath as
// broken grey ash. Returns the burning tip in world space.
const PITCH = 0.0105, INNER = 0.011, BURNT = 2.6*2*pi, FULL = 5*2*pi
const coilRadius = theta => INNER + PITCH*theta/(2*pi)
function coilStrip(f, theta0, theta1, y, w, h, n, tint) {
  const corners = [[1,1],[-1,1],[-1,-1],[1,-1]]
  f.grid('cloth',0xffffff,4,n,(u,v,i) => {
    const theta = theta0 + v*(theta1-theta0)
    const [a,b] = corners[i%4]
    const r = coilRadius(theta) + a*w/2
    return [Math.cos(theta)*r,y(r)+b*h/2,-Math.sin(theta)*r,u,v,tint(v,theta)]
  },true)
}

function mosquitoCoil(f) {
  f.lathe('glazed',0xcdc3a9,0,0,0,[[0,0.041],[0.006,0.062],[0.014,0.075],[0.0152,0.0712],
    [0.0075,0.058],[0.006,0]],22)
  f.lathe('glazed',0x2f4f7a,0,0,0,[[0.0118,0.0705],[0.0142,0.0738]],22)
  f.rod('paint',0x8d8a80,[0,0.006,0],[0,0.031,0],0.0012,0.0011,5)
  f.box('paint',0x7c786e,0,0.0068,0,0.026,0.0016,0.007)
  const green = new Color(0x40592f), char = new Color(0x241a13), ash = new Color(0xa49f95)
  const lerp = (a,b,t) => a.clone().lerp(b,Math.min(1,Math.max(0,t)))
  const lift = () => 0.0215
  coilStrip(f,0.45,BURNT,lift,0.0043,0.0033,64,(v,theta) => {
    const left = BURNT - theta
    return left > 0.05 ? lerp(green,char,(0.32-left)/0.27) : lerp(char,ash,(0.05-left)/0.04)
  })
  // Ash of the burnt turns, fallen where they burnt: slumped, broken, pale.
  const rng = f.ctx.random(6203)
  const floor = r => 0.0072 + Math.max(0,r-0.057)*0.55
  for (let theta = BURNT+0.12; theta < FULL-0.3;) {
    const length = 0.22 + rng()*0.55
    const shade = new Color(0x8f8a80).lerp(new Color(0xc8c3b8),rng())
    const shift = (rng()-0.5)*0.002
    const end = Math.min(theta+length,FULL)
    coilStrip(f,theta,end,r => floor(r)+shift*0.3,0.005,0.0021,1+Math.ceil(length*5),() => shade)
    theta = end + 0.04 + rng()*0.16
  }
  const tip = BURNT + 0.012, r = coilRadius(tip)
  return f.world(Math.cos(tip)*r,lift(),-Math.sin(tip)*r)
}

// The radio-exercise card beside the hat, folded once and creased, one corner
// dog-eared, its string lying in a loose loop. The sheet needs its own
// material, hence its own draw: the eye's only (under the eave no water or
// mirror holds more than a fraction of a pixel of it, and lying flat it
// casts no shadow worth a pass), skipped once it would cover less than a
// fraction of a pixel (engawa-summer.js), and drawn with the first frame
// whatever the distance so its program exists before the player walks up.
function radioCard(f) {
  const w = 0.088, d = 0.122
  f.materials.radioCard ??= cardMaterial(f.ctx)
  const sheet = new FarmBuilder(f.ctx,f.materials,7422,undefined,f.x,f.y,f.z,f.angle)
  sheet.grid('radioCard',0xffffff,6,10,(u,v) => {
    const crease = 0.0019*Math.exp(-(((v-0.5)/0.07)**2))
    const corner = 0.0055*Math.max(0,(u+v-1.72)/0.28)**2
    return [(u-0.5)*w,0.0006+crease+corner+0.0012*(1-(2*u-1)**2),(0.5-v)*d,u,v]
  })
  const card = eyeOnly(sheet.flush('ラジオ体操カード',false))
  const centre = new Vector3(f.x,f.y,f.z)
  let first = true
  f.ctx.onUpdate((time,dt,camera) => {
    card.traverse(m => { if (m.isMesh) m.frustumCulled = !first })
    card.visible = first || cardPixels(camera,centre,w*d,pixelScale(f.ctx,camera)) >= CARD_LEAST
    first = false
  })
  const hole = [0,0.0012,-0.0575]
  f.oval('cloth',0xd2c9b2,...hole,0.0026,0.0013,0.0026,6,3)
  let previous = hole
  for (let i=1;i<=26;i++) {
    const a = pi/2 + i/26*2*pi
    const rx = 0.058*(1+0.16*Math.sin(3*a+1)), rz = 0.074*(1+0.1*Math.sin(2*a+0.4))
    const point = i===26 ? hole : [0.006*Math.sin(a*2)+rx*Math.cos(a),0.0013,-0.132+rz*Math.sin(a)]
    f.rod('cloth',0xd8d0bb,previous,point,0.0012,0.0012,4,false)
    previous = point
  }
}

export function addEngawa(detail) {
  const f = detail.frame(-11.48,-13.26)
  for (const s of [-1,1]) geta(f.frame(0.078+s*0.064,5.059+s*0.017,-0.098+s*0.134,0.238),0x314754)
  summerTea(f.frame(-0.804,4.369,-0.04,0.475))
  strawHat(f.frame(0.752,4.292,0.061,0.473))
  thermos(f.frame(-1.219,2.241,0.12,0.829))
  electricFan(f.frame(0.49,2.863,0,0.474))
  coilSmoke(detail.ctx,mosquitoCoil(f.frame(-1.3,4.22,0.6,0.472)))
  radioCard(f.frame(1.03,4.36,0.42,0.4725))
}
