import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ground, riverX, riverRadius, waterLine } from '../land.js'

// サワガニ: a 2.6 cm carapace, dark red-brown above, orange legs, one claw
// bigger than the other. It sits on a wet stone that breaks the surface by the
// bank, picks at it with alternate claws and sidles now and then.
// part: 0 body, 1 left claw, 2 right claw, 3–10 legs, 11 eyes.
function crabGeometry(){
  const pieces=[]
  const piece=(geo,part,color,p,s=[1,1,1],q=null)=>{
    geo=geo.toNonIndexed()
    const m=new T.Matrix4().compose(new T.Vector3(...p),q||new T.Quaternion(),new T.Vector3(...s))
    geo.applyMatrix4(m)
    geo.deleteAttribute('uv')
    const n=geo.attributes.position.count, c=new T.Color(color)
    geo.setAttribute('part',new T.Float32BufferAttribute(new Float32Array(n).fill(part),1))
    geo.setAttribute('color',new T.Float32BufferAttribute(Array.from({length:n},()=>[c.r,c.g,c.b]).flat(),3))
    pieces.push(geo)
  }
  const ball=new T.SphereGeometry(1,14,9), small=new T.SphereGeometry(1,6,4), rod=new T.CylinderGeometry(1,1,1,5)
  const shell=0x5a2416, leg=0x9a3f1c, tip=0xd9b48a
  const between=(a,b,r,part,color)=>{
    const A=new T.Vector3(...a), B=new T.Vector3(...b), d=B.clone().sub(A)
    piece(rod,part,color,A.clone().lerp(B,.5).toArray(),[r,d.length(),r],new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.normalize()))
  }
  piece(ball,0,shell,[0,.0135,0],[.0135,.0062,.0112])
  piece(ball,0,0x7a3a1c,[0,.0105,-.001],[.0118,.0036,.0095])
  for(const s of [-1,1]){
    between([s*.0035,.0165,.0095],[s*.0045,.0195,.0115],.0008,11,leg)
    piece(small,11,0x0c0806,[s*.0045,.0198,.0117],[.0017,.0017,.0017])
    const part=s<0?1:2, big=s>0?1.3:1
    between([s*.008,.0115,.0085],[s*.0135,.0125,.0145],.0016,part,leg)
    piece(ball,part,0x8a3a1a,[s*.0095,.0122,.0195],[.0042*big,.0034*big,.0058*big])
    between([s*.0085,.0118,.0235*big/1.1],[s*.0072,.0112,.0275*big/1.1],.0012*big,part,tip)
    for(let k=0;k<4;k++){
      const z=.0045-k*.0048, part=3+k+(s>0?4:0)
      const a=[s*.0115,.0112,z], b=[s*.019,.0165,z+.002-k*.002], c=[s*.0245,.0005,z+.001-k*.0045]
      between(a,b,.0017,part,leg); between(b,c,.0012,part,leg)
    }
  }
  const g=mergeGeometries(pieces)
  g.computeVertexNormals()
  return g
}

