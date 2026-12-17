import * as T from 'three'
import { skylight } from '../props/sheen.js'
import { fieldEdge, random, noise, smooth, clamp } from '../land.js'
import { Beds } from './beds.js'
import { hashGLSL, windGLSL, leafLightGLSL, skySheenGLSL, programKey } from './glsl.js'

// August rice (青田), 1970s hand/early machine planting: rows 30 cm apart, a
// hill every 21 cm along the row, 80-95 cm tall, 15-25 tillers per hill.
// Every hill is generated in the vertex shader from its own seed, so no two
// are alike: leaf count, arch, droop, twist, width, panicles and colour.
//   near  青田・株 (≤R0): 18 folded leaves × 4 segments + 3 panicle slots
//   mid   青田・中 (R0–R1): the first 9 of the same leaves, 3 flat segments, widened
//   far   青田・遠 (R1–R2): one view-aligned card for every hill
//   rest  稲波: the canopy surface (meadow.js fieldSurface) with the same colours
// The LODs are gated per hill by exact camera distance in the vertex shader;
// mid hills thin out while the cards' alpha threshold drops (no popping).

export const ROOT_Y = -.296 // hills stand in the silt under ~8 cm of water

const palette = {
  riceYoung: 0x8eb947, riceDeep: 0x346934, riceDry: 0xb79d54,
  riceHead: 0xbac068, weedHead: 0x795d3e
}
const linear = Object.fromEntries(Object.entries(palette).map(([k, v]) => [k, new T.Color(v)]))
export function riceColor(tone, bright, out = new T.Color()) {
  return out.copy(linear.riceYoung).lerp(linear.riceDeep, tone).multiplyScalar(bright)
}

export function lodRanges(low) {
  return low ? { R0: 3.6, R1: 8.5, R2: 30 } : { R0: 5, R1: 12, R2: 42 }
}

// Paddy cells exactly as land.js fieldEdge cuts them (levee lines at integers).
const PU = 20.7, PV = 24.8
function paddyAt(x, z) {
  const side = x < 0 ? 0 : 1
  const W = (x + 122.6 + z * .032) / PU + side * .26, V = (z + 102.4 + x * .023) / PV + side * .22
  return { side, iu: Math.floor(W), iv: Math.floor(V) }
}
const paddies = new Map()
// Each paddy belongs to a different family: variety, planting date and
// fertiliser show as tone, height, heading and weediness.
function paddy(side, iu, iv) {
  const key = side + iu * 4 + iv * 64
  let p = paddies.get(key)
  if (!p) {
    const r = random(9137 + key * 7919)
    p = {
      tone: .3 + .45 * r(), height: .93 + .12 * r(), heading: r() < .45 ? .018 : .044 + .22 * r(),
      weeds: .001 + .012 * r() ** 2, missing: .004 + .02 * r() ** 2, along: r() < .55,
      bright: .94 + .12 * r(), wobble: r() * 6
    }
    paddies.set(key, p)
  }
  return p
}
// Smooth part of the hill colour, shared with the canopy surface.
export function riceTone(x, z) {
  const c = paddyAt(x, z), p = paddy(c.side, c.iu, c.iv)
  const patch = .63 * noise(x * .11 + 3, z * .13) + .37 * noise(x * .37 + 5, z * .31)
  const tuft = noise(x * .91 + 5, z * .82)
  const edge = smooth(.9, .15, fieldEdge(x, z))
  return {
    tone: clamp(p.tone + .41 * patch + .14 * edge + .09 * tuft),
    bright: p.bright * (1 + .09 * tuft - .04 * edge),
    height: .87 * p.height * (1 + .092 * patch + .036 * tuft - .016 * edge), edge, p
  }
}

