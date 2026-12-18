import * as T from 'three'
import { sunDirection, dayUniforms } from './time-of-day.js'
import { cloudMaskGLSL, cloudMaskUniforms } from './clouds.js'
import { WIND } from '../field/glsl.js'
import { DETAIL } from './layers.js'

// 夏の表現 (REF_INFO3): the air of a remembered summer, only where the day
// earns it. Three parts, none of them an extra full-screen pass:
//
//  1. A selective print grade inside film.js's finish pass: the open sky a
//     deeper, cleaner blue, sunlit leaves yellow-green and alive, the shade
//     under them cool, highlights warm and blooming, and towards sunset warm
//     light against blue-violet shade. Nothing is simply saturated.
//  2. Heat shimmer (陽炎) inside the same pass: only distant ground and
//     things standing on it near the horizon, offset in world-anchored
//     directions and depth-gated at both ends of the offset, so a near
//     object never smears into the far shimmer (the soft-particle depth test
//     of GPU Gems 3 ch. 23, turned around).
//  3. Dust motes (光に浮かぶ塵): a few hundred world-space points around the
//     eye, lit only by direct sun (the eye's shadow map and the cloud
//     shadow), strongest against the light, faded near the lens and at the
//     edge of their box, drifting with the wind; seen upwards against the
//     open midday sky they fade (no white stars). Hard depth test only: a
//     mote is a pixel or two, too small for a visible intersection.
//
// Everything scales with summerFactors(): clear sky (ctx.weather.overcast,
// read every frame so the weather may arrive later), sun height and sunlight.
// ?summer=0 (or film.summer.enabled = false) turns all three off.

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const unit = x => { const n = Number(x); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0 }

export function summerEnabled(search = globalThis.location?.search ?? '') {
  const v = new URLSearchParams(search).get('summer')
  return !(v === '0' || v === 'false' || v === 'off')
}

// sunY: sun elevation (sine). overcast, rain, wind, soak: ctx.weather values
// or undefined. Returns 0..1 weights for each part of the effect.
export function summerFactors({ enabled = true, sunY = 1, sunlight = 1, overcast, rain, wind, soak } = {}) {
  if (!enabled) return { clear: 0, day: 0, heat: 0, golden: 0, dust: 0, breeze: 0 }
  const grey = Math.max(unit(overcast?.value ?? overcast), .9 * unit(rain?.value ?? rain))
  const clear = 1 - smooth(.08, .8, grey)
  const up = smooth(-.02, .12, sunY) * unit(sunlight)
  const day = clear * up
  // Heat haze needs a high sun on dry ground for a while: midday only. After
  // a shower the soaked ground (weather.js soak) is cooled by evaporation and
  // the shimmer comes back only as it dries, not the moment the rain stops.
  const heat = day * smooth(.42, .78, sunY) * (1 - unit(rain?.value ?? rain)) * smooth(.6, .08, unit(soak?.value ?? soak))
  // Golden hour: the sun low but still up, the light warm and long.
  const golden = clear * smooth(.38, .1, sunY) * smooth(-.06, .03, sunY)
  // Motes catch direct sun only; strong wind clears them away somewhat.
  const breeze = unit(wind?.value ?? wind)
  const dust = day * (1 - .5 * breeze)
  return { clear, day, heat, golden, dust, breeze }
}

export function makeSummerUniforms() {
  return {
    summerDay: { value: 0 }, summerHeat: { value: 0 }, summerGolden: { value: 0 },
    viewToWorld: { value: new T.Matrix3() }
  }
}

