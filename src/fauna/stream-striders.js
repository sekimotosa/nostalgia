import * as T from 'three'
import { clamp, riverX, waterLine } from '../land.js'
import { sunShift } from './stream-field.js'

// アメンボ, Aquarius/Gerris scale: a 13 mm body on 4 cm of legs. They hold a
// small territory on calm water near the bank and row in short jerks.
function striderGeometry(){
  const pos=[], oar=[], index=[]
  const quad=(a,b,w,row)=>{
    const dx=b[0]-a[0], dz=b[2]-a[2], l=Math.hypot(dx,dz)||1, nx=-dz/l*w, nz=dx/l*w, k=pos.length/3
    pos.push(a[0]-nx,a[1],a[2]-nz, a[0]+nx,a[1],a[2]+nz, b[0]-nx,b[1],b[2]-nz, b[0]+nx,b[1],b[2]+nz)
    oar.push(row,row,row,row)
    index.push(k,k+2,k+1,k+1,k+2,k+3)
  }
  // Body: a slim spindle seen from above and the side.
  const body=[[0,.0042,.0075],[.0014,.0045,.003],[.0016,.0042,-.002],[.0009,.0038,-.0065],[0,.0036,-.0085]]
  for(const sx of [1,-1])for(let k=0;k<body.length-1;k++){
    const a=body[k], b=body[k+1], i=pos.length/3
    pos.push(0,a[1]+.0012,a[2], sx*a[0],a[1],a[2], 0,b[1]+.0012,b[2], sx*b[0],b[1],b[2], 0,a[1]-.0012,a[2], 0,b[1]-.0012,b[2])
    oar.push(0,0,0,0,0,0)
    index.push(i,i+1,i+2,i+1,i+3,i+2,i+1,i+4,i+3,i+3,i+4,i+5)
  }
  for(const sx of [1,-1]){
    const legs=[
      [[.0008,.004,.0055],[.003,.0055,.008],[.0045,.0005,.011],.00045,0],
      [[.0012,.0038,.001],[.008,.0075,-.0005],[.018,0,-.006],.0006,1],
      [[.001,.0036,-.002],[.0065,.0062,-.009],[.011,0,-.022],.0005,0]
    ]
    for(const [a,b,c,w,row] of legs){
      const f=p=>[sx*p[0],p[1],p[2]]
      quad(f(a),f(b),w,row); quad(f(b),f(c),w*.8,row)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('oar',new T.Float32BufferAttribute(oar,1))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

export function makeStriders(ctx,field,rng,count=16){
  const w={x:0,y:0}, g={x:0,y:0}, striders=[]
  // Territories: calm, shallow-ish water close to either bank.
  const spots=[]
  for(let t=0;t<900&&spots.length<5;t++){
    const z=-12+rng()*30, side=rng()<.5?-1:1, x=riverX(z)+side*(1.2+rng()*1.2)
    const depth=waterLine(z)-field.floor(x,z)
    if(depth<.04||depth>.2||field.skate(x,z)<.12)continue
    field.flow(x,z,w)
    if(Math.hypot(w.x,w.y)>.09||spots.some(s=>Math.hypot(s.x-x,s.z-z)<3))continue
    spots.push({x,z})
  }
  for(let k=0;k<count&&spots.length;k++){
    const s=spots[k%spots.length]
    striders.push({hx:s.x+(rng()-.5)*.5,hz:s.z+(rng()-.5)*.8,x:s.x,z:s.z,vx:0,vz:0,yaw:Math.PI+(rng()-.5)*2,want:Math.PI,
      next:rng()*2,stroke:0})
  }
  for(const s of striders){s.x=s.hx;s.z=s.hz;if(field.skate(s.x,s.z)<.03){s.x=s.hx=spots[0].x;s.z=s.hz=spots[0].z}}

  function update(h,o){
    for(const s of striders){
      field.flow(s.x,s.z,w)
      const drag=Math.exp(-h*3.2)
      s.vx*=drag; s.vz*=drag
      s.next-=h
      const od=Math.hypot(s.x-o.x,s.z-o.z), afraid=od<(o.wading?1.8:1.3)&&o.speed>(o.wading?.12:.25)
      if(s.next<=0||afraid&&s.next>.25){
        // Pick a heading: home if strayed, away from a walker, upstream against
        // the drift otherwise, then a quick stroke of the middle legs.
        const hx=s.hx-s.x, hz=s.hz-s.z, far=Math.hypot(hx,hz)
        let a=afraid?Math.atan2(s.x-o.x,s.z-o.z):far>.35?Math.atan2(hx,hz):Math.PI+(rng()-.5)*2.6
        a+=(rng()-.5)*.8
        s.want=a
        const kick=afraid?.55+rng()*.3:.12+rng()*.28
        s.vx+=Math.sin(a)*kick; s.vz+=Math.cos(a)*kick
        s.stroke=1
        s.next=afraid?.3+rng()*.3:.5+rng()*2.4
      }
      s.yaw+=clamp(Math.atan2(Math.sin(s.want-s.yaw),Math.cos(s.want-s.yaw)),-14*h,14*h)
      s.stroke=Math.max(0,s.stroke-h*5)
      for(const e of striders){
        const ex=s.x-e.x, ez=s.z-e.z, d=Math.hypot(ex,ez)
        if(e!==s&&d<.08&&d>1e-6){s.vx+=ex/d*.6*h*10;s.vz+=ez/d*.6*h*10}
      }
      const x0=s.x, z0=s.z
      s.x+=(s.vx+w.x*.85)*h; s.z+=(s.vz+w.y*.85)*h
      // Legs in the water are posts to skate round.
      for(const l of o.legs){
        const lx=s.x-l.x, lz=s.z-l.z, ld=Math.hypot(lx,lz), r=l.r+.04
        if(ld<r&&ld>1e-6){
          const dot=(s.vx*lx+s.vz*lz)/ld
          if(dot<0){s.vx-=2*dot*lx/ld;s.vz-=2*dot*lz/ld}
          s.x=l.x+lx/ld*r; s.z=l.z+lz/ld*r
        }
      }
      const room=field.skate(s.x,s.z)
      if(room<.04||!field.inside(s.x,s.z)){
        field.skateSlope(x0,z0,g)
        const l=Math.hypot(g.x,g.y)||1, dot=(s.vx*g.x+s.vz*g.y)/l
        if(dot<0){s.vx-=2*dot*g.x/l;s.vz-=2*dot*g.y/l}
        if(room<.01){s.x=x0;s.z=z0}
      }
    }
  }

  const mat=new T.MeshStandardMaterial({name:'アメンボ',color:0x16130e,roughness:.42,side:T.DoubleSide})
  const geometry=striderGeometry()
  const strokeAttr=new T.InstancedBufferAttribute(new Float32Array(striders.length),1).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('stroke',strokeAttr)
  mat.onBeforeCompile=sh=>{
    sh.vertexShader='attribute float oar;\nattribute float stroke;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      if(oar>.5){
        float side=sign(transformed.x);
        vec2 root=vec2(side*.0012,.001), r=transformed.xz-root;
        float a=side*stroke*.55, c=cos(a), s=sin(a);
        transformed.xz=root+vec2(c*r.x+s*r.y,-s*r.x+c*r.y);
      }`)
  }
  const mesh=new T.InstancedMesh(geometry,mat,Math.max(1,striders.length))
  mesh.count=striders.length
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.name='アメンボ'
  const m=new T.Matrix4(), q=new T.Quaternion(), p=new T.Vector3(), one=new T.Vector3(1,1,1), up=new T.Vector3(0,1,0)
  function sync(shadows){
    striders.forEach((s,k)=>{
      const y=waterLine(s.z)
      m.compose(p.set(s.x,y,s.z),q.setFromAxisAngle(up,s.yaw),one)
      mesh.setMatrixAt(k,m)
      strokeAttr.array[k]=Math.sin(Math.PI*s.stroke)
      let bed=field.floor(s.x,s.z)
      const bx=s.x+sunShift.x*(y-bed), bz=s.z+sunShift.y*(y-bed)
      bed=field.floor(bx,bz)
      if(field.shaded(bx,bed,bz))return
      field.bedSlope(bx,bz,g)
      shadows.add(bx,bed,bz,s.yaw,0,0,.0015+.012*(y-bed),.95,g.x,g.y,1)
    })
    mesh.instanceMatrix.needsUpdate=true
    strokeAttr.needsUpdate=true
    if(striders.length)mesh.computeBoundingSphere()
  }
  return {mesh,update,sync,striders}
}
