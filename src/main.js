import { resolutionController } from './render/resolution.js'
import { makeWater } from './water/index.js'
import { DETAIL } from './render/layers.js'
import { growFields } from './meadow.js'
import { addBridge } from './bridge.js'
import * as T from 'three'
import { addRidges } from './ridges.js'
import { buildGrove } from './grove/index.js'
import { buildFarm } from './farm/index.js'
import * as land from './land.js'
import { addGround, grainMap } from './terrain.js'
import { daylight } from './render/daylight.js'
import { createFilm } from './render/film.js'
import { walker, obstacle } from './walk.js'
import { buildProps } from './props/index.js'
import { buildInsects } from './fauna/air.js'
import { buildStreamLife } from './fauna/stream.js'
import { createAudio } from './audio/index.js'
import { installSunMask, sunUniforms } from './render/sunmask.js'

const query = new URLSearchParams(location.search)
const capture = query.has('capture')

async function enter() {
  const canvas = document.querySelector('canvas')
  const renderer = new T.WebGLRenderer({canvas, antialias:false, powerPreference:'high-performance', preserveDrawingBuffer:capture})
  const gl=renderer.getContext()
  const driver=gl.getExtension('WEBGL_debug_renderer_info')
  const software=driver && /swiftshader|llvmpipe|software/i.test(gl.getParameter(driver.UNMASKED_RENDERER_WEBGL))
  const low = query.get('quality')==='low' || (query.get('quality')!=='high' && (software || innerWidth<760))
  renderer.info.autoReset=false
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(61, innerWidth/innerHeight, .035, 1850)
  camera.layers.enable(DETAIL)
  const updates=[], colliders=[]
  const ctx={
    ...land, camera, canvas, scene, renderer, colliders, low,
    time:{value:0}, sunlight:{value:1}, ready:[], trunks:[], footprints:[], noiseTexture:grainMap(511),
    hdrType: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
    block:(...rect)=>colliders.push(obstacle(...rect)),
    onUpdate:fn=>updates.push(fn),
    mirror:mesh=>{ ctx.reflector=mesh }
  }
  const walk=walker(ctx)
  const film=createFilm(ctx)
  const adapt=resolutionController()
  let resolution=1
  function resize() {
    camera.aspect=innerWidth/innerHeight
    camera.updateProjectionMatrix()
    const budget=low?920*548:1920*1200
    const scale=capture?1:Math.min(1.65,devicePixelRatio,Math.sqrt(budget/(innerWidth*innerHeight)))*resolution
    const w=Math.round(innerWidth*scale), h=Math.round(innerHeight*scale)
    renderer.setSize(w,h,false)
    film.resize(w,h)
  }
  window.addEventListener('resize',resize)
  resize()

  const readyDaylight=daylight(ctx)
  const readyGround=addGround(ctx)
  addRidges(ctx)
  ctx.water=makeWater(ctx)
  addBridge(ctx)
  await buildProps(ctx)
  await buildFarm(ctx)
  await buildGrove(ctx)
  growFields(ctx)
  buildInsects(ctx)
  buildStreamLife(ctx)
  if(!capture)ctx.audio=createAudio(ctx)
  const light=await readyDaylight
  await readyGround
  await Promise.all(ctx.ready)
  installSunMask(scene)
  let t=0, last=performance.now()
  let lastCount=0
  const passes={}
  ctx.markPass=name=>{
    if(!capture)return
    const n=renderer.info.render.triangles
    passes[name]=n-lastCount
    lastCount=n
  }
  function draw(dt, resetExposure=false) {
    lastCount=0
    ctx.time.value=t
    for(const fn of updates)fn(t,dt,camera)
    renderer.info.reset()
    light.update(t,dt)
    ctx.markPass("lighting")
    film.draw(dt,resetExposure)
  }
  function step(dt){
    for (let remaining=dt;remaining>1e-6;remaining-=1/60) walk.step(Math.min(remaining,1/60))
    t+=dt
  }
  function stats(){
    return {passes,time:t,position:camera.position.toArray(),yaw:walk.yaw,pitch:walk.pitch,
      sunlight:ctx.sunlight.value,draws:renderer.info.render.calls,triangles:renderer.info.render.triangles,
      memory:renderer.info.memory, colliders:colliders.length, software,low}
  }
  if(capture){
    window.minase={
      view(x,z,yaw,pitch,seconds=0){walk.place(x,z,yaw,pitch);t=seconds;draw(0,true);return stats()},
      advance(dt){step(dt);draw(dt);return stats()},
      step(dt){step(dt);return stats()},
      draw(){draw(0,true);return stats()},
      snapshot(){return canvas.toDataURL('image/png')},
      stats, ctx, light, walk, film, sunUniforms
    }
    return
  }
  function frame(now){
    const elapsed=(now-last)/1000
    const dt=Math.max(.001,Math.min(.1,elapsed))
    if(!document.hidden && !query.has('quality')){
      const next=adapt(elapsed)
      if(next!==resolution){resolution=next;resize()}
    }
    last=now
    if(!document.hidden){
      step(dt)
      draw(dt)
    }
    requestAnimationFrame(frame)
  }
  draw(0,true)
  last=performance.now()
  requestAnimationFrame(frame)
}
enter().catch(error=>{
  console.error(error)
  document.querySelector('#error').textContent='風景を読み込めませんでした。WebGL 2 が使えるブラウザで、もう一度お試しください。'
})
