import * as T from 'three'
import { DETAIL } from './layers.js'
import { weatherUniforms } from './weather.js'
import { dayUniforms } from './time-of-day.js'

// Rain (REF_INFO3 天気・雨) as streaks fixed in the world, not on the lens:
// each drop has a home in a box of air around the eye and falls through world
// space; the box wraps in world coordinates, so walking or turning moves the eye
// through the rain instead of dragging the rain along. Streak length is the
// distance a drop falls in a short exposure, slanted by the wind; a drop
// narrower than a pixel keeps its pixel width and gives up opacity instead, so
// the far rain thins into a veil rather than shimmering.
// Splashes: short rings on the ground close by, re-seeded on the CPU from
// ctx.ground (never on water, which has its own rain response elsewhere).
// Eye-only (DETAIL layer): reflections, probes and shadows never see it.

export const BOX = [24, 14, 24]
// Ground wind follows the cloud drift (field/glsl.js WIND, normalised).
const WIND_DIR = new T.Vector2(2.3, 8.4).normalize()

export function rainCounts({ low, mobile } = {}) {
  return mobile ? { drops: 2600, splashes: 70 } : low ? { drops: 4200, splashes: 110 } : { drops: 9000, splashes: 220 }
}

// World position of drop `seed` (0..1 per axis) at time t around eye, as the
// vertex shader computes it (kept for tests).
export function dropAt(seed, fall, wind, t, eye, box = BOX) {
  const out = []
  for (let k = 0; k < 3; k++) {
    const v = k === 1 ? -fall : wind[k === 0 ? 0 : 1]
    const p = seed[k] * box[k] + v * t
    const e = eye[k]
    out.push(e + (((p - e + box[k] / 2) % box[k]) + box[k]) % box[k] - box[k] / 2)
  }
  return out
}

const dropVertex = /*glsl*/`
  attribute vec2 corner;
  attribute vec4 seed;
  uniform float rainTime, rainAmount, rainWind, rainPixel;
  uniform vec3 rainEye, rainBox;
  uniform vec2 rainWindDir;
  varying vec3 vDrop;
  void main(){
    float fall=mix(6.8,9.4,seed.w);
    // Strong wind: a steep slant and a slow sideways sway per drop.
    float drift=1.1+7.5*rainWind;
    vec2 sway=vec2(-rainWindDir.y,rainWindDir.x)*sin(rainTime*1.7+seed.w*40.)*.9*rainWind;
    vec3 vel=vec3(rainWindDir.x*drift+sway.x,-fall,rainWindDir.y*drift+sway.y);
    vec3 p=seed.xyz*rainBox+vel*rainTime;
    p=rainEye+mod(p-rainEye+rainBox*.5,rainBox)-rainBox*.5;
    vec3 toEye=rainEye-p;
    float dist=length(toEye);
    vec3 axis=normalize(vel);
    // About 1/30 s of fall.
    float len=length(vel)*.034;
    vec3 side=normalize(cross(axis,toEye/max(dist,1e-3)));
    float thin=.0016, width=max(thin,dist*rainPixel*.75);
    vec3 w=p+axis*(corner.y-.5)*len+side*corner.x*width;
    // Drops appear and go with the rain; none right at the eye, and they thin
    // out before the box edge so the wrap is never seen.
    float on=step(fract(seed.w*91.7+seed.x*13.1),rainAmount);
    float fade=smoothstep(.3,1.1,dist)*(1.-smoothstep(rainBox.x*.3,rainBox.x*.48,dist));
    // Within a few metres a drop is far out of focus and smeared over the
    // exposure: a faint ghost, not the long hard white line it would draw
    // across the frame (REF_INFO4 target: thin, quiet streaks).
    fade*=mix(.3,1.,smoothstep(1.2,3.2,dist));
    vDrop=vec3(corner,on*fade*min(1.,thin/width*1.6));
    gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
  }
`
const dropFragment = /*glsl*/`
  uniform vec4 daySky;
  uniform float rainOpacity;
  varying vec3 vDrop;
  void main(){
    float a=vDrop.z*(1.-vDrop.x*vDrop.x)*sin(3.14159*clamp(vDrop.y,0.,1.));
    if(a<.002) discard;
    // A drop refracts the whole grey sky into itself: a cool pale streak.
    vec3 c=vec3(.8,.83,.88)*daySky.rgb*1.15;
    gl_FragColor=vec4(c,a*rainOpacity);
  }
`

