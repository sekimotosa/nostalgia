import * as T from 'three'
import { DETAIL } from './layers.js'

// The sun's shadow map follows the eye and covers about ±30 m. Beyond it the
// houses, eaves, trees and walls seen across the paddies used to be fully
// sunlit. The sun is fixed at 1 PM and the hamlet is static, so one wide map
// is rendered once and used only where the near map does not reach.
export const FAR_SPAN = 230
const CENTER = new T.Vector3(0, 0, -6)

export const farShadowUniforms = {
  farSunDepth: { value: null, glsl: 'highp sampler2DShadow' },
  farSunMatrix: { value: new T.Matrix4() },
  nearSunMatrix: { value: new T.Matrix4() },
  farSunTexel: { value: 0 },
  farSunOn: { value: 0 }
}

// p and n in world space. Fades in at the edge of the near map's square.
export const farShadowGLSL = /*glsl*/`
  float farShadow(vec3 p, vec3 n){
    if(farSunOn<.5) return 1.;
    vec3 near=(nearSunMatrix*vec4(p,1.)).xyz;
    float edge=max(abs(near.x-.5),abs(near.y-.5));
    float w=(near.z>=1.||near.z<=0.)?1.:smoothstep(.41,.49,edge);
    if(w<=0.) return 1.;
    vec3 q=(farSunMatrix*vec4(p+n*(1.6*farSunTexel),1.)).xyz;
    if(q.x<=0.||q.y<=0.||q.x>=1.||q.y>=1.||q.z>=1.) return 1.;
    q.z-=.00012;
    vec2 px=.75/vec2(textureSize(farSunDepth,0));
    float s=.25*(texture(farSunDepth,q+vec3(px,0.))+texture(farSunDepth,q-vec3(px,0.))+
      texture(farSunDepth,q+vec3(px.x,-px.y,0.))+texture(farSunDepth,q-vec3(px.x,-px.y,0.)));
    return mix(1.,.025+.975*s,w);
  }
`

export function makeFarShadow(ctx, sun) {
  const { renderer, scene, camera } = ctx
  const size = ctx.low ? 2048 : 3072
  const light = new T.DirectionalLight(0xffffff, 0)
  light.name = '遠景の日差し'
  light.castShadow = true
  const shadow = light.shadow
  shadow.mapSize.set(size, size)
  const half = FAR_SPAN / 2
  Object.assign(shadow.camera, { left: -half, right: half, bottom: -half, top: half, near: 1, far: 420 })
  shadow.camera.updateProjectionMatrix()
  shadow.camera.layers.enable(DETAIL)
  shadow.autoUpdate = false
  farShadowUniforms.farSunTexel.value = FAR_SPAN / size
  farShadowUniforms.nearSunMatrix.value = sun.shadow.matrix
  const pixel = new T.WebGLRenderTarget(1, 1)
  const stage = new T.Scene()
  const trigger = new T.Mesh(new T.PlaneGeometry(1e-4, 1e-4), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }))
  trigger.frustumCulled = false
  stage.add(trigger)

  function render(direction) {
    light.position.copy(CENTER).addScaledVector(direction, 200)
    light.target.position.copy(CENTER)
    light.updateMatrixWorld()
    light.target.updateMatrixWorld()
    scene.updateMatrixWorld()
    // Vegetation beds switch their casting off with distance from the eye
    // (grove/materials.js). Every one of them belongs in the wide map.
    const restore = []
    scene.traverse(o => {
      if (o.isMesh && !o.castShadow && o.userData.castsFar) { restore.push(o); o.castShadow = true }
    })
    // WebGLShadowMap needs the renderer's per-frame state, which exists only
    // inside renderer.render. Trigger it from a one-pixel pass.
    const map = renderer.shadowMap, pending = map.needsUpdate
    const target = renderer.getRenderTarget()
    trigger.onBeforeRender = () => {
      shadow.needsUpdate = map.needsUpdate = true
      map.render([light], scene, camera)
    }
    renderer.setRenderTarget(pixel)
    renderer.render(stage, camera)
    renderer.setRenderTarget(target)
    map.needsUpdate = pending
    for (const o of restore) o.castShadow = false
    farShadowUniforms.farSunMatrix.value.copy(shadow.matrix)
    farShadowUniforms.farSunDepth.value = shadow.map.depthTexture
    farShadowUniforms.farSunOn.value = 1
    stage.remove(trigger)
    pixel.dispose()
  }
  return { render, light }
}
