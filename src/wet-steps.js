// Wet bare footprints after wading or splashing through a puddle (on by
// default; ?wetsteps=0 leaves them out, see walk.js). The soles soak up the
// stream or the puddle; each step on dry
// earth, paving or gravel leaves a darker print and gives up some of the
// water, so only the first few steps show, each a little less complete. Every
// print holds the same water: it loses it slowly in the shade and quickly in
// direct sun (the shadow maps decide per pixel), so they dry in the order
// they were made, the sunlit ones first, from their thin edges and toes in.
// One mesh holds every print: at most one draw, and none while there is none.
import * as T from 'three'
import { clamp, smooth, paddyDepth, waterLine, overBridge, puddles, puddleDistance } from './land.js'
import { DETAIL } from './render/layers.js'
import { day, sunDirection, dayUniforms } from './render/time-of-day.js'
import { farShadowDeclGLSL, farShadowGLSL, farShadowUniforms } from './render/far-shadow.js'

export const MAX_PRINTS = 12
// Water a print loses per second in the shade, and per second of full sun.
export const SHADE_RATE = 1 / 300, SUN_RATE = 1 / 75
// Fraction of its water a sole keeps after a step on bare dry ground, and on
// grass (which takes little and shows nothing), and the least that still
// leaves a mark.
export const KEEP = .7, GRASS_KEEP = .88, LEAST = .16
// A foot this far into a puddle (puddleDistance) stands in its water: the
// same reach as the ring walk.js starts on the surface.
export const PUDDLE = .97

// The terrain mesh is a rectangular grid split along the (i+1,j)–(i,j+1)
// diagonal (terrain.js). Sample its actual triangles so a print lies on the
// drawn surface rather than on ground(), which differs between vertices.
export function terrainSampler(geometry) {
  const pos = geometry.attributes.position.array
  let cols = 1
  while (cols * 3 < pos.length && pos[cols * 3] > pos[(cols - 1) * 3]) cols++
  const rows = pos.length / 3 / cols
  const xs = Float64Array.from({ length: cols }, (_, i) => pos[i * 3])
  const zs = Float64Array.from({ length: rows }, (_, j) => pos[j * cols * 3 + 2])
  const road = geometry.attributes.roadData?.array, soil = geometry.attributes.soilData?.array
  const find = (a, v) => {
    if (!(v >= a[0] && v < a[a.length - 1])) return -1
    let lo = 0, hi = a.length - 1
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m; else hi = m }
    return lo
  }
  const pa = new T.Vector3(), pb = new T.Vector3(), pc = new T.Vector3(), e1 = new T.Vector3(), e2 = new T.Vector3()
  return function sample(x, z, out = { y: 0, normal: new T.Vector3(), road: [0, 0, 0, 0], soil: [0, 0, 0, 0] }) {
    const i = find(xs, x), j = find(zs, z)
    if (i < 0 || j < 0) return null
    const s = (x - xs[i]) / (xs[i + 1] - xs[i]), t = (z - zs[j]) / (zs[j + 1] - zs[j])
    const a = i + j * cols, b = a + 1, c = a + cols, d = c + 1
    // Corners and weights of the triangle that contains (s,t).
    const [k0, k1, k2, w0, w1, w2] = s + t <= 1 ? [a, b, c, 1 - s - t, s, t] : [d, b, c, s + t - 1, 1 - t, 1 - s]
    out.y = w0 * pos[k0 * 3 + 1] + w1 * pos[k1 * 3 + 1] + w2 * pos[k2 * 3 + 1]
    pa.fromArray(pos, k0 * 3); pb.fromArray(pos, k1 * 3); pc.fromArray(pos, k2 * 3)
    out.normal.crossVectors(e1.subVectors(pc, pa), e2.subVectors(pb, pa)).normalize()
    if (out.normal.y < 0) out.normal.negate()
    for (let q = 0; q < 4; q++) {
      out.road[q] = road ? w0 * road[k0 * 4 + q] + w1 * road[k1 * 4 + q] + w2 * road[k2 * 4 + q] : 0
      out.soil[q] = soil ? w0 * soil[k0 * 4 + q] + w1 * soil[k1 * 4 + q] + w2 * soil[k2 * 4 + q] : 0
    }
    return out
  }
}

