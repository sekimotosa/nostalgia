import * as T from 'three'
import { makeClouds, sunDirection } from './clouds.js'
import { cloudGLSL, skyGLSL } from './cloud-glsl.js'

export { sunDirection }

const vertexShader = /*glsl*/`
  varying vec3 ray;
  void main() {
    ray = position;
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = p.xyww;
  }
`

// The eye reads the half resolution cloud pass; reflections and the probe
// march the same clouds inline with fewer steps.
const fragmentShader = /*glsl*/`
  ${skyGLSL}
  ${cloudGLSL}
  uniform sampler2D cloudEye;
  uniform vec2 eyeSize;
  uniform float fromEye;
  varying vec3 ray;
  void main(){
    vec3 r=normalize(ray);
    float mu=max(0.,dot(r,cloudSun));
    vec3 sky=skyColor(r,cloudSun);
    vec3 disk=vec3(1.,.91,.76)*daySun*(pow(mu,2000.)*6.2+smoothstep(.999943,.999977,mu)*260.);
    // A grey deck (render/weather.js) veils the blue and all but hides the disk.
    if(weatherOvercast>.002){
      vec2 deck=deckAt(r);
      sky=mix(sky,deckColor(r,deck),deck.y);
      disk*=pow(1.-deck.y,3.)*(1.-deck.x);
    }
    sky+=disk;
    vec4 cloud=fromEye>.5 ? texture2D(cloudEye,gl_FragCoord.xy/eyeSize) : clouds(cameraPosition,r,.012,16);
    gl_FragColor=vec4(sky*cloud.a+cloud.rgb,1.);
  }
`

// Synchronous up to the returned promise: the cloud shadow mask is registered
// before any other module builds a shader.
export function makeSky(ctx) {
  const clouds = makeClouds(ctx, sunDirection)
  const uniforms = { ...clouds.uniforms, cloudEye: { value: clouds.eye.texture }, eyeSize: { value: new T.Vector2(1, 1) }, fromEye: { value: 0 } }
  const sky = new T.Mesh(new T.SphereGeometry(2, 24, 16), new T.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, side: T.BackSide, depthWrite: false, fog: false,
    defines: { LIGHT_STEPS: 2, CLOUD_CHEAP: 1 }
  }))
  sky.name = '八月の空'
  sky.frustumCulled = false
  sky.renderOrder = 999
  sky.onBeforeRender = (renderer, scene, camera) => {
    const target = renderer.getRenderTarget()
    uniforms.fromEye.value = camera === ctx.camera && target ? 1 : 0
    if (target) uniforms.eyeSize.value.set(target.width, target.height)
  }
  ctx.scene.add(sky)
  return clouds
}
