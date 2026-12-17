import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adaptiveResolution, qualitySettings, renderSize } from '../src/render/resolution.js'
import { createPerf } from '../src/ui/perf.js'

test('mobile keeps scene detail and budget across rotation, capture preserves dimensions', () => {
  for (const [w, h] of [[430, 775], [775, 430]]) {
    const { low, mobile, adaptive, budget } = qualitySettings('mobile', false, w, false)
    assert.ok(low && mobile && adaptive)
    const size = renderSize(w, h, 3, budget, 1, false)
    assert.ok(size.w * size.h <= budget + Math.max(w,h))
    assert.deepEqual(renderSize(w,h,3,budget,.5,true), { w, h })
  }
  for (const q of ['auto', null, 'mobile']) {
    assert.ok(qualitySettings(q,false,430,false).adaptive)
    assert.equal(qualitySettings(q,false,430,true).adaptive, false)
  }
  for (const q of ['high', 'low']) assert.equal(qualitySettings(q,false,430,false).adaptive, false)
})

test('sub-2fps frames still reduce resolution, reallocation and recovery use hysteresis', () => {
  const controller = adaptiveResolution()
  const run = (frames, dt) => {
    for (let i=0; i<frames; i++) controller.update(dt)
    return controller.scale
  }
  controller.reset()
  assert.equal(run(3,1),1)
  assert.ok(run(3,1)<1)
  assert.equal(run(30,1),.5)
  assert.equal(run(90,1/60),.5)
  assert.ok(run(450,1/60)>.5)
})

test('perf reports slow wall-clock frames and tolerates disabled browser storage', () => {
  let t = 0
  const storage = {getItem(){ throw Error('no storage') },setItem(){ throw Error('no storage') }}
  const meter = createPerf({quality:'mobile',storage,clock:()=>t})
  meter.started(12.5, {log:[['川の準備',780]]})
  assert.deepEqual(meter.session.boot, [['川の準備',.78]])
  t=2
  meter.frame(t, {calls:100,triangles:200}, {w:188,h:340,scale:.5})
  assert.equal(meter.session.samples[0][1],.5)
  meter.save()
})