// Needs from film.js's finish pass: linearDepth, luma, lattice(), clock, focal.
export const summerGLSL = /*glsl*/`
  uniform float summerDay;
  uniform float summerHeat;
  uniform float summerGolden;
  uniform mat3 viewToWorld;

  // Rising heat over sunlit ground: returns the displaced uv. dir is the
  // view ray in world space. Noise is anchored to the horizontal direction
  // of the ray (not the screen), streaked sideways and scrolled upwards.
  vec2 heatShimmer(vec2 uv, float depth, vec3 dir){
    if(summerHeat<=0.) return uv;
    float el=dir.y;
    float band=smoothstep(-.11,-.025,el)*(1.-smoothstep(.006,.04,el));
    float far=smoothstep(30.,110.,depth);
    float w=summerHeat*band*far;
    if(w<=0.) return uv;
    // Cells in angle, not pixels: ~25 per radian across and ~130 up (about
    // 20 x 4 px at 540 lines), the same at every resolution. Two octaves
    // rise at different speeds, so the bands waver rather than slide.
    // The two octaves read the two horizontal components of the direction,
    // so neither stalls where the other is stationary (no atan seam).
    vec2 q=normalize(dir.xz+vec2(1e-5))*26.;
    float e=el*130.;
    vec2 a=vec2(q.x,e-clock*5.);
    vec2 b=vec2(q.y*1.9+11.,e*1.7-clock*11.);
    float ny=lattice(a,1.7)+.6*lattice(b,8.9);
    float nx=lattice(a*vec2(.6,1.)+5.1,3.1)+.6*lattice(b+19.7,5.3);
    // Mostly vertical: rising air bends rays up and down (uv, frame heights).
    vec2 off=vec2(nx*.4*focal.y/focal.x,ny)*.0042*w;
    // Depth fade at the far end of the offset too: no near pixel is pulled in.
    float d2=linearDepth(uv+off);
    return uv+off*smoothstep(30.,110.,min(depth,d2));
  }

  // Linear radiance, after the air: the summer sky.
  vec3 summerSky(vec3 c, float sky, vec3 dir){
    if(summerDay<=0.) return c;
    float blue=clamp((c.b-c.r)/max(c.b,1e-4)*1.9-.3,0.,1.)*sky*summerDay;
    float up=smoothstep(.02,.7,dir.y);
    // Deeper (darker, not brighter) and cleaner towards the zenith. A plain
    // saturation boost drove red to nothing and blue into the shoulder: an
    // electric cyan that clipped. Keep a floor of red (the sky's own white
    // light) and never raise blue above what it measured.
    // REF_INFO3 asks for the vivid, almost unreal blue of an anime summer:
    // the morning build (1.38+.2·up, no floor) read best, the 1.16 one was
    // flat. Keep most of that strength with a softer red floor and a blue
    // allowed only a little above what it measured.
    vec3 g=vec3(luma(c));
    vec3 rich=mix(g,c,1.32+.18*up);
    rich=max(rich,c*vec3(.5,.74,0.));
    rich.b=min(rich.b,c.b*1.05);
    rich*=mix(vec3(.97,1.02,1.02),vec3(.87,.92,.99),up);
    return mix(c,rich,blue);
  }

  // Printed colour (0..1, before grain): light, shade and leaves.
  vec3 summerPrint(vec3 y, float leafy){
    float d=summerDay, g=summerGolden;
    if(d+g<=0.) return y;
    float l=luma(y);
    float lit=smoothstep(.34,.8,l);
    float shade=1.-smoothstep(.06,.34,l);
    float mids=smoothstep(.04,.2,l)*(1.-smoothstep(.62,.95,l));
    // Vibrance: the muted middle colours come up, the strong ones stay.
    vec3 hi=max(y,max(y.yzx,y.zxy)), lo=min(y,min(y.yzx,y.zxy));
    float sat=(hi.x-lo.x)/max(hi.x,1e-4);
    y=max(mix(vec3(l),y,1.+(.3*d+.2*g)*mids*(1.-.7*sat)),0.);
    // Leaves in the sun: yellow-green and alive; in the shade: cool and deep.
    y+=leafy*d*smoothstep(.2,.6,l)*vec3(.045,.035,-.03);
    y*=mix(vec3(1.),vec3(.86,.98,1.1),leafy*d*shade);
    // Clear-day shade under a blue sky; warm, slightly bleached highlights.
    y*=mix(vec3(1.),vec3(.93,.98,1.08),d*shade*.8);
    // Warm the light, but leave the top of the print alone (no lift into
    // white: the curve's shoulder already carries the glare).
    // A small lift of the sunlit middle tones gives the glare of a hot day.
    float top=1.-smoothstep(.8,.97,l);
    y=mix(y,y*vec3(1.035,1.01,.955)+.012*lit,d*lit*top);
    // Golden hour: warm in the light, blue-violet in the shade. The sky bake
    // (time-of-day.js) is already amber and rose at this hour; between the
    // first and the second build.
    float warm=smoothstep(.12,.6,l);
    y*=mix(vec3(1.),vec3(1.08,.99,.86),g*warm);
    y*=mix(vec3(1.),vec3(.93,.93,1.09),g*(1.-warm)*.65);
    return y;
  }
`

