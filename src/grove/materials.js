import {
  DoubleSide, Mesh, MeshDepthMaterial, MeshLambertMaterial, MeshStandardMaterial,
  RepeatWrapping, RGBADepthPacking, ShaderChunk, SRGBColorSpace, TextureLoader, Vector2
} from 'three'
import { Batch } from './geometry.js'
import { sheen, skylight } from '../props/sheen.js'

// The alpha-tested shadow pass follows the same gust as the leaves.
const bend = /* glsl */ `
  #include <begin_vertex>
  float phase = position.x * .527 + position.z * .319 - summerTime * 1.66;
  float air = .64 + .36 * sin(.48 * phase - .26 * summerTime);
  float gust = sin(phase) + .33 * sin(phase * 2.57 - .62 * position.y);
  float flutter = sin(phase * 3.1 + dot(position.yz, vec2(6.4, 5.2)) - 1.73 * summerTime);
  transformed += vec3(gust, .13 * flutter, .30 * gust + .18 * flutter) * flex * air;
  // Strong wind pushes shoot tips downwind even between gusts. The stem
  // attachment has zero flex and stays anchored in the same place.
  transformed += vec3(.26 * flutter, -.23 * gust, 1.3 + 1.1 * gust + .4 * flutter) * flex * treeWind * air;
`

// Use Three's shadowed direct irradiance for leaf transmission. A thin leaf
// glows yellow-green when the observer looks back towards the light source.
const leafLighting = ShaderChunk.lights_lambert_pars_fragment.replace(
  'vec3 irradiance = dotNL * directLight.color;',
  /* glsl */ `
    float back = max(0., -dot(geometryNormal, directLight.direction));
    float scatter = max(0., -dot(geometryViewDir, directLight.direction));
    scatter *= scatter;
    vec3 filterColor = vec3(1.18, .98, .58);
    vec3 reflected = vec3(.15 + .85 * dotNL);
    // Looking into the sun through a leaf: forward scattering makes it glow.
    float through = pow(scatter, 6.);
    vec3 transmitted = filterColor * back * (.53 + .87 * scatter * scatter + 1.9 * through);
    vec3 irradiance = directLight.color * (reflected + transmitted);
    vec3 halfDir = normalize(directLight.direction + geometryViewDir);
    float sheen = pow(max(0., dot(geometryNormal, halfDir)), 52.) * dotNL;
    reflectedLight.directDiffuse += .043 * sheen * directLight.color;
  `).replace('indirectDiffuse += irradiance', 'indirectDiffuse += 1.39 * irradiance')

function breezy(mat, ctx, leaf) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.summerTime = ctx.time
    shader.uniforms.treeWind = ctx.weather?.wind ?? { value: 0 }
    shader.vertexShader = 'uniform float summerTime, treeWind; attribute float flex;\n'
      + shader.vertexShader.replace('#include <begin_vertex>', bend)
    if (leaf) shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>', leafLighting)
    else shader.fragmentShader = shader.fragmentShader
      .replace('#include <alphatest_fragment>', `
        #ifdef USE_ALPHATEST
          if ( diffuseColor.a < max(alphaTest, .55) ) discard;
        #endif
      `)
  }
  mat.customProgramCacheKey = () => leaf ? 'grove-light' : 'grove-depth'
  return mat
}

// Bark bends like the leaves (same flex attribute, same gusts): trunks and
// limbs carry no flex and stay rigid; fine branches sway at their tips.
function pliant(mat, ctx) {
  const previous = mat.onBeforeCompile, key = mat.customProgramCacheKey()
  mat.onBeforeCompile = (shader, renderer) => {
    previous?.call(mat, shader, renderer)
    shader.uniforms.summerTime = ctx.time
    shader.uniforms.treeWind = ctx.weather?.wind ?? { value: 0 }
    shader.vertexShader = 'uniform float summerTime, treeWind; attribute float flex;\n'
      + shader.vertexShader.replace('#include <begin_vertex>', bend)
  }
  mat.customProgramCacheKey = () => key + '|pliant'
  return mat
}

export function makeMaterials(ctx) {
  const loader = new TextureLoader()
  function map(name, repeat = false, normal = false) {
    let texture
    const loaded = new Promise((resolve, reject) => {
      texture = loader.load(import.meta.env.BASE_URL + 'grove/' + name + '.webp', resolve, undefined, reject)
    })
    ctx.ready.push(loaded)
    if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping
    if (!normal) texture.colorSpace = SRGBColorSpace
    texture.anisotropy = repeat ? 4 : 2
    return texture
  }

  const leaves = map('sprays')
  const solid = { side: DoubleSide, vertexColors: true }
  const cutout = { ...solid, alphaTest: .34, map: leaves }
  return {
    wood: pliant(sheen(new MeshStandardMaterial({
      vertexColors: true, roughness: .89, map: map('bark', true),
      normalMap: map('bark-normal', true, true), normalScale: new Vector2(.69, .69)
    })), ctx),
    leaf: skylight(breezy(new MeshLambertMaterial(cutout), ctx, true)),
    petal: skylight(breezy(new MeshLambertMaterial(solid), ctx, true)),
    leafDepth: breezy(new MeshDepthMaterial({
      depthPacking: RGBADepthPacking, side: DoubleSide, alphaTest: cutout.alphaTest, map: leaves
    }), ctx, false),
    petalDepth: breezy(new MeshDepthMaterial({
      depthPacking: RGBADepthPacking, side: DoubleSide
    }), ctx, false),
    distant: skylight(new MeshLambertMaterial({ ...solid, map: map('woodland'), alphaTest: .39 }))
  }
}

export function patch(ctx, materials, name) {
  const parts = { wood: new Batch(), leaf: new Batch(), petal: new Batch(), distant: new Batch() }
  function finish({ casts = true, receives = true, shadowDistance = Infinity } = {}) {
    for (const [part, data] of Object.entries(parts)) {
      if (!data.indices.length) continue
      const mesh = new Mesh(data.finish(), materials[part])
      mesh.name = 'grove/' + name + '/' + part
      mesh.castShadow = casts && part !== 'distant'
      mesh.userData.castsFar = mesh.castShadow
      mesh.receiveShadow = receives && part !== 'distant'
      if (materials[part + 'Depth']) mesh.customDepthMaterial = materials[part + 'Depth']
      if (mesh.castShadow && Number.isFinite(shadowDistance)) {
        mesh.geometry.computeBoundingBox()
        const bounds = mesh.geometry.boundingBox
        ctx.onUpdate((t, dt, camera) => {
          mesh.castShadow = mesh.receiveShadow = bounds.distanceToPoint(camera.position) <= shadowDistance
        })
      }
      ctx.scene.add(mesh)
    }
  }
  return { ...parts, finish }
}
