import * as T from 'three'
import { DETAIL } from './layers.js'

// The sun's shadow map follows the eye and covers about ±30 m. Beyond it two
// static maps take over, each rendered only when the sun moves (clock):
//   far:  the valley floor, 230 m square, everything that casts (houses,
//         eaves, trees, walls seen across the paddies);
//   wide: the ridges and the impostor forest, 2.9 km square, so the forest
//         shades the mountainside and, late in the day, the mountains shade
//         the valley. Only meshes flagged userData.castsWide cast into it.
// Each map's orthographic box is fitted around its world box as seen from
// the sun, so a low sun keeps the full resolution.
export const FAR_SPAN = 230
export const WIDE_SPAN = 2900
const FAR_BOX = new T.Box3(new T.Vector3(-FAR_SPAN / 2, -8, -6 - FAR_SPAN / 2), new T.Vector3(FAR_SPAN / 2, 45, -6 + FAR_SPAN / 2))
const WIDE_BOX = new T.Box3(new T.Vector3(-WIDE_SPAN / 2, -12, -WIDE_SPAN / 2), new T.Vector3(WIDE_SPAN / 2, 520, WIDE_SPAN / 2))

export const farShadowUniforms = {
  farSunDepth: { value: null, glsl: 'highp sampler2DShadow' },
  farSunMatrix: { value: new T.Matrix4() },
  nearSunMatrix: { value: new T.Matrix4() },
  // texel (m), depth bias (depth units), on
  farSunInfo: { value: new T.Vector3() },
  wideSunDepth: { value: null, glsl: 'highp sampler2DShadow' },
  wideSunMatrix: { value: new T.Matrix4() },
  wideSunInfo: { value: new T.Vector3() }
}

// For custom shaders that do not go through sunmask.js.
export const farShadowDeclGLSL = /*glsl*/`
  uniform highp sampler2DShadow farSunDepth, wideSunDepth;
  uniform mat4 farSunMatrix, nearSunMatrix, wideSunMatrix;
  uniform vec3 farSunInfo, wideSunInfo;
`

// p and n in world space. The far map fades in at the edge of the near map's
// square; the wide map at the edge of the far map's.
export const farShadowGLSL = /*glsl*/`
  // soft: four filtered taps; otherwise one (the wide map's texel is far
  // below a pixel where it is used, and each tap is already a 2×2 compare).
  float staticShadow(highp sampler2DShadow map, mat4 m, vec3 info, vec3 p, vec3 n, bool soft, out float inside){
    inside=0.;
    if(info.z<.5) return 1.;
    vec3 q=(m*vec4(p+n*(1.6*info.x),1.)).xyz;
    if(q.x<=0.||q.y<=0.||q.x>=1.||q.y>=1.||q.z>=1.) return 1.;
    inside=1.-smoothstep(.45,.5,max(abs(q.x-.5),abs(q.y-.5)));
    q.z-=info.y;
    if(!soft) return texture(map,q);
    vec2 px=.75/vec2(textureSize(map,0));
    return .25*(texture(map,q+vec3(px,0.))+texture(map,q-vec3(px,0.))+
      texture(map,q+vec3(px.x,-px.y,0.))+texture(map,q-vec3(px.x,-px.y,0.)));
  }
  float farShadow(vec3 p, vec3 n){
    vec3 near=(nearSunMatrix*vec4(p,1.)).xyz;
    float edge=max(abs(near.x-.5),abs(near.y-.5));
    float w=(near.z>=1.||near.z<=0.)?1.:smoothstep(.41,.49,edge);
    if(w<=0.) return 1.;
    float inFar, inWide;
    float s=staticShadow(farSunDepth,farSunMatrix,farSunInfo,p,n,true,inFar);
    if(inFar<1.) s=mix(staticShadow(wideSunDepth,wideSunMatrix,wideSunInfo,p,n,false,inWide),s,inFar);
    return mix(1.,.025+.975*s,w);
  }
`