function plant(ctx) {
  const beds = new Beds(12), r = random(19710811)
  const trunks = ctx.trunks.filter(p => Math.abs(p.x) < 58 && Math.abs(p.z) < 70)
  for (const side of [0, 1]) for (let iu = 2; iu < 11; iu++) for (let iv = 0; iv < 9; iv++) {
    const p = paddy(side, iu, iv)
    // Rows run parallel to one pair of levees: 30 cm between rows, 21 cm between hills.
    const [rowGap, hillGap, rowLen, hillLen] = p.along ? [.3, .21, PU, PV] : [.21, .3, PU, PV]
    for (let a = .58; a < rowLen - .5; a += rowGap) for (let b = .54; b < hillLen - .48; b += hillGap) {
      // Hand-planted rows wander a little.
      const wu = a + (p.along ? .025 * Math.sin(b * .41 + p.wobble + a) : 0) + (r() - .5) * .03
      const wv = b + (p.along ? 0 : .025 * Math.sin(a * .37 + p.wobble + b)) + (r() - .5) * .03
      const A = (iu + wu / PU - side * .26) * PU - 122.6, B = (iv + wv / PV - side * .22) * PV - 102.4
      const x = (A - .032 * B) / (1 - .032 * .023), z = B - .023 * x
      if ((x < 0) !== (side === 0) || Math.abs(x) > 57 || Math.abs(z) > 68) continue
      const fe = fieldEdge(x, z)
      if (fe < .12) continue
      if (trunks.some(t => (x - t.x) ** 2 + (z - t.z) ** 2 < (t.radius + .27) ** 2)) continue
      if (r() < p.missing * (1 + 2 * smooth(1.2, .2, fe))) continue
      const t = riceTone(x, z)
      let lx = (r() - .5) * .08, lz = (r() - .5) * .08
      // The outer rows lean out over the levee and grow a little looser.
      if (t.edge > .02) {
        const gx = fieldEdge(x + .15, z) - fieldEdge(x - .15, z), gz = fieldEdge(x, z + .15) - fieldEdge(x, z - .15)
        const g = Math.hypot(gx, gz) || 1
        lx -= gx / g * .3 * t.edge; lz -= gz / g * .3 * t.edge
      }
      const heads = r() < p.heading * (1 + .72 * noise(x * .2, z * .2)) ? 1 + Math.floor(r() ** 1.5 * 3) : 0
      beds.plant(x, ROOT_Y, z, t.height * (1 + (r() - .5) * .15),
        lx, lz, (.8 + .39 * r()) * (1 + .35 * t.edge), .69 + .31 * r() + .1 * t.edge,
        clamp(t.tone + (r() - .5) * .21), t.bright * (.94 + .12 * r()), r(), heads)
      // ヒエ (barnyard grass) between the hills, standing above the rice.
      if (r() < p.weeds * (1 + 2 * t.edge)) {
        const o = r() < .5 ? .09 : -.09
        beds.plant(x + o, ROOT_Y, z + (r() - .5) * .1, t.height * (1.12 + .15 * r()), (r() - .5) * .1, (r() - .5) * .1,
          1.1 + .3 * r(), .8, .2 + .2 * r(), .9, r(), 10 + 1 + Math.floor(r() * 2))
      }
    }
  }
  return beds
}