const splashVertex = /*glsl*/`
  attribute vec2 corner;
  attribute vec4 splash;
  uniform float rainTime, rainAmount;
  varying vec3 vSplash;
  void main(){
    // splash: x, y, z of the spot, w = start time; .28 s per ring.
    float age=(rainTime-splash.w)/.28;
    float r=mix(.012,.075,sqrt(clamp(age,0.,1.)));
    vec3 w=splash.xyz+vec3(corner.x*r,.006,corner.y*r);
    vSplash=vec3(corner,clamp(age,0.,1.)+step(1.,age)*2.+step(age,0.)*2.);
    gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
  }
`
const splashFragment = /*glsl*/`
  uniform vec4 daySky;
  uniform float rainOpacity;
  varying vec3 vSplash;
  void main(){
    float age=vSplash.z;
    if(age>1.) discard;
    float d=length(vSplash.xy);
    float ring=smoothstep(.62,.86,d)*(1.-smoothstep(.86,1.,d));
    float a=ring*(1.-age)*(1.-age)*.55;
    if(a<.003) discard;
    gl_FragColor=vec4(vec3(.82,.85,.9)*daySky.rgb*1.1,a*rainOpacity);
  }
`

// Rain curtains (雨のカーテン): open cylinders around the eye, nearer ones
// fainter. Depth-tested and drawn after the opaque scene, so everything beyond a
// curtain is veiled by it and everything nearer is not: the valley greys out in
// steps with distance, as in heavy rain, and the streak texture (falling, slanted
// by the wind) keeps the far rain moving. Toward the top they fade into the deck.
// [radius m, opacity]: beyond all five ~55% veiled, so the ridges stay as
// silhouettes (distant scenery must stay visible).
export const CURTAINS = [[14, .045], [32, .08], [70, .12], [160, .17], [420, .24]]
const curtainVertex = /*glsl*/`
  uniform vec3 rainEye;
  uniform float curtainRadius;
  varying vec3 vWorld;
  void main(){
    vec3 w=vec3(rainEye.x,0.,rainEye.z)+position*vec3(curtainRadius,1.,curtainRadius);
    vWorld=w;
    gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
  }
`
const curtainFragment = /*glsl*/`
  uniform sampler2D rainNoise;
  uniform vec4 daySky;
  uniform vec3 rainEye;
  uniform vec2 rainWindDir;
  uniform float rainTime, rainAmount, rainWind, curtainRadius, curtainAlpha;
  varying vec3 vWorld;
  void main(){
    vec3 d=vWorld-rainEye;
    // Streaks at a fixed angular spacing (2048 around, ~3 px), each ~20 times
    // longer than wide, falling ~8 m/s and slanted by the wind across the view.
    float h=d.y/curtainRadius;
    float slant=dot(normalize(vec2(-d.z,d.x)),rainWindDir)*(.12+.8*rainWind);
    float ang=atan(d.z,d.x)*(8./6.28318);
    vec2 uv=vec2(ang+h*slant*(8./6.28318),h*.064+rainTime*(8.*.064)/curtainRadius);
    // Analytic derivatives: no mip seam where atan wraps.
    vec2 dxz=dFdx(d.xz), dyz=dFdy(d.xz);
    float r2=dot(d.xz,d.xz)*(6.28318/8.);
    vec2 gx=vec2((d.x*dxz.y-d.z*dxz.x)/r2,dFdx(h)*.064), gy=vec2((d.x*dyz.y-d.z*dyz.x)/r2,dFdy(h)*.064);
    float n=textureGrad(rainNoise,uv,gx,gy).r*.6+textureGrad(rainNoise,uv*vec2(.5,.7)+.37,gx*vec2(.5,.7),gy*vec2(.5,.7)).g*.4;
    float a=curtainAlpha*rainAmount*mix(.7,1.3,n)*(1.-smoothstep(.04,.55,h));
    vec3 c=vec3(.7,.74,.79)*daySky.rgb*mix(.92,1.06,smoothstep(-.1,.3,h));
    gl_FragColor=vec4(c,a);
  }
`

function quads(count, cornerData, instanceName, itemSize, data) {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('corner', new T.Float32BufferAttribute(cornerData, 2))
  g.setIndex([0, 1, 2, 2, 1, 3])
  g.setAttribute(instanceName, new T.InstancedBufferAttribute(data, itemSize))
  g.instanceCount = count
  return g
}

