import * as T from 'three'
import { riverX, riverRadius, waterLine, waterSlope } from '../land.js'
import { dx, columns, rows, originZ, halfWidth } from './channel.js'
import { sunDirection } from '../render/sky.js'
import { onSun } from '../render/time-of-day.js'
import { registerSunMask } from '../render/sunmask.js'
import { bakeCaustics, tile, loop, size, frames } from './caustics-bake.js'

// 水明: sunlight focused by the ripples into a bright net on the bed (a factor
// on the sun through render/sunmask.js), and the same net thrown back up onto
// whatever faces the water from above (an additive glow). The net itself is
// baked in caustics-bake.js; here it drifts with the LBM current and bends
// round the legs of a wading child.
const f=v=>Number(v).toFixed(6)
// Footfall rings, and the standing waves and wake round each leg in a current.
// `src` is a 16x1 float texture: texels 0-1 legs (x, z, radius, wet), 2-3 the
// water's velocity relative to each leg, 4-15 rings (x, z, birth, strength).
export function wadeGLSL(src){
  return /*glsl*/`
  float wadeRing(vec2 d,float age){
    float r=length(d), q=r-age*.43;
    return cos(q*92.)*exp(-q*q*150.)*(1.-smoothstep(.15,1.7,age))*smoothstep(0.,.1,age)/(1.+r*2.6);
  }
  float wadeRings(vec2 p,vec2 drift,float time){
    float h=0.;
    for(int k=4;k<16;k++){
      vec4 s=texelFetch(${src},ivec2(k,0),0);
      float age=time-s.z;
      if(s.w<=0.||age<0.||age>1.7)continue;
      h+=s.w*wadeRing(p-s.xy-drift*age,age);
    }
    return h;
  }
  // (surface height, foam, wake) near the legs.
  vec3 wadeLegs(vec2 p,float time){
    vec3 o=vec3(0.);
    for(int k=0;k<2;k++){
      vec4 l=texelFetch(${src},ivec2(k,0),0);
      if(l.w<=0.)continue;
      vec2 u=texelFetch(${src},ivec2(k+2,0),0).xy;
      float speed=length(u);
      vec2 e=speed>.02?u/speed:vec2(0.,1.);
      vec2 d=p-l.xy;
      float r=length(d), s=dot(d,e), c=abs(e.x*d.y-e.y*d.x), rr=max(r-l.z,0.);
      if(r>1.6)continue;
      float a=l.w*clamp(speed*3.2,.12,1.3)*(1.+.22*sin(time*9.1+r*31.+float(k)*2.));
      // Cushion ahead, hollow in the lee, crests wrapped round the front.
      float sa=s+l.z*1.1, sb=s-l.z*2.4, spread=l.z+.2*max(s,0.);
      float h=.0055*exp(-(sa*sa+c*c)*420.)-.0045*exp(-(sb*sb+c*c*2.)*260.);
      h+=.0018*cos((r-s)*230.-time*2.)*exp(-rr*16.)*(1.-smoothstep(-.3,.5,s/max(r,.001)));
      // The V: two arms of short standing crests opening downstream.
      float arm=c-l.z-s*.42;
      float wake=smoothstep(0.,.08,s)*exp(-s*1.6);
      float jitter=sin(s*17.-time*1.3+c*9.)+.6*sin(s*41.+time*2.2);
      h+=.0015*exp(-arm*arm*1400.)*wake*sin(s*150.+c*60.-time*3.+2.*jitter)*(.55+.45*sin(s*23.+time*1.7));
      o.x+=a*h;
      o.y+=a*exp(-rr*38.)*(.55+.45*smoothstep(.2,-.6,s/max(r,.001)));
      o.z+=a*wake*exp(-c*c/(spread*spread));
    }
    return o;
  }
`
}

// Sun-mask chunk. p in world metres; returns the factor on direct sunlight.
function maskGLSL(){
  const w0=waterLine(0)
  return /*glsl*/`
  vec2 causticsCourse(float z){
    float j=clamp((z-(${f(originZ)}))/${f(dx)},0.,${f(rows-1.001)});
    int i=int(j);
    return mix(texelFetch(causticsRiver,ivec2(i,0),0).rg,texelFetch(causticsRiver,ivec2(i+1,0),0).rg,j-float(i));
  }
  ${wadeGLSL('causticsSources')}
  float causticsNet(vec2 q,float t,float deep){
    vec2 c=texture(causticsMap,vec3(q/${f(tile)},t)).rg;
    return mix(c.r,c.g,deep)*3.9844;
  }
  float causticsMask(vec3 p){
    float depth=${f(w0)}-p.z*${f(waterSlope)}-p.y;
    if(depth<=0.||abs(p.z-(${f(originZ)}))>${f(-2*originZ)})return 1.;
    vec2 course=causticsCourse(p.z);
    float across=p.x-course.x;
    if(abs(across)>${f(halfWidth)})return 1.;
    vec4 flow=texture(causticsFlow,vec2((across+${f(halfWidth)})/${f(dx)}+.5,(p.z-(${f(originZ)}))/${f(dx)}+.5)/vec2(${f(columns)},${f(rows)}));
    vec2 drift=flow.g<.26?vec2(0.):(flow.rg*255.-128.)*.00445;
    float time=causticsTime;
    // Follow the refracted sunbeam up to the surface it came through.
    vec2 q=p.xz-causticsSunShift*depth;
    vec3 legs=wadeLegs(q,time);
    float turbulence=clamp(flow.a+legs.z*.8,0.,1.);
    // Carry the net downstream with the current: two staggered copies that
    // restart in turn, blended so the contrast holds through the crossfade.
    float phase=fract(time*.29), wa=1.-abs(phase*2.-1.), wb=1.-wa;
    float t=time/${f(loop)}, deep=smoothstep(.12,.42,depth)*.8+turbulence*.2;
    float sc=1.+.35*turbulence;
    float a=causticsNet((q-drift*phase*3.45)*sc,t,deep);
    float b=causticsNet((q-drift*fract(phase+.5)*3.45)*sc+.37,t+.5,deep);
    float c=1.+((a-1.)*wa+(b-1.)*wb)*inversesqrt(wa*wa+wb*wb);
    // Ripples from footfalls and the standing waves round the legs are lenses too.
    c+=1.2*wadeRings(q,drift,time)+140.*legs.x;
    // Barely any focusing in the first centimetres of water.
    c=1.+(c-1.)*1.4*smoothstep(0.,.07,depth)*(1.-.25*smoothstep(.35,.8,depth));
    return clamp(c,.12,4.);
  }
`
}

