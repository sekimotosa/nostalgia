import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import * as T from 'three'
import { summerFactors, summerEnabled, makeDust, summerGLSL, makeSummerUniforms, dustSkyFade, DUST_SKY } from '../src/render/summer.js'

test('?summer=0 turns the summer look off; default is on', () => {
  assert.equal(summerEnabled(''), true)
  assert.equal(summerEnabled('?capture&quality=low'), true)
  assert.equal(summerEnabled('?summer=0'), false)
  assert.equal(summerEnabled('?x=1&summer=off'), false)
  const off = summerFactors({ enabled: false, sunY: .7 })
  for (const v of Object.values(off)) assert.equal(v, 0)
})

test('clear midday: full day and heat; no golden hour', () => {
  const f = summerFactors({ sunY: .7 })
  assert.ok(f.day > .99 && f.clear > .99)
  assert.ok(f.heat > .7, 'heat ' + f.heat)
  assert.equal(f.golden, 0)
  assert.ok(f.dust > .99)
})

test('overcast and rain take the summer away (ctx.weather uniforms or numbers)', () => {
  const cloudy = summerFactors({ sunY: .7, overcast: { value: .72 } })
  assert.ok(cloudy.day < .1, 'cloudy day ' + cloudy.day)
  assert.ok(cloudy.heat < .1 && cloudy.dust < .1)
  const rainy = summerFactors({ sunY: .7, overcast: { value: 1 }, rain: { value: 1 } })
  assert.equal(rainy.heat, 0)
  assert.equal(rainy.dust, 0)
  // Missing or broken weather counts as clear.
  assert.equal(summerFactors({ sunY: .7, overcast: { value: NaN } }).clear, 1)
  // Halfway through a change the weights move smoothly.
  const half = summerFactors({ sunY: .7, overcast: .4 })
  assert.ok(half.day > 0 && half.day < 1)
})

test('golden hour low sun; night has nothing; heat only with a high sun', () => {
  const evening = summerFactors({ sunY: .12 })
  assert.ok(evening.golden > .6, 'golden ' + evening.golden)
  assert.equal(evening.heat, 0)
  const night = summerFactors({ sunY: -.3, sunlight: 1 })
  assert.equal(night.day, 0); assert.equal(night.golden, 0); assert.equal(night.dust, 0)
  const morning = summerFactors({ sunY: .35 })
  assert.equal(morning.heat, 0)
})

test('strong wind thins the motes but leaves the light', () => {
  const calm = summerFactors({ sunY: .7 }), windy = summerFactors({ sunY: .7, wind: { value: 1 } })
  assert.ok(windy.dust < calm.dust && windy.dust > 0)
  assert.equal(windy.day, calm.day)
  assert.equal(windy.breeze, 1)
})

test('finish-pass GLSL declares its uniforms and functions', () => {
  const u = makeSummerUniforms()
  for (const k of Object.keys(u)) assert.ok(summerGLSL.includes('uniform ') && summerGLSL.includes(k), k)
  for (const fn of ['heatShimmer', 'summerSky', 'summerPrint']) assert.ok(summerGLSL.includes(fn))
  // Heat shimmer re-checks the depth where it samples (no near pixel pulled in).
  assert.match(summerGLSL, /linearDepth\(uv\+off\)/)
})

test('dust: world-space points on the eye layer, hidden until the sun shadow map exists', () => {
  const scene = new T.Scene()
  const low = makeDust({ scene, low: true }), high = makeDust({ scene: new T.Scene(), low: false })
  assert.ok(low.count < high.count && high.count <= 1200, 'a few hundred, not thousands')
  assert.ok(scene.children.includes(low.points))
  assert.equal(low.points.frustumCulled, false)
  const camera = new T.PerspectiveCamera(61, 16 / 9, .035, 1850)
  camera.updateProjectionMatrix()
  low.update({ camera, time: 1, weight: 1, breeze: 0, height: 540 })
  assert.equal(low.points.visible, false, 'no shadow map yet')
  const map = new T.DepthTexture(4, 4)
  const ctx = { scene: new T.Scene(), low: true, sunShadow: { map: { depthTexture: map }, matrix: new T.Matrix4(), bias: 0 } }
  const d = makeDust(ctx)
  d.update({ camera, time: 1, weight: 1, breeze: 0, height: 540 })
  assert.equal(d.points.visible, true)
  assert.equal(d.points.material.uniforms.dustShadow.value, map)
  d.update({ camera, time: 1, weight: 0, breeze: 0, height: 540 })
  assert.equal(d.points.visible, false, 'no sun, no motes')
})

test('dust: motes against the open midday sky fade; shade, eye level and low sun keep them', () => {
  // Midday, looking up past the mote into open sky: almost gone (not a star).
  assert.ok(dustSkyFade({ sunY: .8, rayY: .5, open: 1 }) <= .11)
  // Same ray, but canopy or eaves stand behind it (probes shaded): kept.
  assert.equal(dustSkyFade({ sunY: .8, rayY: .5, open: 0 }), 1)
  // At eye level or below (against land, trees, houses): kept.
  assert.equal(dustSkyFade({ sunY: .8, rayY: .02 }), 1)
  assert.equal(dustSkyFade({ sunY: .8, rayY: -.3 }), 1)
  // Golden hour backlight: low sun, the fade is off whatever the ray.
  assert.equal(dustSkyFade({ sunY: .15, rayY: .3 }), 1)
  // Smooth in both: no visible threshold while turning the head.
  let prev = 1
  for (let y = 0; y <= .5; y += .01) {
    const f = dustSkyFade({ sunY: .8, rayY: y })
    assert.ok(f <= prev + 1e-9 && prev - f < .08, 'ray ' + y)
    prev = f
  }
})

test('dust shader: the sky fade uses the same constants and the existing phase and wind', () => {
  const { vertexShader } = makeDust({ scene: new T.Scene(), low: true }).points.material
  const k = DUST_SKY
  assert.ok(vertexShader.includes(`smoothstep(${k.sunLo},${k.sunHi},sunDir.y)*smoothstep(${k.elLo},${k.elHi},ray.y)`))
  assert.ok(vertexShader.includes(`energy*=1.-${k.depth}*skyward*open`))
  // Probes of the same shadow map along the ray, only when the fade applies.
  assert.match(vertexShader, /if\(skyward>0\.&&energy>0\.\)/)
  assert.equal((vertexShader.match(/dustLit\(world\+ray\*/g) || []).length, 3)
  // Unchanged: Henyey-Greenstein phase and the wind drift.
  assert.ok(vertexShader.includes('pow(.2025/(1.3025-1.1*mu),1.5)'))
  assert.ok(vertexShader.includes('drift*dustTime'))
  for (const v of Object.values(k)) assert.match(v, /^\d*\.\d*$/, 'GLSL float literal ' + v)
})