export function addRain(ctx) {
  const { drops, splashes } = rainCounts(ctx)
  const { rain, wind } = weatherUniforms
  const rng = mulberry(41)
  const seeds = new Float32Array(drops * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = rng()
  const box = new T.Vector3(...BOX)
  const uniforms = {
    rainTime: ctx.time, rainAmount: rain, rainWind: wind, rainPixel: { value: .002 },
    rainEye: { value: new T.Vector3() }, rainBox: { value: box }, rainWindDir: { value: WIND_DIR },
    rainOpacity: { value: ctx.low ? .5 : .42 }, daySky: dayUniforms.daySky
  }
  const material = props => new T.ShaderMaterial({
    ...props, uniforms, transparent: true, depthWrite: false, fog: false
  })
  const streaks = new T.Mesh(quads(drops, [-1, 0, 1, 0, -1, 1, 1, 1], 'seed', 4, seeds),
    material({ vertexShader: dropVertex, fragmentShader: dropFragment }))
  // Splash spots: x, y, z, start time; re-seeded when a ring ends.
  const spots = new Float32Array(splashes * 4)
  const splashGeometry = quads(splashes, [-1, -1, 1, -1, -1, 1, 1, 1], 'splash', 4, spots)
  const spotAttr = splashGeometry.getAttribute('splash')
  spotAttr.setUsage(T.DynamicDrawUsage)
  const rings = new T.Mesh(splashGeometry, material({ vertexShader: splashVertex, fragmentShader: splashFragment }))
  for (const m of [streaks, rings]) {
    m.frustumCulled = false
    m.layers.set(DETAIL)
    m.renderOrder = 5
    m.visible = false
    m.name = m === streaks ? '雨' : '雨の跳ね'
    ctx.scene.add(m)
  }
  // Curtains: a unit cylinder from below the valley floor to high above.
  const cylinder = new T.CylinderGeometry(1, 1, 1, 48, 1, true)
  cylinder.translate(0, .5, 0)
  cylinder.scale(1, 260, 1)
  cylinder.translate(0, -20, 0)
  const curtains = CURTAINS.slice(ctx.mobile ? 2 : ctx.low ? 1 : 0).map(([radius, alpha], i) => {
    const m = new T.Mesh(cylinder, new T.ShaderMaterial({
      vertexShader: curtainVertex, fragmentShader: curtainFragment, transparent: true, depthWrite: false, fog: false,
      side: T.BackSide,
      uniforms: { ...uniforms, rainNoise: { value: ctx.noiseTexture }, curtainRadius: { value: radius }, curtainAlpha: { value: alpha } }
    }))
    m.frustumCulled = false
    m.layers.set(DETAIL)
    // Far first, so nearer curtains lay over them.
    m.renderOrder = 1 + (CURTAINS.length - i) * .1
    m.visible = false
    m.name = '雨のカーテン'
    ctx.scene.add(m)
    return m
  })
  const SPLASH_RADIUS = 5.5, RING = .28
  // Water (river, paddies, puddles) answers the rain itself (src/water/).
  const wet = (x, z, y) => (ctx.waterLine && y < ctx.waterLine(z) - .01) ||
    (ctx.paddyDepth && ctx.paddyDepth(x, z) > .004) ||
    (ctx.puddles && ctx.puddleDistance && ctx.puddles.some(p => ctx.puddleDistance(x, z, p) < 1.1))
  function reseed(i, t) {
    const a = rng() * Math.PI * 2, d = SPLASH_RADIUS * Math.sqrt(rng())
    const cam = ctx.camera.position
    const x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d
    const y = ctx.ground ? ctx.ground(x, z) : 0
    spots[i * 4] = x; spots[i * 4 + 1] = wet(x, z, y) ? -1e4 : y; spots[i * 4 + 2] = z
    spots[i * 4 + 3] = t + rng() * RING * (1 / Math.max(.05, rain.value) - 1)
  }
  let started = false
  ctx.onUpdate((t, dt, camera) => {
    const on = rain.value > .003
    streaks.visible = rings.visible = on
    for (const c of curtains) c.visible = on
    if (!on) { started = false; return }
    uniforms.rainEye.value.copy(camera.position)
    const h = ctx.renderer.getDrawingBufferSize(size).y || 540
    uniforms.rainPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / h
    let dirty = false
    for (let i = 0; i < splashes; i++) {
      const ended = t - spots[i * 4 + 3] > RING
      if (!started || ended || t < spots[i * 4 + 3] - 2) { reseed(i, started ? t : t - rng() * RING); dirty = true }
    }
    started = true
    if (dirty) spotAttr.needsUpdate = true
  })
  const size = new T.Vector2()
  return { streaks, rings, curtains, uniforms }
}

function mulberry(seed) {
  let a = seed >>> 0
  return () => {
    a = a + 0x6D2B79F5 >>> 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