// ---- Dust motes ----------------------------------------------------------

// Sky fade of the motes (see dustVertex): sun height and ray elevation
// (sines) where it ramps in, and how much of the glint it takes at most.
export const DUST_SKY = { sunLo: '.18', sunHi: '.45', elLo: '.04', elHi: '.32', depth: '.9' }

// The same fade in JS (tests). open: 1 if nothing stands behind the mote.
export function dustSkyFade({ sunY, rayY, open = 1 }) {
  const k = smooth(+DUST_SKY.sunLo, +DUST_SKY.sunHi, sunY) * smooth(+DUST_SKY.elLo, +DUST_SKY.elHi, rayY)
  return 1 - +DUST_SKY.depth * k * unit(open)
}

const dustVertex = /*glsl*/`
  attribute vec4 seed;
  uniform vec3 eye;
  uniform vec3 box;
  uniform float dustTime;
  uniform vec3 drift;
  uniform float dustOn;
  uniform float pixelScale;
  uniform vec3 sunDir;
  uniform highp sampler2DShadow dustShadow;
  uniform mat4 dustShadowMatrix;
  uniform float dustBias;
  uniform vec3 daySun;
  varying vec3 vColor;
  varying float vSoft;
  ${cloudMaskGLSL}
  float dustLit(vec3 w){
    vec4 sc=dustShadowMatrix*vec4(w,1.);
    vec3 s=sc.xyz/sc.w;
    return (any(lessThan(s,vec3(0.)))||any(greaterThan(s,vec3(1.))))?1.:texture(dustShadow,vec3(s.xy,s.z+dustBias));
  }
  void main(){
    vec3 p=seed.xyz*box+drift*dustTime;
    // Slow eddies: each mote wanders on its own small loop.
    float t=dustTime*(.25+.2*seed.w);
    p+=vec3(sin(t+seed.w*31.),.6*sin(t*1.3+seed.x*17.),cos(t*.8+seed.z*23.))*.18;
    vec3 rel=mod(p-eye+.5*box,box)-.5*box;
    rel.y+=.7;
    vec3 world=eye+rel;
    float dist=length(rel);
    float fade=smoothstep(.55,1.7,dist)*(1.-smoothstep(.3*box.x,.48*box.x,length(rel.xz)))
      *(1.-smoothstep(.3*box.y,.5*box.y,abs(rel.y-.7)));
    float lit=dustLit(world)*cloudMask(world);
    // Forward-peaked scattering: Henyey-Greenstein (g=.55) relative to its
    // peak, plus a little side light. Against the light the motes shine.
    vec3 ray=rel/max(dist,1e-3);
    float mu=dot(ray,sunDir);
    float phase=.05+.95*pow(.2025/(1.3025-1.1*mu),1.5);
    float energy=fade*lit*dustOn*phase;
    // A glint shows only against something darker than itself. Seen upwards
    // against the open midday sky a mote has nothing behind it and the eye
    // loses it; drawn additively it became a white star. Fade motes above
    // the eye when the sun is high and nothing (canopy, eaves) stands behind
    // them along the ray: three probes of the same shadow map. Under trees
    // and eaves the probes are shaded and the motes stay; with a low sun
    // (golden hour, backlit) the fade is off.
    float skyward=smoothstep(${DUST_SKY.sunLo},${DUST_SKY.sunHi},sunDir.y)*smoothstep(${DUST_SKY.elLo},${DUST_SKY.elHi},ray.y);
    if(skyward>0.&&energy>0.){
      float open=min(dustLit(world+ray*1.5),min(dustLit(world+ray*4.),dustLit(world+ray*9.)));
      energy*=1.-${DUST_SKY.depth}*skyward*open;
    }
    vec4 view=viewMatrix*vec4(world,1.);
    gl_Position=projectionMatrix*view;
    // Real motes are far below a pixel; what the eye sees is their glint.
    // Draw a soft dot of about two pixels (a little larger very near) whose
    // brightness falls off gently with distance.
    float size=(.001+.0015*seed.w)*pixelScale/max(-view.z,.05);
    float px=clamp(1.5+size,1.5,3.5);
    gl_PointSize=energy>0.?px+1.:0.;
    vColor=daySun*energy*mix(.6,1.3,fract(seed.w*7.))/(1.+.12*dist);
    vSoft=px/(px+1.);
  }
`
const dustFragment = /*glsl*/`
  varying vec3 vColor;
  varying float vSoft;
  uniform float dustGain;
  void main(){
    vec2 d=(gl_PointCoord-.5)*2./vSoft;
    float a=exp(-dot(d,d)*2.2);
    gl_FragColor=vec4(vColor*a*dustGain,1.);
  }
`