// Bookkeeping only (no three.js state): which sole is wet, and the prints.
export function createTrail() {
  const soak = [0, 0], prints = []
  let time = 0, dose = 0
  return {
    soak, prints,
    get time() { return time },
    get dose() { return dose },
    // sun: drying power of direct sunlight now (0 at night or under a cloud).
    // A foot in the stream is soaked; out of it, it slowly dries by itself.
    tick(dt, sun, legs) {
      time += dt
      dose += dt * sun
      for (let k = 0; k < 2; k++) {
        if (legs[k].depth > .004) soak[k] = 1
        else soak[k] *= Math.exp(-dt * (1 / 150 + sun / 45))
      }
      // Even in the deepest shade a print is gone after this long.
      while (prints.length && (time - prints[0].born) * SHADE_RATE >= 1) prints.shift()
    },
    // A footfall of foot k (0 left, 1 right) on `surface`: 'ground' (bare and
    // dry: a print), 'grass' (a print the shader hides; the sole loses
    // little), 'puddle' (in the water: soaks the sole, no print), 'soaked'
    // (wet mud: nothing, the sole stays wet) or anything else (deck, stone
    // top: nothing, but it wipes the sole).
    land(k, x, z, yaw, surface) {
      if (surface === 'puddle') { soak[k] = 1; return null }
      const strength = soak[k]
      if (strength < LEAST || surface === 'soaked') return null
      soak[k] *= surface === 'grass' ? GRASS_KEEP : KEEP
      if (surface !== 'ground' && surface !== 'grass') return null
      const print = { x, z, yaw, side: k ? 1 : -1, born: time, dose, strength, seed: (prints.length * 7.31 + time * 3.7) % 1 }
      prints.push(print)
      if (prints.length > MAX_PRINTS) prints.shift()
      return print
    },
    clear() { prints.length = 0; soak[0] = soak[1] = 0 }
  }
}

// Sole layout in the foot's frame (metres from the ankle): x toward the
// little toe, y toward the toes. It follows the pads of walk.js's bare foot.
export const SOLE = { back: -.065, front: .145, side: .052 }
const NX = 4, NY = 8, PER = NX * NY

// World position of a point of foot k's sole, as walk.js places the foot:
// forward is (−sin yaw, −cos yaw), the body's right is (cos yaw, −sin yaw).
export function solePoint(print, lateral, forward, out = new T.Vector2()) {
  const c = Math.cos(print.yaw), s = Math.sin(print.yaw), right = lateral * print.side
  return out.set(print.x + c * right - s * forward, print.z - s * right - c * forward)
}

