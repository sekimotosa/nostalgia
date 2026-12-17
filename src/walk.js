import { walkerShadow } from './render/walker-shadow.js'
import * as T from 'three'
import { clamp, smooth, noise, ground, riverX, waterLine, overBridge, pathX, pathRadius, puddles, puddleDistance } from './land.js'
import { boulders } from './water/channel.js'
import { eyeOnly } from './render/layers.js'
import { wetSteps as createWetSteps } from './wet-steps.js'
import { mountMovePad } from './ui/move-pad.js'

export const eyeLevel = 1.245
export function obstacle(x,z,width,depth,rotation=0) {
  return {x,z,w:width/2,h:depth/2,c:Math.cos(rotation),s:Math.sin(rotation),r:Math.hypot(width,depth)/2+.25}
}

// Boulders in the stream stand too tall to wade over.
const rocks=boulders.map(([across,z,r])=>[riverX(z)+across,z,r*.92+.15])

// What a bare foot stands on: the deck, the river bed or bank, or a stone top
// (stream-field.js rasterises the stones actually placed in the scene).
export function footing(x,z,field) {
  if(overBridge(x,z)) return .055
  const g=ground(x,z)
  return field?.inside(x,z)?Math.max(g,field.floor(x,z)):g
}

export function clearPoint(x,z,objects) {
  const radius = .17
  if(Math.abs(x)>55 || Math.abs(z)>65) return false
  for(const [sx,sz,r] of rocks)if(Math.abs(sz-z)<r && (x-sx)**2+(z-sz)**2<r*r)return false
  for(const b of objects) {
    const dx=x-b.x,dz=z-b.z
    if(Math.abs(dx)>b.r || Math.abs(dz)>b.r)continue
    const u=Math.max(0, Math.abs(b.c*dx-b.s*dz)-b.w)
    const v=Math.max(0, Math.abs(b.s*dx+b.c*dz)-b.h)
    if(u*u+v*v<radius*radius)return false
  }
  return true
}

// A ten-year-old's bare legs, shorts and vest, seen only when looking down.
// Origin at the feet, +Z behind, legs swing about the hip.
function body(scene,grain) {
  const skin=new T.MeshStandardMaterial({name:'子供の脚',color:0x8a654f,roughness:.58})
  // Faded cotton twill: a fabric sheen and a fine weave so the shorts read
  // as cloth in the sun rather than a dark disc.
  const weave=grain?.clone()
  if(weave){weave.wrapS=weave.wrapT=T.RepeatWrapping;weave.repeat.set(9,5)}
  const cloth=new T.MeshPhysicalMaterial({name:'半ズボン',color:0x3b4a68,roughness:.93,sheen:1,sheenRoughness:.55,
    sheenColor:new T.Color(0x6f7c98),bumpMap:weave??null,bumpScale:.6,side:T.DoubleSide})
  const group=new T.Group()
  group.name='子供'
  const profile=[[0,0],[.026,.006],[.03,.05],[.036,.16],[.043,.25],[.035,.37],[.044,.45],[.052,.56],[0,.6]].map(([r,y])=>new T.Vector2(r,y-.6))
  const legShape=new T.LatheGeometry(profile,16)
  const oval=new T.SphereGeometry(1,16,10)
  function bareFoot(side){
    const foot=new T.Group()
    function pad(x,y,z,w,h,d){
      const m=new T.Mesh(oval,skin)
      m.position.set(x,y,z)
      m.scale.set(w,h,d)
      foot.add(m)
    }
    pad(0,.031,.018,.031,.032,.041)
    pad(0,.035,-.034,.032,.033,.074)
    pad(0,.025,-.081,.042,.025,.045)
    for(let i=0;i<5;i++){
      const radius=.011-i*.0012
      pad(side*(-.029+i*.016),.013,-.127+i*i*.00145,radius,radius,.022-i*.002)
    }
    return foot
  }
  const legs=[-1,1].map(side=>{
    const hip=new T.Group()
    hip.position.set(side*.066,.6,0)
    const leg=new T.Mesh(legShape,skin), foot=bareFoot(side)
    foot.position.y=-.6
    const cuff=new T.Mesh(new T.CylinderGeometry(.079,.085,.184,20),cloth)
    cuff.position.set(0,-.053,0)
    hip.add(leg,foot,cuff)
    group.add(hip)
    return hip
  })
  const shorts=new T.Mesh(new T.CylinderGeometry(.138,.152,.153,24).scale(1,1,.72),cloth)
  shorts.position.set(0,.655,.018)
  // The chest and belly in a ランニングシャツ, behind the eye as in life.
  const shirt=new T.MeshStandardMaterial({name:'ランニングシャツ',color:0xcfcabb,roughness:.95})
  const chest=[[0,.66],[.125,.67],[.135,.78],[.14,.88],[.125,.97],[.07,1.02],[0,1.03]].map(([r,y])=>new T.Vector2(r,y))
  const torso=new T.Mesh(new T.LatheGeometry(chest,16).scale(1,1,.68),shirt)
  torso.position.z=.041
  group.add(shorts,torso)
  scene.add(eyeOnly(group))
  group.traverse(m=>{if(m.isMesh){m.material.userData.walker=true;m.castShadow=false;m.receiveShadow=true}})
  return {group,legs}
}