export function makeDust(ctx) {
  const count = ctx.low ? 480 : 1100
  const seeds = new Float32Array(count * 4)
  let s = 0x2f6e2b1
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < seeds.length; i++) seeds[i] = rnd()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('seed', new T.BufferAttribute(seeds, 4))
  // three needs a position attribute to count vertices.
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3), 3))
  const uniforms = {
    eye: { value: new T.Vector3() }, box: { value: new T.Vector3(18, 4.2, 18) },
    dustTime: { value: 0 }, drift: { value: new T.Vector3() }, dustOn: { value: 0 },
    pixelScale: { value: 1 }, sunDir: { value: sunDirection },
    dustShadow: { value: null }, dustShadowMatrix: { value: new T.Matrix4() }, dustBias: { value: 0 },
    daySun: dayUniforms.daySun, dustGain: { value: 14 },
    ...cloudMaskUniforms
  }
  const material = new T.ShaderMaterial({
    uniforms, vertexShader: dustVertex, fragmentShader: dustFragment,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false
  })
  const points = new T.Points(geometry, material)
  points.name = '光に浮かぶ塵'
  points.frustumCulled = false
  points.layers.set(DETAIL)
  points.visible = false
  points.renderOrder = 10
  ctx.scene.add(points)
  const wind = new T.Vector3(WIND.x, 0, WIND.y)

  // weight: summerFactors().dust; breeze 0..1 (strong wind).
  function update({ camera, time, weight, breeze, height }) {
    const shadow = ctx.sunShadow
    const map = shadow?.map?.depthTexture
    points.visible = weight > .002 && !!map
    if (!points.visible) return
    uniforms.dustShadow.value = map
    uniforms.dustShadowMatrix.value.copy(shadow.matrix)
    uniforms.dustBias.value = shadow.bias - .0004
    uniforms.dustOn.value = weight
    uniforms.eye.value.copy(camera.position)
    uniforms.dustTime.value = time
    // A breath of air: 0.12 m/s with a slow rise, more with the wind.
    uniforms.drift.value.copy(wind).multiplyScalar(.12 + .9 * breeze).setY(.03)
    uniforms.pixelScale.value = .5 * height * camera.projectionMatrix.elements[5]
  }
  return { points, update, count }
}
