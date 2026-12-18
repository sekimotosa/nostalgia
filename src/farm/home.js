import { tone } from './mesh.js'
import { thatchedRoof, pitchedRoof } from './roofs.js'
import { timber, dark, light, aerial, siding, windowFrame, awning, downpipe } from './architecture.js'

const halfWidth = 5.46
const halfDepth = 3.64

// One central bay is open. Real depth behind the sliding doors gives the
// changing parallax of a dark interior as the player passes the veranda.
function rooms(f) {
  f.box('plain',0x413529,0,0.17,0,10.82,0.474,7.24)
  f.box('plain',0x64513b,-1.83,1.59,0.12,7.28,2.47,0.08)
  f.box('plain',0x534535,1.82,1.59,1.82,0.078,2.47,3.64)
  f.box('sugi',dark,-1.84,2.732,1.82,7.21,0.1,3.64)
  for (let i=0;i<4;i++) {
    const x = -4.55+i*1.82
    for (let j=0;j<4;j++) {
      f.box('plain',0x34402b,x,0.419,0.455+j*0.91,1.82,0.096,0.91)
      f.box('plain',f.vary(0x98835f),x,0.47,0.455+j*0.91,1.816,0.008,0.867)
    }
    windowFrame(f,x,1.446,0.183,1.77,1.942,{
      mat:'plain', color:0xa99b82, frame:0x75634d, bars:1, rows:1,
    })
    for (const a of [-1,1]) {
      const px = x + 0.104*a
      f.rod('paint',0x473e34,[px,1.206,0.21],[px,1.206,0.223],0.029,0.028,8)
    }
  }
  f.box('sugi',0x644832,-1.45,0.79,2.237,1.48,0.076,0.84)
  for (const dx of [-0.624,0.624]) {
    for (const dz of [-0.315,0.315]) {
      f.box('sugi',dark,-1.45+dx,0.625,2.237+dz,0.078,0.301,0.077)
    }
  }
  for (const z of [1.53,2.95]) f.box('plain',0x455156,-1.479,0.511,z,0.49,0.066,0.46)
  f.rod('plain',0x352721,[-1.46,2.732,1.83],[-1.46,2.244,1.83],0.008,0.009,5,false)
  f.lathe('plain',0xcbc4a7,-1.46,2.14,1.83,[[0,0.192],[0.076,0.145],[0.109,0.032],[0.161,0.031]],16)
}

function platform(f) {
  f.box('sugi',dark,-1.83,0.337,4.582,7.42,0.187,0.135)
  // The veranda boards take the imported Tatami maps when there are any (tatami.js).
  const board = f.materials.engawa ? 'engawa' : 'sugi'
  for (let i=0;i<7;i++) {
    const z = 3.694 + i*0.163
    f.box(board,f.vary(0xba9571,0.119),-1.818,0.446,z,7.405,0.052,0.159)
  }
  for (let i=0;i<=4;i++) {
    const x = -5.46 + i*1.82
    f.box('block',0xb3ada2,x,0.054,4.58,0.396,0.166,0.31)
    f.box('sugi',dark,x,0.183,4.58,0.176,0.247,0.182)
    f.box('sugi',dark,x,0.375,4.12,0.139,0.092,1.08)
    if (i===0 || i===2 || i===4) {
      f.box('sugi',f.vary(timber),x,1.475,4.58,0.129,2.053,0.133)
      f.box('sugi',0x7f6347,x,2.362,4.349,0.157,0.144,0.893)
      f.box('sugi',dark,x,2.305,4.58,0.259,0.088,0.213)
    }
  }
  f.box('block',0xb8afa3,0.088,0.087,5.046,1.309,0.244,0.594)
  f.box('block',0xc5bca7,0.088,0.216,5.046,1.355,0.043,0.612)
  f.footprint(-1.819,4.126,7.392,1.186,.76,.43)
  f.footprint(.088,5.046,1.31,.59,.67,.23)
  f.block(-1.819,4.126,7.392,1.186)
  f.block(0.088,5.04,1.368,0.615)
}

