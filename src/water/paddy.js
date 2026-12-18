import { partition, fieldTile } from '../render/partition.js'
import * as T from 'three'
import { paddyWaves, N, dx } from './paddy-waves.js'
import { rainRings } from './rain-rings.js'
import { fieldEdge, paddyLevel } from '../land.js'
import { waterSunGLSL } from './sun.js'

// 田水: a few centimetres of still, silty water between the rice. Drawn in
// the water pass over the HDR frame, like the stream: the reflection is
// marched through the frame's own colour and depth (so the rice stems, the
// levee grass and the houses meet their mirror images at the surface), and
// falls back to the sky in the frame along the mirrored ray, then to the
// probe cube. Cat's-paws sweep across with the same gust that bends the rice.
export { paddyLevel }

const vertexShader=/*glsl*/`
  attribute float edge;
  uniform float pond;
  varying vec3 world;
  varying float fieldSide;
  void main(){
    // Rain tops the paddies up a little (weather pond).
    vec3 raised=position+vec3(0.,.014*pond,0.);
    world=raised;
    fieldSide=edge;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(raised,1.);
  }
`
const fragmentShader=/*glsl*/`
  uniform vec2 zBounds;
  uniform vec2 resolution;
  varying float fieldSide;
  uniform sampler2D bottom;
  uniform sampler2D depthMap;
  uniform sampler2D grain;
  uniform sampler2D ripple;
  uniform mat4 projectionMatrix;
  uniform samplerCube probe;
  uniform float probeOn;
  uniform vec3 sun;
  uniform float elapsed;
  uniform sampler2D waveMap;
  uniform vec3 waveArea;
  ${rainRings}
  ${waterSunGLSL}
  varying vec3 world;
  float eyeDepth(float z){ return zBounds.x*zBounds.y/(zBounds.y+z*(zBounds.x-zBounds.y)); }
  float hash(vec2 c){ return fract(sin(dot(c,vec2(127.1,311.7)))*43758.5453); }
  // Rings where a water strider kicks, a tadpole rises or a seed drops.
  float rings(vec2 p){
    vec2 c=floor(p/1.7);
    float r=hash(c), period=4.+5.*r, age=mod(elapsed+r*17.,period);
    vec2 o=(c+.3+.4*vec2(hash(c+3.1),hash(c+7.7)))*1.7;
    float d=length(p-o), q=d-age*.16;
    return cos(q*170.)*exp(-q*q*900.)*exp(-age*1.2)*smoothstep(0.,.15,age)/(1.+d*6.);
  }
  // Wind: the gust that bends the rice (meadow.js) roughens the water as
  // patchy cat's-paws that race across a field.
  float gustAt(vec2 p){
    float g=sin(dot(p,vec2(.527,.319))-elapsed*1.66+2.2*texture2D(grain,p*.0031).r);
    float patchy=texture2D(grain,(p-vec2(1.71,1.04)*elapsed)*.0047).g;
    return smoothstep(.15,.95,g*.5+.5)*smoothstep(.3,.75,patchy);
  }
  vec3 skyAlong(vec3 R){
    vec4 c=projectionMatrix*viewMatrix*vec4(R,0.);
    vec2 s=c.xy/c.w*.5+.5;
    vec3 fallback=probeOn>.5?textureCube(probe,R).rgb:mix(vec3(.55,.68,.86),vec3(.2,.36,.66),clamp(R.y,0.,1.))*1.6;
    if(c.w>0.&&all(greaterThan(s,vec2(.002)))&&all(lessThan(s,vec2(.998)))&&texture2D(depthMap,s).x>.99999){
      float edge=smoothstep(0.,.06,min(min(s.x,1.-s.x),min(s.y,1.-s.y)));
      return mix(fallback,texture2D(bottom,s).rgb,edge);
    }
    return fallback;
  }
  void main(){
    // The grid's border cells reach past the levee; by the stream they would
    // lay a sheet over its bank, which falls below the paddy level.
    if(fieldSide<-.3)discard;
    vec2 uv=gl_FragCoord.xy/resolution;
    float z=texture2D(depthMap,uv).x;
    if(z<=gl_FragCoord.z)discard;
    float waterDepth=eyeDepth(gl_FragCoord.z);
    float thickness=eyeDepth(z)-waterDepth;
    vec3 V=normalize(cameraPosition-world);
    vec2 p=world.xz;
    float footprint=length(fwidth(p));
    float near=1.-smoothstep(.01,.06,footprint);
    float vdepth=thickness*V.y;
    // Ripples: a calm film, cat's-paws in the gusts, rings here and there.
    float gust=gustAt(p)+.52*squall;
    vec2 wind=normalize(vec2(.527,.319));
    vec2 a=texture2D(ripple,(p-wind*elapsed*.23)*2.9).ba-.5;
    vec2 b=texture2D(ripple,mat2(.6,-.8,.8,.6)*(p-wind*elapsed*.17)*1.3+.5).rg-.5;
    vec2 slope=(a*(.006+.075*gust)+b*(.004+.035*gust))*(.35+.65*near);
    float e=clamp(footprint*.7,.003,.05), h0=rings(p);
    slope+=.0016*near*vec2(rings(p+vec2(e,0.))-h0,rings(p+vec2(0.,e))-h0)/e;
    vec2 local=(p-waveArea.xy)*waveArea.z;
    float mud=0.;
    if(waveArea.z>0. && all(greaterThan(local,vec2(.01))) && all(lessThan(local,vec2(.99)))){
      vec3 disturbance=texture2D(waveMap,local).rgb;
      slope+=(disturbance.rg*255.-128.)/1250.;
      mud=disturbance.b;
    }
    slope+=rainSlope(p,footprint);
    vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
    float cosv=clamp(dot(V,n),.001,1.);
    float fresnel=.02+.98*pow(1.-cosv,5.);
    vec3 R=reflect(-V,n);
    // Screen-space march of the mirrored ray, coarse to fine.
    mat4 vp=projectionMatrix*viewMatrix;
    vec3 reflected=vec3(0.);
    float hit=0., t=.035, last=0.;
    for(int i=0;i<STEPS;i++){
      vec4 c=vp*vec4(world+R*t,1.);
      vec2 s=c.xy/c.w*.5+.5;
      if(c.w<=0.||s.x<0.||s.x>1.||s.y<0.||s.y>1.)break;
      float scene=eyeDepth(texture2D(depthMap,s).x);
      if(c.w>scene+.004&&c.w<scene+.06+t*.09){
        float lo=last, hi=t;
        for(int k=0;k<5;k++){
          float m=(lo+hi)*.5;
          vec4 cm=vp*vec4(world+R*m,1.);
          vec2 sm=cm.xy/cm.w*.5+.5;
          if(cm.w>eyeDepth(texture2D(depthMap,sm).x))hi=m; else lo=m;
        }
        vec4 ch=vp*vec4(world+R*hi,1.);
        vec2 sh=ch.xy/ch.w*.5+.5;
        float edge=smoothstep(0.,.05,min(min(sh.x,1.-sh.x),min(sh.y,1.-sh.y)));
        reflected=texture2D(bottom,sh).rgb;
        hit=edge;
        break;
      }
      last=t;
      t*=GROWTH;
    }
    reflected=mix(skyAlong(R),reflected,hit);
    // Silt below: a few centimetres of turbid, faintly olive water.
    vec2 shift=(mat3(viewMatrix)*vec3(n.x,0.,n.z)).xy;
    vec2 refraction=uv-shift*min(thickness,.2)*.5/max(waterDepth,.62);
    if(texture2D(depthMap,refraction).x<=gl_FragCoord.z)refraction=uv;
    float sunlight=surfaceSun(world);
    float path=vdepth/max(V.y,.12)*1.33;
    vec3 trans=exp(-vec3(13.,11.5,14.)*path*(1.+3.*mud));
    // Lit by the sky and the sun of the hour (both 1 at 13:00).
    vec3 silt=vec3(.052,.056,.03)*(.35*daySky.rgb+.65*sunlight*daySun);
    silt*=1.+mud*vec3(.95,.55,.23);
    vec3 bed=texture2D(bottom,refraction).rgb*trans+silt*(1.-trans);
    // Meniscus: water creeps up each stem and darkens a thin collar round it.
    vec2 px=1.6/resolution;
    float contact=0.;
    for(int k=0;k<4;k++){
      vec2 o=px*vec2(k==0?1.:k==1?-1.:0.,k==2?1.:k==3?-1.:0.);
      float d=waterDepth-eyeDepth(texture2D(depthMap,uv+o).x);
      contact+=step(.0,d)*(1.-smoothstep(.02,.07+waterDepth*.004,d));
    }
    contact=min(contact,1.)*near;
    vec3 H=normalize(V+sun);
    float nh=max(dot(n,H),.02), nh2=nh*nh;
    float rough=.0009+.006*gust+clamp(footprint*.12,0.,.01);
    float lobe=exp(-(1.-nh2)/(nh2*rough))/(3.1416*rough*nh2*nh2);
    float glitter=lobe*(.02+.98*pow(1.-max(dot(H,V),0.),5.))/(4.*max(cosv,.08))*1.1;
    vec3 surface=mix(bed,reflected,fresnel*(1.-.45*contact))*(1.-.22*contact)+sunlight*glitter*vec3(1.,.96,.86)*daySun;
    // Thin at the foot of the levee: the water fades into wet mud.
    gl_FragColor=vec4(mix(texture2D(bottom,uv).rgb,surface,smoothstep(0.,.012,thickness)),1.);
  }
`

