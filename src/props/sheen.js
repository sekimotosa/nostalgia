import { CustomBlending, OneFactor, OneMinusSrcAlphaFactor } from 'three'
import { weatherUniforms } from '../render/weather.js'

// Shared surface finishing for the hand-built materials: real specular
// reflections of the sky for glossy surfaces, and procedural weathering in world
// space (splash dirt, rain streaks, dust) that follows the object, not its UVs.
//
// daylight.js scales scene.environmentIntensity well below 1 so the probe does
// not double the hemisphere fill. That is right for diffuse light, but a glossy
// surface reflects the whole sky, so the specular part is restored here. Rough
// surfaces keep the dim value, which is what separates enamel from dusty earth.
//
// Every hook chains the material's previous onBeforeCompile and keeps its
// program cache key distinct. Never replace the lights_* or worldpos chunks:
// render/sunmask.js patches those.

// Open shade is lit by the blue sky above and by warm bounce from the earth
// below. The hemisphere fill alone renders it nearly neutral, so tint the
// indirect light by how much of the sky each surface sees.
const skyTint = /* glsl */ `
#if defined( RE_IndirectDiffuse )
  {
    vec3 upView = normalize( ( viewMatrix * vec4( 0., 1., 0., 0. ) ).xyz );
    float skyward = clamp( .5 + .5 * dot( geometryNormal, upView ), 0., 1. );
    vec3 shade = mix( vec3( 1.06, .98, .86 ), vec3( .8, .95, 1.22 ), skyward * skyward );
    irradiance *= shade;
    iblIrradiance *= shade;
  }
#endif
`

const specular = /* glsl */ `
#include <lights_fragment_maps>
${skyTint}
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  {
    float glossy = 1. - smoothstep( .12, .78, material.roughness );
    radiance *= mix( 1., SHEEN_GAIN / max( envMapIntensity, .08 ), glossy );
  }
#endif
`

function chain(material, tag, edit) {
  const previous = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer)
    edit(shader)
  }
  material.customProgramCacheKey = () => key + '|' + tag
  return material
}

// gain: how much of the full-strength sky a perfect mirror of this material sees.
export function sheen(material, gain = 1) {
  material.defines = { ...material.defines, SHEEN_GAIN: gain.toFixed(3) }
  return chain(material, 'sheen', shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', specular)
  })
}

// Sky-tinted shade for materials without a specular lobe (leaves, grass).
export function skylight(material) {
  return chain(material, 'skylight', shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + skyTint)
  })
}

