import { adaptiveResolution, qualitySettings, renderSize, resolutionController } from './render/resolution.js'
import { makeWater } from './water/index.js'
import { DETAIL } from './render/layers.js'
import { growFields } from './meadow.js'
import { addBridge } from './bridge.js'
import * as T from 'three'
import { addRidges } from './ridges.js'
import { addDaidarabotchi } from './daidara.js'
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
import { initWeather } from './render/weather.js'
import { mountWatch } from './ui/watch.js'
import { addLamps } from './render/lamps.js'
import { buildFireflies } from './fauna/fireflies.js'
import { START_HOURS } from './render/time-of-day.js'
import * as boot from './ui/boot.js'
import { mountPerf } from './ui/perf.js'
import { mountViewTools, readView } from './ui/quality.js'

const query = new URLSearchParams(location.search)
const capture = query.has('capture')

async function enter() {
  boot.begin()
  const canvas = document.querySelector('canvas')
  boot.watchCanvas(canvas)
  let renderer
  try {
    renderer = new T.WebGLRenderer({canvas, antialias:false, powerPreference:'high-performance', preserveDrawingBuffer:capture})
  } catch (error) {
    error.webgl = true
    throw error
  }
  const gl=renderer.getContext()
  const driver=gl.getExtension('WEBGL_debug_renderer_info')
  const software=driver && /swiftshader|llvmpipe|software/i.test(gl.getParameter(driver.UNMASKED_RENDERER_WEBGL))
  const quality = query.get('quality')
  const { low, mobile, adaptive, budget } = qualitySettings(quality, software, innerWidth, capture)
  renderer.info.autoReset=false
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(61, innerWidth/innerHeight, .035, 1850)
  camera.layers.enable(DETAIL)
  const updates=[], colliders=[]
  const ctx={
    ...land, camera, canvas, scene, renderer, colliders, low, mobile, capture,
    time:{value:0}, sunlight:{value:1}, ready:boot.trackReady([]), trunks:[], footprints:[], noiseTexture:grainMap(511),
    hdrType: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
    block:(...rect)=>colliders.push(obstacle(...rect)),
    onUpdate:fn=>updates.push(fn),
    mirror:mesh=>{ ctx.reflector=mesh }
  }
  const walk=walker(ctx)
  initWeather(ctx,query,capture,walk.clearKeys)
  const film=createFilm(ctx)
  // Automatic quality adapts as before; an explicit high/low stays fixed;
  // mobile uses its own controller (render/resolution.js).
  const mobileAdapt=mobile && adaptive ? adaptiveResolution() : null
  const adapt=mobileAdapt?.update ?? resolutionController()
  let resolution=mobileAdapt?.scale ?? 1
  const size={w:0,h:0,scale:resolution}
  function resize() {
    if (!innerWidth || !innerHeight) return
    camera.aspect=innerWidth/innerHeight
    camera.updateProjectionMatrix()
    const { w,h }=renderSize(innerWidth,innerHeight,devicePixelRatio,budget,resolution,capture)
    size.scale=resolution
    // Same size: keep the render targets (no reallocation).
    if(w===size.w && h===size.h)return
    size.w=w; size.h=h
    renderer.setSize(w,h,false)
    film.resize(w,h)
  }
  // Phones fire resize while the address bar slides; reallocate once it settles.
  let resizeTimer=0
  window.addEventListener('resize',mobileAdapt ? ()=>{
    clearTimeout(resizeTimer)
    resizeTimer=setTimeout(()=>{ resizeTimer=0; resize(); mobileAdapt.reset() },250)
  } : resize)
  resize()
  boot.describe(renderer,{low,software})

  // Stage names show where a start stalls (index.html status line).
  boot.stage('空と光の準備')
  const readyDaylight=boot.track('空と光',daylight(ctx))
  boot.stage('地形の準備')
  const readyGround=boot.track('地形',addGround(ctx))
  addRidges(ctx)
  ctx.daidara=addDaidarabotchi(ctx)
  boot.stage('川の準備')
  ctx.water=await makeWater(ctx)
  addBridge(ctx)
  boot.stage('小物の準備')
  await buildProps(ctx)
  boot.stage('家と畑の準備')
  await buildFarm(ctx)
  boot.stage('森の準備')
  await buildGrove(ctx)
  boot.stage('田と生き物の準備')
  growFields(ctx)
  buildInsects(ctx)
  buildStreamLife(ctx)
  addLamps(ctx)
  buildFireflies(ctx)
  if(!capture){ boot.stage('音の準備'); ctx.audio=createAudio(ctx) }
  boot.stage('空と光の仕上げ')
  const light=await readyDaylight
  boot.stage('地形の仕上げ')
  await readyGround
  boot.stage('残りの準備（テクスチャ・計算）')
  await Promise.all(ctx.ready)
  installSunMask(scene)
  boot.stage('時計の準備')
  // Captures keep the clock still unless a shot sets it (deterministic).
  ctx.frozenClock = capture
  const hour=parseFloat(query.get('hour'))
  ctx.setHours(Number.isFinite(hour) ? hour : START_HOURS)
  if(!capture) {
    const view=readView()
    if(view){
      walk.setFree(view.free)
      walk.place(view.x,view.z,view.yaw,view.pitch,view.y)
    }
    mountViewTools(ctx,walk,quality || 'auto')
  }
  const watch = mountWatch({
    getHours: () => ctx.day.hours,
    setHours: h => ctx.setHours(h),
    onOpen: () => walk.clearKeys()
  })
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
      sunlight:ctx.sunlight.value, hours:ctx.day.hours,draws:renderer.info.render.calls,triangles:renderer.info.render.triangles,
      memory:renderer.info.memory, colliders:colliders.length, software,low}
  }
  if(capture){
    window.minase={
      view(x,z,yaw,pitch,seconds=0,height){walk.place(x,z,yaw,pitch,height);t=seconds;draw(0,true);return stats()},
      advance(dt){step(dt);draw(dt);return stats()},
      step(dt){step(dt);return stats()},
      draw(){draw(0,true);return stats()},
      snapshot(){return canvas.toDataURL('image/png')},
      stats, ctx, light, walk, film, sunUniforms, watch,
      // A draw at an earlier t makes the time-gated caches (water reflections)
      // redraw on the next view at the same spot.
      setHours(h){ctx.setHours(h);const keep=t;t=-1;draw(0,true);t=keep;return stats()}
    }
    boot.done()
    return
  }
  const perf = query.get('perf')==='1' ? mountPerf(mobile ? 'mobile' : low ? 'low' : 'high') : null
  let started=false, resumed=false
  if(mobileAdapt || perf) document.addEventListener('visibilitychange',()=>{
    mobileAdapt?.reset()
    perf?.reset()
    resumed=true
  })
  function frame(now){
    const elapsed=resumed ? 0 : (now-last)/1000
    resumed=false
    const dt=Math.max(.001,Math.min(.1,elapsed))
    // Elapsed wall time belongs to the previous draw, before a potential resize.
    if(started && !document.hidden && elapsed>0) perf?.frame(elapsed, renderer.info.render, size)
    if(!document.hidden && adaptive && !resizeTimer && elapsed>0){
      const next=adapt(elapsed)
      if(next!==resolution){
        resolution=next
        resize()
        perf?.event(`解像度 ${size.w}×${size.h}`)
      }
    }
    last=now
    if(!document.hidden){
      try {
        step(dt)
        draw(dt)
      } catch (error) {
        boot.fail(error,'描画中')
        throw error
      }
      // The first frame the page shows: the start is over.
      if(!started){
        started=true
        boot.report(renderer)
        boot.done()
        perf?.started((performance.now()-(window.__boot.loadStart||0))/1000,window.__boot)
      }
    }
    requestAnimationFrame(frame)
  }
  boot.stage('初回描画')
  draw(0,true)
  if(renderer.getContext().isContextLost())throw new Error('GPU の描画が失われました')
  boot.report(renderer)
  boot.stage('最初のフレーム待ち')
  last=performance.now()
  requestAnimationFrame(frame)
}
enter().catch(error=>{
  console.error(error)
  boot.fail(error,error?.webgl?'WebGL の準備':undefined)
  document.querySelector('#error').textContent=error?.webgl ?
    '風景を読み込めませんでした。WebGL 2 が使えるブラウザで、もう一度お試しください。' :
    '風景を読み込めませんでした。ページを再読み込みしてください。'
})
