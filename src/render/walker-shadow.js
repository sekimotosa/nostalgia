import * as T from 'three'
import { registerSunMask } from './sunmask.js'
import { sunDirection } from './clouds.js'

export const walkerMaskGLSL=/*glsl*/`
    float limbShade(vec3 p,vec3 a,vec3 b,float ra,float rb){
      vec3 ray=walkerSun;
      vec3 q=p-a, v=b-a;
      q-=ray*dot(q,ray);
      v-=ray*dot(v,ray);
      float t=clamp(dot(q,v)/max(dot(v,v),.000001),0.,1.);
      float height=dot(mix(a,b,t)-p,ray);
      float r=mix(ra,rb,t);
      float blur=.005+.012*max(0.,height);
      return smoothstep(-r,0.,height)*(1.-smoothstep(r-blur,r+blur,length(q-v*t)));
    }
    float walkerMask(vec3 world){
      vec3 p=world-walkerBase;
      if(dot(p,p)>5.||p.y>1.39)return 1.;
      vec3 f=vec3(walkerSide.z,0.,-walkerSide.x);
      vec3 shoulder=vec3(0.,.98,0.)-.056*f;
      vec3 hip=vec3(0.,.61,0.)-.025*f;
      vec3 head=vec3(0.,1.23,0.);
      float s=limbShade(p,hip,shoulder,.129,.138);
      s=max(s,limbShade(p,shoulder,head,.062,.088));
      s=max(s,limbShade(p,head-.044*vec3(0,1,0),head+vec3(0,.037,0),.096,.105));
      for(int k=0;k<2;k++){
        vec3 side=walkerSide*(k==0?-1.:1.);
        vec2 pose=k==0?walkerStep.xy:walkerStep.zw;
        vec3 foot=.066*side+walkerSide*(k==0?walkerLateral.x:walkerLateral.y)+pose.x*f+vec3(0.,pose.y+.038,0.);
        vec3 knee=mix(hip+side*.066,foot,.51)+f*(.025+.52*max(0.,pose.y));
        s=max(s,limbShade(p,hip+side*.066,knee,.072,.04));
        s=max(s,limbShade(p,knee,foot,.043,.029));
        s=max(s,limbShade(p,foot-f*.032,foot+f*.103,.032,.041));
        vec3 arm=shoulder+side*.132;
        vec3 elbow=arm+side*.037-vec3(0.,.211,0.)-f*(.06+pose.x*.37);
        vec3 hand=elbow+side*.016-vec3(0.,.205,0.)+f*(.076-pose.x*.39);
        s=max(s,limbShade(p,arm,elbow,.044,.031));
        s=max(s,limbShade(p,elbow,hand,.032,.024));
        s=max(s,limbShade(p,hand,hand-vec3(0.,.061,0.),.031,.026));
      }
      return 1.-.96*s;
    }
  `

// Project the animated limbs along the sunlight, in metres. This updates
// between static shadow-map refreshes even on the low quality setting.
export function walkerShadow(origin) {
  const right=new T.Vector3(), stride=new T.Vector4(), lateral=new T.Vector2()
  registerSunMask('walker', walkerMaskGLSL,{walkerBase:{value:origin},walkerSide:{value:right},walkerLateral:{value:lateral},walkerStep:{value:stride},walkerSun:{value:sunDirection}})
  return {right,stride,lateral}
}
