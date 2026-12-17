import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paddyWaves, N, dx, dt } from '../src/water/paddy-waves.js'
import { paddyDepth, paddyLevel, walkHeight } from '../src/land.js'
import { surfaceAt } from '../src/audio/surface.js'

test('wet paddy soil takes a splash and bears the foot below the water',()=>{
  const w=paddyWaves()
  for(const x of [-2,-2.5]){
    assert.equal(paddyDepth(x,10),0)
    w.footfall({x,z:10})
    assert.equal(w.advance(dt),false)
  }
  assert.equal(surfaceAt(-4,10),'puddle')
  assert.equal(paddyDepth(-4,10),paddyLevel-walkHeight(-4,10))
  w.footfall({x:-4,z:10})
  assert.ok(w.advance(.1))
  assert.ok(w.pixels.some((v,i)=>i%4===2&&v>0))
  assert.equal(w.advance(4),false)
})

test('waves propagate, stop at dry banks, and move the grid without carrying stale heights',()=>{
  const w=paddyWaves(x=>Math.abs(x-.36)<.02?0:.08)
  const slope=i=>Math.abs(128-w.pixels[4*(N/2*(1+N)+i)])
  w.footfall({x:0,z:0})
  w.advance(0)
  assert.equal(slope(-10),0)
  w.advance(18*dt)
  assert.ok(slope(-10)>0)
  for(let i=7;i<35;i++)assert.equal(slope(i),0)
  w.footfall({x:1.2,z:0})
  w.advance(0)
  assert.ok(slope(-30)>0)
  w.footfall({x:30,z:0})
  w.advance(0)
  assert.equal(slope(-30),0)
  assert.ok(Math.abs(w.x+(N/2+.5)*dx-30)<1e-6)
})
