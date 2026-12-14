import { tone } from './mesh.js'

const pi = Math.PI
const clay = 0xa76046
const jade = 0x327364
const brass = 0x887552

// Heart-shaped leaves with a raised middle vein. Reused for the morning glories
// and the small creepers on the concrete.
export function leaf(f, x, y, z, angle, length, fall, color) {
  const c = Math.cos(angle), s = Math.sin(angle)
  const shade = f.vary(color,0.34)
  function point(u,v,fold) {
    return [x + (u*s + v*c)*length, y + (fold-u*fall)*length, z + (u*c - v*s)*length]
  }
  const base = point(0,0,0), ridge = point(0.41,0,0.038), tip = point(1,0,-0.21)
  for (const d of [-1,1]) {
    const lobe = point(-0.036,d*0.222,0.042)
    const shoulder = point(0.211,d*0.426,0.02)
    const edge = point(0.572,d*0.273,-0.119)
    f.face('cloth',shade,base,lobe,shoulder,ridge)
    f.face('cloth',tone(shade,d>0 ? 1.1 : 0.74),ridge,shoulder,edge,tip)
  }
}

function flower(f, x, y, z, angle, tint) {
  const bloom = f.frame(x,z,angle,y)
  bloom.grid('cloth',tint,15,3,(u,v) => {
    const a = 2*pi*u
    const r = 0.003 + v*v*0.047
    const wave = Math.cos(5*a)
    const depth = v*0.068 + v*wave*0.0042
    return [Math.cos(a)*r,depth*0.53+Math.sin(a)*r,depth-Math.sin(a)*r*0.56,
      u,v,v<0.5 ? 0xf6d8d9 : tone(tint,1+0.23*wave)]
  },true)
}

export function morningGlory(f,x,z,height,color) {
  const pot = f.frame(x,z)
  const tint = pot.vary(clay,0.21)
  pot.block(0,0,0.308,0.312)
  pot.footprint(0,0,.19,.19,.67,.19)
  pot.lathe('plain',tint,0,0,0,[[0,0.116],[0.013,0.119],[0.032,0.123],[0.181,0.153],
    [0.185,0.164],[0.216,0.167],[0.226,0.159],[0.226,0.145],[0.191,0.14]],16)
  pot.rod('plain',0x453527,[0,0.187,0],[0,0.198,0],0.145,0.143,13)
  for (let k=0;k<3;k++) {
    const a = k*2*pi/3 + 0.27
    const h = height - 0.022*pot.rng()
    function at(t) {
      const r = 0.106 + t*0.052
      return [Math.sin(a)*r,0.189 + t*(h-0.19),Math.cos(a)*r]
    }
    pot.rod('sugi',0xbca573,at(0),at(1.03),0.006,0.0048,5,false)
    let prev = at(0)
    for (let i=0;i<11;i++) {
      const t = i / 11 + 0.048
      const [lx,ly,lz] = at(t)
      const x0 = lx + Math.sin(29*t)*0.014
      const z0 = lz + Math.cos(29*t)*0.012
      const p = [x0,ly,z0]
      pot.rod('plain',0x527532,prev,p,0.003,0.0028,4,false)
      leaf(pot,x0,ly,z0,a+i*1.344,0.074 + pot.rng()*0.061,pot.rng()*0.64,0x486e22)
      if (i > 3 && i % 4 === k) flower(pot,x0,ly,z0,a + 0.81*Math.sin(2*i),color)
      prev = p
    }
  }
  for (const t of [0.29,0.62,0.965]) {
    const h = 0.19 + t*(height-0.19)
    pot.lathe('cloth',0x456459,0,h,0,[[0,0.107+0.052*t],[0.008,0.107+0.052*t]],12)
  }
}

function watermelon(f, x, y, z) {
  f.grid('glazed',0x546f27,42,16,(u,v) => {
    const a = u*2*pi, b = v*pi
    const stripe = Math.cos(a*10 + 0.53*Math.sin(v*22) + 0.24*Math.sin(v*62))
    const r = Math.sin(b)*0.142
    const tint = stripe > 0.45 ? 0x193e1c : 0x739437
    return [x+Math.sin(a)*r,y-0.153*Math.cos(b),z+Math.cos(a)*r,u,v,f.vary(tint,0.19)]
  },true)
  f.rod('plain',0x625838,[x,y+0.146,z],[x-0.019,y+0.169,z],0.005,0.003,5,false)
}

