import { deckOcclusion } from './deck.js'
import * as T from 'three'
import { riverX, waterLine, waterSlope, puddles } from '../land.js'
import { warmChannel, riverBytes, columns, rows, tick, dx, originZ, halfWidth, boulders } from './channel.js'
import { initialState } from '../initial-state.js'
import { sunDirection } from '../render/sky.js'
import { reflection } from './reflection.js'
import { waterSunGLSL, surfaceLight } from './sun.js'
import { makeCaustics, wadeGLSL } from './caustics.js'
import { rippleMap } from './ripples.js'
import { rainRings } from './rain-rings.js'
import { makePaddy } from './paddy.js'
import { makeFlotsam } from './flotsam.js'

const vertexShader=/*glsl*/`
  varying vec3 world;
  varying vec2 streamUV;
  varying vec4 projected;
  uniform mat4 mirrorMatrix;
  uniform float pond;
  void main(){
    // Rain swells the stream and spreads the puddles (weather pond).
    #ifdef STREAM
    vec3 raised=position+vec3(0.,.065*pond,0.);
    #else
    vec3 raised=position+vec3(0.,.011*pond,0.);
    #endif
    world=raised;
    streamUV=uv;
    projected=mirrorMatrix*vec4(raised,1.);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(raised,1.);
  }
`