export function makeCrab(ctx,field,rng){
  // A stone breaking the surface within half a metre of the bank, as close as
  // possible to a spot that the bank-side view looks at.
  let best=null, score=1e9
  for(let z=3.5;z<9;z+=.03)for(const side of [-1,1]){
    const R=riverRadius(z)
    for(let d=R-.7;d<R-.05;d+=.03){
      const x=riverX(z)+side*d, top=field.floor(x,z), w=waterLine(z)
      if(top<w+.025||top>w+.14||ground(x,z)>w-.02)continue
      const flat=Math.abs(field.floor(x+.03,z)-top)+Math.abs(field.floor(x-.03,z)-top)+Math.abs(field.floor(x,z+.03)-top)+Math.abs(field.floor(x,z-.03)-top)
      const s=flat*8+Math.hypot(x-(riverX(5.4)-1.75),z-5.4)*.2+(side>0?1:0)
      if(s<score){score=s;best={x,z,y:top}}
    }
  }
  best??={x:riverX(4.83)-1.21,z:4.83,y:waterLine(4.83)+.05}
  const pose={value:new T.Vector4(0,0,1,0)}
  const mat=new T.MeshStandardMaterial({name:'サワガニ',vertexColors:true,roughness:.38})
  mat.onBeforeCompile=sh=>{
    sh.uniforms.pose=pose
    sh.vertexShader='attribute float part;\nuniform vec4 pose;\n'+sh.vertexShader.replace('#include <begin_vertex>',/*glsl*/`#include <begin_vertex>
      if(part>.5&&part<2.5){
        float side=part<1.5?-1.:1., a=part<1.5?pose.x:pose.y;
        vec3 pivot=vec3(side*.008,.0115,.0085), r=transformed-pivot;
        float c=cos(a*1.1), s=sin(a*1.1);
        r.yz=vec2(c*r.y+s*r.z,-s*r.y+c*r.z);
        c=cos(a*side*.5); s=sin(a*side*.5);
        r.xz=vec2(c*r.x+s*r.z,-s*r.x+c*r.z);
        transformed=pivot+r;
      }else if(part>2.5&&part<10.5){
        float lift=max(0.,sin(pose.w+part*2.1))*.004*smoothstep(.015,.03,abs(transformed.x));
        transformed.y+=lift;
        transformed.x-=sign(transformed.x)*lift*.5;
      }else if(part>10.5){
        transformed.y-=(1.-pose.z)*.0035;
        transformed.z-=(1.-pose.z)*.0015;
      }`)
  }
  const mesh=new T.Mesh(crabGeometry(),mat)
  mesh.name='サワガニ'
  mesh.receiveShadow=true
  const c={x:best.x,z:best.z,y:best.y,yaw:Math.atan2(-(best.x-riverX(best.z)),0)+(rng()-.5)*.8,
    claws:[0,0],targets:[0,0],timers:[rng()*2,1+rng()*2],eye:1,walk:0,step:0,dir:1,next:4+rng()*6,alarm:0}
  const home={...best}
  function update(h,o){
    const od=Math.hypot(c.x-o.x,c.z-o.z)
    if(od<1.1&&o.speed>.3)c.alarm=4+rng()*3
    c.alarm=Math.max(0,c.alarm-h)
    c.eye+=((c.alarm>0?0:1)-c.eye)*Math.min(1,h*(c.alarm>0?12:1.5))
    for(let k=0;k<2;k++){
      c.timers[k]-=h
      if(c.timers[k]<=0&&c.alarm<=0){c.targets[k]=c.targets[k]>.5?0:1;c.timers[k]=c.targets[k]?.35+rng()*.3:.8+rng()*2.6}
      if(c.alarm>0)c.targets[k]=0
      c.claws[k]+=(c.targets[k]-c.claws[k])*Math.min(1,h*7)
    }
    c.next-=h
    if(c.next<=0&&c.alarm<=0){c.walk=.6+rng()*.8;c.dir=rng()<.5?-1:1;c.next=5+rng()*10}
    if(c.walk>0){
      c.walk-=h
      c.step+=h*14
      const sx=Math.cos(c.yaw)*c.dir*.035*h, sz=-Math.sin(c.yaw)*c.dir*.035*h
      const top=field.floor(c.x+sx,c.z+sz)
      if(Math.abs(top-home.y)<.018&&Math.hypot(c.x+sx-home.x,c.z+sz-home.z)<.09){c.x+=sx;c.z+=sz;c.y+=(top-c.y)*Math.min(1,h*8)}
      else c.dir=-c.dir
      c.yaw+=(rng()-.5)*h*.6
    }
  }
  const up=new T.Vector3(0,1,0)
  function sync(){
    mesh.position.set(c.x,c.y-.001,c.z)
    mesh.quaternion.setFromAxisAngle(up,c.yaw)
    pose.value.set(c.claws[0],c.claws[1],c.eye,c.step)
  }
  return {mesh,update,sync,crab:c}
}