// The stance foot moves back at walking speed. On the return swing the
// ankle lifts, then slows to meet the ground at the next footfall.
export function footPose(phase,index,reach){
  const u=(phase/Math.PI+index)%2
  if(u<=1)return {along:reach*(1-2*u),lift:0}
  const t=u-1
  return {along:reach*(-1+2*t-Math.sin(2*Math.PI*t)/Math.PI),
    lift:.24*reach*Math.sin(Math.PI*t)**2}
}

export function sideStep(phase,reach,strafe,k){
  const span=Math.min(.098,reach*.32)*Math.abs(strafe)
  const slide=reach>0?phase/reach*Math.sign(strafe)*span:0
  return slide+(k?1:-1)*Math.max(0,span-.018)
}

export function walker(ctx) {
  const { camera, canvas, colliders } = ctx
  const keys = new Set()
  const pos = new T.Vector3(), velocity = new T.Vector2()
  let yaw=0, pitch=0, roll=0, bob=0, swing=0, run=0, lookPointer=null, clock=0, stride=1, wet=0
  let pendingX=0,pendingY=0,advance=1,strafe=0,previousX=0,previousY=0
  const kid=body(ctx.scene,ctx.noiseTexture)
  const shadow=walkerShadow(kid.group.position)
  ctx.freeCamera = false
  // Shared with the water, the caustics and the fish: the legs as obstacles
  // in the current, and footfalls in water that should ring the surface.
  const wader={x:0,z:0,depth:0,wet:0,legs:[{x:0,z:0,u:0,v:0,r:.05,depth:0},{x:0,z:0,u:0,v:0,r:.05,depth:0}],rings:[]}
  ctx.wader=wader
  const field=()=>ctx.streamLife?.field
  // Wet bare footprints after wading or a puddle (wet-steps.js). Imported
  // statically so a capture never depends on when a chunk arrives;
  // ?wetsteps=0 leaves them out for comparison (nothing is built or run).
  const wetSteps=globalThis.location&&new URLSearchParams(location.search).get('wetsteps')==='0'?null:createWetSteps(ctx)
  ctx.wetSteps=wetSteps
  // The eye rides on the ground averaged under both feet, so the noise of a
  // stony bed or the lip of a bank doesn't jerk the view.
  function stance(x,z) {
    const f=field()
    let h=footing(x,z,f)*2
    for(let k=0;k<4;k++)h+=footing(x+.17*Math.cos(k*1.571+.785),z+.17*Math.sin(k*1.571+.785),f)
    return h/6
  }
  function place(x,z,heading=.06,tilt=.044,height) {
    yaw = heading
    pitch = tilt
    pos.set(x,ctx.freeCamera && Number.isFinite(height) ? height : stance(x,z)+eyeLevel,z)
    velocity.set(0,0)
    swing = bob = roll = pendingX = pendingY = run = strafe = 0
    advance=stride=1
    wader.rings.length=0
    if(ctx.freeCamera){
      camera.position.copy(pos)
      camera.rotation.set(pitch,yaw,0,'YXZ')
      camera.updateMatrixWorld()
      return
    }
    const nod=Math.max(0,-pitch), lean=.17*Math.sin(nod)
    camera.position.set(pos.x-Math.sin(yaw)*lean,pos.y-.1*(1-Math.cos(nod)),pos.z-Math.cos(yaw)*lean)
    camera.rotation.set(pitch,yaw,0,'YXZ')
    camera.updateMatrixWorld()
    wet=smooth(.03,.3,waterLine(z)-footing(x,z,field()))
    pose(0,true)
  }
  const codes = ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','ShiftLeft','ShiftRight','KeyQ','KeyE']
  const held=(a,b)=>Number(keys.has(a)||keys.has(b))
  const pad=!ctx.capture && globalThis.navigator?.maxTouchPoints>0
    ? mountMovePad(document,()=>ctx.audio?.start()) : null
  window.addEventListener('keydown',e=>{
    if(document.querySelector('#watch.open,#weather-panel.open,dialog[open]'))return
    if(!ctx.freeCamera && (e.code==='KeyQ'||e.code==='KeyE'))return
    if(e.altKey||e.ctrlKey||e.metaKey||!codes.includes(e.code))return
    e.preventDefault()
    keys.add(e.code)
    if(!e.repeat)ctx.audio?.start()
  })
  window.addEventListener('keyup',e=>keys.delete(e.code))
  function clearKeys(){
    keys.clear()
    velocity.set(0,0)
    pad?.reset()
    lookPointer=null
    pendingX=pendingY=0
  }
  function setFree(enabled){
    if(ctx.freeCamera===enabled)return
    clearKeys()
    ctx.freeCamera=enabled
    pad?.setFree(enabled)
    kid.group.visible=!enabled
    ctx.wader=enabled ? null : wader
    if(enabled){
      // The analytic shadow follows the body's origin even when hidden.
      kid.group.position.y=-100000
      pos.copy(camera.position)
      wader.rings.length=0
      for(const leg of wader.legs)leg.depth=0
    } else {
      // Respawn dry at the start even if the camera was over the river.
      wetSteps?.trail.soak.fill(0)
      place(0,22)
    }
  }
  window.addEventListener('blur',clearKeys)
  document.addEventListener('visibilitychange',clearKeys)
  document.addEventListener('pointerlockchange',()=>{
    if(!document.pointerLockElement)clearKeys()
  })
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0 || lookPointer!==null)return
    ctx.audio?.start()
    lookPointer=e.pointerId
    previousX=e.clientX
    previousY=e.clientY
    if(e.pointerType==='mouse' && document.pointerLockElement!==canvas) {
      try{ canvas.requestPointerLock?.()?.catch(()=>{}) }catch{ /* drag is also available */ }
    }
  })
  function endLook(e) {
    if(e.pointerId===lookPointer)lookPointer=null
  }
  window.addEventListener('pointerup',endLook)
  window.addEventListener('pointercancel',endLook)
  canvas.addEventListener('lostpointercapture',endLook)
  window.addEventListener('pointermove',e=>{
    const locked=document.pointerLockElement===canvas
    if(locked ? e.pointerType!=='mouse' : e.pointerId!==lookPointer)return
    pendingX+=locked?e.movementX:e.clientX-previousX
    pendingY+=locked?e.movementY:e.clientY-previousY
    previousX=e.clientX
    previousY=e.clientY
  })
  // Some platforms only generate mousemove while the pointer is locked.
  window.addEventListener('mousemove',e=>{
    if(document.pointerLockElement!==canvas)return
    if(window.PointerEvent && !document.hidden && lastPointerMove===e.timeStamp)return
    pendingX+=e.movementX
    pendingY+=e.movementY
  })
  let lastPointerMove=-1
  window.addEventListener('pointermove',e=>{lastPointerMove=e.timeStamp})
  // Feet swing about the hips with the stride; the leading foot lands at each
  // half cycle of `bob`.
  const down=new T.Vector3(0,-1,0), target=new T.Vector3()
  function pose(dt,reset=false) {
    const f=field(), c=Math.cos(yaw), s=Math.sin(yaw)
    const reach=.349*swing*(1+.42*run*(1-.5*wet))*(1-.22*wet)
    shadow.right.set(c,0,-s)
    kid.group.position.set(pos.x,pos.y-eyeLevel,pos.z)
    kid.group.rotation.y=yaw
    wader.x=pos.x; wader.z=pos.z
    wader.depth=waterLine(pos.z)-footing(pos.x,pos.z,f)
    wader.wet=wet
    kid.legs.forEach((hip,k)=>{
      const {along:phase,lift}=footPose(bob,k,reach)
      const along=phase*advance
      // A side step opens the stance before drawing the trailing foot in.
      const lateral=sideStep(phase,reach,strafe,k)
      const side=(k?.066:-.066)+lateral
      const leg=wader.legs[k]
      // Forward is −Z in the body frame: (−sin yaw, −cos yaw).
      const x=pos.x+c*side-s*along, z=pos.z-s*side-c*along
      if(!reset&&dt>0){leg.u=(x-leg.x)/dt;leg.v=(z-leg.z)/dt}else leg.u=leg.v=0
      leg.x=x; leg.z=z
      const floor=footing(x,z,f)
      const dy=clamp(floor-kid.group.position.y,-.16,.18)+lift
      const length=Math.hypot(.6-dy,along,lateral)
      hip.quaternion.setFromUnitVectors(down,target.set(lateral,dy-.6,-along).normalize())
      hip.children[0].scale.y=length/.6
      const foot=hip.children[1]
      foot.position.y=-length
      foot.quaternion.copy(hip.quaternion).invert()
      shadow.lateral.setComponent(k,lateral)
      shadow.stride.setComponent(2*k,along)
      shadow.stride.setComponent(2*k+1,dy)
      leg.depth=waterLine(z)-floor-lift
    })
  }
  function step(dt) {
    clock+=dt
    for(const r of wader.rings)r.age+=dt
    while(wader.rings.length&&wader.rings[0].age>2)wader.rings.shift()
    const look=1-Math.exp(-dt*58)
    yaw-=pendingX*look*.00225
    const limit=ctx.freeCamera?Math.PI/2:1.47
    pitch=clamp(pitch-pendingY*look*.00225,-limit,limit)
    pendingX*=1-look
    pendingY*=1-look
    const forward=held('KeyW','ArrowUp')-held('KeyS','ArrowDown')+(pad?.forward??0)
    const right=held('KeyD','ArrowRight')-held('KeyA','ArrowLeft')+(pad?.right??0)
    if(ctx.freeCamera){
      const up=Number(keys.has('KeyE'))-Number(keys.has('KeyQ'))+(pad?.up??0)
      const speed=held('ShiftLeft','ShiftRight')?22:5
      const length=dt*speed/Math.max(1,Math.hypot(right,forward,up))
      pos.x+=length*(right*Math.cos(yaw)-forward*Math.sin(yaw))
      pos.z-=length*(right*Math.sin(yaw)+forward*Math.cos(yaw))
      pos.y+=length*up
      camera.position.copy(pos)
      camera.rotation.set(pitch,yaw,0,'YXZ')
      camera.updateMatrixWorld()
      // Old footprints continue to dry while the legs no longer disturb water.
      wetSteps?.step(dt,wader.legs,-1,yaw,field())
      return
    }
    // A child's run is roughly twice the walking pace; the stride lengthens with it.
    run+=(held('ShiftLeft','ShiftRight')*(forward>0?1:.55)-run)*(1-Math.exp(-dt*4))
    const f=field(), here=footing(pos.x,pos.z,f)
    // Knee-deep water halves the pace and turns a run into a splashy jog.
    wet+=(smooth(.03,.3,waterLine(pos.z)-here)-wet)*(1-Math.exp(-dt*6))
    const dirX=right*Math.cos(yaw)-forward*Math.sin(yaw), dirZ=-right*Math.sin(yaw)-forward*Math.cos(yaw)
    const norm=Math.max(1,Math.hypot(right,forward))
    // Climbing out over the lip of a bank costs a little extra.
    const rise=dirX||dirZ?(footing(pos.x+dirX/norm*.3,pos.z+dirZ/norm*.3,f)-here)/.3:0
    const speed=(Math.abs(pos.x-pathX(pos.z))>pathRadius(pos.z)+.97&&Math.abs(pos.z)>3?1.46:1.83)*(1+1.15*run*(1-.7*wet))*(1-.5*wet)
      /(1+1.6*Math.max(0,rise-.12))/norm
    const a=1-Math.exp(-dt*(13-6*wet))
    velocity.x += (dirX*speed-velocity.x)*a
    velocity.y += (dirZ*speed-velocity.y)*a
    const x=pos.x,z=pos.z
    // A child steps up onto a stone or out over a lip about a knee high, no
    // more (a tall rock, the deck from the bed); stepping down is free.
    const reachable=(px,pz,ex,ez)=>clearPoint(px,pz,colliders)&&footing(px+ex*.15,pz+ez*.15,f)-here<.24
    if(reachable(x+velocity.x*dt,z,Math.sign(velocity.x),0))pos.x+=velocity.x*dt
    if(reachable(pos.x,z+velocity.y*dt,0,Math.sign(velocity.y)))pos.z+=velocity.y*dt
    const distance=Math.hypot(pos.x-x,pos.z-z)
    if(distance>1e-6){
      const dx=(pos.x-x)/distance,dz=(pos.z-z)/distance
      const blend=swing<.05?1:1-Math.exp(-dt*14)
      advance+=(-dx*Math.sin(yaw)-dz*Math.cos(yaw)-advance)*blend
      strafe+=(dx*Math.cos(yaw)-dz*Math.sin(yaw)-strafe)*blend
    }
    const previous=bob
    bob+=distance*Math.PI/(.698*(1-.46*Math.abs(strafe))*(1+.42*run*(1-.5*wet))*(1-.22*wet))
    swing+=(clamp(distance/Math.max(.0001,1.76*dt*(1-.45*wet)))-swing)*(1-Math.exp(-dt*9))
    const footfall=Math.floor(previous/Math.PI)!==Math.floor(bob/Math.PI)
    if(footfall){
      ctx.audio?.step(pos.x,pos.z)
      // Footing on a stony bed is never quite even.
      stride=1+(wet?.45*wet*(Math.random()-.35):0)
    }
    const target=stance(pos.x,pos.z)+eyeLevel
    pos.y+=(target-pos.y)*(1-Math.exp(-dt*(13-6.5*wet)))
    // Wading: a heavier, uneven bob and a slow sway against the current.
    const wobble=wet*(noise(clock*.83,7.1)*.016+noise(clock*2.1,3.3)*.006)
    const sway=Math.sin(bob)*(.021+.012*run+.016*wet)*swing+wobble*.6
    roll+=(right*.008-roll)*(1-Math.exp(-dt*9))
    // Looking down bends the neck and waist: the eye moves out over the feet.
    const nod=Math.max(0,-pitch), lean=.17*Math.sin(nod)
    camera.position.set(pos.x+Math.cos(yaw)*sway-Math.sin(yaw)*lean,pos.y-Math.cos(2*bob)*(.019+.026*run+.014*wet)*stride*swing-.1*(1-Math.cos(nod)),pos.z-Math.sin(yaw)*sway-Math.cos(yaw)*lean)
    camera.rotation.set(pitch+Math.sin(2*bob)*(.0026+.003*wet)*swing,yaw+Math.sin(bob)*.002*swing,Math.sin(bob)*(.004+.004*wet)*swing-roll+wobble,'YXZ')
    camera.updateMatrixWorld()
    pose(dt)
    const landing=Math.floor(bob/Math.PI)&1
    wetSteps?.step(dt,wader.legs,footfall?landing:-1,yaw,f)
    const leg=wader.legs[landing]
    if(footfall)ctx.water?.paddy?.footfall(leg,run)
    if(footfall&&leg.depth>.02)wader.rings.push({x:leg.x,z:leg.z,age:0,strength:clamp(leg.depth/.12)*(.55+.6*run)})
    // A sandal landing in a puddle on the track rings it too.
    else if(footfall&&puddles.some(p=>puddleDistance(leg.x,leg.z,p)<.97))
      wader.rings.push({x:leg.x,z:leg.z,age:0,strength:.6+.5*run,puddle:true})
  }
  place(0,22)
  return {step,place,clearKeys,setFree,pos,wader,get yaw(){return yaw},get pitch(){return pitch}}
}