function facade(f) {
  const z = halfDepth
  f.box('sugi',dark,0,2.588,z,11.24,0.182,0.241)
  f.box('sugi',dark,0,2.359,z,11.08,0.097,0.163)
  for (let i=0;i<=6;i++) {
    const x = -halfWidth + i * 1.82
    f.box('block',0xafa797,x,0.092,z,0.243,0.252,0.231)
    f.box('sugi',f.vary(timber),x,1.447,z,0.144,2.649,0.155)
    if (i===6) break
    const cx = x + 0.91
    f.box('plain',0x928567,cx,2.718,z-0.024,1.82,0.265,0.09)
    f.box('pane',0x292923,cx,2.45,z,1.72,0.161,0.035)
    for (let k=0;k<8;k++) f.box('sugi',dark,x+0.211*(k+0.8),2.452,z+0.049,0.028,0.157,0.034)
  }
  // Sliding shoji and a pair of half-open bays.
  for (const x of [-4.55,-2.73]) {
    windowFrame(f,x,1.396,z-0.01,1.686,1.83,{
      mat:'plain',color:0xdfd7bb,frame:0xad8759,rows:7,bars:3,
    })
  }
  for (const x of [-1.318,1.318]) {
    windowFrame(f,x,1.396,z-0.022,0.859,1.83,{
      mat:'plain',color:0xd9d2bd,frame:0x967145,rows:7,bars:3,panels:1,
    })
  }
  // A darker, closely spaced grille on the glazed genkan doors.
  const door = 2.73
  f.box('block',0xc7bbb0,door,0.044,4.06,1.881,0.139,0.854)
  f.footprint(door,4.06,1.881,.854,.6,.23)
  f.footprint(5.46,4.58,.261,.26,.63,.22)
  windowFrame(f,door,1.23,z,1.656,2.127,{rows:3,bars:6,frame:0x876e50})
  // The genkan bulb under the eave beam, lit at dusk (render/lamps.js).
  ;(f.ctx.lampSpots ??= []).push({ kind: 'genkan', position: f.world(door, 2.2, z + 0.24) })
  f.box('sugi',timber,door,0.289,z+0.056,1.657,0.266,0.036)
  f.box('sugi',dark,door,1.094,z+0.051,1.658,0.083,0.033)
  for (const dx of [-0.078,0.078]) f.box('paint',0x867046,door+dx,1.073,z+0.086,0.017,0.142,0.028)
  f.box('plain',0xb1a580,4.55,1.51,z-0.065,1.822,1.782,0.159)
  siding(f,4.55,0.459,z+0.017,1.73,0.881)
  windowFrame(f,4.71,1.624,z+0.023,1.129,0.957,{panels:2,rows:3,bars:2})
  f.box('sugi',dark,3.891,1.594,z+0.054,0.305,0.175,0.044)
  f.sign('family',3.891,1.594,z+0.079,0.269,0.135)
  f.box('block',0xb8afa2,5.46,0.108,4.58,0.261,0.257,0.26)
  f.box('sugi',timber,5.46,1.274,4.58,0.163,2.453,0.154)
  f.block(5.46,4.58,0.175,0.18)
}

function walls(f) {
  for (const side of [-1,1]) {
    const edge = f.frame(side*halfWidth,0,side*Math.PI/2)
    edge.box('block',0x999083,0,0.125,0,7.34,0.333,0.229)
    edge.box('plain',0xb7a887,0,1.482,-0.044,7.289,2.681,0.119)
    edge.box('sugi',dark,0,2.45,0,7.481,0.129,0.154)
    edge.box('sugi',timber,0,2.718,0,7.821,0.177,0.226)
    for (let i=0;i<4;i++) {
      const center = -2.73+i*1.82
      const full = (side === 1 && i === 2) || (side === -1 && i !== 1)
      const height = full ? 2.194 : 0.742
      siding(edge,center,height/2+0.191,0.039,1.732,height,f.vary(timber),false)
      edge.box('sugi',timber,center,0.205+height,0.036,1.73,0.088,0.131)
      if (!full) {
        windowFrame(edge,center,1.584,0.051,1.591,1.162,{
          color: i === 0 ? 0xb1b8b0 : 0x40474a, bars: i===0 ? 2 : 1, rows:3,
        })
      }
      if (i !== 3) edge.box('sugi',timber,center+0.91,1.426,0,0.137,2.786,0.168)
    }
  }
  const back = f.frame(0,-halfDepth,Math.PI)
  back.box('sugi',timber,0,1.429,0,10.912,2.861,0.12)
  for (let i=0;i<6;i++) back.box('sugi',dark,-4.55+i*1.82,1.436,0.07,0.125,2.869,0.114)
}

function electric(f) {
  // Exact service attachment in world coordinates: the overhead line is added
  // with the utility poles. The conduit returns to the meter on the corner post.
  const X = -4.86, Z = -8.35
  f.box('sugi',dark,-5.542,2.433,Z-0.243,1.307,0.124,0.135)
  f.beam('sugi',timber,[-6.02,2.047,-8.68],[X-0.32,2.4,Z-0.221],0.071,0.093)
  f.rod('paint',0x524a3a,[X-0.112,2.429,Z-0.26],[X,2.472,Z],0.023,0.02,6)
  f.rod('paint',0x524a3a,[X,2.44,Z],[X,2.594,Z],0.013)
  for (const y of [2.514,2.561]) f.rod('glazed',0xc5beab,[X,y,Z],[X,y+0.032,Z],0.048,0.039)
  f.box('paint',0x67685e,-5.969,1.726,-8.571,0.282,0.397,0.158)
  f.box('paint',0xb6aa90,-5.969,1.736,-8.478,0.236,0.327,0.055)
  f.rod('paint',0x4c4b3f,[-5.967,1.781,-8.482],[-5.967,1.781,-8.428],0.093,0.093,12)
  f.rod('pane',0x696e63,[-5.967,1.781,-8.429],[-5.967,1.781,-8.408],0.079,0.074,12)
  f.box('plain',0xddd1af,-5.966,1.793,-8.406,0.104,0.038,0.006)
  f.rod('paint',0x968e7f,[-5.985,1.88,-8.56],[-5.985,2.417,-8.56],0.021)
  f.rod('paint',0x968e7f,[-5.985,2.417,-8.56],[X,2.414,Z-0.19],0.021)
  f.rod('plain',0x25251f,[X,2.448,Z-0.18],[X,2.558,Z],0.006)
}

