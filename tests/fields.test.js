import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Beds} from '../src/field/beds.js'
import {DETAIL,reflecting} from '../src/render/layers.js'

function viewport(points) {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(61, .5, .035, 1850)
  camera.position.set(0,1.25,0)
  const seeds = new Beds(4)
  for(const [x,z] of points) seeds.plant(x,-.296,z,.91)
  let step
  const [mesh] = seeds.install({scene, onUpdate:fn=>{step=fn}}, [{
    geometry:new T.PlaneGeometry(),material:new T.MeshBasicMaterial(),near:0,far:42,
    limit:1,label:'test',attributes:[['root',4]]
  }])
  const g=mesh.geometry
  const refresh=()=>{
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    step(0,0,camera)
    return Array.from({length:g.instanceCount},(_,i)=>g.attributes.root.getX(i))
  }
  return {camera,refresh,mesh}
}

test('stationary resize and zoom refill rice batches beyond the initial capacity',()=>{
  const {camera,refresh,mesh}=viewport([[-23,-21],[0,-21],[21,-21],[22,-21],[24,-21]])
  assert.deepEqual(refresh(),[0])
  camera.aspect=2.2
  assert.deepEqual(refresh(),[-23,0,21,22,24])
  assert.ok(mesh.geometry.attributes.root.count>=5)
  camera.zoom=4
  assert.deepEqual(refresh(),[0])
  camera.zoom=1
  assert.deepEqual(refresh(),[-23,0,21,22,24])
  camera.layers.enable(DETAIL)
  assert.ok(camera.layers.test(mesh.layers))
  reflecting(camera)
  assert.ok(!camera.layers.test(mesh.layers))
})

test('rice culling respects the vertical field and retains tips behind the near plane',()=>{
  const {camera,refresh}=viewport([[.25,.01],[0,-16],[0,16]])
  camera.rotation.x=-1.45
  assert.deepEqual(refresh(),[.25])
  camera.rotation.set(0,Math.PI,0,'YXZ')
  assert.deepEqual(refresh(),[.25,0])
  camera.rotation.set(0,0,0,'YXZ')
  assert.deepEqual(refresh(),[.25,0])
})
