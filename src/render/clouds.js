import * as T from 'three'
import { registerSunMask } from './sunmask.js'
import { CELL, NOISE, SHAPES, SEED } from './cloud-shapes.js'
import { makeField, cloudsAt, pack, sunVisibility, inSkyView, castsOnMap, MAX_CLOUDS, WIND } from './cloud-field.js'
import { cloudGLSL, skyGLSL } from './cloud-glsl.js'
import { initialState } from '../initial-state.js'
import { restoreVolumes, volumeBytes } from './cloud-volumes.js'
import { weatherUniforms } from './weather.js'

// Cloud layer: precomputed shapes (workers in dev), a half resolution pass for the
// eye, inline marching for reflections (see sky.js), and a sun-projected shadow
// map that drifts with the wind between refreshes.
const SPAN = 4096, MAP = 512
const plane = new T.BufferGeometry()
plane.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3))
const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const vertexShader = 'varying vec2 uvScreen; void main(){ uvScreen=position.xy*.5+.5; gl_Position=vec4(position,1.); }'

function bake(message) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./cloud-worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => { worker.terminate(); resolve(data) }
    worker.onerror = e => { worker.terminate(); reject(e) }
    worker.postMessage(message)
  })
}

async function volumes() {
  const data = await initialState('clouds', volumeBytes)
  if (data) return restoreVolumes(data)

  const parts = await Promise.all([...Array.from({ length: SHAPES }, (_, shape) => bake({ shape, seed: SEED })), bake({ noise: true })])
  const noise = parts.pop(), atlas = new Uint8Array(CELL ** 3 * SHAPES)
  parts.forEach((p, i) => atlas.set(p, i * p.length))
  return [atlas, noise]
}

import { sunDirection, dayUniforms } from './time-of-day.js'
export { sunDirection }

// Shadow map: sunlight transmittance for rays from the ground plane, in a
// frame that moves with the wind, so it can be refreshed only now and then.
// Custom shaders paste cloudMaskGLSL and spread cloudMaskUniforms; built-in
// materials get it through sunmask.js.
const shadow = new T.WebGLRenderTarget(MAP, MAP, { depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter })
const frame = { value: new T.Vector4(0, 0, 1 / SPAN, 0) }
// Ground offset per metre of height along the sun (x/y, z/y); follows the clock.
const slant = { value: new T.Vector2() }
export const cloudMaskUniforms = { cloudShadow: { value: shadow.texture }, cloudShadowFrame: frame, cloudSunSlant: slant }
const cloudMaskChunk = /*glsl*/`
  float cloudMask(vec3 p){
    vec2 uv=(p.xz-p.y*cloudSunSlant-cloudShadowFrame.xy)*cloudShadowFrame.z+.5;
    vec2 e=abs(uv-.5);
    return mix(texture2D(cloudShadow,uv).r,1.,smoothstep(.45,.5,max(e.x,e.y)));
  }`
export const cloudMaskGLSL = 'uniform sampler2D cloudShadow;\nuniform vec4 cloudShadowFrame;\nuniform vec2 cloudSunSlant;\n' + cloudMaskChunk

