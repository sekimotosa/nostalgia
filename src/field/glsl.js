import * as T from 'three'

// Shared by every blade in the fields: hashes, the travelling wind gusts (稲波)
// and thin-leaf lighting. The rice hills, the rice cards, the canopy surface and
// the verge grass all sample the same gust field, so a wave crossing the paddy
// bends the near hills, brightens the far canopy and stirs the levee grass alike.

// Ground wind follows the cloud drift (render/cloud-field.js blows towards +Z).
export const WIND = new T.Vector2(2.3, 8.4).normalize()

export const hashGLSL = /* glsl */ `
uint fieldPcg(uint v){ uint s=v*747796405u+2891336453u; uint w=((s>>((s>>28u)+4u))^s)*277803737u; return (w>>22u)^w; }
vec4 fieldRand(float seed, float slot){
  uint h=fieldPcg(uint(seed*16777215.)^(uint(slot)*0x9E3779B9u));
  uint h2=fieldPcg(h), h3=fieldPcg(h2), h4=fieldPcg(h3);
  return vec4(float(h),float(h2),float(h3),float(h4))*(1./4294967295.);
}
`

// Gust fronts travel downwind at ~3.4 m/s in groups: a slow two-octave envelope
// (texel 9 m and 3 m) times a crest pattern 8 m apart. Returns the bend vector
// (xy, m/m of height) and the strength (z, 0..1).
export const windGLSL = /* glsl */ `
uniform sampler2D windNoise;
uniform float summer, squall;
const vec2 WIND=vec2(${WIND.x.toFixed(4)},${WIND.y.toFixed(4)});
vec3 gust(vec2 p){
  vec2 q=p-WIND*summer*3.4;
  vec4 a=texture(windNoise,q*(1./2304.)), b=texture(windNoise,q*(1./768.)+vec2(.37,.71)+summer*.0004);
  float e=.62*a.r+.38*b.g;
  float zone=smoothstep(.34,.78,e);
  float crest=.5+.5*sin(dot(q,WIND)*.78+e*5.);
  float strength=.1+.9*zone*crest*crest;
  vec2 side=vec2(-WIND.y,WIND.x)*(a.b-.5)*.9;
  return vec3((WIND+side)*(strength+squall*(.46+.23*crest)),mix(strength,1.,.5*squall));
}
`

// Lambert with a translucent back face, a forward-scattering lobe towards the
// sun and a small waxy highlight. vLeaf: x across the blade (-1..1), y along it,
// z gloss, w sun access (deep in a hill the sun hardly reaches).
// Replaces lights_lambert_pars_fragment; sunmask.js only patches the
// lights_pars_begin / lights_fragment_begin chunks, so cloud shade still applies.
export const leafLightGLSL = /* glsl */ `
varying vec3 vViewPosition;
varying vec4 vLeaf;
varying vec4 vTint;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float nl = dot( geometryNormal, directLight.direction );
  // Subpixel blades can put a pixel centre just outside the geometric
  // triangle after rasterisation. Keep extrapolated gloss and sun access in
  // the same domain as the vertices, especially in the pow() exponent.
  float gloss = saturate( vLeaf.z );
  vec3 lit = directLight.color * saturate( vLeaf.w );
  reflectedLight.directDiffuse += saturate( nl ) * lit * BRDF_Lambert( material.diffuseColor );
  float behind = saturate( -nl );
  float forward = pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 4. );
  reflectedLight.directDiffuse += behind * lit * BRDF_Lambert( material.diffuseColor * vec3( 1., 1.06, .5 ) ) * LEAF_TRANS * ( .45 + 2.2 * forward );
  vec3 h = directLight.direction + geometryViewDir;
  h *= inversesqrt( max( 1e-8, dot( h, h ) ) );
  float fres = .04 + .96 * pow( 1. - saturate( dot( geometryNormal, geometryViewDir ) ), 5. );
  float spec = pow( saturate( dot( geometryNormal, h ) ), 12. + 70. * gloss ) * ( .3 + .7 * gloss );
  reflectedLight.directDiffuse += saturate( nl ) * lit * spec * LEAF_GLOSS * ( 1. + 3. * fres ) * vec3( .95, 1., .9 );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`

// The waxy cuticle mirrors the sky at grazing angles: a soft silvery sheen.
export const skySheenGLSL = /* glsl */ `
#include <lights_fragment_end>
#if NUM_HEMI_LIGHTS > 0
  {
    float grazing = pow( 1. - saturate( abs( dot( normal, geometryViewDir ) ) ), 4. );
    reflectedLight.indirectDiffuse += hemisphereLights[ 0 ].skyColor * grazing * saturate( vLeaf.z ) * LEAF_SKY;
  }
#endif
`

// Distinct program per material even though the hooks share source text.
export function programKey(material, tag) {
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '|' + tag + JSON.stringify(material.defines)
  return material
}
