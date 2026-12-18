import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import * as T from 'three'
import { walkAt, footfalls, placeAt, forestOn, PATH, PERIOD, HIPS, EYE } from '../src/daidara.js'
import { surfaceHeight } from '../src/ridges.js'

test('the giant rises, crosses the skyline, rests, returns and sinks', () => {
  const at = t => walkAt(t)
  assert.equal(at(0).rise, 0, 'hidden at the start')
  // Rises about 40 s in.
  let up = 0
  for (let t = 0; t < 200; t += .5) if (at(t).rise > 0) { up = t; break }
  assert.ok(up > 30 && up < 50, `rises at ${up}`)
  // Its azimuth stays on the path and moves smoothly (≤ 9 m/s along the arc).
  let last = at(0).az, cycleSeen = { out: false, back: false, rising: false, sinking: false }
  for (let t = 0; t < 3000; t += 1) {
    const w = at(t)
    assert.ok(w.az >= PATH.from * Math.PI / 180 - 1e-9 && w.az <= PATH.to * Math.PI / 180 + 1e-9)
    assert.ok(Math.abs(w.az - last) * PATH.radius < 9, `jump at ${t}`)
    last = w.az
    if (w.walking && w.dir > 0) cycleSeen.out = true
    if (w.walking && w.dir < 0) cycleSeen.back = true
    if (w.lift > 0) cycleSeen.rising = true
    if (w.lift < 0) cycleSeen.sinking = true
  }
  assert.deepEqual(cycleSeen, { out: true, back: true, rising: true, sinking: true })
})

test('lift is the rate of the rise', () => {
  for (let t = 30; t < 3000; t += 7.3) {
    const a = walkAt(t - .05), b = walkAt(t + .05), w = walkAt(t)
    if (a.rise === b.rise) { assert.equal(w.lift, 0); continue }
    assert.ok(Math.abs((b.rise - a.rise) / .1 - w.lift) < .002, `t ${t}`)
  }
})

test('footfalls come two per stride while walking, none while hidden or across a jump', () => {
  let walking = 0, hidden = 0, climbing = 0
  for (let t = 0; t < 2400; t += .25) {
    const n = footfalls(t, t + .25).length, w = walkAt(t)
    if (w.rise === 0) hidden += n
    else if (w.walking > .9) walking += n
    else if (w.lift) climbing += n
  }
  assert.equal(hidden, 0)
  assert.ok(walking > 20, `${walking} steps`)
  assert.ok(climbing > 2, `${climbing} heaving steps`)
  // About one fall per half stride at full pace.
  const steps = footfalls(200, 200 + PERIOD * 4)
  assert.equal(steps.length, 0, 'a long gap is a jump: nothing for the skipped steps')
  let n = 0
  for (let t = 200; t < 200 + PERIOD * 4; t += .1) n += footfalls(t, t + .1).length
  assert.ok(n >= 7 && n <= 9, `${n} falls in four strides`)
  assert.equal(footfalls(500, 499).length, 0, 'backwards')
})

test('it wades behind the skyline: hips under it, the summit well above', () => {
  for (let t = 220; t < 900; t += 20) {
    const w = walkAt(t)
    if (w.rise < 1) continue
    const at = placeAt(t, PATH, w)
    const sx = Math.sin(w.az), cz = -Math.cos(w.az)
    // The skyline from the lane in this direction (unsmoothed), at its distance.
    let slope = 0
    for (let d = 120; d <= 1360; d += 10) {
      const h = surfaceHeight(EYE.x + sx * d, EYE.z + cz * d).y
      if (Number.isFinite(h)) slope = Math.max(slope, (h - EYE.y) / d)
    }
    const skyline = EYE.y + slope * at.distance
    const hips = at.y + HIPS
    assert.ok(hips < skyline + 40, `t ${t}: hips ${hips.toFixed(0)} vs skyline ${skyline.toFixed(0)}`)
    assert.ok(at.y + 480 > skyline + 150, `t ${t}: shows above the ridge`)
    assert.ok(at.distance > 1200 && at.distance < 1400)
  }
  // Hidden, it is far below the ridge.
  const hidden = placeAt(10)
  assert.ok(hidden.y + 520 < hidden.ground, 'under the ridge while hidden')
})

test('its forest grows out of the upper faces, none underneath', () => {
  const g = new T.SphereGeometry(100, 32, 24)
  const f = forestOn(g, 400, 9)
  const all = [...f.cedar, ...f.broad]
  assert.ok(all.length > 300, `${all.length} trees`)
  assert.ok(f.cedar.length > 40 && f.broad.length > 20, 'both stands')
  for (const tree of all) {
    assert.ok(tree.at.y / 100 > -.3, 'not on the underside')
    assert.ok(Math.abs(tree.grow.length() - 1) < 1e-6)
    assert.ok(tree.height > 5 && tree.height < 40)
  }
  const up = all.filter(t => t.at.y > 50).length, side = all.filter(t => Math.abs(t.at.y) < 20).length
  assert.ok(up > side, 'denser on top than on the flanks')
  // Deterministic.
  assert.deepEqual(forestOn(g, 50, 3).cedar.map(t => t.at.x), forestOn(g, 50, 3).cedar.map(t => t.at.x))
})