function pump(f) {
  // A cast-iron hand pump with a goose-neck handle, battered concrete wash
  // trough, galvanized pail and a melon cooling in water.
  f.block(0,0,1.495,1.105)
  f.footprint(0,0,1.452,1.062,.56,.28)
  f.box('block',0xafa795,0,0.012,0,1.452,0.096,1.062)
  f.box('block',0x979981,-0.047,0.078,-0.302,0.925,0.141,0.409)
  for (const s of [-1,1]) {
    f.box('block',0xa7a48a,-0.084 + s*0.412,0.164,0.155,0.079,0.264,0.683)
    f.box('block',0xb4ae96,-0.084,0.164,0.155 + s*0.308,0.783,0.255,0.074)
  }
  f.box('pane',0x497067,-0.084,0.19,0.155,0.769,0.098,0.579)
  watermelon(f,0.038,0.245,0.185)
  for (let i=0;i<3;i++) {
    const cucumber = f.frame(-0.266+i*0.039,0.155,-0.122 + i*0.053)
    cucumber.oval('glazed',cucumber.vary(0x294720),0,0.236,0,0.019,0.022,0.119,7,5)
  }
  const p = f.frame(-0.218,-0.295,0.081,0.151)
  p.lathe('paint',jade,0,0,0,[[0,0.13],[0.029,0.13],[0.044,0.089],[0.108,0.076],[0.17,0.059],
    [0.417,0.058],[0.461,0.079],[0.494,0.082],[0.517,0.102],[0.537,0.104],
    [0.57,0.087],[0.801,0.095],[0.831,0.112],[0.845,0.113],[0.871,0.056],[0.866,0]],14)
  for (const [y,r] of [[0.114,0.082],[0.426,0.072],[0.701,0.098],[0.789,0.104]]) {
    p.lathe('paint',0x355847,0,y,0,[[-0.011,r-0.019],[0,r],[0.016,r],[0.021,r-0.019]],14)
  }
  for (let i=0;i<5;i++) {
    const x = Math.sin(i*1.257)*0.106, z = Math.cos(i*1.257)*0.106
    p.rod('paint',brass,[x,0.023,z],[x,0.043,z],0.012,0.011,6)
  }
  p.rod('paint',jade,[0,0.606,0.056],[0,0.626,0.292],0.049,0.037,9)
  p.rod('paint',jade,[0,0.625,0.29],[0,0.587,0.343],0.037,0.034,9)
  p.rod('paint',jade,[0,0.596,0.34],[0,0.533,0.34],0.035,0.038,9)
  p.oval('paint',jade,0,0.622,0.288,0.037,0.037,0.037)
  p.oval('paint',jade,0,0.589,0.337,0.035,0.035,0.035)
  p.rod('plain',0x191f18,[0,0.539,0.34],[0,0.531,0.34],0.031,0.031,9)
  p.rod('paint',brass,[0,0.818,0],[0,1.007,0],0.019,0.016)
  p.rod('paint',jade,[0.039,0.778,0.014],[0.157,0.974,0.007],0.029,0.026)
  p.rod('paint',brass,[0.157,0.975,-0.041],[0.157,0.975,0.047],0.031,0.031)
  const points = [[0.201,0.972],[0,1.006],[-0.091,0.997],[-0.169,0.938],[-0.257,0.786],
    [-0.301,0.733],[-0.401,0.663]]
  for (let i=1;i<points.length;i++) {
    const [ax,ay] = points[i-1], [bx,by] = points[i]
    p.rod('paint',jade,[ax,ay,0],[bx,by,0],0.018,0.019,7)
  }
  p.rod('sugi',0x87613b,[-0.372,0.681,0],[-0.491,0.602,0],0.022,0.026)
  const bucket = f.frame(0.562,0.194,-0.189,0.062)
  bucket.lathe('paint',0x9c9992,0,0,0,[[0,0.113],[0.014,0.122],[0.224,0.143],[0.237,0.15],
    [0.246,0.144],[0.221,0.138],[0.012,0.113],[0.012,0]],15)
  bucket.rod('pane',0x668280,[0,0.143,0],[0,0.155,0],0.132,0.135,12)
  for (let i=0;i<9;i++) {
    const arc = u => [0.148*Math.cos(pi*u),0.214+0.134*Math.sin(pi*u),0.058*Math.sin(pi*u)]
    bucket.rod('paint',0x665d4e,arc(i/9),arc((i+1)/9),0.003,0.003,4,false)
  }
}

function bambooShade(f,x,z,w,drop) {
  const top = 2.387, bottom = top-drop
  const n = Math.ceil(drop / 0.0175)
  for (let i=0;i<n;i++) {
    const y = top - (i+0.5)*drop/n
    const drift = Math.sin(y*12.3)*0.006
    f.box('sugi',f.vary(0xb6935c,0.237),x,y,z+drift,w,0.014,0.011)
  }
  for (let i=0;i<6;i++) {
    const c = x + (i-2.5)*w/5.5
    f.rod('plain',0x62472d,[c,bottom-0.021,z+0.007],[c,top+0.026,z+0.007],0.0045,0.0045,4,false)
  }
  f.rod('sugi',0x927345,[x-w/2,bottom,z],[x+w/2,bottom,z],0.056,0.056,9)
  for (const s of [-1,1]) {
    const at = x+s*w*0.347
    f.rod('plain',0x795839,[at-0.011,bottom,z],[at+0.011,bottom,z],0.058,0.058,9)
  }
}

function ladder(f) {
  const beam = 0x99835e
  for (const s of [-1,1]) {
    f.rod('sugi',beam,[s*0.235,0,0.718],[s*0.202,2.384,0.051],0.026,0.021,8)
  }
  for (let i=0;i<8;i++) {
    const t = 0.092 + 0.116*i, y = t*2.384
    f.rod('sugi',f.vary(beam),[-0.263,y,0.719-0.667*t],[0.253,y,0.719-0.667*t],0.017,0.018)
  }
  f.block(0,0.468,0.524,0.709)
}

export function addYard(root, detail) {
  pump(root.frame(-16.47,-5.74,0.27))
  ladder(root.frame(-5.94,-13.75,pi/2))
  const porch = detail.frame(-11.48,-13.26)
  bambooShade(porch,-4.4,4.75,1.729,1.137)
  bambooShade(porch,-2.713,4.75,1.578,0.397)
  morningGlory(root,-6.711,-8.771,1.037,0x8e4fba)
  morningGlory(root,-7.155,-8.673,0.845,0x4444b4)
  morningGlory(root,-14.953,-8.16,0.877,0xbe578f)
  morningGlory(root,-7.566,-3.302,0.856,0x6151ab)
}
