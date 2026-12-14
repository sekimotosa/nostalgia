import * as T from 'three'
import { clamp, riverX, waterLine } from '../land.js'
import { boulders } from '../water/channel.js'
import { sunShift } from './stream-field.js'

// オイカワ, カワムツ and メダカ. Lengths in metres, depth as a fraction of the
// free water column, speeds in m/s over the ground.
const species=[
  {name:'オイカワ', length:[.095,.135], depth:.64, cruise:.26, dart:1.15, turn:3.6, keep:.95},
  {name:'カワムツ', length:[.09,.13], depth:.36, cruise:.22, dart:1., turn:3, keep:1.05},
  {name:'メダカ', length:[.032,.04], depth:.93, cruise:.1, dart:.42, turn:4.5, keep:.7}
]
// Schools hold in slack water a little downstream of a boulder, or in a quiet
// margin: [species, count, boulder index] or [species, count, across, z].
const schools=[[0,8,7],[1,6,8],[0,7,9],[1,6,.3,.6],[0,8,13],[0,5,14],[1,6,4],[2,8,1.55,11.9],[0,6,0]]

function fishGeometry(){
  // Unit length, head towards +z. `body` holds (along the fish, around the
  // section with 1 on the back and -1 on the belly, fin flag).
  const pos=[], body=[], index=[], ring=10
  const profile=[[0,0,0],[.03,.06,.03],[.08,.11,.048],[.16,.16,.06],[.27,.2,.066],[.4,.205,.064],[.53,.175,.055],
    [.65,.13,.042],[.75,.09,.03],[.83,.065,.022]]
  for(const [u,h,w] of profile)for(let m=0;m<ring;m++){
    const a=m/ring*Math.PI*2, c=Math.cos(a)
    pos.push(w*Math.sin(a),(c<0?.88:1)*h*.5*c+.012*Math.sin(u*Math.PI),.5-u)
    body.push(u,c,0)
  }
  for(let s=0;s<profile.length-1;s++)for(let m=0;m<ring;m++){
    const a=s*ring+m, b=s*ring+(m+1)%ring, c=a+ring, d=b+ring
    index.push(a,c,b,b,c,d)
  }
  const end=pos.length/3
  pos.push(0,.006,.5-.83); body.push(.83,0,0)
  for(let m=0;m<ring;m++)index.push((profile.length-1)*ring+m,end,(profile.length-1)*ring+(m+1)%ring)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('body',new T.Float32BufferAttribute(body,3))
  g.setIndex(index)
  g.computeVertexNormals()
  // Forked tail, dorsal and anal fins as flat double-sided blades.
  const fins=[
    [[.8,.036],[1,.13],[.93,.012]],[[.8,.036],[.93,.012],[.8,-.03]],[[.8,-.03],[.93,.012],[1,-.115]],
    [[.4,.1],[.46,.19],[.56,.085]],[[.46,.19],[.58,.1],[.56,.085]],
    [[.58,-.07],[.62,-.135],[.73,-.045]]
  ]
  const nor=[...g.attributes.normal.array]
  for(const tri of fins){
    const k=pos.length/3
    for(const [u,y] of tri){pos.push(0,y,.5-u);body.push(u,y>0?1:-1,1);nor.push(1,0,0)}
    index.push(k,k+1,k+2)
  }
  const fish=new T.BufferGeometry()
  fish.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  fish.setAttribute('normal',new T.Float32BufferAttribute(nor,3))
  fish.setAttribute('body',new T.Float32BufferAttribute(body,3))
  fish.setIndex(index)
  return fish
}