const vertex = /*glsl*/`
  attribute vec2 foot;
  attribute vec4 life, road, soil;
  varying vec2 vFoot;
  varying vec4 vLife, vRoad, vSoil;
  varying vec3 vWorld, vNormal;
  void main(){
    vFoot=foot; vLife=life; vRoad=road; vSoil=soil; vNormal=normal;
    vec4 world=modelMatrix*vec4(position,1.);
    vWorld=world.xyz;
    gl_Position=projectionMatrix*viewMatrix*world;
  }
`
const fragment = /*glsl*/`
  uniform float now, dose;
  uniform sampler2D grain;
  uniform highp sampler2DShadow sunDepth;
  uniform mat4 sunProjection;
  uniform float shadowOn;
  uniform vec4 daySky;
  ${farShadowDeclGLSL}
  ${farShadowGLSL}
  varying vec2 vFoot;
  varying vec4 vLife, vRoad, vSoil;
  varying vec3 vWorld, vNormal;
  float ellipse(vec2 p,vec2 c,vec2 r){ return (length((p-c)/r)-1.)*min(r.x,r.y); }
  float smin(float a,float b,float k){ float h=clamp(.5+.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }
  // Signed distance to the part of a child's sole that meets the ground:
  // heel, the outer edge of the arch, the ball and five toes.
  float sole(vec2 p){
    float d=smin(ellipse(p,vec2(.002,-.02),vec2(.028,.036)),ellipse(p,vec2(.014,.034),vec2(.019,.05)),.012);
    d=smin(d,ellipse(p,vec2(-.003,.081),vec2(.04,.027)),.012);
    for(int i=0;i<5;i++){
      float f=float(i), r=.011-f*.0012;
      d=min(d,ellipse(p,vec2(-.029+f*.016,.127-f*f*.00145),vec2(r*1.05,r*1.3)));
    }
    return d;
  }
  float sunSeen(vec3 p,vec3 n){
    float s=1.;
    vec3 q=(sunProjection*vec4(p+n*.03,1.)).xyz;
    if(shadowOn>.5&&q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.&&q.z>0.&&q.z<1.){
      vec2 px=.7/vec2(textureSize(sunDepth,0));
      q.z-=.00006;
      s=.25*(texture(sunDepth,q+vec3(px,0.))+texture(sunDepth,q-vec3(px,0.))+
        texture(sunDepth,q+vec3(px.x,-px.y,0.))+texture(sunDepth,q-vec3(px.x,-px.y,0.)));
    }
    return s*farShadow(p,n);
  }
  void main(){
    vec2 p=vWorld.xz;
    // The ground's own surface classes, as terrain.js computes them, so a
    // print never lies on grass, paddy water or ground that is already wet.
    vec4 micro=texture(grain,p*.0751), medium=texture(grain,p*.0156), macro=texture(grain,p*.00187);
    float broken=(micro.x-.5)*.176+(medium.y-.5)*.205+(macro.z-.5)*.19;
    float soaked=clamp(vSoil.g+broken*.72,0.,1.);
    float grass=smoothstep(-.27,.12,vRoad.x+broken*1.8)*(1.-vRoad.w);
    float median=smoothstep(.32,.593,vRoad.z+broken*.71)*(1.-vRoad.y);
    float patches=smoothstep(.26,.84,medium.w*.61+macro.g*.555);
    grass=max(grass,median*(.23+.67*patches)*(1.-soaked));
    grass*=1.-vSoil.b;
    grass=mix(grass,.24*medium.w,vRoad.w);
    float rocks=smoothstep(.043,.98,vSoil.r+broken);
    // terrain.js paints the paving and the gravel over the grass.
    float asphalt=vRoad.y*(1.-smoothstep(-.17,.015,vRoad.x+broken*.34));
    float bare=(1.-smoothstep(.18,.5,grass*(1.-asphalt)*(1.-rocks)))*(1.-vSoil.b);
    // Water held in the print: most in the heel and ball, least at the
    // edges and toes, with a little grain from the soil. A sole with less
    // water left (life.z) wets only where it presses hardest.
    float edge=(texture(grain,p*1.9).r-.5)*.006+(texture(grain,p*7.3).g-.5)*.004;
    float held=smoothstep(-.002,.011,-(sole(vFoot)+edge));
    float from=.55*(1.-vLife.z);
    held*=smoothstep(from,from+.2,held);
    float age=now-vLife.x, sunned=(dose-vLife.y)*sunSeen(vWorld,vNormal);
    float water=held-age*${SHADE_RATE.toFixed(6)}-sunned*${SUN_RATE.toFixed(6)};
    float wet=smoothstep(0.,.12,water)*bare;
    if(wet<.003) discard;
    // Darken as terrain.js darkens damp ground (gravel a little less).
    float k=1.-.57*rocks;
    float before=mix(1.,.36,soaked*k), after=mix(1.,.36,max(soaked,wet*(.92+.08*vLife.w))*k);
    float a=clamp(1.-after/before,0.,1.);
    // A fresh film of water picks up a faint sheen of the sky.
    vec3 v=normalize(cameraPosition-vWorld);
    float fresnel=.02+.98*pow(1.-max(dot(normalize(vNormal),v),0.),5.);
    vec3 sheen=daySky.rgb*vec3(.3,.37,.48)*fresnel*smoothstep(.25,.6,water)*bare*(1.-.5*rocks);
    gl_FragColor=vec4(sheen,a);
  }
`

