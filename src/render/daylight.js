import { DETAIL, reflecting } from './layers.js'
import * as T from 'three'
import { makeSky, sunDirection } from './sky.js'
import { makeFarShadow } from './far-shadow.js'

export async function daylight(ctx) {
  const { scene, camera, renderer } = ctx
  // Synchronous part first: the cloud shadow mask must exist before other shaders.
  const clouds = makeSky(ctx)
  const sun = new T.DirectionalLight(0xfff1d9, 4.4)
  sun.name = '十三時の日差し'
  const fill = new T.HemisphereLight(0xc8ddff, 0xc6a978, .82)
  scene.add(fill, sun, sun.target)
  scene.fog = new T.FogExp2(new T.Color(.423,.592,.82), .00386)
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
  await clouds.ready
  let lastShadow = -Infinity, lastProbe = -Infinity, initialized = false
  const view = new T.Vector3()
  const center = new T.Vector3()
  // Keep the orange mirror housing and its brackets out of the shared
  // lighting probe. Otherwise wet surfaces throughout the valley reflect it.
  const probe = new T.CubeCamera(.62, camera.far, new T.WebGLCubeRenderTarget(ctx.low?128:256, {
    type: ctx.hdrType, generateMipmaps:true, minFilter:T.LinearMipmapLinearFilter
  }))

  const mirrorFrustum=new T.Frustum(), cameraVP=new T.Matrix4()
  reflecting(probe)
  function capture() {
    const mirror = ctx.reflector
    if (mirror) {
      mirror.visible = false
      mirror.getWorldPosition(probe.position)
      probe.position.addScaledVector(mirror.getWorldDirection(view),.2)
    } else probe.position.set(.6,2.45,-3)
    // Don't feed the cubemap back into itself. The first capture also bakes
    // off-screen diffuse irradiance and a roughness-filtered specular environment.
    const old = scene.environment
    scene.environment = null
    probe.update(renderer, scene)
    if (!initialized) {
      const pmrem = new T.PMREMGenerator(renderer)
      const field = pmrem.fromCubemap(probe.renderTarget.texture)
      scene.environment = field.texture
      pmrem.dispose()
      if (mirror) {
        mirror.material.envMap = probe.renderTarget.texture
        mirror.material.envMapIntensity = .98
        mirror.material.needsUpdate = true
      }
      initialized = true
    } else scene.environment = old
    if (mirror) mirror.visible = true
  }

  function update(t, dt) {
    // Cloud shade is per fragment (sunmask.js); ctx.sunlight is the sun seen from the eye.
    const visible = clouds.update(t, !initialized || dt<=0)
    ctx.sunlight.value = T.MathUtils.lerp(ctx.sunlight.value, visible, initialized && dt>0 ? 1-Math.exp(-4*dt) : 1)
    sun.intensity = 4.65
    fill.intensity = .79
    scene.environmentIntensity = .385

    const focus = sun.target.position
    camera.getWorldDirection(view)
    center.copy(camera.position).addScaledVector(view,7)
    center.y = 1
    if (!initialized || center.distanceToSquared(focus)>36 || t-lastShadow > (ctx.low ? 1.8 : .16)) {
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
      if (!initialized) farShadow.render(sunDirection)
      lastShadow = t
    }
    const visibleMirror = ctx.reflector && mirrorFrustum.setFromProjectionMatrix(cameraVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)).intersectsObject(ctx.reflector)
    if (!initialized || visibleMirror && (t-lastProbe>(ctx.low ? 4 : .78) || t<lastProbe)) {
      capture()
      lastProbe = t
    }
  }
  return { update, sun, fill, probe }
}
