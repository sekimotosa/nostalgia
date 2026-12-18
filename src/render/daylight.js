import { DETAIL, reflecting } from './layers.js'
import * as T from 'three'
import { makeSky, sunDirection } from './sky.js'
import { makeFarShadow } from './far-shadow.js'
import { onSun, setHours, day, dayUniforms, CLOCK_RATE, DEEP_NIGHT } from './time-of-day.js'
import { capSamples, frontVisible } from './mirror-faces.js'

// How grey the day is, 0..1, from the weather (render/weather.js, owned
// elsewhere, reached only through ctx.weather so this works before or
// without it): overcast, and rain, which comes under cloud of its own.
export function greyness(weather) {
  const v = x => { const n = Number(x?.value); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0 }
  return Math.max(v(weather?.overcast), .9 * v(weather?.rain))
}
// Under a grey sky the direct sun is all but gone and the sky light turns a
// flat, slightly cool grey and a little stronger (the cloud deck glows).
const OVERCAST = { sun: .9, fill: .3, env: .2, grey: .65 }

export async function daylight(ctx) {
  const { scene, camera, renderer } = ctx
  // Synchronous part first: the cloud shadow mask must exist before other shaders.
  const clouds = makeSky(ctx)
  const sun = new T.DirectionalLight(0xfff1d9, 4.4)
  sun.name = '夏の日差し'
  const fill = new T.HemisphereLight(0xc8ddff, 0xc6a978, .82)
  scene.add(fill, sun, sun.target)
  scene.fog = new T.FogExp2(new T.Color(.423,.592,.82), .00386)
  // Values tuned at 13:00; the clock scales them (render/time-of-day.js).
  const base = { sun: new T.Color(0xfff1d9), sky: new T.Color(0xc8ddff), ground: new T.Color(0xc6a978), fog: scene.fog.color.clone() }
  const sunLevel = 4.65, fillLevel = .79, envLevel = .385
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  sun.castShadow = true
  const shadow = sun.shadow
  ctx.sunShadow = shadow
  const res = ctx.low ? 2048 : 4096
  shadow.mapSize.set(res, res)
  Object.assign(shadow.camera, { left:-30, right:30, bottom:-30, top:30, near:1, far:125 })
  shadow.camera.updateProjectionMatrix()
  shadow.camera.layers.enable(DETAIL)
  shadow.radius = ctx.low ? 1.03 : 1.52
  shadow.normalBias = ctx.low ? .017 : .009
  shadow.bias = -.000055
  shadow.intensity = .975
  const farShadow = makeFarShadow(ctx, sun)
  // Sun-dependent caches. 'all' after the watch was set: redraw everything at
  // once. While the clock runs, the static shadow maps and the lighting probe
  // are redrawn one per frame once the sun has moved far enough.
  const baked = new T.Vector3(), stale = []
  let jump = true
  const skyColor = new T.Color(), grey = new T.Color()
  onSun(d => {
    sun.color.copy(base.sun).multiply(d.sunColor)
    skyColor.copy(base.sky).multiply(d.skyTint)
    fill.color.copy(skyColor)
    fill.groundColor.copy(base.ground).multiplyScalar(d.ground)
    scene.fog.color.copy(base.fog).multiply(d.hazeTint)
  })
  ctx.setHours = hours => { setHours(hours); jump = true }
  // Something besides the sun changed what the probe sees (the dusk lamps
  // joined, render/lamps.js): rebake it, one face per frame like the clock.
  ctx.refreshProbe = () => { if (!stale.includes('probe')) stale.push('probe') }
  ctx.day = day
  await clouds.ready
  let lastShadow = -Infinity, lastProbe = -Infinity, initialized = false
  // Shadow maps already drawn with the sun down (see update).
  let farSettled = false, nearSettled = false
  const view = new T.Vector3()
  const center = new T.Vector3()
  // Keep the orange mirror housing and its brackets out of the shared
  // lighting probe. Otherwise wet surfaces throughout the valley reflect it.
  const probe = new T.CubeCamera(.62, camera.far, new T.WebGLCubeRenderTarget(ctx.low?128:256, {
    type: ctx.hdrType, generateMipmaps:true, minFilter:T.LinearMipmapLinearFilter
  }))

  const mirrorFrustum=new T.Frustum(), cameraVP=new T.Matrix4()
  // The cap's world points and normals, once (the mirror never moves).
  let capMesh = null, cap = null
  const capOf = mesh => mesh === capMesh ? cap : (capMesh = mesh, cap = capSamples(mesh))
  const waterPlanes = () => [ctx.water?.river?.plane, ctx.water?.rain?.plane].filter(Boolean)
  reflecting(probe)
  // One generator for the whole session, refilling one target: re-baking as
  // the sun moves compiles no shaders and allocates nothing.
  const pmrem = new T.PMREMGenerator(renderer)
  let environment = null, face = 6, baking = false
  // One refresh draws the probe's six faces once. The mirror reflects them
  // directly; after a bake request they also become the valley's diffuse
  // irradiance and roughness-filtered specular environment. 'now' draws all
  // six at once (start, watch, captures); otherwise one face per frame, so no
  // single frame pays for six views of the valley.
  function capture(now, bake) {
    const mirror = ctx.reflector
    if (now || face === 6) {
      if (mirror) {
        mirror.getWorldPosition(probe.position)
        probe.position.addScaledVector(mirror.getWorldDirection(view),.2)
        if (mirror.material.envMap !== probe.renderTarget.texture) {
          mirror.material.envMap = probe.renderTarget.texture
          mirror.material.envMapIntensity = .98
          mirror.material.needsUpdate = true
        }
      } else probe.position.set(.6,2.45,-3)
      probe.updateMatrixWorld()
      face = 0
    }
    baking ||= bake
    if (mirror) mirror.visible = false
    // Don't feed the cubemap back into itself.
    scene.environment = null
    if (now) {
      probe.update(renderer, scene)
      face = 6
    } else {
      const target = renderer.getRenderTarget(), side = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel()
      // Mipmaps once, with the last face (as CubeCamera.update does).
      probe.renderTarget.texture.mipmapsAutoUpdate = face === 5
      renderer.setRenderTarget(probe.renderTarget, face)
      renderer.render(scene, probe.children[face++])
      probe.renderTarget.texture.mipmapsAutoUpdate = true
      renderer.setRenderTarget(target, side, level)
    }
    if (face === 6) {
      // The mirror's MeshStandardMaterial re-filters the cube only when asked
      // (probe.update asks; the face-by-face path must ask too).
      probe.renderTarget.texture.needsPMREMUpdate = true
      if (baking) {
        environment = pmrem.fromCubemap(probe.renderTarget.texture, environment)
        baking = false
      }
    }
    scene.environment = environment.texture
    if (mirror) mirror.visible = true
  }

  function update(t, dt) {
    // Cloud shade is per fragment (sunmask.js); ctx.sunlight is the sun seen from the eye.
    const visible = clouds.update(t, !initialized || dt<=0)
    ctx.sunlight.value = T.MathUtils.lerp(ctx.sunlight.value, visible, initialized && dt>0 ? 1-Math.exp(-4*dt) : 1)
    // Natural passage of time (not in captures, which stay deterministic).
    if (initialized && dt > 0 && !ctx.frozenClock) setHours(day.hours + dt * CLOCK_RATE / 3600, false)
    // Weather: intensities and the uniform only, every frame and cheap. The
    // shadow maps and the probe keep their geometry (the sun has not moved).
    const o = greyness(ctx.weather)
    sun.intensity = sunLevel * (1 - OVERCAST.sun * o)
    fill.intensity = fillLevel * (1 + OVERCAST.fill * o)
    scene.environmentIntensity = envLevel * (1 + OVERCAST.env * o)
    const l = .2126 * skyColor.r + .7152 * skyColor.g + .0722 * skyColor.b
    fill.color.copy(skyColor).lerp(grey.setRGB(l * .96, l, l * 1.06), OVERCAST.grey * o)
    // Shaders that light by the sun themselves (ridges, water glints) read
    // daySun: the clock sets it from day.sunColor, the weather scales it.
    dayUniforms.daySun.value.set(day.sunColor.r, day.sunColor.g, day.sunColor.b).multiplyScalar(1 - OVERCAST.sun * o)
    // Once the sun is down (day.sunColor is exactly 0 below ~-.6°) the sun's
    // shadow maps light nothing: sunmask.js, water/sun.js and ridges.js scale
    // them by its colour, and glowLight is a fraction of it. The impostor
    // forest's haze does read its mask (ridgeAir, ±16%), so the maps are not
    // left at a daytime state: each is drawn once in the dark (as before) and
    // then kept while the clock creeps or the eye moves. Setting the watch
    // still redraws everything, so captures match; the first light after
    // that redraws them all at once.
    const dark = !day.sunColor.r && !day.sunColor.g && !day.sunColor.b
    const dawn = !dark && farSettled
    if (!dark) farSettled = nearSettled = false
    const sunMoved = 1 - baked.dot(sunDirection)
    // In deep night nothing the probe sees changes with the sun.
    const night = baked.y < DEEP_NIGHT && sunDirection.y < DEEP_NIGHT
    if (jump || dawn || (!stale.length && sunMoved > 2e-5 && !night)) {
      // .36° ≈ 2e-5 in 1-cos. Redraw both static maps and the probe.
      baked.copy(sunDirection)
      stale.length = 0
      if (jump || !farSettled) { stale.push('far', 'wide'); farSettled = dark }
      stale.push('probe')
    }

    const focus = sun.target.position
    camera.getWorldDirection(view)
    center.copy(camera.position).addScaledVector(view,7)
    center.y = 1
    if (jump || !initialized || dawn || !nearSettled && (center.distanceToSquared(focus)>36 || t-lastShadow > (ctx.low ? 1.8 : .16))) {
      const pitch = 60/res
      // Keep changes to the shadow projection aligned to whole texels.
      const inv = shadow.camera.quaternion.clone().invert()
      if (!initialized) {
        sun.position.copy(sunDirection).multiplyScalar(66)
        shadow.camera.position.copy(sun.position)
        shadow.camera.lookAt(0,0,0)
        inv.copy(shadow.camera.quaternion).invert()
      }
      focus.copy(center).applyQuaternion(inv).multiplyScalar(1/pitch).round().multiplyScalar(pitch)
        .applyQuaternion(shadow.camera.quaternion)
      sun.position.copy(focus).addScaledVector(sunDirection,66)
      renderer.shadowMap.needsUpdate = true
      lastShadow = t
      nearSettled = dark
    }
    // The probe is baked last, after the shadow maps it sees.
    const now = jump || !initialized || dt <= 0
    let bake = !initialized
    for (const which of now ? stale.splice(0) : stale.splice(0, 1))
      which === 'probe' ? bake = true : farShadow.render(sunDirection, which)
    jump = false
    // A bake starts a fresh refresh, so every face sees the new shadow maps.
    if (bake) face = 6
    // A visible mirror refreshes on its own timer; a bake refreshes it as well.
    // The timer needs the mirror's face in view (directly or in the river or
    // puddle sheets): from behind only the back of the cap shows (about a
    // third of the views that have it in the frustum). Bakes (sun, weather,
    // lamps) still redraw it from anywhere; the paddy reads the same cube and
    // already waits for them whenever the mirror is off screen. Captures
    // ('now') draw it as before, so stills do not depend on the order.
    if (face < 6 && !now) capture(false, false)
    else if (face < 6 || bake || ctx.reflector && (t-lastProbe>(ctx.low ? 4 : .78) || t<lastProbe) &&
        mirrorFrustum.setFromProjectionMatrix(cameraVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)).intersectsObject(ctx.reflector) &&
        (now || frontVisible(capOf(ctx.reflector), camera.position.x, camera.position.y, camera.position.z, waterPlanes(), .1))) {
      capture(now, bake)
      lastProbe = t
    }
    initialized = true
  }
  return { update, sun, fill, probe, farShadow }
}