function fishMaterial(){
  // Under water the sky reaches a fish only through Snell's window.
  const mat=new T.MeshStandardMaterial({name:'川魚',roughness:.45,metalness:.3,side:T.DoubleSide,envMapIntensity:.25})
  mat.onBeforeCompile=s=>{
    s.vertexShader='attribute vec4 swim;\nattribute vec3 body;\nvarying vec3 fishBody;\nvarying float fishKind;\n'+s.vertexShader
      .replace('#include <beginnormal_vertex>',/*glsl*/`#include <beginnormal_vertex>
        // A travelling wave grows towards the tail; a turn curls the body.
        float along=clamp(.5-position.z,0.,1.);
        float wave=swim.x-6.*along, reach=.14+along*along;
        float slope=-(swim.y*(2.*along*sin(wave)-6.*reach*cos(wave))+2.*swim.z*along);
        objectNormal=normalize(vec3(objectNormal.x,objectNormal.y,objectNormal.z-objectNormal.x*slope));`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        transformed.x+=swim.y*reach*sin(wave)+swim.z*along*along;
        fishBody=body;
        fishKind=swim.w;`)
    s.fragmentShader='varying vec3 fishBody;\nvarying float fishKind;\n'+s.fragmentShader
      .replace('#include <color_fragment>',/*glsl*/`#include <color_fragment>
        float u=fishBody.x, c=fishBody.y, kind=floor(fishKind+.01), male=fract(fishKind)*2.;
        vec3 back=kind<.5?vec3(.022,.026,.016):kind<1.5?vec3(.024,.021,.011):vec3(.05,.045,.03);
        vec3 flank=kind<.5?vec3(.075,.08,.065):kind<1.5?vec3(.07,.06,.035):vec3(.11,.1,.075);
        vec3 belly=kind<1.5?vec3(.7,.7,.66):vec3(.42,.4,.34);
        float upper=smoothstep(.2,.8,c), silver=1.-smoothstep(-.6,-.15,c);
        vec3 col=mix(mix(flank,back,upper),belly,silver);
        float mid=smoothstep(.1,.22,u)*smoothstep(.88,.7,u);
        float stripe=(1.-smoothstep(.1,.28,abs(c-.08)))*mid;
        col=mix(col,kind<.5?vec3(.1,.12,.12):kind<1.5?vec3(.012,.014,.022):vec3(.05,.05,.04),stripe*(kind<.5?.3:kind<1.5?.9:.4));
        if(kind<.5){
          // A breeding male's faint blue-green bars and rosy lower flank.
          float bar=smoothstep(.4,.95,sin(u*52.+1.))*mid*smoothstep(.75,.1,c)*smoothstep(-.85,-.3,c);
          col=mix(col,vec3(.06,.14,.18),bar*.55*male);
          col=mix(col,vec3(.42,.22,.18),male*.3*smoothstep(-.15,-.7,c)*mid);
        }
        float eyeSize=kind>1.5?.05:.028;
        float eye=length(vec2((u-eyeSize*2.6)/eyeSize,(c-.15)/.28));
        col=mix(col,vec3(.16,.15,.1),step(eye,1.35));
        col=mix(col,vec3(.006),step(eye,1.));
        float fin=fishBody.z;
        col=mix(col,(kind<1.5?vec3(.12,.12,.1):vec3(.1,.09,.07))*(1.+male*vec3(.8,.15,.05)*step(c,0.)),fin);
        diffuseColor.rgb=col;`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(mix(.5,.3,silver),.75,fin);')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=mix(.04,kind<.5?.3:.15,silver)*(1.-max(fin,step(eye,1.35)));')
  }
  return mat
}

const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))

export function makeFish(ctx,field,rng){
  const fish=[], groups=[], w={x:0,y:0}, g={x:0,y:0}
  for(const [kind,count,anchor,az] of schools){
    const K=species[kind], b=boulders[anchor]
    const z=az??b[1]+b[2]+.3, x=az===undefined?riverX(b[1])+b[0]:riverX(z)+anchor
    const home=slack(x,z,.8,kind===2), spread=kind===2?1.3:1
    const group={K,kind,hx:home.x,hz:home.z,cx:home.x,cz:home.z,fear:0,fish:[]}
    groups.push(group)
    for(let k=0;k<count;k++){
      const len=K.length[0]+(K.length[1]-K.length[0])*rng()
      const f={g:group,len,x:home.x,z:home.z,y:0,vy:0,yaw:Math.PI+(rng()-.5)*.6,speed:0,turn:0,
        ox:(rng()-.5)*.6*spread,oz:(rng()-.5)*.9*spread,dy:(rng()-.5)*.25,phase:rng()*7,
        next:rng()*6,dart:0,burst:0,flickT:0,flickD:1,flickA:0,roll:0,tx:0,tz:0,fx:0,fz:0,
        sex:kind===0&&len>.07&&rng()<.6?.5:0,amp:.05,bend:0,pitch:0}
      const p=free(home.x+f.ox,home.z+f.oz,.3,.06,home)
      f.x=p.x; f.z=p.z
      f.y=(field.floor(f.x,f.z)+waterLine(f.z))*.5
      group.fish.push(f); fish.push(f)
    }
  }

  // The slowest deep-enough water near an anchor. Medaka prefer shallow margins.
  function slack(x,z,r,shallow){
    let best={x,z}, score=1e9
    for(let a=-r;a<=r;a+=.08)for(let b=-r*.4;b<=r*1.4;b+=.08){
      const px=x+a, pz=z+b, room=field.room(px,pz)
      if(room<.14)continue
      const depth=waterLine(pz)-field.floor(px,pz)
      if(shallow?depth>.2||depth<.07:depth<.14)continue
      field.flow(px,pz,w)
      const s=Math.hypot(w.x,w.y)+.06*Math.hypot(a,b)+(shallow?depth*.4:-depth*.15)
      if(s<score){score=s;best={x:px,z:pz}}
    }
    return best
  }
  // Somewhere near (x,z) with clearance, falling back to the start point.
  function free(x,z,r,need,fallback={x,z}){
    for(let t=0;t<14;t++){
      const a=rng()*Math.PI*2, d=t?r*Math.sqrt(rng()):0
      const px=x+Math.cos(a)*d, pz=z+Math.sin(a)*d
      if(field.inside(px,pz)&&field.room(px,pz)>need)return {x:px,z:pz}
    }
    return fallback
  }
  function scare(group,ox,oz){
    group.fear=7+rng()*6
    for(const f of group.fish){
      const away=Math.atan2(f.x-ox,f.z-oz)
      let best=null
      for(let t=0;t<10&&!best;t++){
        const a=away+(rng()-.5)*(1.4+t*.25), d=1.2+rng()*2.2
        const px=f.x+Math.sin(a)*d, pz=f.z+Math.cos(a)*d
        if(field.inside(px,pz)&&field.room(px,pz)>.12&&Math.hypot(px-ox,pz-oz)>2)best={x:px,z:pz}
      }
      if(!best){const dz=Math.sign(f.z-oz||1)*2.5;best=free(riverX(f.z+dz),f.z+dz,.6,.1)}
      f.fx=best.x; f.fz=best.z; f.burst=.5+rng()*.4; f.dart=0
    }
  }

  // h: time step. o: observer {x,z,speed,still}.
  function update(h,o){
    for(const group of groups){
      const {K}=group
      let cx=0,cz=0
      for(const f of group.fish){cx+=f.x;cz+=f.z}
      group.cx=cx/group.fish.length; group.cz=cz/group.fish.length
      const near=Math.min(Math.hypot(group.cx-o.x,group.cz-o.z),Math.hypot(group.hx-o.x,group.hz-o.z))
      // Someone wading is felt through the water from further off.
      const reach=o.wading?2.7:2.1, startle=o.wading?.15:.3
      if(group.fear<=0&&near<reach&&(o.speed>startle||near<K.keep*.75&&!(o.wading&&o.still>6)))scare(group,o.x,o.z)
      else if(group.fear>0){
        group.fear-=h
        // Regroup once the walker has gone, or has stood still for a while.
        if(group.fear<=0&&near<2.2&&o.still<5)group.fear=.5
      }
      for(const f of group.fish)swim(f,group,K,h,o)
    }
  }
  function swim(f,group,K,h,o){
    const scared=group.fear>0
    field.flow(f.x,f.z,w)
    let gx,gz
    if(scared){gx=f.fx;gz=f.fz}
    else if(f.dart>0){gx=f.tx;gz=f.tz;f.dart-=h}
    else{gx=group.hx+f.ox;gz=group.hz+f.oz}
    let vx=(gx-f.x)*1.3, vz=(gz-f.z)*1.3
    const vmax=f.burst>0?K.dart:scared?K.cruise*1.8:K.cruise, v=Math.hypot(vx,vz)
    if(v>vmax){vx*=vmax/v;vz*=vmax/v}
    for(const e of group.fish){
      if(e===f)continue
      const ex=f.x-e.x, ez=f.z-e.z, d2=ex*ex+ez*ez, r=(f.len+e.len)*.75
      if(d2<r*r&&d2>1e-9){const d=Math.sqrt(d2);vx+=ex/d*(r-d)*5;vz+=ez/d*(r-d)*5}
    }
    const room=field.room(f.x,f.z)
    if(room<.16){field.roomSlope(f.x,f.z,g);vx+=g.x*(.16-room)*7;vz+=g.y*(.16-room)*7}
    // A child standing still in the stream stirs up food: fish come close.
    const keep=o.wading&&o.still>6?K.keep*.4:K.keep
    const ox=f.x-o.x, oz=f.z-o.z, od=Math.hypot(ox,oz)
    if(od<keep&&od>1e-3){vx+=ox/od*(keep-od)*1.5;vz+=oz/od*(keep-od)*1.5}
    for(const l of o.legs){
      const lx=f.x-l.x, lz=f.z-l.z, ld=Math.hypot(lx,lz), r=l.r+.25
      if(ld<r&&ld>1e-3){vx+=lx/ld*(r-ld)*4;vz+=lz/ld*(r-ld)*4}
    }
    // Orientation follows the wish relative to the water, so a fish holding
    // its place in a current faces upstream (−Z).
    const sx=vx-w.x, sz=vz-w.y-.03
    if(f.flickT>0)f.flickT-=h
    const flick=f.flickT>0?f.flickA*Math.sin(Math.PI*f.flickT/f.flickD):0
    const want=Math.atan2(sx,sz)+flick
    f.roll=f.flickT>0?Math.sign(f.flickA)*.85*Math.sin(Math.PI*f.flickT/f.flickD):0
    const turnRate=(f.burst>0?15:K.turn)*h
    const turn=clamp(wrap(want-f.yaw),-turnRate,turnRate)
    f.yaw=wrap(f.yaw+turn)
    f.turn+=(turn/h-f.turn)*Math.min(1,h*12)
    const hx=Math.sin(f.yaw), hz=Math.cos(f.yaw)
    const ahead=Math.max(0,sx*hx+sz*hz), current=Math.hypot(w.x,w.y)
    const limit=(f.burst>0?K.dart:vmax)+current*1.15
    f.speed+=(Math.min(ahead,limit)-f.speed)*Math.min(1,h*(f.burst>0?16:3.5))
    const px=sx-hx*ahead, pz=sz-hz*ahead, scull=Math.min(1,.05/(Math.hypot(px,pz)+1e-6))*.5
    // Never into a column of water too short for the body (a stone just under
    // the surface), unless that is where the fish already is and it improves.
    const half=f.len*.11, skin=group.kind===2?.004:.012
    const column=(x,z)=>waterLine(z)-skin-field.floor(x,z)-2*half-.012
    const x0=f.x, z0=f.z, c0=column(x0,z0)
    f.x+=(w.x+hx*f.speed+px*scull)*h
    f.z+=(w.y+hz*f.speed+pz*scull)*h
    const room1=field.room(f.x,f.z), c1=column(f.x,f.z)
    // Never through a leg.
    const leg=o.legs.some(l=>Math.hypot(f.x-l.x,f.z-l.z)<l.r+.03+f.len*.4)
    if(c1<0&&c1<c0||room1<.01&&room1<room||!field.inside(f.x,f.z)||leg){f.x=x0;f.z=z0;f.speed*=.5;f.yaw=wrap(f.yaw+Math.PI*.6*h*4)}
    if(f.burst>0)f.burst-=h
    // Height: a preferred fraction of the free column, never through the
    // bed, a stone or the surface.
    const lo=field.floor(f.x,f.z)+half+.012, hi=waterLine(f.z)-half-skin
    const target=lo+(hi-lo)*clamp(K.depth+f.dy*(group.kind===2?.1:1))
    f.vy+=((target-f.y)*2.2-f.vy)*Math.min(1,h*4)
    f.y=clamp(f.y+f.vy*h,lo,Math.max(lo,hi))
    f.pitch=clamp(-Math.atan2(f.vy,Math.max(.04,f.speed))*.8,-.45,.45)
    // Darts, feeding flicks.
    f.next-=h
    if(f.next<=0&&!scared){
      if(rng()<.55){f.flickD=f.flickT=.22+rng()*.25;f.flickA=(rng()<.5?-1:1)*(.5+rng()*.9);f.burst=.12}
      else{
        const a=rng()*Math.PI*2, d=.12+rng()*(group.kind===2?.25:.5)
        const p=free(f.x+Math.sin(a)*d,f.z+Math.cos(a)*d,.1,.08,{x:group.hx+f.ox,z:group.hz+f.oz})
        f.tx=p.x;f.tz=p.z;f.dart=.4+rng()*.7;f.burst=.18+rng()*.15
      }
      f.next=(group.kind===2?1.5:2.5)+rng()*7
    }
    // Tail beat follows speed through the water.
    const freq=clamp(f.speed/(f.len*.7),group.kind===2?2.2:1.6,22)
    f.phase=(f.phase+Math.PI*2*freq*h)%(Math.PI*200)
    f.amp+=(.035+.06*clamp(f.speed/(f.len*9))+(f.burst>0?.04:0)-f.amp)*Math.min(1,h*8)
    f.bend=clamp(f.turn*.05,-.28,.28)
  }

  const geometry=fishGeometry()
  const swimAttr=new T.InstancedBufferAttribute(new Float32Array(fish.length*4),4).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('swim',swimAttr)
  const mesh=new T.InstancedMesh(geometry,fishMaterial(),fish.length)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.name='川魚の群れ'
  mesh.receiveShadow=true
  const m=new T.Matrix4(), q=new T.Quaternion(), e=new T.Euler(0,0,0,'YXZ'), p=new T.Vector3(), s=new T.Vector3()
  function sync(shadows){
    fish.forEach((f,k)=>{
      e.set(f.pitch,f.yaw,-f.bend*.6+f.roll)
      m.compose(p.set(f.x,f.y,f.z),q.setFromEuler(e),s.setScalar(f.len))
      mesh.setMatrixAt(k,m)
      swimAttr.array.set([f.phase,f.amp,f.bend,f.g.kind+f.sex],k*4)
      // Shadow on the bed, displaced along the refracted sunbeam.
      let bed=field.floor(f.x,f.z)
      const lift=f.y-bed, bx=f.x+sunShift.x*lift, bz=f.z+sunShift.y*lift
      bed=field.floor(bx,bz)
      if(field.shaded(bx,bed,bz))return
      field.bedSlope(bx,bz,g)
      const blur=.003+.035*(f.y-bed), core=f.len*.21
      shadows.add(bx,bed,bz,f.yaw,f.len*.95,core,blur,.78*core/(core+blur*.5),g.x,g.y,0)
    })
    mesh.instanceMatrix.needsUpdate=true
    swimAttr.needsUpdate=true
    mesh.computeBoundingSphere()
  }
  return {mesh,update,sync,fish,groups}
}