// ---------------------------------------------------------------- near hills
function hillTemplate(heads, leaves, segs, across) {
  const pos = [], index = []
  const slots = [...Array.from({ length: heads }, (_, k) => k), ...Array.from({ length: leaves }, (_, k) => k + 3)]
  for (const a of slots) {
    const base = pos.length / 3
    for (let j = 0; j <= segs; j++) {
      const s = (j / segs) ** .85
      // One shared tip, instead of a row of coincident vertices and zero-area faces.
      if (j === segs) pos.push(0, 1, a)
      else for (let k = 0; k < across; k++) pos.push(across === 3 ? k - 1 : k * 2 - 1, s, a)
    }
    for (let j = 0; j < segs; j++) for (let k = 0; k < across - 1; k++) {
      const v = base + j * across + k
      if (j === segs - 1) index.push(v, v + 1, base + segs * across)
      else index.push(v, v + 1, v + across, v + 1, v + across + 1, v + across)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  return g
}

const sharedDecl = /* glsl */ `
attribute vec4 root;
attribute vec4 shape;
attribute vec4 look;
uniform vec3 riceYoung, riceDeep, riceDry, riceHead, weedHead;
varying vec4 vLeaf;
varying vec4 vTint;
// Stagger the switch over 76 cm so a whole row never changes at once.
// LOD_MARGIN in beds.js reserves this displacement in every draw list.
float hillDistance(){ return distance(root.xz,cameraPosition.xz)+.76*(look.z-.5); }
`
function uniforms(ctx) {
  const u = { squall: ctx.weather?.wind ?? { value: 0 }, windNoise: { value: ctx.noiseTexture }, summer: ctx.time }
  for (const [k, c] of Object.entries(linear)) u[k] = { value: c }
  return u
}

const hillVertex = /* glsl */ `
vec3 objectNormal;
{
  float c=position.x, s=position.y, a=position.z;
  float H=root.w, d=hillDistance();
  vec4 r1=fieldRand(look.z,a), r2=fieldRand(look.z,a+97.);
  float weed=step(9.5,look.w), heads=look.w-10.*weed;
  bool head=a<2.5;
  float phi=look.z*43.98+a*2.39996+(r1.x-.5)*.9;
  vec2 dir=vec2(cos(phi),sin(phi));
  float splay=shape.z, age=r1.y, L, sheath, a0, a1, a2, W, fold, gloss;
  vec3 col;
  if(head){
    // A panicle on its culm, clearing the flag leaf and nodding a little.
    L=H*(1.04+.105*r1.z)*(1.+.075*weed); sheath=.64; a0=(.03+.12*r1.w)*splay; a1=a0+.18; a2=a1+.7+.82*r2.x-.49*weed;
    W=a<heads?.0078*(1.+.34*weed):0.; fold=.74; gloss=.1;
    col=mix(riceHead,weedHead,weed)*(.86+.28*r2.z);
  }else{
    // Young upper leaves stand up; older ones arch out and droop at the tip.
    // The sheaths rise as a tight bundle, the blades fan out above it.
    float k=(a-3.)/18.;
    age=pow(age,.7);
    L=H*mix(1.,.72,age)*(.88+.22*r1.z)*(1.+.12*weed);
    sheath=mix(.44,.3,age);
    a0=(mix(.02,.14,age)+.05*r1.w)*splay;
    a1=a0+mix(.18,.6,age)*(.6+.8*r2.x);
    a2=a1+mix(.35,1.7,age)*(.5+.8*r2.y);
    W=k<shape.w?mix(.0079,.0123,r2.z)*(1.+.45*weed):0.;
    fold=.22+.4*r2.w; gloss=(.3+.6*r2.w)*(1.-.45*age);
    col=mix(riceYoung,riceDeep,clamp(look.x+(age-.4)*.4+(r2.z-.5)*.18,0.,1.));
    col=mix(col,col*vec3(.75,.95,.9),weed*.6);
    col=mix(col,riceDry*.91,age*age*smoothstep(.7,1.,s)*.72);
    col*=mix(.78,1.,smoothstep(.0,.3,s));
  }
  col*=look.y;
  float r0=(.004+.014*r1.w)*splay;
  vec2 p0=vec2(r0,0.), p1=p0+sheath*L*vec2(sin(a0),cos(a0));
  float bl=(1.-sheath)*L;
  vec2 p2=p1+bl*.55*vec2(sin(a1),cos(a1)), p3=p2+bl*.5*vec2(sin(a2),cos(a2));
  float u=1.-s;
  vec2 B=u*u*u*p0+3.*u*u*s*p1+3.*u*s*s*p2+s*s*s*p3;
  vec2 dB=3.*u*u*(p1-p0)+6.*u*s*(p2-p1)+3.*s*s*(p3-p2);
  vec3 tg=normalize(vec3(dir.x*dB.x,dB.y,dir.y*dB.x)+1e-5);
  vec3 s0=vec3(-dir.y,0.,dir.x), n0=normalize(cross(s0,tg));
  float tw=(r2.w-.5)*1.7*s*s+(r1.x-.5)*.6;
  vec3 side=s0*cos(tw)+n0*sin(tw), up=n0*cos(tw)-s0*sin(tw);
  float w=W*(head?mix(.27,1.3,smoothstep(.52,.74,s))*(1.-pow(s,9.)):mix(.5,1.,smoothstep(.1,.4,s))*pow(max(1.-s,0.),.45));
#if LOD == 0
  float t0=smoothstep(R0-2.,R0,d);
  w*=a<3.+MID_LEAVES-.5?mix(1.,WIDEN,t0):1.-t0;
  float keep=1.-step(R0,d);
#elif LOD == 1
  w*=WIDEN*(1.-smoothstep(R1-2.5,R1,d));
  float keep=step(R0,d)*step(d,R1);
#else
  w*=1.-smoothstep(R1-2.5,R1,d);
  float keep=step(d,R1);
#endif
  vec3 P=vec3(dir.x*B.x,B.y,dir.y*B.x);
  P.xz+=shape.xy*B.y;
  P+=side*c*w+up*(fold*w*abs(c));
  vec3 n=normalize(normalize(up-c*side*fold*1.3)+vec3(0.,.24+.18*smoothstep(R0-1.,R1,d),0.));
  vec3 g=gust(root.xz);
  float flex=s*s;
  float sway=.96+.14*sin(summer*(1.7+.9*fract(look.z*7.))+look.z*50.);
  P.xz+=g.xy*flex*H*.3*sway*(.7+.6*r2.x);
  P.xz+=vec2(-WIND.y,WIND.x)*sin(summer*(5.+4.*r1.w)+a*1.7+dot(root.xz,vec2(1.3,.7)))*.014*flex*(.3+g.z);
  P.y-=g.z*g.z*flex*H*.1;
  // The walker's legs brush the leaves aside.
  vec2 aw=root.xz+P.xz-cameraPosition.xz; float dd=length(aw)+1e-4;
  P.xz+=aw/dd*(1.-smoothstep(.1,.55,dd))*.25*s;
  float hgt=clamp(P.y/H,0.,1.);
  bladeP=keep>.5?root.xyz+P:root.xyz;
  col*=1.+.2*g.z*s;
  vTint=vec4(col,mix(.36,1.,smoothstep(.05,.8,hgt)));
  vLeaf=vec4(c+(head?4.:0.),s,gloss,mix(.22,1.,smoothstep(.15,.85,hgt)));
  objectNormal=n;
}
`

const hillFragment = /* glsl */ `
  {
    float c=vLeaf.x;
    bool head=c>2.;
    if(head)c-=4.;
    diffuseColor.rgb=saturate(vTint.rgb)*saturate(vTint.a);
    float rib=1.-smoothstep(0.,.19,abs(c));
    float grain=.5+.5*cos(vLeaf.y*180.+c*2.);
    float vein=.045*sin(16.*c+vLeaf.y)*max(0.,1.-fwidth(c)*6.);
    diffuseColor.rgb*=head?.78+.41*grain:1.+.19*rib+vein-.09*abs(c);
  }
`

function leafMaterial(ctx, tag, defines, vertexDecl, vertexBody, fragmentBody) {
  const mat = new T.MeshLambertMaterial({ name: tag, side: T.DoubleSide })
  mat.defines = { LEAF_TRANS: '.59', LEAF_GLOSS: '.125', LEAF_SKY: '.25', LEAF_BACK: '0.', ...defines }
  const shared = uniforms(ctx)
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared)
    shader.vertexShader = sharedDecl + vertexDecl + hashGLSL + windGLSL + 'vec3 bladeP;\n' + shader.vertexShader
      .replace('#include <beginnormal_vertex>', vertexBody)
      .replace('#include <begin_vertex>', 'vec3 transformed=bladeP;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>', leafLightGLSL.replace('saturate( -nl )', 'max( saturate( -nl ), LEAF_BACK )'))
      .replace('#include <lights_fragment_end>', skySheenGLSL)
      .replace('#include <color_fragment>', fragmentBody)
  }
  skylight(mat)
  return programKey(mat, tag)
}

