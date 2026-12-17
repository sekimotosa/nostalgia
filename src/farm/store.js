import { roof } from './shelter.js'
import { timber, dark, siding, windowFrame, awning, downpipe, aerial } from './architecture.js'
import { pitchedRoof } from './roofs.js'
import { iceFlag } from './fabric.js'

const pi = Math.PI
const width = 8.84, depth = 7.01
const W = width / 2, D = depth / 2
const cx = 22.53, cz = -11.77

function storeShell(f) {
  f.block(0,0,width+0.178,depth+0.193)
  f.footprint(0,0,width+.216,depth+.196,.66,.54)
  f.box('block',0xc1b5a9,0,0.051,0,width+0.216,0.202,depth+0.196)
  f.box('plain',0x614b39,0,1.324,-1.344,width,2.47,depth-2.712)
  f.box('plain',0xaba183,0,3.657,0,width,2.393,depth)
  pitchedRoof(f,width+1.44,depth+1.491,4.827,2.131,{detail:true,tint:0xe4ebf2})
  aerial(f,1.694,7.049,0)
  for (let i=0;i<4;i++) {
    const edge = f.frame(0,0,i*pi/2)
    const w = i%2 ? depth : width
    const z = i%2 ? W : D
    const n = i%2 ? 4 : 5
    const pitch = w/n
    edge.box('sugi',dark,0,4.648,z,w+0.272,0.158,0.207)
    edge.box('sugi',timber,0,2.68,z,w+0.21,0.286,0.156)
    if (i!==0) {
      edge.box('plain',0xc4b694,0,1.36,z-0.081,w,2.39,0.154)
      siding(edge,0,0.591,z+0.003,w,0.878,timber,false)
      edge.box('sugi',dark,0,1.045,z,w+0.087,0.103,0.136)
    }
    for (let k=0;k<=n;k++) {
      const x = pitch*k - w/2
      edge.box('sugi',timber,x,3.641,z,0.128,2.279,0.149)
      if (i!==0) edge.box('sugi',timber,x,1.367,z,0.127,2.47,0.129)
      if (k===n) continue
      const center = x+pitch/2
      if (i===0 || (i+k)%3===1) {
        windowFrame(edge,center,3.762,z+0.047,pitch-0.172,1.357,{
          panels:2,rows:2,bars:i===0?1:0,color:k===4?0x9ea596:0x424849,
        })
      }
      if (i!==0 && k%2===0) {
        windowFrame(edge,center,1.789,z+0.051,pitch-0.197,1.147,{panels:2,rows:3,bars:1})
      }
    }
  }
  // Service entry. The other end of this wire belongs to the pole system.
  const p = f.frame(17.82-cx,-7.72-cz)
  p.box('sugi',dark,0.324,4.401,-0.109,0.889,0.087,0.096)
  p.box('sugi',timber,0.297,4.415,-0.38,0.078,0.081,0.76)
  p.rod('paint',0x545038,[0,4.408,-0.141],[0,4.421,0],0.019)
  p.rod('glazed',0xddd3c0,[0,4.417,0],[0,4.497,0],0.046,0.038,8)
  p.rod('paint',0x595348,[0,4.448,0],[0.319,4.416,0],0.009)
}

function balcony(f) {
  f.box('sugi',timber,-0.519,3.013,0.303,5.594,0.104,0.642)
  for (let i=0;i<22;i++) f.box('sugi',f.vary(0x9c7a51),-3.185+i*0.254,2.934,0.329,0.091,0.091,0.791)
  for (const end of [-3.258,2.215]) {
    f.box('paint',0x59473c,end,3.783,0.346,0.046,0.053,0.679)
    f.box('paint',0x59473c,end,3.144,0.355,0.038,0.039,0.66)
    for (let i=0;i<4;i++) f.box('paint',0x59473c,end,3.456,0.104+i*0.166,0.02,0.699,0.02)
  }
  for (let i=0;i<=34;i++) {
    const w = i%6 ? 0.021 : 0.046
    f.box('paint',0x514139,-3.258+i*0.161,3.401,0.63,w,0.734,w)
  }
  f.box('paint',0x635043,-0.521,3.783,0.631,5.626,0.069,0.057)
  f.box('paint',0x59473c,-0.521,3.144,0.63,5.521,0.033,0.035)
}

