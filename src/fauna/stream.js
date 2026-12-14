import * as T from 'three'
import { eyeOnly } from '../render/layers.js'
import { streamField } from './stream-field.js'
import { bedShadows } from './stream-shadows.js'
import { makeFish } from './stream-fish.js'
import { makeStriders } from './stream-striders.js'
import { makeCrab } from './stream-crab.js'

// Life in the stream. Fish read the lattice-Boltzmann current, so they face
// upstream where it runs and gather in the slack behind boulders; striders
// skate on the calm margins; a crab sits on a stone at the edge.
export function buildStreamLife(ctx) {
  const field=streamField(ctx), rng=ctx.random(19740807)
  const shadows=bedShadows(ctx,96)
  const fish=makeFish(ctx,field,rng)
  const striders=makeStriders(ctx,field,rng)
  const crab=makeCrab(ctx,field,rng)
  const group=new T.Group()
  group.name='川の生き物'
  group.add(fish.mesh,striders.mesh,shadows.mesh,crab.mesh)
  ctx.scene.add(eyeOnly(group))

  // legs: the walker's legs when they stand in the water (walk.js ctx.wader).
  const observer={x:0,z:0,speed:0,still:30,legs:[],wading:false}
  const eye=new T.Vector3()
  let last=null, lastT=0
  function simulate(seconds){
    for(let left=seconds;left>1e-6;left-=1/30){
      const h=Math.min(left,1/30)
      fish.update(h,observer); striders.update(h,observer); crab.update(h,observer)
    }
  }
  function look(camera,dt){
    camera.getWorldPosition(eye)
    const moved=last?Math.hypot(eye.x-last.x,eye.z-last.z):0
    // A jump of metres in one frame is a teleport (the capture harness): treat
    // the walker as having stood there quietly.
    const teleport=!last||moved>1.5
    observer.x=eye.x; observer.z=eye.z
    const wader=ctx.wader
    observer.legs=wader?wader.legs.filter(l=>l.depth>.02):[]
    observer.wading=!!wader&&wader.depth>.05
    if(teleport){observer.speed=0;observer.still=30}
    else if(dt>0){
      observer.speed+=(moved/dt-observer.speed)*Math.min(1,dt*6)
      observer.still=observer.speed<.12?observer.still+dt:0
    }
    last=(last||new T.Vector3()).copy(eye)
    return teleport
  }
  look(ctx.camera,0)
  simulate(20)
  ctx.onUpdate((t,dt,camera)=>{
    const teleport=look(camera,dt)
    // Time that jumps without a matching dt (a scrubbed clock) still moves the
    // water creatures on, a few seconds at most.
    const gap=Math.abs(t-lastT-dt)
    lastT=t
    simulate(Math.min(dt,.1)+(teleport||gap>.25?Math.min(4,Math.max(gap,2)):0))
    shadows.begin()
    fish.sync(shadows)
    striders.sync(shadows)
    crab.sync()
    shadows.end()
  })
  // For tests and the capture harness.
  ctx.streamLife={field,fish,striders,crab,simulate,observer}
}