// Later addition in tile and timber. Its separate, lower eaves leave a gap
// for rain between the old and new roofs.
function annex(root) {
  const f = root.frame(-10.25,-21.184)
  const w = 9.72, d = 3.987
  pitchedRoof(f,11.12,4.88,3.69,1.62,{detail:true,tint:0xd8d2c8})
  f.box('block',0xada398,0,0.147,0,w+0.092,0.368,d+0.102)
  f.box('plain',0xc6bda2,0,1.958,0,w,3.503,d)
  f.block(0,0,w,d)
  f.footprint(0,0,w,d)
  for (const a of [0,1,2,3]) {
    const b = f.frame(0,0,a*Math.PI/2)
    const width = a%2 ? d : w, z = (a%2 ? w : d)/2
    const num = a%2 ? 2 : 5
    b.box('sugi',dark,0,2.464,z,width+0.12,0.152,0.159)
    b.box('sugi',timber,0,3.544,z,width+0.16,0.144,0.154)
    b.box('sugi',timber,0,0.568,z+0.013,width,0.869,0.094)
    for (let i=0;i<=num;i++) {
      const x = (i/num-0.5)*width
      b.box('sugi',timber,x,1.916,z,0.112,3.697,0.14)
      if (i===num) break
      if (a === 1 || (a === 2 && i%2 === 0) || (a===3 && i===1)) {
        const cx = x + width/num/2
        windowFrame(b,cx,1.645,z+0.027,1.691,1.247,{rows:3})
        windowFrame(b,cx,3.029,z+0.023,1.691,0.664,{rows:1,bars:1})
      }
    }
  }
  f.box('sugi',0x614932,-0.86,1.304,3.126,6.857,2.615,2.286)
  f.block(-0.86,3.126,6.857,2.285)
  f.footprint(-0.86,3.126,6.857,2.285)
  aerial(f,2.636,5.384,0)
  downpipe(f,-4.862,2.78,-2.091,-4.862,3.62,-2.403)
}

export function addHouse(root,detail) {
  const f = root.frame(-11.48,-13.26)
  f.block(0,0,10.965,7.429)
  f.footprint(0,0,10.965,7.429,.71,.78)
  thatchedRoof(f)
  rooms(f)
  walls(f)
  platform(f)
  facade(f)
  electric(detail)
  annex(root)
}

// Small open-front woodshed in the lee of the farmhouse.
export function addShed(root, detail) {
  const f = root.frame(-20.475,-12.87)
  const d = detail.frame(-20.475,-12.87)
  f.block(0,-0.06,3.384,6.896)
  f.footprint(0,0,3.54,7.06,.64,.49)
  pitchedRoof(f.frame(0,0,Math.PI/2),7.656,3.972,2.648,0.99,{roof:'tin',tint:0xc99577})
  f.box('block',0x989789,0,0.034,0,3.539,0.116,7.056)
  for (const s of [-1,1]) {
    const a = f.frame(s*1.67,0,s*Math.PI/2)
    siding(a,0,1.343,0,6.96,2.595,0x746355,false)
    for (let i=0;i<5;i++) a.box('sugi',dark,-3.445+i*1.72,1.339,0.008,0.135,2.672,0.15)
    a.box('sugi',timber,0,2.527,0.022,7.202,0.177,0.134)
    a.box('sugi',timber,0,0.38,0.02,6.973,0.131,0.132)
  }
  f.box('sugi',dark,0,1.326,-3.415,3.431,2.605,0.133)
  f.box('sugi',0x403328,0,1.196,2.008,3.287,2.37,0.122)
  f.box('sugi',dark,0,2.523,3.438,3.634,0.197,0.167)
  f.box('sugi',timber,-0.139,1.212,3.42,0.116,2.416,0.14)
  f.box('sugi',timber,0.804,1.118,2.89,1.55,0.112,1.02)
  const apron = f.frame(0,3.437)
  awning(apron,3.692,0.89,2.431,0.249,'tin',0xcea890)
  for (let i=0;i<40;i++) {
    const x = -1.489 + (i%7)*0.192 + f.rng()*0.039
    const y = 0.172 + Math.floor(i/7)*0.168 + f.rng()*0.022
    const z = 3.338 - f.rng()*0.115
    const r = 0.069 + f.rng()*0.03
    d.rod('sugi',d.vary(0x56402c),[x,y,2.474],[x,y,z],r,r,7,false)
    d.rod('plain',d.vary(0xb49068),[x,y,z-0.012],[x,y,z+0.001],r*0.92,r*0.92,7)
  }
  for (let i=0;i<3;i++) {
    const x = 0.209 + i*0.47
    d.lathe('paint',d.vary(0x817961),x,0.098,3.122,[[0,0.197],[0.619,0.203],[0.66,0.196],[0.66,0]],11)
  }
}