const fragmentShader=/*glsl*/`
  uniform vec2 zBounds;
  uniform vec2 resolution;
  uniform sampler2D bottom;
  uniform sampler2D depthMap;
  uniform sampler2D mirrorMap;
  uniform sampler2D current;
  uniform sampler2D grain;
  uniform sampler2D wadeSources;
  uniform vec3 sun;
  ${waterSunGLSL}
  uniform float elapsed;
  ${rainRings}
  varying vec3 world;
  varying vec2 streamUV;
  varying vec4 projected;
  float eyeDepth(float z) {
    return zBounds.x*zBounds.y/(zBounds.y+z*(zBounds.x-zBounds.y));
  }
  float ring(vec2 p,float t){
    float d=length(p);
    float q=d-t*.45;
    return cos(q*130.)*exp(-q*q*215.)*(1.-smoothstep(.0,1.65,t))*smoothstep(.0,.2,t);
  }
  ${wadeGLSL('wadeSources')}
  float near=1.;
  uniform float debugMode;
  #ifdef STREAM
  uniform sampler2D surfaceMap;
  uniform sampler2D ripple;
  uniform sampler2D wakeMap;
  uniform vec4 stones[STONES];
  uniform float flowGain;
  uniform float pond;
  // Per-pixel state of the current, read once and shared by the three
  // height evaluations of the finite-difference normal.
  vec2 drift; vec2 along; float speed; float chop;
  vec4 stoneA; vec4 stoneB;
  // Two copies of a ripple field carried by the local current, each restarting
  // in turn half a period apart (a flow map); the restart phase varies over
  // the water, so no global pulse shows. Returns slopes, and in .zw the
  // magnitude of the fine copy for sparkle.
  vec4 carried(vec2 p){
    float j=texture2D(grain,p*.0041).g*2.1;
    float pa=elapsed*.41+j, fa=fract(pa), fb=fract(pa+.5), wa=1.-abs(2.*fa-1.), wb=1.-wa;
    float n=inversesqrt(wa*wa+wb*wb);
    vec2 a=texture2D(ripple,(p-drift*((fa-.5)*2.44))*1.07).rg-.5;
    vec2 b=texture2D(ripple,(p-drift*((fb-.5)*2.44))*1.07+vec2(.43,.29)).rg-.5;
    vec2 coarse=(a*wa+b*wb)*n;
    mat2 M=mat2(.8,.6,-.6,.8);
    float pf=elapsed*.93+j*1.3, ga=fract(pf), gb=fract(pf+.5), va=1.-abs(2.*ga-1.), vb=1.-va;
    float m=inversesqrt(va*va+vb*vb);
    vec2 c=texture2D(ripple,M*(p-drift*((ga-.5)*1.08))*3.3).ba-.5;
    vec2 d=texture2D(ripple,M*(p-drift*((gb-.5)*1.08))*3.3+vec2(.71,.13)).ba-.5;
    vec2 fine=((c*va+d*vb)*m)*M;
    return vec4(coarse,fine);
  }
  // Value noise carried the same way, two octaves, around 0.5.
  float carriedNoise(vec2 p,out float fine){
    float j=texture2D(grain,p*.0041).g*2.1;
    float pa=elapsed*.33+j, fa=fract(pa), fb=fract(pa+.5), wa=1.-abs(2.*fa-1.), wb=1.-wa;
    vec2 qa=p-drift*((fa-.5)*3.03), qb=p-drift*((fb-.5)*3.03)+vec2(.37,.11);
    float a=texture2D(grain,qa*.11).r*.62+texture2D(grain,qa*.29).g*.38;
    float b=texture2D(grain,qb*.11).r*.62+texture2D(grain,qb*.29).g*.38;
    fine=texture2D(grain,qa*.71).b*wa+texture2D(grain,qb*.71).b*wb;
    return .5+(a*wa+b*wb-.5)*inversesqrt(wa*wa+wb*wb);
  }
  // Water piling against a stone, the hollow in its lee, and the V of short
  // standing crests that opens downstream. (height, roughness in the lee)
  vec2 wakeOf(vec2 p,vec4 st){
    if(st.z<=0.)return vec2(0.);
    vec2 d=p-st.xy;
    float R=st.z;
    float S=dot(d,along)/R, C=abs(along.x*d.y-along.y*d.x)/R;
    if(S<-3.||S>14.||C>5.)return vec2(0.);
    float a=smoothstep(.03,.2,speed);
    float h=.0055*exp(-((S+1.12)*(S+1.12)*7.+C*C*1.6));
    h-=.0042*exp(-((S-1.7)*(S-1.7)*.8+C*C*2.6));
    // Short crests along each arm, a few of them, fading within a metre or two.
    float arm=(C-.9-S*.4)*R;
    float wake=smoothstep(.3,1.1,S)*exp(-S*R*1.25);
    float jitter=sin(S*1.7-elapsed*1.1+C*2.)+.5*sin(S*4.1+elapsed*1.9);
    float crest=sin((S*.92+C*.38)*R*118.+.6*jitter);
    h+=.0021*exp(-arm*arm*520.)*wake*crest;
    float lee=smoothstep(.4,1.6,S)*exp(-S*.16)*exp(-C*C*.55/(1.+S*.18));
    return a*vec2(h,lee);
  }
  float procHeight(vec2 p){
    float h=wakeOf(p,stoneA).x+wakeOf(p,stoneB).x;
    // A wading child's legs: standing waves, rings from footfalls.
    h+=wadeLegs(p,elapsed).x+.0048*wadeRings(p,drift,elapsed);
    // Rings from rising fish drift downstream as they spread.
    float age=mod(elapsed,4.8);
    h+=.00155*ring(p-vec2(6.49,3.51)-drift*age,age);
    age=mod(elapsed+1.,5.4);
    h+=.0012*ring(p-vec2(5.62,9.44)-drift*age,age);
    return h*near;
  }
  #else
  float heightAt(vec2 p){ return .00054*texture2D(grain,p*.048+elapsed*.002).x+.022*wadeRings(p,vec2(0.),elapsed); }
  #endif
  void main(){
    vec2 uv=gl_FragCoord.xy/resolution;
    float waterDepth=eyeDepth(gl_FragCoord.z);
    float z=texture2D(depthMap,uv).x;
    if(z<=gl_FragCoord.z)discard;
    float thickness=eyeDepth(z)-waterDepth;
    vec3 V=normalize(cameraPosition-world);
    vec2 p=world.xz;
    float sunlight=surfaceSun(world);
    float turbulence=0.;
    // The finite-difference step follows the pixel footprint, so far water
    // is filtered rather than sampled.
    float footprint=length(fwidth(p));
    float e=clamp(footprint*.8,.004,.12);
    near=1.-smoothstep(.012,.05,footprint);
    #ifdef STREAM
      vec4 S=texture2D(surfaceMap,streamUV);
      drift=(S.rg*255.-128.)*(flowGain/200.);
      speed=length(drift);
      along=speed>.01?drift/speed:vec2(0.,1.);
      vec4 f=texture2D(current,streamUV);
      vec3 legs=wadeLegs(p,elapsed);
      ivec2 cell=ivec2(streamUV*vec2(${columns}.,${rows}.));
      vec4 w=texelFetch(wakeMap,cell,0);
      stoneA=w.r>0.?stones[int(w.r*255.+.5)-1]:vec4(0.);
      stoneB=w.g>0.?stones[int(w.g*255.+.5)-1]:vec4(0.);
      vec2 wa=wakeOf(p,stoneA), wb=wakeOf(p,stoneB);
      turbulence=clamp(f.a+legs.z*.7+.55*max(wa.y,wb.y),0.,1.);
      // Depth below the surface along the vertical, from the depth buffer:
      // stones just under the surface throw up standing waves.
      float vdepth=thickness*V.y;
      float fast=smoothstep(.04,.3,speed);
      float riffle=(1.-smoothstep(.035,.15,vdepth))*smoothstep(.05,.2,speed);
      chop=clamp(fast*.55+turbulence*.6+riffle*.7,0.,1.4);
      vec4 r=carried(p);
      // Glassy in the slack by the banks, broken in the thread.
      vec2 slope=r.xy*(.025+.075*fast+.1*turbulence+.05*riffle)+r.zw*(.01+.045*fast+.1*turbulence+.11*riffle)*(.4+.6*near);
      vec2 sw=texture2D(ripple,p*vec2(.83,4.7)+vec2(.11,.37)).ba-.5;
      slope+=vec2(sw.x*.18,sw.y)*.3*riffle*(1.+.25*sin(elapsed*1.3+p.x*3.));
      float h0=procHeight(p);
      slope+=vec2(procHeight(p+vec2(e,0.))-h0,procHeight(p+vec2(0.,e))-h0)/e;
      vec3 n=normalize(vec3(-slope.x,1.,-slope.y+${waterSlope}));
    #else
      if(dot(streamUV,streamUV)>1.66)discard;
      float h0=heightAt(p);
      vec3 n=normalize(vec3(h0-heightAt(p+vec2(e,0.)),e,h0-heightAt(p+vec2(0.,e))));
    #endif
    n=normalize(n-vec3(rainSlope(p,footprint),0.).xzy);
    float incidence=clamp(dot(V,n),.001,1.);
    vec3 reflectedRay=reflect(-V,n);
    vec2 tc=projected.xy/projected.w*.5+.5;
    vec3 delta=(mat3(viewMatrix)*(reflectedRay-vec3(-V.x,V.y,-V.z)));
    #ifdef STREAM
      // Clear water, F0 = .02: looking down from the bridge the bed shows
      // through and a cumulus overhead is a faint sheen, not a milky patch.
      float fresnel=.02+.98*pow(1.-incidence,5.);
      // A tilted facet turns the reflected ray by twice its tilt, whatever
      // the distance of what it sees: broken water breaks the cloud up.
      tc+=vec2(-delta.x,delta.y)*(.29+.31*smoothstep(.0,.8,chop)*near)*min(1.,7./waterDepth);
      // Rough water blurs the image as well as bending it.
      vec2 texel=(.85+3.*chop*near)/vec2(textureSize(mirrorMap,0));
    #else
      float fresnel=.044+.946*pow(1.-incidence,4.44);
      tc+=vec2(-delta.x,delta.y)*.29*min(1.,7./waterDepth);
      // The mirror is rendered at a fraction of the screen: a small tent filter
      // hides its texels, as a real surface's micro-ripples would.
      vec2 texel=.85/vec2(textureSize(mirrorMap,0));
    #endif
    vec2 rc=clamp(tc,.003,.997);
    vec3 reflected=.25*(texture2D(mirrorMap,rc+texel).rgb+texture2D(mirrorMap,rc-texel).rgb+
      texture2D(mirrorMap,rc+vec2(texel.x,-texel.y)).rgb+texture2D(mirrorMap,rc-vec2(texel.x,-texel.y)).rgb);
    // Small reflected lights were sampled as four isolated copies in
    // rough water. Fill in the tent centre as daylight falls.
    if(daySun.g<.45){
      vec3 centre=texture2D(mirrorMap,rc).rgb;
      vec3 sides=texture2D(mirrorMap,rc+vec2(.7,0.)*texel).rgb+
        texture2D(mirrorMap,rc-vec2(.7,0.)*texel).rgb+
        texture2D(mirrorMap,rc+vec2(0.,.7)*texel).rgb+
        texture2D(mirrorMap,rc-vec2(0.,.7)*texel).rgb;
      reflected=mix(.25*reflected+.125*sides+.25*centre,reflected,smoothstep(.05,.45,daySun.g));
    }
    float spec=max(0.,dot(reflectedRay,sun));
    vec2 shift=(mat3(viewMatrix)*vec3(n.x,0.,n.z)).xy;
    vec2 refraction=uv-shift*min(thickness,.5)*.71/max(waterDepth,.62);
    if(texture2D(depthMap,refraction).x<=gl_FragCoord.z)refraction=uv;
    vec3 bed=texture2D(bottom,refraction).rgb;
    #ifdef STREAM
      float depth=clamp(thickness,0.,2.4);
      // Clear, faintly green water: tannin and algae take the blue first.
      // After long rain the stream runs high and cloudy with silt washed off
      // the paddies and the lane: the bed fades into a khaki murk.
      float silt=pond*pond;
      vec3 trans=exp(-mix(vec3(.74,.33,.39),vec3(2.3,2.6,3.4),silt)*depth);
      // Light scattered back out of the water column: the sky's share and the
      // sun's follow the hour (both 1 at 13:00), or the stream glows teal at dusk.
      vec3 scatter=mix(vec3(.03,.118,.088),vec3(.105,.098,.07),silt)*(.62*daySky.rgb+.38*sunlight*daySun);
      bed=bed*trans+scatter*(1.-trans);
      // Foam: an envelope carried by the current on the lattice, gathered
      // into lines along the streamlines, broken into drifting flecks.
      float envelope=clamp(S.b*1.4+min(legs.y,1.)*.6,0.,1.2);
      float lines=texture2D(grain,vec2(S.a*.052+.31,p.y*.0021)).r;
      float fine;
      float pattern=carriedNoise(p,fine)*.62+lines*.38;
      // Coverage: thin flecks where there is little foam, rafts where there is much.
      float th=.9-.42*envelope;
      float foam=smoothstep(th-.02,th+.11,pattern)*(.55+.45*smoothstep(.05,.4,envelope));
      // Rafts are made of bubbles: lacy, with open water between the clumps,
      // rather than solid sheets with cut edges.
      float lace=smoothstep(.2,.62,fine*.7+pattern*.3);
      foam*=mix(1.,.3+.7*lace,near);
      // Loose bubbles riding the current.
      foam+=smoothstep(.86,.93,fine)*smoothstep(.04,.35,envelope)*near*.8;
      foam+=min(legs.z,1.)*smoothstep(.6,.85,texture2D(grain,p*.83-drift*elapsed*.9).a)*.45;
      // A wet collar where stones break the surface in moving water.
      float collar=(1.-smoothstep(.004,.03,vdepth))*smoothstep(.06,.22,speed)*smoothstep(.15,.5,length(r.zw));
      collar*=mix(1.,smoothstep(.3,.7,fine*.55+pattern*.45),near);
      foam=clamp(foam+collar*.7,0.,1.);
      // Sun glitter: a microfacet lobe as wide as the ripples the pixel
      // cannot resolve, sparkling where the carried fine ripples are steep.
      vec3 H=normalize(V+sun);
      float nh=max(dot(n,H),.02), nh2=nh*nh;
      float rough=.0016+.0065*chop+clamp(footprint*.25,0.,.02);
      float lobe=exp(-(1.-nh2)/(nh2*rough))/(3.1416*rough*nh2*nh2);
      float sparkle=mix(1.,.15+3.2*smoothstep(.18,.5,length(r.zw)),near*.85);
      float fs=.02+.98*pow(1.-max(dot(H,V),0.),5.);
      float glitter=lobe*fs*sparkle/(4.*max(dot(n,V),.08))*1.1;
      vec3 surface=mix(bed,reflected,fresnel)+sunlight*glitter*vec3(1.,.96,.86)*daySun;
      // Thin froth lets the bed show; clumps catch the sun unevenly.
      // Shaded by its own bubbles, so a raft is not one flat white blot.
      vec3 froth=vec3(.76,.82,.81)*(.3*daySky.rgb+.7*sunlight*daySun)*(.66+.5*fine*fine);
      surface=mix(surface,froth,foam*(.46+.36*lace));
    #else
      // Muddy, shallow water: closer to Fresnel than a mirror, so bright
      // cumulus in a puddle keeps its modelling instead of clipping.
      vec3 surface=mix(bed*.73,reflected,min(.8,.07+fresnel));
      surface+=sunlight*pow(spec,950.)*21.*daySun;
    #endif
    gl_FragColor=vec4(mix(texture2D(bottom,uv).rgb,surface,smoothstep(0.,.008,thickness)),1.);
    #ifdef STREAM
    if(debugMode>.5)gl_FragColor=vec4(S.b*1.4,abs(procHeight(p))*300.,stoneA.z>0.?.5:0.,1.)*vec4(1.,1.,1.,1.)+vec4(0.,0.,wa.y*.5,0.);
    if(debugMode>1.5)gl_FragColor=vec4(drift*2.+.5,S.a,1.);
    if(debugMode>2.5){vec2 d=p-stoneA.xy;gl_FragColor=vec4(step(0.,dot(d,along)),step(0.,d.y),abs(procHeight(p))*300.,1.);}
    #else
    // Puddles: 1 the reflection alone, 2 the bed alone, 3 the mirror coordinates.
    if(debugMode>.5)gl_FragColor=vec4(debugMode>2.5?vec3(rc,0.):debugMode>1.5?bed:reflected,1.);
    #endif
  }
`