// Fit an orthographic shadow camera around a world box seen along `direction`.
function fit(light, box, direction) {
  const c = box.getCenter(new T.Vector3())
  const reach = box.getSize(new T.Vector3()).length()
  light.position.copy(c).addScaledVector(direction, reach)
  light.target.position.copy(c)
  light.updateMatrixWorld()
  light.target.updateMatrixWorld()
  const cam = light.shadow.camera
  cam.position.copy(light.position)
  cam.lookAt(c)
  cam.updateMatrixWorld()
  const inv = cam.matrixWorldInverse.copy(cam.matrixWorld).invert()
  const lo = new T.Vector3(Infinity, Infinity, Infinity), hi = new T.Vector3(-Infinity, -Infinity, -Infinity), v = new T.Vector3()
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv)
    lo.min(v); hi.max(v)
  }
  Object.assign(cam, { left: lo.x, right: hi.x, bottom: lo.y, top: hi.y, near: Math.max(.5, -hi.z - 2), far: -lo.z + 2 })
  cam.updateProjectionMatrix()
  return { texel: Math.max(hi.x - lo.x, hi.y - lo.y) / light.shadow.mapSize.x, depth: cam.far - cam.near }
}

export function makeFarShadow(ctx, sun) {
  const { renderer, scene, camera } = ctx
  farShadowUniforms.nearSunMatrix.value = sun.shadow.matrix
  const maps = {
    far: { box: FAR_BOX, size: ctx.low ? 2048 : 3072, depthBias: .25, prefix: 'far', pick: o => o.castShadow || o.userData.castsFar },
    wide: { box: WIDE_BOX, size: ctx.low ? 1536 : 2048, depthBias: 3, prefix: 'wide', pick: o => o.userData.castsWide }
  }
  for (const m of Object.values(maps)) {
    const light = m.light = new T.DirectionalLight(0xffffff, 0)
    light.name = m.prefix === 'far' ? '遠景の日差し' : '山並みの日差し'
    light.castShadow = true
    light.shadow.mapSize.set(m.size, m.size)
    light.shadow.camera.layers.enable(DETAIL)
    light.shadow.autoUpdate = false
  }
  const pixel = new T.WebGLRenderTarget(1, 1)
  const stage = new T.Scene()
  const trigger = new T.Mesh(new T.PlaneGeometry(1e-4, 1e-4), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }))
  trigger.frustumCulled = false
  stage.add(trigger)

  // Render one map. which: 'far' | 'wide'.
  function render(direction, which) {
    const m = maps[which], light = m.light
    const { texel, depth } = fit(light, m.box, direction)
    scene.updateMatrixWorld()
    // Each map has its own casters. Vegetation beds and impostor chunks switch
    // casting and visibility with distance from the eye; force what belongs.
    const restore = []
    scene.traverse(o => {
      if (!o.isMesh) return
      const cast = !!m.pick(o)
      const reveal = cast && !o.visible && (o.userData.castsFar || o.userData.castsWide)
      if (cast !== o.castShadow || reveal) {
        restore.push([o, o.castShadow, o.visible])
        o.castShadow = cast
        if (reveal) o.visible = true
      }
    })
    // WebGLShadowMap needs the renderer's per-frame state, which exists only
    // inside renderer.render. Trigger it from a one-pixel pass.
    const map = renderer.shadowMap, pending = map.needsUpdate
    const target = renderer.getRenderTarget()
    trigger.onBeforeRender = () => {
      light.shadow.needsUpdate = map.needsUpdate = true
      map.render([light], scene, camera)
    }
    renderer.setRenderTarget(pixel)
    renderer.render(stage, camera)
    renderer.setRenderTarget(target)
    map.needsUpdate = pending
    for (const [o, cast, visible] of restore) { o.castShadow = cast; o.visible = visible }
    const u = farShadowUniforms
    u[m.prefix + 'SunMatrix'].value.copy(light.shadow.matrix)
    u[m.prefix + 'SunDepth'].value = light.shadow.map.depthTexture
    u[m.prefix + 'SunInfo'].value.set(texel, m.depthBias / depth, 1)
  }
  return { render, maps }
}