function facade(f) {
  f.box('sugi',0x413226,0,2.491,-1.32,width,0.17,2.73)
  f.box('block',0xd2c7bb,0,0.02,0.37,width+0.033,0.187,0.744)
  f.block(0,0.351,width,0.7)
  f.footprint(0,.37,width+.033,.744,.59,.27)
  for (const x of [-4.371,-2.635,-0.831,0.951,2.691,4.37]) {
    f.box('sugi',timber,x,1.297,0,0.14,2.511,0.162)
  }
  f.box('sugi',timber,0,2.243,0,width,0.139,0.17)
  f.box('pane',0x323c3e,0,2.377,0,width,0.167,0.064)
  for (let k=0;k<18;k++) f.box('sugi',dark,-4.147+k*0.49,2.393,0.055,0.029,0.176,0.032)
  // The translucent front panes sit on separate sliding tracks.
  for (const x of [-1.763,0.052]) {
    windowFrame(f,x,1.137,-0.025,1.611,1.995,{rows:2,mat:'glass',color:0x9fa9a0})
    f.box('sugi',timber,x,0.289,0.018,1.611,0.254,0.085)
    for (const s of [-1,1]) f.box('paint',0xc8baa5,x+s*0.073,1.122,0.073,0.021,0.152,0.023)
  }
  f.box('sugi',0x8d6646,-3.508,0.478,-0.175,1.668,0.686,0.384)
  f.box('sugi',0xae7951,-3.507,0.841,0.008,1.759,0.098,0.664)
  f.box('plain',0xc6ad80,3.529,1.194,-0.106,1.716,2.127,0.2)
  siding(f,3.506,0.516,0.007,1.614,0.789,0x7d6451)
  windowFrame(f,3.507,1.548,0.031,1.444,1.099,{rows:3,bars:1})
  f.box('sugi',timber,1.809,0.48,-0.191,1.669,0.722,0.543)
  f.box('sugi',0xa6815f,1.817,0.847,0.057,1.724,0.067,0.587)
  f.sign('soda',1.821,0.496,0.083,1.146,0.299)
  f.sign('tobacco',-3.53,0.495,0.022,0.801,0.353)
  f.sign('open',-0.428,1.483,0.037,0.304,0.19)
  f.rod('paint',0x5c4f47,[-0.428,1.732,0.04],[-0.569,1.575,0.04],0.0035,0.0035,4,false)
  f.rod('paint',0x5c4f47,[-0.428,1.732,0.04],[-0.285,1.575,0.04],0.0035,0.0035,4,false)
  f.box('sugi',dark,-1.671,0.14,0.126,3.433,0.094,0.229)
  awning(f,width+0.582,1.636,2.959,0.426,'tin',0xd7d2be)
  for (const x of [-4.257,4.257]) {
    f.box('block',0xb5afa1,x,0.064,1.447,0.287,0.213,0.251)
    f.box('sugi',timber,x,1.303,1.447,0.118,2.364,0.131)
    f.block(x,1.447,0.15,0.154)
    f.footprint(x,1.447,.287,.251,.65,.24)
    f.beam('sugi',timber,[x,2.042,1.44],[x-Math.sign(x)*0.408,2.414,1.44],0.082)
  }
  f.box('sugi',dark,0,2.417,1.423,width,0.153,0.136)
  f.box('paint',0x614c31,0,2.631,1.695,3.947,0.733,0.079)
  f.sign('shop',0,2.631,1.737,3.91,0.704)
  for (const x of [-1.775,1.775]) f.box('paint',0x4d4035,x,2.51,1.538,0.049,0.273,0.287)
  f.box('paint',0x614c31,3.494,2.549,1.689,1.381,0.393,0.069)
  f.sign('soda',3.494,2.549,1.727,1.355,0.351)
  f.rod('paint',0x655442,[-4.35,2.51,1.646],[4.37,2.51,1.646],0.042,0.042,8)
  downpipe(f,4.002,1.988,0.159,4.002,2.524,1.65)
  iceFlag(f,-4.205,2.343,1.553)
}

function bottle(f,x,y,z,c) {
  f.lathe('glazed',c,x,y,z,[[0,0.028],[0.132,0.03],[0.144,0.027],[0.156,0.017],
    [0.172,0.022],[0.199,0.013],[0.22,0.016]],7)
  f.rod('paint',0xcac39d,[x,y+0.218,z],[x,y+0.227,z],0.018,0.017,6)
  f.lathe('plain',f.vary(0xecdeba),x,y,z,[[0.05,0.031],[0.098,0.031]],7)
}