// Additive light thrown up by the sunlit, rippling surface onto faces that
// look down at it: the underside and sides of the bridge, stone faces, banks.
// Returns irradiance as a fraction of the direct sun.
function glowGLSL(){
  const w0=waterLine(0)
  return /*glsl*/`
  float glowLight(vec3 p,vec3 n){
    float h=p.y-(${f(w0)}-p.z*${f(waterSlope)});
    if(h<-.02||h>1.8||abs(p.z-(${f(originZ)}))>${f(-2*originZ)})return 0.;
    vec2 course=causticsCourse(p.z);
    float across=p.x-course.x;
    if(abs(across)>course.y+1.3)return 0.;
    // The mirror image of the sun leaves the water along R; ripples fan it out.
    vec3 R=vec3(-causticsSunDir.x,causticsSunDir.y,-causticsSunDir.z);
    // Ripples tilt the mirror by tens of degrees, so most faces that are not
    // turned up to the sky catch some.
    float facing=smoothstep(-.65,.65,dot(n,-R))*(1.-smoothstep(.15,.7,n.y));
    if(facing<=0.)return 0.;
    vec2 q0=p.xz-R.xz*(max(h,0.)/R.y);
    float spread=.12+.45*max(h,0.), lit=0.;
    for(int k=0;k<4;k++){
      vec2 q=q0+spread*vec2(cos(float(k)*1.571+.4),sin(float(k)*1.571+.4));
      vec2 cq=causticsCourse(q.y);
      float wet=smoothstep(.05,.3,cq.y-abs(q.x-cq.x));
      // Water in the shade of the bridge deck throws nothing.
      vec2 b=q+causticsSunDir.xz*((.09-(${f(w0)}-q.y*${f(waterSlope)}))/causticsSunDir.y);
      float shade=step(2.79,b.x)*step(b.x,10.21)*step(abs(b.y),1.86);
      lit+=wet*(1.-shade)*cloudMask(vec3(q.x,0.,q.y));
    }
    if(lit<=0.)return 0.;
    float t=causticsTime/${f(loop)};
    float s=1./(1.+1.4*max(h,0.));
    float net=causticsNet(q0*s+vec2(.13,.71),t,.4);
    net=pow(net,1.35)*.72;
    return .06*lit*.25*facing*net*exp(-max(h,0.)*1.1);
  }
`
}

export function makeCaustics(ctx,flowTexture){
  // Neutral (1.0) until the worker delivers; the capture harness waits for it.
  const map=new T.Data3DTexture(new Uint8Array(size*size*frames*2).fill(64),size,size,frames)
  map.format=T.RGFormat
  map.type=T.UnsignedByteType
  map.minFilter=map.magFilter=T.LinearFilter
  map.wrapS=map.wrapT=map.wrapR=T.RepeatWrapping
  map.unpackAlignment=1
  map.needsUpdate=true
  const fill=data=>{map.image.data=data;map.needsUpdate=true}
  if(typeof Worker==='undefined')fill(bakeCaustics())
  else ctx.ready?.push(new Promise(done=>{
    const worker=new Worker(new URL('./caustics-worker.js',import.meta.url),{type:'module'})
    worker.onmessage=e=>{fill(e.data);worker.terminate();done()}
    worker.onerror=e=>{console.warn('caustics worker',e.message);fill(bakeCaustics());done()}
  }))
  const course=new Float32Array(rows*4)
  for(let j=0;j<rows;j++){const z=originZ+j*dx;course[j*4]=riverX(z);course[j*4+1]=riverRadius(z)}
  const river=new T.DataTexture(course,rows,1,T.RGBAFormat,T.FloatType)
  river.needsUpdate=true
  const sources=new T.DataTexture(new Float32Array(16*4),16,1,T.RGBAFormat,T.FloatType)
  sources.needsUpdate=true
  const shift=new T.Vector2()
  // Refracted sunlight: the bed pattern slides this far per metre of depth.
  const aim=()=>{
    const refract=Math.hypot(sunDirection.x,sunDirection.z)/1.333
    shift.set(-sunDirection.x,-sunDirection.z).normalize().multiplyScalar(refract/Math.sqrt(1-refract*refract))
  }
  aim()
  onSun(aim)
  const uniforms={
    causticsMap:{value:map}, causticsRiver:{value:river}, causticsFlow:{value:flowTexture},
    causticsSources:{value:sources}, causticsTime:ctx.time,
    causticsSunShift:{value:shift}, causticsSunDir:{value:sunDirection}
  }
  registerSunMask('caustics',maskGLSL(),uniforms)
  registerSunMask('glow',glowGLSL())
  return {map,river,sources,uniforms}
}
