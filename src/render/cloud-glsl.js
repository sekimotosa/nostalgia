import { CELL, SHAPES } from './cloud-shapes.js'
import { MAX_CLOUDS, SIGMA } from './cloud-field.js'
import { SKY_LUT_GLSL } from './time-of-day.js'

// Clear-sky radiance without the sun disk; shared by the dome and cloud haze.
// The gradient was tuned at 13:00; the clock tints it per direction from a
// physical sky (render/time-of-day.js, sky-model.js): exactly 1 at 13:00,
// toward dusk orange by the sun, pink and violet opposite, deep blue above.
export const skyGLSL = /*glsl*/`
  uniform vec3 daySun;
  uniform vec4 daySky;
  uniform vec3 dayCloud;
  ${SKY_LUT_GLSL}
  vec3 skyColor(vec3 r, vec3 sun) {
    float h=max(0.,r.y);
    float mu=max(0.,dot(r,sun));
    vec3 sky=mix(vec3(.027,.162,.514),vec3(.78,1.06,1.41),exp(-h*5.55));
    sky+=vec3(.013,.056,.083)*(1.-h);
    vec3 tint, glow;
    skyTint(r,tint,glow);
    sky=sky*tint+glow;
    sky+=(vec3(.29,.258,.23)*pow(mu,9.)+vec3(2.7,2.12,1.48)*pow(mu,144.))*daySun;
    return sky;
  }
`

// Weather (render/weather.js): a grey deck at DECK metres that veils the blue
// for 曇り and closes for 雨. Its texture is the cumulus tile noise projected
// onto the deck plane, drifting with the cloud wind (faster in a strong wind);
// far off it averages out to an even grey, as a real overcast does toward the
// horizon. deckAt(rd) gives (thickness 0..1, opacity 0..1); the dome, the cloud
// haze and every reflection (which march clouds() inline) share it.
// Needs cloudNoise, cloudClock, cloudWind, cloudSun and skyGLSL's day uniforms.
export const deckGLSL = /*glsl*/`
  uniform float weatherOvercast, weatherRain, weatherWind;
  const float DECK=2600.;
  vec2 deckAt(vec3 rd){
    float y=max(rd.y,.03);
    float dist=DECK/y;
    vec2 p=rd.xz*dist+cloudWind.xz*cloudClock*(7.+16.*weatherWind);
    float slow=cloudClock*(.0004+.0012*weatherWind);
    float n=texture(cloudNoise,vec3(p*(1./6400.),.17+slow)).r*.6
      +texture(cloudNoise,vec3(p*(1./2300.)+.31,.61+slow*1.7)).g*.28
      +texture(cloudNoise,vec3(p*(1./760.)+.73,.43)).b*.12;
    // The projection squeezes toward the horizon; there the deck is a smooth grey.
    n=mix(.5,n,exp(-dist*(1./22000.)));
    float o=weatherOvercast;
    // 曇り: lumpy stratocumulus with thin breaks; 雨: a closed, smoother slate deck.
    float thick=clamp((n-.5)*mix(5.6,1.7,weatherRain)+o*1.3-.4,0.,1.);
    float alpha=clamp(o*1.45,0.,1.)*mix(.42,1.,smoothstep(0.,1.,thick));
    // Low down the eye looks through miles of it.
    alpha=mix(alpha,clamp(o*1.6,0.,1.),smoothstep(.3,0.,rd.y));
    return vec2(thick,alpha);
  }
  vec3 deckColor(vec3 rd, vec2 deck){
    float mu=max(0.,dot(rd,cloudSun));
    // Lit from above and through: thick cells are darker underneath. Rain
    // lowers and thickens it into slate.
    vec3 base=vec3(.74,.78,.83)*mix(1.2,.48,deck.x)*mix(1.,.5,weatherRain);
    // Under rain, ragged low scud races beneath the deck: darker, torn
    // patches that drift faster than the layer above.
    if(weatherRain>0.){
      float y=max(rd.y,.03);
      vec2 q=rd.xz*(900./y)+cloudWind.xz*cloudClock*(22.+30.*weatherWind);
      float scud=texture(cloudNoise,vec3(q*(1./1500.),.83+cloudClock*.002)).r*.65+texture(cloudNoise,vec3(q*(1./520.)+.2,.29)).g*.35;
      scud=smoothstep(.45,.72,scud)*exp(-900./y*(1./9000.));
      base*=1.-.32*weatherRain*scud;
    }
    // A brighter band low in the sky, where the deck is seen edge-on.
    base*=mix(1.1,1.,smoothstep(0.,.35,rd.y));
    // The sun as a pale patch where the deck thins (薄日).
    vec3 sun=vec3(1.,.95,.86)*dayCloud*(1.-deck.x)*(1.-.75*weatherRain)*(.35*pow(mu,5.)+.9*pow(mu,48.));
    return (base+sun)*daySky.rgb;
  }
  vec3 weatherSky(vec3 sky, vec3 rd){
    if(weatherOvercast<.002) return sky;
    vec2 deck=deckAt(rd);
    return mix(sky,deckColor(rd,deck),deck.y);
  }
`

