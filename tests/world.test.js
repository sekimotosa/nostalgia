import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {partition, fieldTile} from '../src/render/partition.js'
import {resolutionController} from '../src/render/resolution.js'
import {reflectedView,cropReflection} from '../src/water/reflection.js'
import {createChannel} from '../src/water/channel.js'
import {riverX,waterLine} from '../src/land.js'
import {footing,clearPoint,obstacle} from '../src/walk.js'

test('partition preserves every triangle and contains vertices across boundaries',()=>{
  const g=new T.PlaneGeometry(150,130,24,22).rotateX(-Math.PI/2)
  const parts=partition(new T.Mesh(g),fieldTile)
  assert.ok(parts.children.length>1)
  const faces=[]
  for(const m of parts.children){
    const {index,attributes,boundingBox}=m.geometry
    assert.equal(attributes.position,g.attributes.position)
    for(const i of index.array)assert.ok(boundingBox.containsPoint(new T.Vector3().fromBufferAttribute(attributes.position,i)))
    faces.push(...index.array)
  }
  const triples=a=>Array.from({length:a.length/3},(_,i)=>a.slice(3*i,3*i+3).join(',')).sort()
  assert.deepEqual(triples(faces),triples(g.index.array))
})

test('cropped reflection preserves texel alignment',()=>{
  const eye=new T.PerspectiveCamera(61,16/9,.035,1850)
  eye.position.set(0,1.25,22)
  const camera=eye.clone(), target=new T.WebGLRenderTarget(480,270), vp=new T.Matrix4()
  reflectedView(eye,new T.Plane(new T.Vector3(0,1,0),.02),camera,vp)
  const center=new T.Vector3(1,-.02,14)
  const box=new T.Box3().setFromCenterAndSize(center,new T.Vector3(1,.02,2))
  assert.ok(cropReflection(camera,target,vp,[box],.04))
  const a=center.clone().applyMatrix4(vp), b=center.clone().project(camera), v=target.viewport
  assert.ok(v.z<240 && v.w<135)
  assert.ok(Math.abs((a.x+1)*240-v.x-(b.x+1)*v.z*.5)<1e-6)
  assert.ok(Math.abs((a.y+1)*135-v.y-(b.y+1)*v.w*.5)<1e-6)
})

test('sustained slow frames reduce resolution and recovery is bounded',()=>{
  const adapt=resolutionController()
  for(let i=0;i<200;i++)adapt(.05)
  assert.equal(adapt(1),.625)
  for(let i=0;i<72;i++)adapt(1/60)
  assert.equal(adapt(1/60),.625)
  for(let i=0;i<800;i++)adapt(1/60)
  assert.equal(adapt(1/60),1)
})

test('the bridge deck is walkable and the railing stops the walker',()=>{
  const rail=obstacle(6.5,1.733,7.52,.24)
  assert.equal(footing(6.5,0),.055)
  assert.ok(clearPoint(6.5,0,[rail]))
  assert.ok(!clearPoint(6.5,1.61,[rail]))
  assert.ok(footing(riverX(7),7)<waterLine(7))
})

test('wading disturbs a stable downstream current',()=>{
  const river=createChannel()
  const x=riverX(7.5)
  for(let i=0;i<850;i++)river.step()
  const base=river.velocity(x,7.5)
  assert.ok(base.y>0)
  river.wade([{x,z:7.5,u:.13,v:0,r:.11}])
  for(let i=0;i<80;i++)river.step()
  assert.ok(river.velocity(x,7.5).y<base.y)
  river.wade([])
  for(let i=0;i<500;i++)river.step()
  assert.ok(river.head.every(v=>v>.7 && v<1.3))
  assert.ok(river.velocity(x,7.5).y>0)
})

test('distant verges retain all tufts and blade tips in both views',async()=>{
  const {banks}=await import('../src/meadow.js')
  const {reflecting}=await import('../src/render/layers.js')
  const scene=new T.Scene(),camera=new T.PerspectiveCamera()
  banks({scene},new T.MeshBasicMaterial())
  scene.updateMatrixWorld()
  assert.ok(scene.children.length>0)
  for(const lod of scene.children){
    const [detail,distant]=lod.levels.map(l=>l.object)
    const a=detail.geometry,b=distant.geometry
    assert.equal(a.instanceCount,b.instanceCount)
    assert.equal(a.attributes.root.data,b.attributes.root.data)
    // Each triangle in the distant mesh represents one whole leaf.
    const blades=b.index.count/3
    const tip=(g,i)=>new T.Vector3().fromBufferAttribute(g.attributes.position,
      (i+1)*g.attributes.position.count/blades-1)
    for(let i=0;i<blades;i++)assert.deepEqual(tip(a,i),tip(b,i))
    camera.position.copy(lod.position).addScalar(100)
    camera.updateMatrixWorld()
    lod.update(camera)
    assert.ok(distant.visible && camera.layers.test(distant.layers))
    reflecting(camera)
    assert.ok(camera.layers.test(distant.layers))
    camera.layers.set(0)
  }
})

test('one foot stays planted through each walking step',async()=>{
  const {footPose}=await import('../src/walk.js')
  const reach=.349
  for(let k=0;k<4;k++){
    for(let frame=0;frame<60;frame++){
      const t=frame/60, phase=(k+t)*Math.PI
      const stance=footPose(phase,k%2,reach)
      const swing=footPose(phase,1-k%2,reach)
      assert.equal(stance.lift,0)
      assert.ok(Math.abs(2*t*reach+stance.along-reach)<1e-8)
      if(frame>0)assert.ok(swing.lift>0)
    }
  }
})

test('deck hides only water fully covered from this eye',async()=>{
  const {deckOcclusion}=await import('../src/water/deck.js')
  const deck=deckOcclusion()
  const camera=new T.PerspectiveCamera(61,16/9,.035,1850)
  const slice=z=>new T.Box3(new T.Vector3(4,-.44,z-.5),new T.Vector3(9,-.33,z+.5))
  camera.position.set(6.5,1.3,0)
  camera.rotation.x=-1.47
  camera.updateMatrixWorld()
  deck.update(camera)
  assert.ok(deck.hidden(slice(0)))
  camera.position.z=1.54
  camera.rotation.x=-.55
  camera.rotation.y=Math.PI
  camera.rotation.order='YXZ'
  camera.updateMatrixWorld()
  deck.update(camera)
  assert.ok(!deck.hidden(slice(2)))
  camera.position.y=-.15
  camera.updateMatrixWorld()
  deck.update(camera)
  assert.ok(!deck.hidden(slice(0)))
})

test('side steps keep the feet apart without a split',async()=>{
  const {sideStep}=await import('../src/walk.js')
  for(const reach of [0,.1,.349,.5])for(const dir of [-1,1]){
    for(let i=-10;i<=10;i++){
      const p=i*reach/10
      const gap=.132+sideStep(p,reach,dir,1)-sideStep(-p,reach,dir,0)
      assert.ok(gap>.09&&gap<.5)
    }
  }
})