function sheetGeometry(stream) {
  const position=[], uv=[], indices=[]
  if(stream) {
    for(let j=0;j<rows;j++){
      const z=originZ+j*dx, x=riverX(z), y=waterLine(z)
      position.push(x-halfWidth,y,z,x+halfWidth,y,z)
      uv.push(.5/columns,(j+.5)/rows,1-.5/columns,(j+.5)/rows)
      const i=j*2
      if(j)indices.push(i-2,i,i-1,i-1,i,i+1)
    }
  }else{
    for(const [x,z,w,d,y] of puddles){
      const i=position.length/3
      const a=w*1.31,b=d*1.31
      position.push(x-a,y,z-b,x+a,y,z-b,x-a,y,z+b,x+a,y,z+b)
      uv.push(-1.31,-1.31,1.31,-1.31,-1.31,1.31,1.31,1.31)
      indices.push(i,i+2,i+1,i+1,i+2,i+3)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(position,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(indices)
  return g
}

// For each lattice cell, the two nearest boulders (index + 1), so a fragment
// only shapes the wakes of the stones that can reach it.
function wakeTexture(){
  const data=new Uint8Array(columns*rows*4)
  const stones=boulders.map(([across,z,r])=>[riverX(z)+across,z,r])
  for(let j=0;j<rows;j++){
    const z=originZ+j*dx, c=riverX(z)-halfWidth
    for(let i=0;i<columns;i++){
      const x=c+i*dx
      const near=stones.map(([sx,sz,r],k)=>[Math.hypot(x-sx,z-sz)-r*(z>sz?4.5:1.5),k]).filter(([d])=>d<1.2).sort((a,b)=>a[0]-b[0])
      data[(i+j*columns)*4]=near[0]?near[0][1]+1:0
      data[(i+j*columns)*4+1]=near[1]?near[1][1]+1:0
    }
  }
  const t=new T.DataTexture(data,columns,rows)
  t.needsUpdate=true
  return {texture:t, stones:stones.map(([x,z,r])=>new T.Vector4(x,z,r*.9,1))}
}

export async function makeWater(ctx) {
  const { camera,renderer }=ctx
  const scene=new T.Scene()
  const flow=warmChannel(await initialState('river',riverBytes))
  ctx.flow=flow
  const field=new T.DataTexture(flow.encode(),columns,rows)
  field.minFilter=field.magFilter=T.LinearFilter
  field.needsUpdate=true
  const surfaceField=new T.DataTexture(flow.encodeSurface(),columns,rows)
  surfaceField.minFilter=surfaceField.magFilter=T.LinearFilter
  surfaceField.needsUpdate=true
  const caustics=makeCaustics(ctx,field), sources=caustics.sources.image.data
  ctx.caustics=caustics
  let debt=0
  ctx.onUpdate((time,dt)=>{
    // Legs in the water part the current; footfalls ring the surface.
    const wader=ctx.wader, legs=[]
    sources.fill(0)
    wader?.legs.forEach((l,k)=>{
      if(l.depth<.02)return
      legs.push(l)
      const up=flow.sample(l.x,l.z-.35)
      sources.set([l.x,l.z,l.r,Math.min(1,l.depth/.1)],k*4)
      sources.set([up.u-l.u,up.v-l.v],(k+2)*4)
    })
    flow.wade(legs)
    wader?.rings.slice(-12).forEach((r,k)=>sources.set([r.x,r.z,time-r.age,r.strength],(k+4)*4))
    caustics.sources.needsUpdate=true
    debt+=Math.min(dt,.15)
    if(debt<tick)return
    let steps=0
    while(debt>=tick){
      flow.step()
      debt-=tick
      steps++
    }
    flow.surface(steps*tick)
    flow.encode()
    flow.encodeSurface()
    field.needsUpdate=true
    surfaceField.needsUpdate=true
  })
  const channelPlane=new T.Plane(new T.Vector3(0,1,waterSlope),-waterLine(0)).normalize()
  const river=reflection(ctx,channelPlane,ctx.low?.39:.63)
  const rain=reflection(ctx,new T.Plane(new T.Vector3(0,1,0),.024),ctx.low?.285:.45)
  const wakes=wakeTexture()
  const light=surfaceLight(ctx)
  const common={
    resolution:{value:new T.Vector2()}, zBounds:{value:new T.Vector2(camera.near,camera.far)},
    rainfall:ctx.weather?.rain??{value:0}, squall:ctx.weather?.wind??{value:0}, pond:ctx.weather?.pond??{value:0},
    elapsed:ctx.time, ...light, sun:{value:sunDirection},
    grain:{value:ctx.noiseTexture}, current:{value:field}, bottom:{value:null},depthMap:{value:null},
    wadeSources:{value:caustics.sources}, ripple:{value:rippleMap()}, surfaceMap:{value:surfaceField},
    wakeMap:{value:wakes.texture}, stones:{value:wakes.stones},
    // Surface water runs faster than the depth-averaged lattice velocity.
    flowGain:{value:1.35}, debugMode:{value:0}
  }
  const surfaces=[river,rain].map((surface,i)=>{
    const mesh=new T.Mesh(sheetGeometry(i===0),new T.ShaderMaterial({
      vertexShader,fragmentShader,depthWrite:false,depthTest:false,
      defines:i===0?{STREAM:1,STONES:boulders.length}:{STONES:boulders.length},
      uniforms:{...common, mirrorMap:{value:surface.target.texture}, mirrorMatrix:{value:surface.matrix}}
    }))
    scene.add(mesh)
    return mesh
  })
  const paddy=makePaddy(ctx,common,light)
  scene.add(paddy.mesh)
  ctx.flotsam=makeFlotsam(ctx,flow)
  const deck=deckOcclusion()
  const frustum=new T.Frustum(), vp=new T.Matrix4()
  const pools=puddles.map(([x,z,w,d,y])=>new T.Box3().setFromCenterAndSize(
    new T.Vector3(x,y,z),new T.Vector3(w*2.7,.018,d*2.7)))
  const slices=Array.from({length:144},(_,i)=>{
    const z=i-71.5
    return new T.Box3().setFromCenterAndSize(new T.Vector3(riverX(z),waterLine(z),z),
      new T.Vector3(halfWidth*2+.82,.09,1.02))
  })
  function prepare(){
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    deck.update(camera)
    const visibleRiver=slices.filter(box=>frustum.intersectsBox(box)&&!deck.hidden(box))
    const visibleRain=pools.filter(box=>frustum.intersectsBox(box))
    surfaces[0].visible=visibleRiver.length>0
    surfaces[1].visible=visibleRain.length>0
    paddy.mesh.visible=paddy.prepare(frustum)
    if(surfaces[0].visible)river.draw(ctx.time.value,visibleRiver,.115)
    if(surfaces[1].visible)rain.draw(ctx.time.value,visibleRain,.046)
    return surfaces[0].visible||surfaces[1].visible||paddy.mesh.visible
  }
  function draw(hdr){
    light.sunDepth.value=ctx.sunShadow.map.depthTexture
    common.resolution.value.set(hdr.width,hdr.height)
    common.bottom.value=hdr.texture
    common.depthMap.value=hdr.depthTexture
    renderer.autoClear=false
    renderer.render(scene,camera)
    renderer.autoClear=true
  }
  return {prepare,draw,river,rain,paddy,common}
}
