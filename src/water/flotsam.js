import * as T from 'three'
import { random, riverX, riverRadius, waterLine } from '../land.js'
import { eyeOnly } from '../render/layers.js'

// Things riding the current: green and yellowing leaves, bamboo leaves,
// crape-myrtle petals, a twig, drowned insects. They take the surface
// velocity of the lattice (the same gain as the water shader's flow map), a
// little turbulent wander, spin with the local vorticity, slide round stones,
// idle and bob in the eddies behind them, and are re-dropped upstream of the
// walker when they drift out of reach.
const kinds=[
  // atlas cell, size range (m), weight
  [0,[.035,.06],5], [1,[.03,.055],4], [2,[.06,.09],3], [3,[.016,.024],4],
  [4,[.05,.08],1], [5,[.014,.02],1.5], [6,[.022,.03],1], [7,[.022,.034],2]
]

function atlas(){
  const c=document.createElement('canvas')
  c.width=512;c.height=256
  const g=c.getContext('2d'), rng=random(3407)
  const cell=(k,draw)=>{g.save();g.translate((k%4)*128+64,Math.floor(k/4)*128+64);draw();g.restore()}
  const leaf=(len,wid,fill,rib,serrate)=>{
    g.beginPath()
    for(let i=0;i<=40;i++){
      const t=i/40, a=t*Math.PI*2, y=-Math.cos(a)*len, s=Math.sin(a)
      const w=wid*Math.pow(Math.abs(s),.8)*Math.sign(s)*(1-.35*Math.max(0,-Math.cos(a)))
      const tooth=serrate?(1+.06*Math.sin(i*9)):1
      i?g.lineTo(w*tooth,y):g.moveTo(w*tooth,y)
    }
    g.closePath()
    g.fillStyle=fill;g.fill()
    g.strokeStyle=rib;g.lineWidth=2;g.beginPath();g.moveTo(0,len+8);g.lineTo(0,-len*.92);g.stroke()
    g.lineWidth=1
    for(let i=1;i<7;i++){const y=len-i*len*.27;g.beginPath();g.moveTo(0,y);g.lineTo(wid*.75,y-len*.2);g.moveTo(0,y);g.lineTo(-wid*.75,y-len*.2);g.stroke()}
  }
  cell(0,()=>{g.rotate(.2);leaf(54,26,'#4f7a26','#7fa04a',true)})
  cell(1,()=>{g.rotate(-.3);leaf(50,27,'#a8862f','#c9a95a',true)
    g.fillStyle='rgba(90,55,20,.55)';for(let i=0;i<9;i++){g.beginPath();g.arc(rng()*30-15,rng()*70-35,2+rng()*5,0,7);g.fill()}})
  cell(2,()=>{g.rotate(.5);leaf(60,9,'#5d7f2c','#8aa75a',false)})
  cell(3,()=>{
    for(let i=0;i<5;i++){
      g.save();g.rotate(i*1.26+rng()*.3)
      g.beginPath();g.moveTo(0,0)
      for(let k=0;k<=12;k++){const a=-.55+k/12*1.1, r=24+5*Math.sin(k*2.7);g.lineTo(Math.sin(a)*r,-Math.cos(a)*r)}
      g.closePath();g.fillStyle=i%2?'#d9799f':'#e48fb1';g.fill();g.restore()
    }
    g.fillStyle='#c5a24a';g.beginPath();g.arc(0,0,4,0,7);g.fill()})
  cell(4,()=>{g.rotate(.7);g.strokeStyle='#5e4a33';g.lineWidth=6;g.lineCap='round'
    g.beginPath();g.moveTo(0,-56);g.lineTo(2,56);g.stroke();g.lineWidth=3;g.beginPath();g.moveTo(1,-10);g.lineTo(20,-34);g.stroke()})
  cell(5,()=>{// a small dark beetle on its back, legs folded
    g.strokeStyle='#1d1a14';g.lineWidth=3
    for(const s of [-1,1])for(let i=0;i<3;i++){g.beginPath();g.moveTo(0,-8+i*10);g.lineTo(s*30,-22+i*18);g.lineTo(s*38,-14+i*22);g.stroke()}
    g.fillStyle='#2a2619';g.beginPath();g.ellipse(0,4,20,30,0,0,7);g.fill()
    g.fillStyle='#4b4330';g.beginPath();g.ellipse(-5,-4,6,12,0,0,7);g.fill()
    g.fillStyle='#221e16';g.beginPath();g.ellipse(0,-30,11,9,0,0,7);g.fill()})
  cell(6,()=>{// a drowned fly: glassy wings spread flat on the film
    g.fillStyle='rgba(215,225,230,.62)'
    for(const s of [-1,1]){g.beginPath();g.ellipse(s*26,4,30,12,s*.35,0,7);g.fill()}
    g.strokeStyle='rgba(60,60,60,.7)';g.lineWidth=1
    for(const s of [-1,1]){g.beginPath();g.moveTo(s*6,0);g.lineTo(s*52,10);g.stroke()}
    g.fillStyle='#30302a';g.beginPath();g.ellipse(0,6,9,22,0,0,7);g.fill()
    g.fillStyle='#5a2c1c';g.beginPath();g.arc(0,-18,8,0,7);g.fill()})
  cell(7,()=>{g.rotate(-.9);leaf(36,24,'#7a5a2a','#a38452',false)
    g.globalCompositeOperation='destination-out';g.beginPath();g.arc(16,-8,11,0,7);g.arc(-12,20,8,0,7);g.fill()})
  const t=new T.CanvasTexture(c)
  t.colorSpace=T.SRGBColorSpace
  t.anisotropy=4
  return t
}