const NEAR_LEAVES = 18, MID_LEAVES = 9
function hillMaterial(ctx, lod, R) {
  return leafMaterial(ctx, '青田' + lod, {
    LOD: lod, R0: R.R0.toFixed(2), R1: R.R1.toFixed(2), WIDEN: '1.8', MID_LEAVES: MID_LEAVES.toFixed(1),
    LEAF_SKY: '.135'
  }, '', hillVertex, hillFragment)
}

// ---------------------------------------------------------------- far cards
// Eight drawn hills side by side, grey shading in RGB (tinted per instance),
// soft alpha so lowering the threshold thickens the blades.
function cardAtlas() {
  const w = 2048, h = 256, cw = w / 8
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const c = canvas.getContext('2d')
  const r = random(4471)
  const scale = h / 1.09
  for (let v = 0; v < 8; v++) {
    const blades = []
    const splay = .84 + .4 * r(), heads = v === 7 ? 3 : v === 6 ? 1 : 0
    for (let k = 0; k < 21 + heads; k++) {
      const head = k < heads, age = r(), phi = r() * 6.283
      const L = head ? 1.05 : (1 - .38 * age) * (.88 + .22 * r())
      const sh = head ? .72 : .4 - .13 * age
      const a0 = head ? .06 : (.02 + .28 * age + .07 * r()) * splay
      const a1 = a0 + (head ? .12 : (.1 + .45 * age) * (.6 + .8 * r()))
      const a2 = a1 + (head ? .6 : (.2 + 1.3 * age * age) * (.5 + .9 * r()))
      const p0 = [.01 + .03 * r(), 0], p1 = [p0[0] + sh * L * Math.sin(a0), sh * L * Math.cos(a0)]
      const bl = (1 - sh) * L
      const p2 = [p1[0] + bl * .55 * Math.sin(a1), p1[1] + bl * .55 * Math.cos(a1)]
      const p3 = [p2[0] + bl * .5 * Math.sin(a2), p2[1] + bl * .5 * Math.cos(a2)]
      const pts = []
      for (let j = 0; j <= 12; j++) {
        const s = j / 12, u = 1 - s
        const bx = u * u * u * p0[0] + 3 * u * u * s * p1[0] + 3 * u * s * s * p2[0] + s * s * s * p3[0]
        const by = u * u * u * p0[1] + 3 * u * u * s * p1[1] + 3 * u * s * s * p2[1] + s * s * s * p3[1]
        pts.push([cw * (v + .5) + Math.cos(phi) * bx * scale * .95, h - by * scale, s])
      }
      blades.push({ pts, head, age, depth: Math.sin(phi), width: head ? .011 : .012 + .004 * r() })
    }
    c.save()
    c.beginPath()
    c.rect(v*cw+2,0,cw-4,h)
    c.clip()
    blades.sort((a, b) => a.depth - b.depth)
    for (const pass of [[2.4, .3], [1.5, .62], [1, 1]]) for (const b of blades) {
      for (let j = 0; j < b.pts.length - 1; j++) {
        const [x0, y0, s] = b.pts[j], [x1, y1] = b.pts[j + 1]
        const taper = b.head ? (s > .6 ? 1.3 : .5) : (.55 + .45 * Math.min(1, s / .35)) * Math.sqrt(1 - s)
        const g = b.head ? [225, 225, 160] : [0, 0, 0].map((_, i) => Math.round(255 * (.38 + .32 * s + .1 * (b.depth + 1) - .08 * b.age) * [1, 1, 1][i]))
        c.strokeStyle = `rgba(${g[0]},${g[1]},${g[2]},${pass[1]})`
        c.lineWidth = Math.max(.6, b.width * scale * taper * pass[0])
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke()
      }
    }
    c.restore()
  }
  // Give transparent texels a neutral colour so mipmaps do not darken edges.
  const img = c.getImageData(0, 0, w, h), d = img.data
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) d[i] = d[i + 1] = d[i + 2] = 140
  const t = new T.DataTexture(new Uint8Array(d.buffer), w, h)
  t.flipY = true
  t.wrapS = t.wrapT = T.ClampToEdgeWrapping
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipMapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