function paddyGeometry(){
  const step=.9, x0=-57, z0=-68, nx=Math.ceil(114/step)+1, nz=Math.ceil(136/step)+1
  const position=[], index=[], wet=[], edge=[]
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
    const x=x0+i*step, z=z0+j*step, e=fieldEdge(x,z)
    position.push(x,paddyLevel,z)
    // Signed distance to the levee foot (+ inside), interpolated per pixel.
    edge.push(e)
    wet.push(e>-.75)
  }
  for(let j=1;j<nz;j++)for(let i=1;i<nx;i++){
    const k=i+j*nx, q=[k-nx-1,k-nx,k-1,k]
    if(q.some(v=>wet[v]))index.push(k-nx-1,k-1,k,k-nx-1,k,k-nx)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(position,3))
  g.setAttribute('edge',new T.Float32BufferAttribute(edge,1))
  g.setIndex(index)
  g.computeBoundingSphere()
  return g
}

export function makePaddy(ctx,common,light){
  const waves=paddyWaves()
  const map=new T.DataTexture(waves.pixels,N,N)
  map.minFilter=map.magFilter=T.LinearFilter
  map.needsUpdate=true
  const area=new T.Vector3()
  ctx.onUpdate((time,dt)=>{
    if(waves.advance(dt)){
      area.set(waves.x,waves.z,1/(N*dx))
      map.needsUpdate=true
    } else area.z=0
  })
  const uniforms={
    rainfall:common.rainfall,squall:common.squall,pond:common.pond,
    waveMap:{value:map},waveArea:{value:area},
    resolution:common.resolution, zBounds:common.zBounds, bottom:common.bottom, depthMap:common.depthMap,
    grain:common.grain, ripple:common.ripple, sun:common.sun, elapsed:common.elapsed,
    ...light,
    probe:{value:null}, probeOn:{value:0}
  }
  const mesh=new T.Mesh(paddyGeometry(),new T.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, depthWrite:false, depthTest:false,
    defines:{STEPS:ctx.low?16:24, GROWTH:ctx.low?'1.62':'1.42'}
  }))
  mesh.name='田水'
  const tiles=partition(mesh,fieldTile)
  function prepare(frustum){
    // The probe cube (render/daylight.js) lights the curve mirror; reuse it
    // for the sky that leaves the top of the frame.
    const cube=ctx.reflector?.material?.envMap
    if(cube?.isCubeTexture||cube?.isTexture){uniforms.probe.value=cube;uniforms.probeOn.value=1}
    return tiles.children.some(tile=>frustum.intersectsBox(tile.geometry.boundingBox))
  }
  return {mesh:tiles,prepare,uniforms,footfall:waves.footfall}
}