// A cupped quad: the sides of a floating leaf ride a little above its middle.
function cupped(){
  const g=new T.PlaneGeometry(1,1,4,4)
  g.rotateX(-Math.PI/2)
  const p=g.attributes.position
  for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i);p.setY(i,.09*(x*x*4)+.03*(z*z*4))}
  g.computeVertexNormals()
  return g
}

export function makeFlotsam(ctx,flow){
  const rng=random(91117), count=ctx.low?26:40, gain=1.35
  const total=kinds.reduce((s,k)=>s+k[2],0)
  const pick=()=>{let r=rng()*total;for(const k of kinds){r-=k[2];if(r<=0)return k}return kinds[0]}
  const geometry=cupped()
  const cells=new Float32Array(count*2)
  geometry.setAttribute('cell',new T.InstancedBufferAttribute(cells,2))
  const material=new T.MeshStandardMaterial({map:atlas(),roughness:.38,metalness:0,alphaTest:.45,side:T.DoubleSide})
  material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec2 cell;\n'+shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n vMapUv=(uv+cell)*vec2(.25,.5);')
  }
  material.customProgramCacheKey=()=>'flotsam'
  const mesh=new T.InstancedMesh(geometry,material,count)
  mesh.name='流れ葉'
  mesh.castShadow=true
  mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  ctx.scene.add(eyeOnly(mesh))
  const items=[], velocity={x:0,y:0}, probe={x:0,y:0}
  const camera=ctx.camera
  function drop(item,around,spread){
    for(let tries=0;tries<20;tries++){
      const z=around+(rng()-.5)*spread
      const x=riverX(z)+(rng()-.5)*riverRadius(z)*1.5
      if(flow.sample(x,z).solid)continue
      Object.assign(item,{x,z,yaw:rng()*6.283,spin:0,age:0,still:0})
      return
    }
  }
  for(let i=0;i<count;i++){
    const [cell,[a,b]]=pick()
    const item={size:a+(b-a)*rng(),phase:rng()*6.283,wander:rng()*6.283}
    // Canvas rows run down, texture v runs up.
    cells[i*2]=cell%4; cells[i*2+1]=1-Math.floor(cell/4)
    items.push(item)
    drop(item,camera.position.z+8,52)
  }
  geometry.attributes.cell.needsUpdate=true
  const m=new T.Matrix4(), q=new T.Quaternion(), e=new T.Euler(), s=new T.Vector3(), pos=new T.Vector3()
  ctx.onUpdate((time,dt)=>{
    dt=Math.min(dt,.1)
    const cz=camera.position.z, cx=camera.position.x
    const far=Math.abs(cx-riverX(cz))>45
    items.forEach((it,i)=>{
      if(!far&&dt>0){
        flow.velocity(it.x,it.z,velocity)
        // Curl of the current spins a leaf; a gentle random wander spreads them.
        const h=.12
        flow.velocity(it.x+h,it.z,probe); let curl=probe.y
        flow.velocity(it.x-h,it.z,probe); curl-=probe.y
        flow.velocity(it.x,it.z+h,probe); curl-=probe.x
        flow.velocity(it.x,it.z-h,probe); curl+=probe.x
        curl/=2*h
        it.wander+=(rng()-.5)*dt*3
        const u=velocity.x*gain+.012*Math.cos(it.wander), v=velocity.y*gain+.012*Math.sin(it.wander)
        const nx=it.x+u*dt, nz=it.z+v*dt
        if(flow.sample(nx,nz).solid||Math.abs(nx-riverX(nz))>riverRadius(nz)-.12){
          // Against a stone or the bank: slide sideways and keep turning.
          const side=Math.sign(Math.sin(it.phase))||1
          it.x+=side*.05*dt*(it.x>riverX(it.z)?-1:1)*(Math.abs(it.x-riverX(it.z))>riverRadius(it.z)-.2?3:1)+side*.03*dt
          it.spin+=side*dt*.8
          it.still+=dt
        }else{it.x=nx;it.z=nz;it.still=Math.max(0,it.still-dt*.5)}
        it.spin+=(curl*.5*gain-it.spin)*Math.min(1,dt*1.5)
        it.yaw+=it.spin*dt
        it.age+=dt
        const speed=Math.hypot(u,v)
        if(speed<.03)it.still+=dt*.3
        // Re-drop upstream of the walker once out of reach, or stuck too long.
        if(it.z>cz+28||it.z<cz-40||it.z>68||it.still>25)drop(it,Math.max(-66,cz-(4+rng()*26)),6)
      }
      const y=waterLine(it.z)+.0035+.0025*Math.sin(time*2.3+it.phase)
      const tilt=.06*Math.sin(time*1.7+it.phase*3)
      e.set(tilt,it.yaw,.05*Math.sin(time*2.1+it.phase))
      q.setFromEuler(e)
      s.set(it.size,it.size,it.size)
      pos.set(it.x,y,it.z)
      m.compose(pos,q,s)
      mesh.setMatrixAt(i,m)
    })
    mesh.instanceMatrix.needsUpdate=true
  })
  return {mesh,items}
}