function cardTemplate() {
  const pos = [], uv = []
  for (const y of [0, .45, 1]) for (const x of [-1, 1]) { pos.push(x, y, 0); uv.push(.5 + .5 * x, y) }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex([0,1,2,1,3,2,2,3,4,3,5,4])
  return g
}

const cardVertex = /* glsl */ `
vec3 objectNormal;
{
  float H=root.w*1.09, d=hillDistance();
  vec2 sight=cameraPosition.xz-root.xz;
  vec2 dir=normalize(vec2(sight.y,-sight.x));
  float halfW=.54*H*(.78+.22*shape.z);
  vec3 P=vec3(dir.x*position.x*halfW,position.y*H,dir.y*position.x*halfW);
  P.xz+=shape.xy*P.y;
  vec3 g=gust(root.xz);
  float flex=position.y*position.y;
  P.xz+=g.xy*flex*H*.3; P.y-=g.z*g.z*flex*H*.1;
  float keep=step(R1-2.5,d)*step(d,R2);
  bladeP=keep>.5?root.xyz+P:root.xyz;
  float fade=smoothstep(R1-2.5,R1-.25,d)*(1.-smoothstep(R2-7.,R2,d));
  float heads=mod(look.w,10.);
  float variant=heads>.5?6.+step(1.5,heads):floor(fract(look.z*13.7)*6.);
  vCard=vec3((variant+uv.x)*.125,uv.y,mix(1.02,.36-.13*smoothstep(R1,R2,d),fade));
  vec3 col=mix(riceYoung,riceDeep,look.x)*look.y*(1.+.2*g.z*position.y);
  vTint=vec4(col,mix(.31,.94,position.y));
  vLeaf=vec4(0.,position.y,.21+.35*g.z,mix(.24,.89,position.y));
  // Fixed world-space lighting: yawing the card cannot change a hill's hue.
  float ang=look.z*43.98;
  objectNormal=normalize(vec3(cos(ang),.85,sin(ang)));
}
`
const cardFragment = /* glsl */ `
  {
    vec4 tex=texture(cardAtlas,vCard.xy);
    if(tex.a<vCard.z)discard;
    diffuseColor.rgb=vTint.rgb*vTint.a*tex.rgb*1.32;
    diffuseColor.rgb=mix(diffuseColor.rgb,riceHeadF*vTint.a,smoothstep(.15,.35,tex.r-tex.b));
  }
`

