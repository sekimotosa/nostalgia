import * as T from 'three'
import { onSun, wrapHours } from '../render/time-of-day.js'

// Genji fireflies over the stream after sunset: slow drifting lights that
// swell and fade every couple of seconds, loosely in step with their
// neighbours. Positions and blinking run in the vertex shader; the CPU only
// sets the clock. Hidden by day. They render into the HDR frame (so the bloom
// and the water reflections pick them up) with additive blending.
const COUNT = 110

const vertexShader = /* glsl */`
  attribute vec4 seed;
  uniform float clock, glow, flying, pixelScale;
  varying float vLight;
  void main(){
    float t=clock*(.6+.25*seed.w);
    // Lazy loops a metre or two across, bobbing up and down.
    vec3 p=position+vec3(sin(t*.53+seed.x*6.3)*.9+sin(t*1.31+seed.y*4.)*.25,
      sin(t*.71+seed.z*6.3)*.35+sin(t*1.9+seed.x*3.)*.08,
      cos(t*.47+seed.y*6.3)*.9+cos(t*1.17+seed.z*5.)*.25);
    // A pulse every ~2 s, neighbours nearly in phase (they answer each other).
    float phase=clock*.48+position.z*.012+seed.x*.35;
    float pulse=pow(max(0.,sin(phase*6.2832)),3.)*smoothstep(.15,.5,fract(phase*.13+seed.y));
    // Late at night fewer of them fly (each has its own bedtime).
    vLight=glow*(.08+pulse)*smoothstep(seed.w-.08,seed.w,flying);
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(pixelScale*.06/max(.2,-mv.z),1.5,24.);
  }`
const fragmentShader = /* glsl */`
  varying float vLight;
  void main(){
    vec2 q=gl_PointCoord*2.-1.;
    float r=dot(q,q);
    if(r>1.)discard;
    float core=exp(-r*9.), halo=exp(-r*2.6)*.25;
    gl_FragColor=vec4(vec3(.62,1.,.22)*vLight*(core*28.+halo*6.),1.);
  }`

// Share of them in the air: Genji fireflies fly most from dusk to about
// 21:30, thin out toward midnight and a few blink on until the small hours.
export function fliers(hours) {
  const e = wrapHours(hours - 12), s = T.MathUtils.smoothstep
  return e < 12 ? 1 - .75 * s(e, 9.5, 12) : .25 * (1 - s(e, 12, 15))
}

const rainNow = ctx => Math.min(1, Math.max(0, ctx.weather?.rain?.value || 0))

export function buildFireflies(ctx) {
  const rng = ctx.random(5521)
  const position = new Float32Array(COUNT * 3), seed = new Float32Array(COUNT * 4)
  for (let i = 0; i < COUNT; i++) {
    // Mostly over the stream and its grassy banks, a few out over the paddies.
    const z = -34 + rng() * 76
    const reach = ctx.riverRadius(z) + (rng() < .8 ? 1.4 : 7)
    const x = ctx.riverX(z) + (rng() * 2 - 1) * reach
    const floor = Math.max(ctx.ground(x, z), ctx.waterLine(z))
    position.set([x, floor + .35 + rng() * 1.3, z], i * 3)
    seed.set([rng(), rng(), rng(), rng()], i * 4)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(position, 3))
  geometry.setAttribute('seed', new T.BufferAttribute(seed, 4))
  geometry.boundingSphere = new T.Sphere(new T.Vector3(ctx.riverX(4), 0, 4), 60)
  const uniforms = { clock: ctx.time, glow: { value: 0 }, flying: { value: 1 }, pixelScale: { value: 540 } }
  const material = new T.ShaderMaterial({
    vertexShader, fragmentShader, uniforms,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false
  })
  const points = new T.Points(geometry, material)
  points.name = '源氏蛍'
  points.visible = false
  points.renderOrder = 5
  ctx.scene.add(points)
  const size = new T.Vector2()
  points.onBeforeRender = renderer => {
    // Pixel size from the target height and the vertical field of view.
    const target = renderer.getRenderTarget()
    const h = target ? target.height : renderer.getDrawingBufferSize(size).y
    uniforms.pixelScale.value = h / (2 * Math.tan(ctx.camera.fov * Math.PI / 360))
  }
  // They come out a while after the lamps. Rain keeps most of them in the
  // grass (render/weather.js eases rain, so they thin out and return with it);
  // with no rain the share is the clock's alone.
  let clockShare = 1
  const apply = () => {
    uniforms.flying.value = clockShare * (1 - .9 * rainNow(ctx))
    points.visible = uniforms.glow.value > 0 && uniforms.flying.value > 0
  }
  onSun(d => {
    uniforms.glow.value = T.MathUtils.smoothstep(d.dusk, .55, .95)
    clockShare = fliers(d.hours)
    apply()
  })
  ctx.onUpdate?.(() => { if (uniforms.glow.value > 0) apply() })
  return points
}