function iceShaver(f) {
  const blue = 0x427d85, rim = 0xc0baa4
  f.box('paint',blue,0,0.027,0,0.319,0.054,0.263)
  for (const s of [-1,1]) {
    f.rod('paint',blue,[s*0.132,0.042,0],[s*0.132,0.458,0],0.012,0.0125,8)
    f.rod('paint',rim,[s*0.132,0.202,0],[s*0.132,0.239,0],0.019,0.019,7)
  }
  f.lathe('glazed',0xede1cd,0,0.054,0,[[0,0.044],[0.039,0.072],[0.067,0.078],
    [0.069,0.072],[0.022,0.039],[0.02,0]],13)
  f.rod('paint',rim,[0,0.207,0],[0,0.235,0],0.135,0.138,16)
  f.rod('paint',rim,[0,0.243,0],[0,0.546,0],0.014,0.014,8)
  f.rod('paint',rim,[0,0.321,0],[0,0.347,0],0.076,0.067,12)
  f.box('paint',blue,0,0.456,0,0.291,0.07,0.114)
  f.rod('paint',blue,[-0.151,0.447,0],[0.18,0.447,0],0.027,0.027)
  f.rod('glazed',0xb13326,[0,0.527,0],[0,0.551,0],0.042,0.039)
  f.rod('paint',0x4b4538,[0.177,0.339,0.071],[0.266,0.339,0.071],0.013,0.016)
  const angle = u => [0.174,0.447 + Math.cos(u)*0.129,Math.sin(u)*0.129]
  for (let i=0;i<20;i++) {
    f.rod('paint',0x8e2c1c,angle(i*pi/10),angle((i+1)*pi/10),0.009,0.009,5,false)
    if (i%4===0) f.rod('paint',0x9c3824,[0.174,0.447,0],angle(i*pi/10),0.008,0.006,5,false)
  }
}

function counter(f) {
  for (let i=0;i<3;i++) {
    const x = -4.07+i*0.365
    f.lathe('glass',0xbfd1cb,x,0.893,0.056,[[0,0.096],[0.021,0.115],[0.224,0.115],[0.259,0.082]],13)
    f.lathe('paint',0xb4afa0,x,1.138,0.056,[[0,0.096],[0.023,0.096],[0.035,0.051],[0.035,0]],12)
    const tint = [0xb34e36,0xe7c06c,0x539d92][i]
    f.lathe('glazed',f.vary(tint),x,0.901,0.056,[[0,0.066],[0.143,0.071],[0.155,0]],11)
    for (let k=0;k<35;k++) {
      const x0 = x + Math.cos(k*2.4)*0.078
      const z = 0.056 + Math.sin(k*2.4)*0.078
      f.oval('glazed',f.vary(tint,0.47),x0,0.923+k*0.0041,z,0.03,0.024,0.026,6,3)
    }
  }
  for (let i=0;i<5;i++) bottle(f,1.209+0.071*i,0.882,0.134,i%2 ? 0x285958 : 0x3c7776)
  iceShaver(f.frame(2.046,0.088,0.08,0.882))
  // Glass-topped ice chest in the shade, with pressed red enamel lettering.
  const box = f.frame(2.705,1.055,-0.094)
  box.block(0,0,1.287,0.691)
  box.footprint(0,0,1.24,.62,.53,.33)
  for (const x of [-0.544,0.544]) for (const z of [-0.253,0.253]) {
    box.box('paint',0x63543d,x,0.114,z,0.054,0.236,0.051)
  }
  // Pressed enamel body, a recessed plinth, rubber gasket, and overlapping
  // sliding panes with Bakelite pulls. Two tracks sit at different heights.
  box.rounded('paint',0xd4d4bf,0,0.524,0,1.265,0.636,0.617,0.047,3)
  box.rounded('paint',0x9a392d,0,0.201,0,1.271,0.061,0.632,0.028,2)
  box.rounded('paint',0xc94030,0,0.84,0,1.292,0.071,0.645,0.032,3)
  box.rounded('paint',0x453e36,0,0.876,0,1.204,0.013,0.562,0.006)
  for (const side of [-1,1]) {
    const x = side*0.293, y = 0.889 + side*0.006
    box.rounded('pane',0x678087,x,y,0,0.587,0.011,0.526,0.004)
    for (const z of [-0.267,0.267]) {
      box.rounded('paint',0xaaa395,x,0.893,z,0.591,0.031,0.018,0.007)
    }
    box.rounded('paint',0xaaa395,x-side*0.286,y+0.006,0,0.018,0.027,0.535,0.006)
    for (const z of [0.091,0.181]) box.box('paint',0x635343,side*0.079,y+0.015,z,0.022,0.025,0.016)
    box.rounded('paint',0x553d2a,side*0.079,y+0.032,0.136,0.027,0.019,0.118,0.009)
    // Side grille. The upper edge of each stamped slot catches the sky.
    for (let i=0;i<6;i++) {
      const cy=0.312+i*0.026
      box.box('paint',0x514c41,side*0.633,cy,0,0.003,0.012,0.335)
      box.box('paint',0xb7b6a5,side*0.636,cy+0.007,0,0.009,0.006,0.337)
    }
  }
  box.sign('popsicle',0,0.539,0.312,0.994,0.457)
  // A shallow row of shelves read through the glass. Their backs are shaded to
  // avoid an unnaturally bright shop interior at midday.
  for (let bay=0;bay<4;bay++) {
    const X = -3.405+bay*2.047
    const shade = 0x4f3d31
    f.box('sugi',shade,X,1.253,-2.503,1.999,2.244,0.086)
    f.box('sugi',shade,X-0.985,1.262,-2.323,0.065,2.247,0.496)
    for (let row=0;row<5;row++) {
      const y = 0.441 + row*0.386
      f.box('sugi',0x7a5d41,X,y,-2.315,1.997,0.062,0.468)
      for (let i=0;i<10;i++) {
        if (f.rng()<0.066) continue
        const product = (bay*7 + row*3 + Math.floor(i/3))%16
        const size = 0.168 + Math.sin(product*4.8)*0.062 + f.rng()*0.045
        const color = [0xb66345,0x6d8878,0xb9a277,0x7d7869,0xb2924a][product % 5]
        const x = X-0.859+i*0.189, cy = y+0.031+size/2
        const z = -2.237 + f.rng()*0.053
        f.box('plain',f.vary(color),x,cy,z,0.165,size,0.167)
        f.sign(product,x,cy,z+0.084,0.164,size)
      }
    }
  }
  f.sign('calendar',-1.031,1.689,-2.057,0.414,0.62)
}