function cardMaterial(ctx, R) {
  const atlas = cardAtlas()
  const mat = leafMaterial(ctx, '青田・遠', { R1: R.R1.toFixed(2), R2: R.R2.toFixed(2), LEAF_BACK: '.22', LEAF_GLOSS: '.095', LEAF_SKY: '.06' },
    'varying vec3 vCard;\n', cardVertex, cardFragment)
  const previous = mat.onBeforeCompile
  mat.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer)
    shader.uniforms.cardAtlas = { value: atlas }
    shader.uniforms.riceHeadF = { value: linear.riceHead }
    shader.fragmentShader = 'uniform sampler2D cardAtlas;\nuniform vec3 riceHeadF;\nvarying vec3 vCard;\n' + shader.fragmentShader
      // Back faces keep the up-facing normal: a card is a whole hill, not a leaf.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal*=faceDirection;')
  }
  return mat
}

// ---------------------------------------------------------------- canopy
// The tips of the hills seen from afar: a speckled surface of the same colour
// that brightens and gleams where a gust bends it. Near the walker it sinks
// below the water so the rows and the water between them show.
export function canopyMaterial(ctx) {
  const R = lodRanges(ctx.low)
  const mat = new T.MeshLambertMaterial({ name: '稲波', vertexColors: true })
  mat.defines = { LEAF_TRANS: '.5', LEAF_GLOSS: '.2', LEAF_SKY: '.05', LEAF_BACK: '.32' }
  const shared = uniforms(ctx)
  // The hills (field/beds.js) are drawn for the eye only. Planar reflections
  // and the curve mirror's probe see this canopy alone, so for them it keeps
  // its full height instead of sinking under hills that are not there.
  const eyePass = { value: 1 }
  mat.userData.eyePass = eyePass
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, { canopyEye: eyePass })
    shader.vertexShader = 'uniform float canopyEye;\nattribute float cover;\nvarying vec4 vLeaf;\nvarying vec4 vTint;\nvarying vec2 fieldPos;\n' + windGLSL + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        fieldPos=position.xz;
        float d=length(position.xz-cameraPosition.xz);
        vec3 g=gust(position.xz);
        bool eye=canopyEye>.5&&cameraPosition.y>.1;
        transformed.y+=(g.z-.3)*.035*cover;
        if(eye)transformed.y-=cover*.3*(1.-smoothstep(${(R.R2 - 8).toFixed(1)},${(R.R2 + 12).toFixed(1)},d));
        transformed.y-=eye?.9*(1.-smoothstep(${(R.R0 + 1.2).toFixed(1)},${(R.R0 + 4.6).toFixed(1)},d)):0.;
        vTint=vec4(color*(1.+.22*g.z),1.);
        vLeaf=vec4(0.,1.,.3+.5*g.z,.75+.25*cover);
      `)
    shader.fragmentShader = 'varying vec2 fieldPos;\nuniform sampler2D windNoise;\n' + shader.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>', leafLightGLSL.replace('saturate( -nl )', 'max( saturate( -nl ), LEAF_BACK )'))
      .replace('#include <lights_fragment_end>', skySheenGLSL)
      .replace('#include <color_fragment>', `
        {
          // Leaf tips seen edge-on read as fine upright strokes: noise stretched
          // along the line of sight, fine across it.
          vec2 look=normalize(fieldPos-cameraPosition.xz+1e-4);
          vec2 t=vec2(dot(fieldPos,vec2(-look.y,look.x)),dot(fieldPos,look));
          float a=texture(windNoise,t*vec2(.09,.012)).r, a2=texture(windNoise,t*vec2(.033,.006)+.4).g;
          float b=texture(windNoise,fieldPos*.027+.3).g, e=texture(windNoise,fieldPos*.0078+.6).b;
          diffuseColor.rgb=vTint.rgb*(.5+.42*a+.3*a2+.24*b+.16*e);
        }`)
  }
  skylight(mat)
  return programKey(mat, 'canopy')
}

// Per-vertex colour and cover for the canopy grid built in meadow.js.
export function canopyColor(x, z, cover, a, b, out) {
  const t = riceTone(x, z)
  return riceColor(t.tone, t.bright * (.86 + a * .06 + b * .05) * .56 * (.55 + .45 * cover), out)
}

export function riceBeds(ctx) {
  const R = lodRanges(ctx.low)
  const beds = plant(ctx)
  const attributes = [['root', 4], ['shape', 4], ['look', 4]]
  return beds.install(ctx, [
    { geometry: hillTemplate(0, NEAR_LEAVES, 4, 3), material: hillMaterial(ctx, 0, R), near: 0, far: R.R0, limit: ctx.low ? 1500 : 3000, label: '青田・株', attributes },
    { geometry: hillTemplate(0, MID_LEAVES, 3, 2), material: hillMaterial(ctx, 1, R), near: R.R0, far: R.R1, limit: ctx.low ? 5000 : 9000, label: '青田・中', attributes },
    // Panicles and ヒエ heads only for the hills that have them.
    { geometry: hillTemplate(3, 0, 4, 3), material: hillMaterial(ctx, 2, R), near: 0, far: R.R1, limit: ctx.low ? 2000 : 4000, label: '青田・穂', attributes, keep: (v, k) => v[k + 11] > .5 },
    { geometry: cardTemplate(), material: cardMaterial(ctx, R), near: R.R1 - 2.5, far: R.R2, limit: ctx.low ? 22000 : 40000, label: '青田・遠', attributes },
  ])
}