// World-space cumulus: each cloud is a rotated, scaled box around one shape of
// the signed distance atlas, displaced by tiling noise that rises with time.
// Rays sphere-trace the empty space, then integrate in growing steps with a
// short march toward the sun for self shadowing.
export const cloudGLSL = /*glsl*/`
  precision highp sampler3D;
  #ifndef SHADOW_STEPS
  #define SHADOW_STEPS 1
  #endif
  #ifndef LIGHT_STEPS
  #define LIGHT_STEPS 3
  #endif
  const float CLOUD_SUN=2.7, CLOUD_AMB=1.4;
  uniform sampler3D cloudShape;
  uniform sampler3D cloudNoise;
  uniform vec4 cloudA[${MAX_CLOUDS}];
  uniform vec4 cloudB[${MAX_CLOUDS}];
  uniform vec4 cloudC[${MAX_CLOUDS}];
  uniform int cloudCount;
  uniform float cloudClock;
  uniform vec3 cloudSun;
  uniform vec3 cloudWind;
  const float CELLS=${CELL}.;
  const float SIGMA=${SIGMA};
  ${deckGLSL}
  struct Cloud { vec3 o; vec3 d; vec3 sun; vec3 size; vec3 inv; float vox; float shape; float bias; vec3 seed; float tower; vec2 wind; };

  float shapeField(vec3 u, float shape){
    u=clamp(u,vec3(.5/CELLS),vec3(1.-.5/CELLS));
    return texture(cloudShape,vec3(u.xy,(shape+u.z)/${SHAPES}.)).r*63.75-32.;
  }
  vec3 local(vec3 v, vec2 cs){ return vec3(cs.x*v.x+cs.y*v.z, v.y, -cs.y*v.x+cs.x*v.z); }

  // Ray against cloud i: local frame and the span inside its box.
  bool cloudSetup(int i, vec3 ro, vec3 rd, out Cloud c, out vec2 span){
    vec4 A=cloudA[i], B=cloudB[i], C=cloudC[i];
    vec3 oc=ro-vec3(A.x,A.y+B.y*.5,A.z);
    float b=dot(oc,rd), q=dot(oc,oc)-A.w*A.w;
    if(b*b-q<0. || (q>0. && b>0.)) return false;
    c.o=local(ro-A.xyz,C.xy);
    c.d=local(rd,C.xy);
    c.sun=local(cloudSun,C.xy);
    c.wind=local(cloudWind,C.xy).xz;
    c.tower=step(B.z,0.);
    c.size=vec3(abs(B.x),B.y,abs(B.z));
    c.inv=1./vec3(2.*B.x,B.y,2.*abs(B.z));
    c.vox=B.w;
    c.shape=floor(C.w);
    // Under rain the low cumulus swell into ragged, heavier scud.
    // Under a grey sky the convection dies: the 入道雲 (towers) sink and
    // wear away with the overcast, the small cumulus swell and spread into
    // flatter, greyer heaps. Rain clears them all (see clouds()).
    c.bias=C.z+weatherRain*3.+weatherOvercast*mix(1.8,-9.,step(B.z,0.));
    c.seed=fract(C.w)*vec3(61.,37.,53.);
    vec3 lo=vec3(-c.size.x,0.,-c.size.z), hi=vec3(c.size.x,c.size.y,c.size.z);
    vec3 inv=1./c.d;
    vec3 t0=(lo-c.o)*inv, t1=(hi-c.o)*inv;
    vec3 tn=min(t0,t1), tf=max(t0,t1);
    span=vec2(max(max(tn.x,tn.y),max(tn.z,0.)), min(min(tf.x,tf.y),tf.z));
    return span.y>span.x;
  }

  // Signed distance (horizontal voxels, + inside) with cauliflower noise.
  float cloudField(Cloud c, vec3 p, float detail){
    vec3 u=p*c.inv+vec3(.5,0.,.5);
    float d=shapeField(u,c.shape)+c.bias;
    if(detail<.5 || d<-7.) return d;
    float rise=cloudClock*mix(1.7,5.5,c.tower);
    vec3 q=(p-vec3(0.,rise,0.))/(c.vox*46.)+c.seed;
    vec4 n=texture(cloudNoise,q);
    float fine=texture(cloudNoise,q*3.1+vec3(.31,.17,.73)).g;
    #ifdef CLOUD_CHEAP
    float finest=.5;
    #else
    float finest=texture(cloudNoise,q*9.7+vec3(.71,.29,.13)).g;
    #endif
    float up=smoothstep(.0,.07,u.y);
    // Lobes swell on the rising upwind side; the downwind side frays into wisps,
    // and wear grows as the cloud evaporates.
    float lee=clamp(dot(p.xz/c.size.xz,c.wind),0.,1.);
    float wear=clamp(-c.bias*.08,0.,1.)+lee*.7;
    d+=((n.r-.52)*4.4+((fine-.5)*1.5*(1.+wear)+(finest-.5)*.6)*(.6+.9*u.y))*up - wear*(n.b*2.6+(1.-fine)*1.6);
    d=min(d,(u.y-.03)*c.size.y/c.vox+(n.a-.5)*1.2);
    // Soft, hazy lee side and base; crisp sunlit crowns.
    return d*mix(1.,.6,lee)*mix(.7,1.,smoothstep(.02,.12,u.y));
  }
  float cloudDensity(float d){ return smoothstep(0.,1.1,d); }

  float hg(float mu,float g){ float g2=g*g; return (1.-g2)/pow(1.+g2-2.*g*mu,1.5); }
  // Several orders of scattering: each weaker, less extinguished, more isotropic.
  // x: single scattering; y: higher orders, which reach into the shade.
  vec2 sunScatter(float od,float mu){
    vec2 s=vec2(exp(-od)*mix(hg(mu,.62),hg(mu,-.22),.38),0.);
    float a=.55, b=.3, k=.3;
    for(int i=0;i<2;i++){
      s.y+=a*exp(-od*b)*mix(hg(mu,.62*k),hg(mu,-.22*k),.38);
      a*=.5; b*=.3; k*=.5;
    }
    // Diffusion through the whole cloud: thin parts glow, thick cores stay grey.
    s.y+=.3/(1.+.16*od);
    return s;
  }
  float sunDepth(Cloud c, vec3 p){
    float od=0., t=0., dt=.7;
    for(int k=0;k<LIGHT_STEPS;k++){
      t+=dt;
      od+=cloudDensity(cloudField(c,p+c.sun*t*c.vox,k<2?1.:0.)+.3)*dt;
      dt*=2.6;
    }
    return od*c.vox*SIGMA;
  }

  void marchCloud(Cloud c, vec2 span, vec3 rd, float pixel, int steps, inout vec3 col, inout float T, inout vec2 depth){
    float mu=dot(rd,cloudSun);
    float t=span.x;
    float inside=0.;
    for(int k=0;k<steps;k++){
      if(t>span.y || T<.01) break;
      vec3 p=c.o+c.d*t;
      float foot=max(t*pixel,.3*c.vox);
      float d=cloudField(c,p,1.);
      if(d<0.){
        t+=max(d<-7.?(-d-6.)*c.vox:-d*.55*c.vox,foot);
        inside=0.;
        continue;
      }
      float dt=max(foot,.45*c.vox)*(1.+.45*inside);
      inside+=1.;
      float sig=SIGMA*cloudDensity(d);
      float h=clamp(p.y/c.size.y,0.,1.);
      // Sky light comes from above: a lobe's underside sits under cloud, its
      // crown does not. A normal from the shape keeps lobes readable in shade.
      #ifdef CLOUD_CHEAP
      float above=cloudDensity(cloudField(c,p+vec3(0.,2.5*c.vox,0.),0.));
      vec3 N=vec3(0.,1.,0.); float near=0.;
      #else
      float above=cloudDensity(cloudField(c,p+vec3(0.,1.2*c.vox,0.),1.))*.55+cloudDensity(cloudField(c,p+vec3(0.,4.*c.vox,0.),0.))*.45;
      vec3 u=p*c.inv+vec3(.5,0.,.5);
      float e=1.5/CELLS, f0=shapeField(u,c.shape);
      vec3 g=vec3(shapeField(u+vec3(e,0.,0.),c.shape),shapeField(u+vec3(0.,e,0.),c.shape),shapeField(u+vec3(0.,0.,e),c.shape))-f0;
      vec3 N=-normalize(g*sign(c.inv)/vec3(c.size.x,.5*c.size.y,c.size.z)+1e-6);
      float near=smoothstep(5.,1.,d);
      #endif
      float sky=(1.-.6*above)*mix(.62,.3+.7*(.5+.5*N.y),near);
      float open=exp(-max(d,0.)*.07)*sky*(.6+.4*h);
      vec2 scatter=sunScatter(sunDepth(c,p),mu);
      float wrap=mix(.55,.2+.9*(.5+.5*dot(N,c.sun)),near)*(1.-.4*above);
      vec3 sunlit=vec3(1.,.95,.87)*dayCloud*CLOUD_SUN*(scatter.x+scatter.y*wrap)*(1.-.88*weatherOvercast);
      // Sunlit fields and paddies light the base from below: blue-grey, not charcoal.
      // Under the deck the light from above is grey, and the ground below is dull.
      vec3 skyAbove=mix(mix(vec3(.34,.4,.5),vec3(.6,.72,1.),h),mix(vec3(.4,.42,.45),vec3(.62,.65,.7),h)*mix(1.,.55,weatherRain),weatherOvercast);
      vec3 amb=(skyAbove*open*CLOUD_AMB*(1.-.25*weatherOvercast)+vec3(.22,.21,.17)*(1.-h)*mix(.5,.5-.5*N.y,near)*(1.-.5*weatherOvercast))*daySky.rgb;
      float tr=exp(-sig*dt);
      float w=T*(1.-tr);
      col+=(sunlit+amb)*w;
      depth+=vec2(t*w,w);
      T*=tr;
      t+=dt;
    }
  }

  // Humid haze between the eye and a cloud: thick near the ground.
  float hazeDepth(float dist,float ry){
    float s=max(ry,.015), H=1700.;
    return H/s*(1.-exp(-dist*s/H))/11000.;
  }

  vec4 clouds(vec3 ro, vec3 rd, float pixel, int steps){
    vec3 col=vec3(0.); float T=1.; vec2 depth=vec2(0.);
    if(rd.y<-.01) return vec4(0.,0.,0.,1.);
    // A settled rain: one closed deck, no cumulus at all (and no marching).
    if(weatherRain>.985) return vec4(0.,0.,0.,1.);
    for(int i=0;i<${MAX_CLOUDS};i++){
      if(i>=cloudCount || T<.01) break;
      Cloud c; vec2 span;
      if(cloudSetup(i,ro,rd,c,span)) marchCloud(c,span,rd,pixel,steps,col,T,depth);
    }
    if(T<.012) T=0.;
    if(depth.y>0.){
      float dist=depth.x/depth.y;
      float haze=1.-exp(-hazeDepth(dist,rd.y));
      col=mix(col,weatherSky(skyColor(rd,cloudSun),rd)*(1.-T),haze);
      // Beyond a few km the deck hides the towers: show the deck instead.
      // In rain the eye sees only the nearest ragged scud, dark, through the murk.
      if(weatherOvercast>.002){
        float hide=clamp(weatherOvercast*1.25,0.,1.)*smoothstep(1400.,7000.,dist);
        // Under the grey deck the heaps are grey too, their tops unlit.
        col*=1.-.38*weatherOvercast;
        hide=max(hide,weatherRain*mix(smoothstep(400.,3200.,dist)*.92,1.,smoothstep(.4,.95,weatherRain)));
        col*=(1.-hide)*mix(1.,.62,weatherRain);
        T=mix(T,1.,hide);
      }
    }
    return vec4(col,T);
  }

  // Optical depth of sunlight from a ground point.
  float cloudShadowDepth(vec3 ro){
    float od=0.;
    for(int i=0;i<${MAX_CLOUDS};i++){
      if(i>=cloudCount || od>6.) break;
      Cloud c; vec2 span;
      if(!cloudSetup(i,ro,cloudSun,c,span)) continue;
      float t=span.x;
      for(int k=0;k<SHADOW_STEPS;k++){
        if(t>span.y || od>6.) break;
        float d=cloudField(c,c.o+c.d*t,1.);
        if(d<0.){ t+=max(d<-7.?(-d-6.):-d*.55,.5)*c.vox; continue; }
        float dt=c.vox;
        od+=smoothstep(-.4,2.2,d)*dt*SIGMA;
        t+=dt;
      }
    }
    return od;
  }
`
