import * as T from 'three'
import { farShadowUniforms, farShadowGLSL } from './far-shadow.js'

// One hook for everything that modulates direct sunlight per world position:
// cloud shadows (render/clouds*) and underwater caustics (water/caustics*).
// Every built-in lit material multiplies the sun (directional light 0) by
// sunMask(vSunWorld). Custom ShaderMaterials paste `sunMaskGLSL` into their
// fragment shader, pass world position themselves, and spread `sunUniforms`
// into their uniforms.
//
// Owners fill their own chunk and uniforms before the first frame:
//   registerSunMask('cloud', glslReturningFloat_named_cloudMask, {uniforms})
//   registerSunMask('caustics', glsl_named_causticMask, {uniforms})
// A chunk must define `float <name>Mask(vec3 p)` (p in world space, metres).
// Optional additive part: registerSunMask('glow', glsl) defining
// `float glowLight(vec3 p, vec3 n)` (world position and normal), the extra
// diffuse irradiance as a fraction of the sun's, e.g. light thrown up by water.
// It may call the cloud and caustics chunks, which come first.

export const sunUniforms = { sunMaskOn: { value: 1 }, ...farShadowUniforms }
const parts = { walker: 'float walkerMask(vec3 p){return 1.;}', cloud: 'float cloudMask(vec3 p){return 1.;}', caustics: 'float causticsMask(vec3 p){return 1.;}', glow: 'float glowLight(vec3 p,vec3 n){return 0.;}' }

export function registerSunMask(name, glsl, uniforms = {}) {
  if (!(name in parts)) throw new Error('unknown sun mask ' + name)
  parts[name] = glsl
  Object.assign(sunUniforms, uniforms)
}

// Assembled lazily: owners may register after this module loads.
export function sunMaskGLSL(receiveWalker=true) {
  const decl = Object.entries(sunUniforms).map(([k, u]) => `uniform ${u.glsl ?? glslType(u.value)} ${k};`).join('\n')
  return `${decl}\n${parts.cloud}\n${parts.caustics}\n${receiveWalker?parts.walker:'float walkerMask(vec3 p){return 1.;}'}\nfloat sunMask(vec3 p){ if(sunMaskOn<.5) return 1.; return cloudMask(p)*causticsMask(p)*walkerMask(p); }\n${parts.glow}\nfloat sunGlow(vec3 p,vec3 n){ if(sunMaskOn<.5) return 0.; return glowLight(p,n); }\n${farShadowGLSL}\n`
}

function glslType(v) {
  if (typeof v === 'number') return 'float'
  if (v?.isVector2) return 'vec2'
  if (v?.isVector3 || v?.isColor) return 'vec3'
  if (v?.isVector4) return 'vec4'
  if (v?.isMatrix4) return 'mat4'
  if (v?.isMatrix3) return 'mat3'
  if (v?.isTexture) return v.isData3DTexture ? 'sampler3D' : 'sampler2D'
  throw new Error('sun mask uniform type')
}

// Patch built-in chunks once. Material programs are compiled at first render,
// after every module has registered, so the assembled GLSL is complete.
// Materials that were never patched keep the sun unmodified.
const FALLBACK = 'float sunMask(vec3 p){return 1.;} float sunGlow(vec3 p,vec3 n){return 0.;} float farShadow(vec3 p,vec3 n){return 1.;} /*sun-mask*/'
let patched = false
export function installSunMask(scene) {
  if (!patched) {
    patched = true
    const C = T.ShaderChunk
    C.common = C.common + '\nvarying vec3 vSunWorld;\n'
    C.worldpos_vertex = `
      vec4 worldPosition = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        worldPosition = batchingMatrix * worldPosition;
      #endif
      #ifdef USE_INSTANCING
        worldPosition = instanceMatrix * worldPosition;
      #endif
      worldPosition = modelMatrix * worldPosition;
      vSunWorld = worldPosition.xyz;
    `
    const anchor = 'getDirectionalLightInfo( directionalLight, directLight );'
    if (!C.lights_fragment_begin.includes(anchor)) throw new Error('three.js lights chunk changed')
    C.lights_fragment_begin = C.lights_fragment_begin.replace(anchor, anchor + '\n\t\t#if UNROLLED_LOOP_INDEX == 0\n\t\tdirectLight.color *= sunMask( vSunWorld );\n		if ( receiveShadow ) directLight.color *= farShadow( vSunWorld, inverseTransformDirection( geometryNormal, viewMatrix ) );\n\t\t#endif')
    C.lights_fragment_begin += `
      #if NUM_DIR_LIGHTS > 0
      { float glow = sunGlow( vSunWorld, inverseTransformDirection( geometryNormal, viewMatrix ) );
        if ( glow > 0. ) reflectedLight.indirectDiffuse += glow * directionalLights[ 0 ].color * BRDF_Lambert( material.diffuseColor ); }
      #endif
    `
    C.lights_pars_begin = C.lights_pars_begin + '\n' + FALLBACK + '\n'
    // Sliver triangles at MSAA edges evaluate the shader outside the triangle.
    // Extrapolated varyings can produce huge negative or NaN radiance there,
    // which bloom then spreads into black and white blocks (and the lighting
    // probe spreads valley-wide). Light is never negative.
    const out = 'gl_FragColor = vec4( outgoingLight, diffuseColor.a );'
    if (!C.opaque_fragment.includes(out)) throw new Error('three.js opaque chunk changed')
    C.opaque_fragment = C.opaque_fragment.replace(out,
      'outgoingLight = clamp( outgoingLight, 0., 6e4 );\nif ( any( isnan( outgoingLight ) ) ) outgoingLight = vec3( 0. );\n' + out)
  }
  // Built-in lit materials receive the shared uniform objects by reference.
  const seen = new Set()
  scene.traverse(o => {
    for (const m of [o.material].flat()) {
      if (!m || seen.has(m) || m.isShaderMaterial) continue
      if (!(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial)) continue
      seen.add(m)
      const previous = m.onBeforeCompile
      // Keep each material's own program identity: the wrapper's source is shared.
      const ownKey = m.customProgramCacheKey !== T.Material.prototype.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : null
      const prevSource = previous ? previous.toString() : ''
      m.customProgramCacheKey = () => (ownKey ? ownKey() : prevSource) + '|sunmask'+(m.userData.walker?'|body':'')
      m.onBeforeCompile = (shader, renderer) => {
        // Includes are still unresolved here, so resolve this one with the real mask.
        shader.fragmentShader = shader.fragmentShader.replace('#include <lights_pars_begin>',
          T.ShaderChunk.lights_pars_begin.replace(FALLBACK, sunMaskGLSL(!m.userData.walker)))
        Object.assign(shader.uniforms, sunUniforms)
        previous?.call(m, shader, renderer)
      }
      m.needsUpdate = true
    }
  })
}
