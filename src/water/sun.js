import { cloudMaskGLSL, cloudMaskUniforms } from '../render/clouds.js'
import { walkerMaskGLSL } from '../render/walker-shadow.js'
import { sunUniforms } from '../render/sunmask.js'
import { farShadowGLSL, farShadowDeclGLSL, farShadowUniforms } from '../render/far-shadow.js'
import { dayUniforms } from '../render/time-of-day.js'

// Water is composited after the scene. Reuse the main directional shadow
// texture, rather than lighting foam, spray and glitter through solid roofs.
// The shadow texture uses hardware PCF as configured by daylight.js.
export const waterSunGLSL=/*glsl*/`
  ${cloudMaskGLSL}
  uniform highp sampler2DShadow sunDepth;
  uniform mat4 sunProjection;
  uniform vec3 walkerBase,walkerSide,walkerSun;
  uniform vec4 walkerStep;
  uniform vec2 walkerLateral;
  ${farShadowDeclGLSL}
  uniform vec3 daySun;
  uniform vec4 daySky;
  ${walkerMaskGLSL}
  ${farShadowGLSL}
  float surfaceSun(vec3 p){
    float visible=cloudMask(p)*walkerMask(p)*farShadow(p,vec3(0.,1.,0.));
    vec3 q=(sunProjection*vec4(p+vec3(0.,.008,0.),1.)).xyz;
    float edge=max(abs(q.x-.5),abs(q.y-.5));
    if(visible<.001||edge>=.5||q.z>=1.||q.z<=0.)return visible;
    vec2 px=.68/vec2(textureSize(sunDepth,0));
    q.z-=.000055;
    float s=texture(sunDepth,q+vec3(px,0.))+texture(sunDepth,q-vec3(px,0.))+
      texture(sunDepth,q+vec3(px.x,-px.y,0.))+texture(sunDepth,q-vec3(px.x,-px.y,0.));
    return visible*mix(.25*s,1.,smoothstep(.46,.5,edge));
  }
`

export function surfaceLight(ctx){
  const shadow=ctx.sunShadow
  const {walkerBase,walkerSide,walkerSun,walkerStep,walkerLateral}=sunUniforms
  return {
    ...cloudMaskUniforms, walkerBase, walkerSide, walkerSun, walkerStep, walkerLateral, ...farShadowUniforms, ...dayUniforms,
    sunDepth:{value:null},sunProjection:{value:shadow.matrix}
  }
}