function crates(f) {
  for (let row=0;row<2;row++) {
    for (let i=0;i<2;i++) {
      const x = -3.824 + i*0.575
      const rack = f.frame(x,1.051,0.076,row*0.268)
      if (row===0) {
        rack.block(0,0,0.516,0.384)
        rack.footprint(0,0,.516,.384,.64,.18)
      }
      const paint = row===i ? 0xa33b28 : 0xc69835
      rack.box('paint',paint,0,0.011,0,0.519,0.027,0.366)
      for (const s of [-1,1]) {
        for (const y of [0.076,0.224]) {
          rack.box('paint',paint,0,y,s*0.177,0.527,0.085,0.024)
          rack.box('paint',paint,s*0.25,y,0,0.022,0.085,0.37)
        }
        for (let k=0;k<5;k++) rack.box('paint',paint,(k-2)*0.117,0.138,s*0.177,0.042,0.235,0.028)
      }
      for (let k=0;k<8;k++) bottle(rack,(k%4-1.5)*0.105,0.026,(Math.floor(k/4)-0.5)*0.125,0x2e635f)
    }
  }
}

function compressor(f) {
  const unit = f.frame(3.757,1.321)
  unit.block(0,0,0.812,0.359)
  unit.footprint(0,0,.812,.359,.54,.23)
  for (const x of [-0.247,0.247]) unit.box('block',0xb1ab9e,x,0.047,0,0.103,0.131,0.458)
  unit.rounded('paint',0xc7c2a7,0,0.421,0,0.807,0.604,0.339,0.032,2)
  unit.rounded('paint',0x9b9782,0,0.719,0,0.825,0.038,0.358,0.014,2)
  unit.box('paint',0x817255,0.284,0.574,0.173,0.121,0.048,0.014)
  unit.rod('paint',0x3c3e37,[-0.091,0.415,0.169],[-0.091,0.415,0.179],0.237,0.237,24)
  for (const a of [0,1,2]) {
    const u = pi*2*a/3
    const x = -0.091 + Math.cos(u)*0.188, y = 0.415 + Math.sin(u)*0.188
    unit.beam('paint',0x646554,[-0.091,0.415,0.18],[x,y,0.18],0.077,0.009)
  }
  for (let i=-10;i<=10;i++) {
    const w = Math.sqrt(0.245**2 - (i*0.023)**2)
    unit.box('paint',0xaea991,-0.091,0.415+i*0.023,0.19,w*2,0.008,0.009)
  }
  for (const x of [-0.115,0.115]) unit.box('paint',0x928a76,-0.091+x,0.415,0.197,0.007,0.432,0.01)
  f.rod('paint',0xb5ac97,[3.981,0.437,1.312],[3.981,0.437,0.129],0.028)
}

export function addStore(root, detail) {
  const f = root.frame(cx,cz)
  storeShell(f)
  const front = f.frame(0,D)
  roof(front.frame(0,-.738),8.836,4.56,2.475,true)
  facade(front)
  // A fluorescent tube under the shop's eave, lit at dusk (render/lamps.js).
  ;(f.ctx.lampSpots ??= []).push({ kind: 'shop', position: front.world(0, 2.62, 0.62) })
  balcony(front)
  const d = detail.frame(cx,cz+D)
  counter(d)
  crates(d)
  compressor(d)
}