// World-space weathering for buildings, walls and vehicles standing on ground
// near y = 0. Uses the shared 256² noise texture (ctx.noiseTexture).
//   splash: height (m) of rain-splashed dirt and damp at the foot of a wall
//   streaks: strength of vertical rain/rust streaks running down faces
//   dust: dull sandy dust settling on lower and upward-facing parts
//   rust: tint of the streaks towards iron oxide (0 = grey water stains)
export function weather(material, ctx, { splash = .45, streaks = .5, dust = 0, rust = 0, base = 0 } = {}) {
  material.defines = {
    ...material.defines,
    GRIME_SPLASH: splash.toFixed(3), GRIME_STREAKS: streaks.toFixed(3),
    GRIME_DUST: dust.toFixed(3), GRIME_RUST: rust.toFixed(3), GRIME_BASE: base.toFixed(3),
  }
  return chain(material, 'weather', shader => {
    shader.uniforms.grimeNoise = { value: ctx.noiseTexture }
    shader.uniforms.grimeSoak = weatherUniforms.soak
    shader.vertexShader = 'varying vec3 grimeWorld;\nvarying vec3 grimeNormal;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        grimeWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
        grimeNormal = normalize(mat3(modelMatrix) * objectNormal);`)
    shader.fragmentShader = 'uniform sampler2D grimeNoise;\nuniform float grimeSoak;\nvarying vec3 grimeWorld;\nvarying vec3 grimeNormal;\nfloat grimeMask;\nfloat grimeWet;\nfloat grimeRain;\n'
      + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            vec3 p = grimeWorld;
            float up = grimeNormal.y;
            vec2 across = vec2(p.x + p.z, p.y);
            float n1 = texture2D(grimeNoise, across * vec2(.21, .06)).r;
            float n2 = texture2D(grimeNoise, across * vec2(.9, .31) + .37).g;
            float n3 = texture2D(grimeNoise, vec2(p.x + p.z, 0.) * .53 + p.y * .002).b;
            float h = p.y - GRIME_BASE;
            // Splash zone: dirt thrown up by rain, ragged top edge, darkest at the foot.
            float splashLine = GRIME_SPLASH * (.55 + .7 * n1 + .25 * n2);
            float splashed = (1. - smoothstep(0., splashLine, h)) * (1. - max(up, 0.));
            // Vertical streaks: thin columns of varying strength that fade downwards.
            float column = texture2D(grimeNoise, vec2((p.x + p.z) * .9, p.y * .015)).r;
            column = smoothstep(.55, .95, column) * (.5 + .5 * n2);
            float streak = GRIME_STREAKS * column * (1. - abs(up)) * smoothstep(-.2, 1.4, h);
            // Dust settles on what faces up and on everything low down.
            float dusty = GRIME_DUST * clamp(max(up, 0.) * .55 + (1. - smoothstep(.12 + .2 * n1, .8, h)), 0., 1.) * (.55 + .7 * n2);
            vec3 soil = vec3(.42, .34, .25);
            vec3 stain = mix(vec3(.32, .31, .28), vec3(.45, .22, .09), GRIME_RUST);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * soil * 1.25, clamp(splashed * (.75 + .25 * n2), 0., 1.) * .85);
            diffuseColor.rgb *= 1. - .35 * splashed * (1. - smoothstep(0., .08, h));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * stain * 1.6, clamp(streak, 0., 1.) * .6);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.6, .53, .42) * (.8 + .3 * n1), clamp(dusty, 0., 1.) * .75);
            grimeMask = clamp(splashed + dusty, 0., 1.);
            grimeWet = (1. - smoothstep(0., .07, h)) * (1. - max(up, 0.));
            // Rain (weather soak): what faces the sky darkens first; walls wet
            // from the splash zone up and in runs below the streaks, the
            // overhangs' undersides stay dry.
            grimeRain = 0.;
            if (grimeSoak > 0.) {
              float facing = max(up, 0.) * 1.3 + (1. - abs(up)) * (.55 * splashed + .4 * column + .25 * n1) + (1. - smoothstep(0., .5, h)) * .35;
              grimeRain = smoothstep(.15, .7, grimeSoak * (facing + .15) - .35 * n3 + .15) * smoothstep(-.6, -.2, up);
              diffuseColor.rgb *= 1. - .38 * grimeRain;
            }
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, max(roughnessFactor, .93), grimeMask);
          roughnessFactor = mix(roughnessFactor, .45, grimeWet * .5);
          roughnessFactor = mix(roughnessFactor, min(roughnessFactor, .24), grimeRain);`)
  })
}

// Window glass: the reflection must not fade with the opacity of the pane, only
// the light coming through it. Blend premultiplied: diffuse scaled by alpha,
// specular added at full strength, Fresnel making grazing panes mirror-like.
export function glassy(material, gain = 1) {
  sheen(material, gain)
  material.blending = CustomBlending
  material.blendSrc = OneFactor
  material.blendDst = OneMinusSrcAlphaFactor
  return chain(material, 'glassy', shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      {
        vec3 through = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * diffuseColor.a;
        vec3 mirror = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        float a = clamp(diffuseColor.a + dot(mirror, vec3(.2126, .7152, .0722)) * .5, 0., 1.);
        gl_FragColor = vec4(through + mirror + totalEmissiveRadiance, a);
      }`)
  })
}
