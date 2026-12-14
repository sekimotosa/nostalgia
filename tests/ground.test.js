import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bakeContact, groundSpan } from '../src/render/ground-contact.js'

test('ground contact falls off perpendicular to a wall and respects its rotation',()=>{
  const size=groundSpan*4
  const shape={x:3.125,z:-2.875,w:4,d:.5,angle:Math.PI/2,falloff:.75,strength:.75}
  const map=bakeContact([shape],size)
  const at=(x,z)=>map[(12+size/2+x)+size*(-12+size/2+z)]
  assert.equal(at(0,6),191)
  assert.ok(at(0,0)>at(2,0)&&at(2,0)>at(3,0))
  assert.equal(at(4,0),0)
  assert.equal(at(0,12),0)
  assert.deepEqual(map,bakeContact([shape,shape],size))
})

test('contact stays local at the map boundary and respects circular roots',()=>{
  const size=groundSpan*4
  const map=bakeContact([{x:-79.875,z:2,w:2,d:2,round:true},{x:.125,z:.125,w:2,d:2,round:true}],size)
  for(let j=0;j<size;j++)assert.equal(map[j*size+size-1],0)
  const at=(i,j)=>map[(size/2+j)*size+(size/2+i)]
  assert.ok(at(3,3)<at(0,3))
  assert.equal(at(5,5),0)
})