// ctx: the scene context (main.js). Returns per-step hooks for walk.js.
export function wetSteps(ctx) {
  const trail = createTrail()
  let mesh = null, material = null, sample = null, compiled = false, dirty = false
  const scratch = { y: 0, normal: new T.Vector3(), road: [0, 0, 0, 0], soil: [0, 0, 0, 0] }
  const corner = new T.Vector2()

  function terrain() {
    if (sample) return sample
    const tile = ctx.scene.getObjectByName('畦と轍')
    if (tile) sample = terrainSampler(tile.geometry)
    return sample
  }

  function build() {
    const n = MAX_PRINTS * PER
    const g = new T.BufferGeometry()
    const attr = (size) => new T.BufferAttribute(new Float32Array(n * size), size).setUsage(T.DynamicDrawUsage)
    g.setAttribute('position', attr(3)); g.setAttribute('normal', attr(3)); g.setAttribute('foot', attr(2))
    g.setAttribute('life', attr(4)); g.setAttribute('road', attr(4)); g.setAttribute('soil', attr(4))
    const index = []
    for (let m = 0; m < MAX_PRINTS; m++) for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const a = m * PER + i + j * NX
      index.push(a, a + NX, a + 1, a + 1, a + NX, a + NX + 1)
    }
    g.setIndex(index)
    const shadow = ctx.sunShadow
    material = new T.ShaderMaterial({
      name: '濡れた足跡', vertexShader: vertex, fragmentShader: fragment,
      uniforms: {
        now: { value: 0 }, dose: { value: 0 }, grain: { value: ctx.noiseTexture },
        sunDepth: { value: null }, sunProjection: { value: shadow ? shadow.matrix : new T.Matrix4() }, shadowOn: { value: 0 },
        daySky: dayUniforms.daySky, ...farShadowUniforms
      },
      // The left foot's grid is mirrored, which turns its triangles over.
      side: T.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, fog: false,
      // Premultiplied: rgb is the sheen added, alpha how much darker the ground gets.
      blending: T.CustomBlending, blendEquation: T.AddEquation,
      blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
    })
    mesh = new T.Mesh(g, material)
    mesh.name = '濡れた足跡'
    mesh.layers.set(DETAIL)
    mesh.castShadow = mesh.receiveShadow = false
    mesh.visible = false
    mesh.onBeforeRender = () => {
      const map = ctx.sunShadow?.map?.depthTexture
      material.uniforms.sunDepth.value = map ?? null
      material.uniforms.shadowOn.value = map ? 1 : 0
    }
    ctx.scene.add(mesh)
  }

  // Compile once the feet first get wet, before the first print needs it.
  // Programs depend on the target, and the eye draws into a linear HDR one.
  function prepare() {
    if (compiled || !ctx.renderer?.compileAsync) return
    compiled = true
    build()
    const { renderer, camera, scene } = ctx
    const target = new T.WebGLRenderTarget(1, 1, { type: ctx.hdrType })
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    const ready = renderer.compileAsync(mesh, camera, scene)
    renderer.setRenderTarget(previous)
    Promise.resolve(ready).finally(() => target.dispose())
  }

  // What a footfall lands on (see trail.land): prints only on the terrain,
  // out of the stream and puddles, off the bridge deck and off stone tops.
  // A puddle's water reaches as far as walk.js rings it; its muddy rim is
  // wet ground that neither takes a print nor dries the sole.
  function surface(print, field) {
    if (!terrain() || overBridge(print.x, print.z)) return 'deck'
    if (paddyDepth(print.x, print.z) > .003) return 'puddle'
    const puddle = Math.min(...puddles.map(p => puddleDistance(print.x, print.z, p)))
    if (puddle < PUDDLE) return 'puddle'
    if (puddle < 1.5) return 'soaked'
    let grass = 0, soaked = 0
    for (const [lat, fwd] of [[0, -.02], [0, .08], [-.02, .125], [.03, .11]]) {
      solePoint(print, lat, fwd, corner)
      const s = sample(corner.x, corner.y, scratch)
      if (!s) return 'off'
      if (waterLine(corner.y) - s.y > -.008) return 'soaked'
      if (field?.inside(corner.x, corner.y) && field.floor(corner.x, corner.y) > s.y + .02) return 'stone'
      // terrain.js's classes without the texture noise.
      const [road, , , yard] = s.road, [bed, wet] = s.soil
      const asphalt = s.road[1] * smooth(.015, -.17, road), rocks = smooth(.043, .98, bed)
      grass += smooth(-.27, .12, road) * (1 - yard) * (1 - asphalt) * (1 - rocks) / 4
      soaked += wet / 4
    }
    return soaked > .55 ? 'soaked' : grass > .5 ? 'grass' : 'ground'
  }

  function write() {
    const g = mesh.geometry, a = g.attributes
    const live = trail.prints
    for (let m = 0; m < MAX_PRINTS; m++) {
      const print = live[m]
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
        const v = m * PER + i + j * NX
        if (!print) {
          // Unused slots collapse onto the newest print: no area, tight bounds.
          const last = live[live.length - 1]
          a.position.setXYZ(v, last.x, a.position.getY(live.length * PER - 1), last.z)
          a.life.setXYZ(v, 0, 0, 0)
          continue
        }
        const lat = (i / (NX - 1) * 2 - 1) * SOLE.side, fwd = SOLE.back + j / (NY - 1) * (SOLE.front - SOLE.back)
        solePoint(print, lat, fwd, corner)
        const s = sample(corner.x, corner.y, scratch) ?? { y: 0, normal: new T.Vector3(0, 1, 0), road: [9, 0, 0, 0], soil: [0, 0, 0, 0] }
        // A few millimetres up: the grid is finer than the terrain's, so its
        // facets can cross a terrain edge; the polygon offset does the rest.
        a.position.setXYZ(v, corner.x, s.y + .003, corner.y)
        a.normal.setXYZ(v, s.normal.x, s.normal.y, s.normal.z)
        a.foot.setXY(v, lat, fwd)
        a.life.setXYZW(v, print.born, print.dose, print.strength, print.seed)
        a.road.setXYZW(v, ...s.road)
        a.soil.setXYZW(v, ...s.soil)
      }
    }
    for (const name of ['position', 'normal', 'foot', 'life', 'road', 'soil']) a[name].needsUpdate = true
    g.computeBoundingSphere()
  }

  const api = {
    trail,
    // Every walk step. legs: wader.legs; landed: index of the foot that just
    // came down, or -1; yaw: the body's heading; field: the stream field.
    step(dt, legs, landed, yaw, field) {
      const sun = (ctx.sunlight?.value ?? 1) * clamp(.2126 * day.sunColor.r + .7152 * day.sunColor.g + .0722 * day.sunColor.b) *
        clamp(sunDirection.y * 1.6)
      const count = trail.prints.length
      trail.tick(dt, sun, legs)
      if (trail.soak[0] + trail.soak[1] > 0 && !compiled) prepare()
      if (landed >= 0) {
        const leg = legs[landed]
        const probe = { x: leg.x, z: leg.z, yaw, side: landed ? 1 : -1 }
        if (trail.land(landed, leg.x, leg.z, yaw, surface(probe, field))) dirty = true
      }
      if (trail.prints.length !== count) dirty = true
      if (!mesh) return
      if (dirty && trail.prints.length) write()
      dirty = false
      mesh.visible = trail.prints.length > 0
      material.uniforms.now.value = trail.time
      material.uniforms.dose.value = trail.dose
    },
    get mesh() { return mesh }
  }
  return api
}
