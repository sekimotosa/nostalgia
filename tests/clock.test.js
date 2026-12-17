import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { setHours, day, dayUniforms, skyLut, sunDirection, onSun, CLOCK_RATE, START_HOURS } from '../src/render/time-of-day.js'
import { skyGrid, skyGridStart, skyGridStep, skyGridFinish, EL } from '../src/render/sky-model.js'

// The clock as it runs in play (render/daylight.js): setHours(h, false) once
// per frame, the watch forcing a jump in between.
const FPS = 60
const lut = () => Array.from(skyLut.image.data)
const creep = (h, frames) => { for (let f = 0; f < frames; f++) setHours(h, false) }

test('the sky grid split over frames equals the grid in one go', () => {
  const sun = [-.3, .2, .93]
  const whole = skyGrid(sun)
  for (const rows of [1, 3, 7]) {
    const job = skyGridStart(sun)
    let calls = 1
    while (!skyGridStep(job, rows)) calls++
    assert.equal(calls, Math.ceil(EL / rows))
    const split = skyGridFinish(job)
    assert.deepEqual(split.iso, whole.iso)
    assert.deepEqual(split.fwd, whole.fwd)
    assert.deepEqual(split.mean, whole.mean)
  }
})

test('a creeping clock bakes the same sky as the watch, a few rows per frame', () => {
  setHours(START_HOURS)
  const h = 15.5
  // The sun has moved well past the rebake threshold: a job starts.
  setHours(h, false)
  const before = lut()
  // One call starts the job; the rest finish it, a few rows each.
  creep(h, Math.ceil(EL / 3) - 2)
  assert.deepEqual(lut(), before, 'unfinished job leaves the sky alone')
  creep(h, 1)
  const crept = lut()
  assert.notDeepEqual(crept, before)
  setHours(h)
  assert.deepEqual(lut(), crept)
})

test('the watch mid-job wins: a stale job never lands', () => {
  setHours(START_HOURS)
  setHours(16, false)
  creep(16, 2)
  setHours(18.5)
  const watch = lut()
  // The clock goes on creeping from the watch's time.
  creep(18.5, 3 * EL)
  assert.deepEqual(lut(), watch)
})

test('listeners hear of the creeping sun now and then, not every frame', () => {
  setHours(14)
  let heard = 0
  onSun(() => heard++)
  let h = 14
  // One real minute of play.
  for (let f = 0; f < FPS * 60; f++) setHours(h += CLOCK_RATE / FPS / 3600, false)
  assert.ok(heard >= 10 && heard <= 60, `heard ${heard} times in a minute`)
  // The watch always tells, even to the same time (caches redraw at once).
  heard = 0
  setHours(h)
  assert.equal(heard, 1)
})

test('day to dusk and back: the noon look returns exactly, nothing sticks', () => {
  setHours(19.3)
  assert.equal(day.dusk, 1)
  assert.ok(day.gain > 1)
  setHours(START_HOURS)
  assert.equal(day.dusk, 0)
  assert.equal(day.gain, 1)
  assert.deepEqual(dayUniforms.daySun.value.toArray(), [1, 1, 1])
  assert.deepEqual(dayUniforms.daySky.value.toArray(), [1, 1, 1, 0])
  const tuned = lut()
  // Again, the long way: creep through the sunset and back by the watch.
  setHours(18.6)
  let h = 18.6, dusk = day.dusk
  for (let f = 0; f < 4000; f++) {
    // Sped up 30× so the test stays short; the sky jobs still finish.
    setHours(h += 30 * CLOCK_RATE / FPS / 3600, false)
    assert.ok(day.dusk >= dusk, 'the lamps never flicker off on the way down')
    dusk = day.dusk
    for (const v of [...dayUniforms.daySun.value.toArray(), ...dayUniforms.daySky.value.toArray(), day.gain])
      assert.ok(Number.isFinite(v) && v >= 0)
  }
  assert.ok(day.dusk > .9 && sunDirection.y < 0)
  setHours(START_HOURS)
  assert.deepEqual(lut(), tuned)
  assert.equal(day.gain, 1)
})

test('deep night: the creeping clock leaves the sky alone, and twilight rebakes it', () => {
  setHours(22)
  const night = lut()
  let h = 22
  // Half an hour of clock, sped up: no sky job in deep night.
  for (let f = 0; f < 600; f++) setHours(h += 30 * CLOCK_RATE / FPS / 3600, false)
  assert.deepEqual(lut(), night)
  // Into the dawn twilight by creeping: the sky changes again.
  setHours(3.9)
  const before = lut()
  h = 3.9
  for (let f = 0; f < 1200; f++) setHours(h += 30 * CLOCK_RATE / FPS / 3600, false)
  assert.notDeepEqual(lut(), before)
  setHours(START_HOURS)
})