export function makeClouds(ctx, sun = sunDirection) {
  const { renderer, camera, low } = ctx
  const vec = () => Array.from({ length: MAX_CLOUDS }, () => new T.Vector4())
  const boxes = () => ({
    cloudA: { value: vec() }, cloudB: { value: vec() }, cloudC: { value: vec() }, cloudCount: { value: 0 }
  })
  function upload(set, list) {
    set.cloudCount.value = pack(list, camera.position, set.cloudA.value, set.cloudB.value, set.cloudC.value)
  }
  const forEye = boxes(), forMap = boxes()
  const uniforms = {
    ...boxes(), cloudShape: { value: null }, cloudNoise: { value: null },
    cloudClock: ctx.time, cloudSun: { value: sun }, ...dayUniforms,
    cloudWind: { value: new T.Vector3(WIND[0], 0, WIND[1]).normalize() },
    weatherOvercast: weatherUniforms.overcast, weatherRain: weatherUniforms.rain, weatherWind: weatherUniforms.wind
  }
  registerSunMask('cloud', cloudMaskChunk, cloudMaskUniforms)

  const pass = (fragmentShader, extra, defines) => {
    const quad = new T.Mesh(plane, new T.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: { ...uniforms, ...extra }, defines, depthTest: false, depthWrite: false
    }))
    quad.frustumCulled = false
    return target => { renderer.setRenderTarget(target); renderer.render(quad, screen) }
  }
  const mapOrigin = { value: new T.Vector3() }
  const shadowPass = pass(/*glsl*/`
    ${skyGLSL}
    ${cloudGLSL}
    uniform vec3 mapOrigin;
    varying vec2 uvScreen;
    void main(){
      vec2 q=mapOrigin.xy+(uvScreen-.5)*${SPAN}.;
      gl_FragColor=vec4(vec3(exp(-cloudShadowDepth(vec3(q.x,0.,q.y)))),1.);
    }`, { mapOrigin, ...forMap }, { LIGHT_STEPS: 1, SHADOW_STEPS: 40 })

  const eye = new T.WebGLRenderTarget(1, 1, { type: ctx.hdrType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter })
  const view = { clipToEye: { value: camera.projectionMatrixInverse }, eyeToWorld: { value: camera.matrixWorld }, pixel: { value: .002 } }
  const eyePass = pass(/*glsl*/`
    ${skyGLSL}
    ${cloudGLSL}
    uniform mat4 clipToEye, eyeToWorld;
    uniform float pixel;
    varying vec2 uvScreen;
    void main(){
      vec4 e=clipToEye*vec4(uvScreen*2.-1.,1.,1.);
      vec3 rd=normalize(mat3(eyeToWorld)*(e.xyz/e.w));
      // This pass uses a screen quad. cameraPosition would be the quad
      // camera's origin, so use the actual eye for parallax and sun cover.
      gl_FragColor=clouds(eyeToWorld[3].xyz,rd,pixel,STEPS);
    }`, { ...view, ...forEye }, { LIGHT_STEPS: low ? 4 : 5, STEPS: low ? 56 : 80 })

  // Captures keep the authored sky (or ?cloudsession=N to check one visit's
  // later clouds); a visit rolls its own later clouds.
  const asked = typeof location !== 'undefined' ? parseInt(new URLSearchParams(location.search).get('cloudsession'), 10) : NaN
  const field = makeField(5, ctx.capture ? (asked > 0 ? asked : 0) : 1 + Math.floor(Math.random() * 0x7ffffffe))
  let atlas = null, list = [], lastMap = -Infinity
  const centre = new T.Vector2()
  const ready = volumes().then(([shapesData, noise]) => {
    atlas = shapesData
    const shapes = new T.Data3DTexture(atlas, CELL, CELL, CELL * SHAPES)
    shapes.format = T.RedFormat
    const tiles = new T.Data3DTexture(noise, NOISE, NOISE, NOISE)
    tiles.wrapS = tiles.wrapT = tiles.wrapR = T.RepeatWrapping
    for (const tex of [shapes, tiles]) {
      tex.minFilter = tex.magFilter = T.LinearFilter
      tex.unpackAlignment = 1
      tex.needsUpdate = true
    }
    uniforms.cloudShape.value = shapes
    uniforms.cloudNoise.value = tiles
  })

  const size = new T.Vector2()
  const frustum = new T.Frustum(), projection = new T.Matrix4()
  // Returns the sun's visibility at the eye (0..1).
  let lastSun = new T.Vector3()
  // Cloud time: a strong wind (render/weather.js) drives the layer across the
  // sky faster. Captures keep it a pure function of t.
  let cloudTime = 0, lastT = null
  function windClock(t) {
    const rate = 1 + 2.5 * weatherUniforms.wind.value
    if (ctx.frozenClock || lastT === null || t < lastT || t - lastT > 1) cloudTime = t * rate
    else cloudTime += (t - lastT) * rate
    lastT = t
    return cloudTime
  }
  function update(time, reset) {
    const t = windClock(time)
    const y = Math.max(sun.y, .03)
    slant.value.set(sun.x / y, sun.z / y)
    // The sun moved (clock): the projected shadow map is stale.
    if (lastSun.distanceToSquared(sun) > 1e-8) { reset = true; lastSun.copy(sun) }
    list = cloudsAt(field, t)
    camera.updateMatrixWorld()
    // Reflections and probes retain all clouds, including those behind us.
    upload(uniforms, list)
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    upload(forEye, list.filter(c => inSkyView(c, frustum.planes)))
    const far = Math.abs(camera.position.x - centre.x - WIND[0] * t) > 500 || Math.abs(camera.position.z - centre.y - WIND[1] * t) > 500
    if (reset || far || time < lastMap || time - lastMap > .5) {
      // Snap the centre to texels in the drifting frame so refreshes don't shimmer.
      const texel = SPAN / MAP
      centre.set(Math.round((camera.position.x - WIND[0] * t) / texel) * texel, Math.round((camera.position.z - WIND[1] * t) / texel) * texel)
      mapOrigin.value.set(centre.x + WIND[0] * t, centre.y + WIND[1] * t, 0)
      upload(forMap, list.filter(c => castsOnMap(c, mapOrigin.value, SPAN, sun)))
      shadowPass(shadow)
      lastMap = time
    }
    frame.value.set(centre.x + WIND[0] * t, centre.y + WIND[1] * t, 1 / SPAN, 0)
    renderer.getDrawingBufferSize(size)
    const w = Math.ceil(size.x / 2), h = Math.ceil(size.y / 2)
    if (eye.width !== w || eye.height !== h) eye.setSize(w, h)
    view.pixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / h
    eyePass(eye)
    renderer.setRenderTarget(null)
    return sunVisibility(list, atlas, camera.position, sun)
  }
  return { ready, update, uniforms, eye, shadow }
}
