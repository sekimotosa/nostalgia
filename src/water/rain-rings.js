// Two offset grids of short concentric wakes. Keep each splash inside its
// cell and filter out rings narrower than the pixel footprint.
export const rainRings = /*glsl*/`
  uniform float rainfall, squall;
  vec2 dropSlope(vec2 p){
    vec2 cell=floor(p);
    vec3 h=fract(vec3(cell.xyx)*vec3(.1031,.11369,.13787));
    h+=dot(h,h.yzx+19.19);
    vec3 seed=fract((h.xxy+h.yzz)*h.zyx);
    vec2 offset=fract(p)-.5-.32*(seed.xy-.5);
    float radius=length(offset);
    float age=fract(elapsed*1.16+seed.z);
    float front=radius-age*.36;
    float a=sin(72.*front)*exp(-210.*front*front);
    return offset/max(radius,.01)*a*smoothstep(0.,.08,age)*(1.-smoothstep(.14,.75,age));
  }
  vec2 rainSlope(vec2 p,float footprint){
    if(rainfall<=0. || footprint>=.035)return vec2(0.);
    return .052*rainfall*(1.-smoothstep(.008,.035,footprint))*
      (dropSlope(p*2.25)+dropSlope(p*2.52+.52));
  }
`
