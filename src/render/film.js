import * as T from 'three'
import { sunDirection } from './sky.js'
import { onSun, dayUniforms } from './time-of-day.js'
import { summerGLSL, summerFactors, summerEnabled, makeSummerUniforms, makeDust } from './summer.js'

// All scene, reflection, bounce and meter passes operate on linear radiance.
// Presentation is the only pass which compresses highlights and encodes to sRGB.
const plane = new T.BufferGeometry()
plane.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3))
const vertexShader = /*glsl*/`
  varying vec2 uvScreen;
  void main() { uvScreen = position.xy * .5 + .5; gl_Position = vec4(position,1.); }
`
const common = /*glsl*/`
  varying vec2 uvScreen;
  uniform sampler2D frame;
  uniform sampler2D zBuffer;
  uniform vec2 pixel;
  uniform vec2 zRange;
  uniform vec2 focal;
  float linearDepth(vec2 p) {
    float z=texture2D(zBuffer,p).x;
    return zRange.x*zRange.y/(zRange.y + z*(zRange.x-zRange.y));
  }
  vec3 point(vec2 p) {
    return vec3((p*2.-1.)*focal,-1.)*linearDepth(p);
  }
  float luma(vec3 c) { return dot(c,vec3(.2126,.7152,.0722)); }
`

// Use the shorter one-sided derivative at discontinuities. This keeps foreground
// normals off the horizon when looking between blades of grass or power lines.
const gather = /*glsl*/`
  vec3 closer(vec3 a,vec3 b) { return dot(a,a)<dot(b,b)?a:b; }
  void main(){
    // Sample texel centres, including at half resolution. A half-texel tie in
    // the nearest depth lookup can make two adjacent samples collapse to one.
    vec2 uv=(floor(uvScreen/pixel)+.5)*pixel;
    vec3 p=point(uv);
    float range=-p.z;
    if(range>54.) {gl_FragColor=vec4(0.,0.,0.,range);return;}
    vec3 dx=closer(point(uv+vec2(pixel.x,0.))-p, p-point(uv-vec2(pixel.x,0.)));
    vec3 dy=closer(point(uv+vec2(0.,pixel.y))-p, p-point(uv-vec2(0.,pixel.y)));
    vec3 n=normalize(cross(dx,dy));
    vec3 incoming=vec3(0.);
    float occlusion=0.;
    float angle=fract(dot(gl_FragCoord.xy,vec2(.754877666,.569840296)))*6.283;
    vec2 dir=vec2(cos(angle),sin(angle));
    mat2 turn=mat2(-.7373688,-.6754903,.6754903,-.7373688);
    vec2 radius=clamp(1.8/range,.043,.39)*vec2(focal.y/focal.x,1.);
    for(int i=0;i<GI_SAMPLES;i++){
      dir=turn*dir;
      float ring=(float(i)+.42)/float(GI_SAMPLES);
      vec2 q=uv+dir*(pixel*2.+radius*ring*ring);
      if(any(greaterThan(abs(q-.5),vec2(.499))))continue;
      vec3 delta=point(q)-p;
      float d2=dot(delta,delta)+1e-6;
      vec3 wi=delta*inversesqrt(d2);
      float weight=max(0.,dot(n,wi)-.064) * max(0.,1.-d2*.46);
      float solidAngle=weight/(1.+d2*3.5);
      occlusion+=solidAngle;
      // Samples behind the foreground and those facing away have little projected area.
      float projected=max(.08, -wi.z*.69+.31);
      incoming+=min(texture2D(frame,q).rgb, vec3(2.8))*weight*projected;
    }
    vec3 local=texture2D(frame,uv).rgb;
    float ao=min(.69,occlusion*(3.85/float(GI_SAMPLES)));
    vec3 albedo=clamp(sqrt(local),vec3(.09),vec3(.86));
    vec3 bounce=incoming*albedo*(1.73/float(GI_SAMPLES));
    vec3 result=(bounce-min(local,vec3(.78))*ao)*(1.-smoothstep(22.,54.,range));
    gl_FragColor=vec4(result,range);
  }
`

const meter = /*glsl*/`
  void main(){
    vec2 xy=uvScreen-.5;
    vec3 c=texture2D(frame,uvScreen).rgb;
    float weight=1.1-dot(xy,xy)*1.85;
    float lum=log(clamp(luma(c),.015,2.5));
    gl_FragColor=vec4(lum*weight,weight,0.,1.);
  }
`
const adapt = /*glsl*/`
  uniform sampler2D lightMeter;
  uniform sampler2D history;
  uniform float delta;
  uniform float exposureCeiling;
  uniform float exposureBias;
  void main(){
    vec2 measured=textureLod(lightMeter,vec2(.5),5.).rg;
    float average=exp(measured.r/measured.g);
    float old=texture2D(history,vec2(.5)).r;
    float goal=clamp(1.06*pow(.26/max(.004,average),.5),.66,exposureCeiling)*exposureBias;
    float speed=old<goal?1.9:3.1;
    float exposure=delta<0.?goal:mix(old,goal,1.-exp(-max(0.,delta)*speed));
    gl_FragColor=vec4(exposure,average,0.,1.);
  }
`

// Highlights as the film will see them, after the meter has set exposure. The
// same buffer feeds the lens bloom and the red halation of the emulsion.
const bloom = /*glsl*/`
  uniform sampler2D exposure;
  uniform float ev;
  void main(){
    float e=texture2D(exposure,vec2(.5)).r*ev;
    vec3 sum=vec3(0.);
    for(int i=0;i<4;i++) {
      vec2 dir=vec2(mod(float(i),2.),floor(float(i)/2.))-.5;
      vec3 c=texture2D(frame,uvScreen+dir*pixel*3.).rgb;
      sum+=min(c,vec3(13.))*smoothstep(.45,3.,luma(c)*e);
    }
    gl_FragColor=vec4(sum*.25,1.);
  }
`

// Presentation: a 24 mm lens on 35 mm colour negative, printed. Order follows
// the light: air between subject and lens, lens (distortion, lateral colour,
// corner softness, veiling glare, vignette), emulsion (halation, H&D curve,
// dye layer crosstalk, grain), then the print grade and sRGB.
const finish = () => /*glsl*/`
  uniform sampler2D indirect;
  uniform sampler2D exposure;
  uniform sampler2D bright;
  uniform float clock;
  uniform vec2 giPixel;
  uniform float ev;
  uniform float sunlight;
  uniform vec3 sunView;
  uniform vec3 hazeColor;
  uniform float rainMist;
  uniform vec4 daySky;
  uniform float aspect;

  // Characteristic curve of negative + print: a logistic in log exposure.
  // Fitted so sunlit dirt prints light (~.74 sRGB) and its contact shadow dark
  // but readable (~.24); clouds roll off over four stops instead of clipping.
  vec3 negative(vec3 x){
    vec3 stops=log2(max(x,vec3(1e-6))/.18);
    // Longer shoulder: compress above ~2 stops over grey so cloud modelling survives.
    stops-=.38*log(1.+exp(stops-1.9));
    return 1./(1.+exp(-FILM_CONTRAST*(stops-1.02)));
  }
  float hash(vec3 p) {
    p=fract(p*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  // Value noise on a lattice in frame-height units, so the grain looks the same
  // at every canvas resolution. Below a pixel, cells average out, as on film.
  float lattice(vec2 q, float seed) {
    vec2 i=floor(q), f=q-i;
    f=f*f*(3.-2.*f);
    float a=hash(vec3(i,seed)), b=hash(vec3(i+vec2(1.,0.),seed));
    float c=hash(vec3(i+vec2(0.,1.),seed)), d=hash(vec3(i+1.,seed));
    return mix(mix(a,b,f.x),mix(c,d,f.x),f.y)-.5;
  }
  vec3 grain(vec2 frag, float frame) {
    float height=1./pixel.y;
    float cells=GRAIN_CELLS;
    // Size of one grain cell in pixels, clamped to one pixel when finer.
    float size=max(1.,height/cells);
    float fine=min(1.,height/cells);
    vec2 q=frag/size;
    float seed=mod(frame,61.)*7.31;
    // Dye clouds clump: a fine cell plus a coarser clump, per dye layer.
    float shared=lattice(q,seed)+.3*lattice(q*.5+17.3,seed+.5);
    vec3 layers=vec3(lattice(q+vec2(31.7,9.1),seed+.21),lattice(q+vec2(5.3,71.9),seed+.37),lattice(q+vec2(53.1,23.3),seed+.83));
    vec3 g=shared*vec3(.8)+layers*vec3(.5,.42,.72);
    return g*sqrt(fine)*1.6;
  }
  // A mip level of the highlights read through a cubic B-spline (four
  // bilinear taps). Bilinear magnification draws the level's texel grid: at
  // dusk the halation around a small, very bright lamp showed as a square.
  vec3 spline(vec2 uv, int level) {
    vec2 size=vec2(textureSize(bright,level));
    vec2 p=uv*size-.5, f=fract(p);
    p-=f;
    vec2 f2=f*f, f3=f2*f;
    vec2 w0=(1.-3.*f+3.*f2-f3)/6., w1=(4.-6.*f2+3.*f3)/6., w2=(1.+3.*f+3.*f2-3.*f3)/6., w3=f3/6.;
    vec2 s0=w0+w1, s1=w2+w3;
    vec2 a=(p-.5+w1/s0)/size, b=(p+1.5+w3/s1)/size;
    float lod=float(level);
    return s0.y*(s0.x*textureLod(bright,a,lod).rgb+s1.x*textureLod(bright,vec2(b.x,a.y),lod).rgb)
      +s1.y*(s0.x*textureLod(bright,vec2(a.x,b.y),lod).rgb+s1.x*textureLod(bright,b,lod).rgb);
  }
  ${summerGLSL}
  float shadow0(float l){ return 1.-smoothstep(.0,.06,l); }
  vec3 filteredGI(vec2 uv, float depth) {
    if(depth>54.) return vec3(0.);
    vec2 center=floor(uv/giPixel-.5)+.5;
    vec3 energy=vec3(0.);
    float total=.0001;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 p=center+vec2(float(x),float(y));
      vec4 s=texture2D(indirect,p*giPixel);
      vec2 d=p-uv/giPixel;
      float weight=exp(-abs(s.a-depth)*9./(.27+.106*depth)-.43*dot(d,d));
      total+=weight;
      energy+=s.rgb*weight;
    }
    return energy/total;
  }
  // Edge-aware resolve with lateral colour that grows towards the corners and
  // a softer, slightly smeared image there (field curvature of a cheap wide).
  vec3 sampleScene(vec2 uv, float edge2) {
    vec2 spread=pixel*(1.+1.6*edge2);
    vec3 c=texture2D(frame,uv).rgb;
    vec3 n=texture2D(frame,uv+vec2(0.,spread.y)).rgb;
    vec3 s=texture2D(frame,uv-vec2(0.,spread.y)).rgb;
    vec3 e=texture2D(frame,uv+vec2(spread.x,0.)).rgb;
    vec3 w=texture2D(frame,uv-vec2(spread.x,0.)).rgb;
    vec2 grad=vec2(luma(e-w),luma(n-s));
    vec2 tangent=vec2(-grad.y,grad.x)/(length(grad)+.0001);
    vec3 along=.5*(texture2D(frame,uv+pixel*tangent*.65).rgb+texture2D(frame,uv-pixel*tangent*.65).rgb);
    float contrast=smoothstep(.035,.32,length(grad));
    vec3 average=.25*(s+n+w+e);
    c=mix(c+(c-average)*(.1-.1*edge2),along,.5*contrast);
    c=mix(c,average,.42*edge2);
    // Lateral chromatic aberration: red magnified, blue reduced, edges only.
    vec2 shift=(uv-.5)*.0042*edge2;
    float r=texture2D(frame,uv+shift).r, b=texture2D(frame,uv-shift).b;
    float k=texture2D(frame,uv).r, kb=texture2D(frame,uv).b;
    c.r+=r-k; c.b+=b-kb;
    return max(c,0.);
  }
  void main(){
    vec2 p=uvScreen*2.-1.;
    // Radius normalised to 1 at the frame corners.
    vec2 frameXY=p*vec2(aspect,1.)/length(vec2(aspect,1.));
    float r2=dot(frameXY,frameXY);
    // Mild barrel distortion of a ~24 mm retrofocus wide.
    vec2 uv=.5+.5*p*(1.+.034*r2)/1.034;
    float edge2=smoothstep(.22,1.,r2);
    edge2*=edge2;
    float depth=linearDepth(uv);
    vec3 ray=normalize(vec3((uv*2.-1.)*focal,-1.));
    vec3 rayWorld=viewToWorld*ray;
    // Heat shimmer: the image of the hot distance only (render/summer.js).
    vec3 c=sampleScene(heatShimmer(uv,depth,rayWorld),edge2);
    c+=filteredGI(uv,depth);

    // Summer air between the lens and the subject: humid haze scatters warm
    // light forwards around the sun and lifts the distance towards blue-grey.
    float mu=dot(ray,sunView);
    float sky=step(FAR_SKY,depth);
    float air=(1.-exp(-depth/HAZE_DISTANCE))*(1.-sky);
    float forward=.6*pow(max(mu,0.),6.)+.25*pow(max(mu,0.),40.);
    vec3 inscatter=hazeColor*(.55+.45*sunlight)*(1.+forward*sunlight*2.2);
    float grey=luma(c);
    c=mix(c,vec3(grey),air*.3);
    c=mix(c,inscatter,air*.42);
    // Rain (REF_INFO4 曇りと雨): a white veil of falling water and spray
    // swallows the middle distance within a few tens of metres; the near
    // leaves keep their deep, wet colour. The veil is lit by the grey sky.
    if(rainMist>0.){
      float veil=rainMist*(1.-exp(-max(depth-4.,0.)/52.))*(1.-sky);
      vec3 mistColor=vec3(.35,.385,.38)*daySky.rgb;
      c=mix(c,mistColor,veil*.78);
    }

    // Blue sky prints deeper than it measures (red-blind blue layer, a lens
    // without UV haze): darken and enrich only the blue of the open sky, not
    // the white of the clouds.
    float blueness=clamp((c.b-c.r)/max(c.b,1e-4)*1.6-.25,0.,1.)*sky;
    c=mix(c,mix(vec3(luma(c)),c,1.18)*.78,blueness);
    c=summerSky(c,sky,rayWorld);

    vec3 soft=spline(uv,1);
    vec3 glow=soft*.4+textureLod(bright,uv,3.8).rgb*.45+textureLod(bright,uv,5.3).rgb*.15;
    // A clear summer day blooms a little more, and warmer.
    c+=glow*(vec3(.04,.037,.033)+summerDay*vec3(.05,.04,.02));
    // Veiling glare: stray light inside an uncoated-ish lens lifts the frame
    // most when looking towards the sun.
    float e=texture2D(exposure,vec2(.5)).r;
    float average=texture2D(exposure,vec2(.5)).g;
    float towards=smoothstep(.1,1.,mu)*sunlight;
    c+=vec3(1.,.96,.88)*average*(.012+.05*towards*towards);
    // Vignetting: natural falloff plus a little mechanical cut in the corners.
    c*=(1.-.16*r2)*(1.-.16*edge2);
    vec3 x=c*(e*ev);

    // Halation: bright light scatters off the film base back into the red layer.
    vec3 halo=textureLod(bright,uv,.6).rgb*.55+soft*.45;
    x+=halo*(e*ev)*vec3(.115,.032,.008);

    vec3 y=negative(x);
    // Dye crosstalk: a slightly richer middle, quieter deep shadows.
    float lum=luma(y);
    float mids=smoothstep(.0,.18,lum)*(1.-smoothstep(.5,1.,lum));
    y=max(mix(vec3(lum),y,.93+.14*mids),0.);
    // Foliage on colour negative reads yellower and less electric than the
    // render's cyan-greens.
    float leafy=smoothstep(.0,.12,y.g-max(y.r,y.b))*(1.-shadow0(lum));
    y.r+=(y.g-y.r)*.16*leafy;
    y=mix(y,vec3(luma(y)),.05*leafy);
    y=summerPrint(y,leafy);
    // Rain-washed leaves: the dust is off and the green runs deep.
    y=max(mix(vec3(luma(y)),y,1.+.3*rainMist*leafy)*(1.-.08*rainMist*leafy),0.);
    // Colour negative print grade: warm cream highlights, slightly cool shadows.
    float shadow=1.-smoothstep(.0,.16,lum);
    float light=smoothstep(.22,.95,lum);
    y*=mix(vec3(1.),vec3(.955,1.,1.05),shadow*.85);
    y*=mix(vec3(1.),vec3(1.035,1.012,.95),light);
    y=y*vec3(1.012,1.,.985);
    // Print blacks are lifted a touch, never milky.
    y=vec3(.0055,.006,.0068)+y*.99;

    // Grain lives in density, strongest in the lower middle tones.
    float density=clamp(lum,0.,1.);
    float amount=.035+.075*smoothstep(.0,.06,density)*(1.-smoothstep(.12,.7,density));
    y*=exp(grain(gl_FragCoord.xy,floor(clock*24.))*amount);
    y=clamp(y,0.,1.);
    y=mix(12.92*y,1.055*pow(y,vec3(1./2.4))-.055,step(.0031308,y));
    gl_FragColor=vec4(y,1.);
  }
`

export function createFilm(ctx) {
  const { renderer, camera, scene, low, time } = ctx
  const type = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float') ?
    T.HalfFloatType : T.UnsignedByteType
  const make = (width, height, opts) => new T.WebGLRenderTarget(width, height, {
    type, depthBuffer: false, ...opts
  })
  const mip = { generateMipmaps: true, minFilter: T.LinearMipMapLinearFilter }
  const hdr = make(1, 1, { samples: low ? 0 : 4, depthBuffer: true, depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType) })
  const water = make(1, 1)
  const indirect = make(1, 1, { minFilter: T.NearestFilter, magFilter: T.NearestFilter })
  const bright = make(1, 1, mip)
  const logs = make(32, 32, mip)
  const history = [make(1, 1), make(1, 1)]
  const uniforms = {
    frame: { value: hdr.texture }, zBuffer: { value: hdr.depthTexture },
    indirect: { value: indirect.texture }, bright: { value: bright.texture },
    lightMeter: { value: logs.texture }, exposure: { value: history[0].texture },
    history: { value: history[1].texture }, delta: { value: -1 },
    ev: { value: .84 }, pixel: { value: new T.Vector2() }, giPixel: { value: new T.Vector2() },
    zRange: { value: new T.Vector2(camera.near,camera.far) },
    focal: { value: new T.Vector2() }, clock: time,
    sunlight: ctx.sunlight, sunView: { value: new T.Vector3() }, aspect: { value: 1 },
    // Inscattered radiance of hazy summer air (linear, before exposure).
    hazeColor: { value: new T.Color(.31,.36,.43) },
    // The meter opens up further after sunset (a slower shutter at dusk).
    exposureCeiling: { value: 2.2 },
    // Rain: the depth veil (above) and a darker meter, so a rainy day reads
    // as dim rather than metered back up to a bright grey.
    rainMist: { value: 0 }, exposureBias: { value: 1 }, daySky: dayUniforms.daySky,
    ...makeSummerUniforms()
  }
  // 夏の表現 (render/summer.js): grade, heat shimmer and dust, weighted by the
  // weather and the sun every frame. ?summer=0 or film.summer.enabled=false.
  const dust = makeDust(ctx)
  // heatScale: a tuning/inspection multiplier for the shimmer (captures).
  const summer = { enabled: summerEnabled(), dust, heatScale: 1, factors: summerFactors({ enabled: false }) }
  // The air's own glow dims and warms with the sun (render/time-of-day.js).
  const haze = uniforms.hazeColor.value.clone()
  onSun(day => {
    uniforms.hazeColor.value.copy(haze).multiply(day.hazeTint)
    uniforms.exposureCeiling.value = 2.2 + 1.6 * day.dusk
  })
  const screen = new T.OrthographicCamera(-1,1,1,-1,0,1)
  const pass = fragmentShader => {
    const material = new T.ShaderMaterial({
      uniforms, vertexShader, fragmentShader: common + fragmentShader, depthTest:false, depthWrite:false,
      defines:{ GI_SAMPLES: low ? 9 : 16, GRAIN_CELLS: '820.', HAZE_DISTANCE: '1400.', FILM_CONTRAST: '1.02', FAR_SKY: (camera.far*.9).toFixed(1) }
    })
    const quad = new T.Mesh(plane, material)
    quad.frustumCulled = false
    return target => {
      renderer.setRenderTarget(target)
      renderer.render(quad, screen)
    }
  }
  const copyPass = pass('void main(){gl_FragColor=texture2D(frame,uvScreen);}')
  const lightPass = pass(gather), meterPass = pass(meter), adaptPass = pass(adapt)
  const bloomPass = pass(bloom), finishPass = pass(finish())
  let initialized = false, which = 0
  const resize = (w,h) => {
    hdr.setSize(w,h)
    water.setSize(w,h)
    indirect.setSize(Math.ceil(w/2),Math.ceil(h/2))
    bright.setSize(Math.max(64,Math.round(w/5)), Math.max(64,Math.round(h/5)))
    uniforms.pixel.value.set(1/w,1/h)
    uniforms.giPixel.value.set(1/indirect.width,1/indirect.height)
  }
  function draw(dt, reset = false) {
    const m = camera.projectionMatrix.elements
    uniforms.focal.value.set(1/m[0],1/m[5])
    uniforms.aspect.value = m[5]/m[0]
    uniforms.frame.value = hdr.texture
    const weather = ctx.weather
    const f = summer.factors = summerFactors({ enabled: summer.enabled, sunY: sunDirection.y, sunlight: ctx.sunlight.value,
      overcast: weather?.overcast, rain: weather?.rain, wind: weather?.wind, soak: weather?.soak })
    uniforms.summerDay.value = f.day
    uniforms.summerHeat.value = f.heat * summer.heatScale
    uniforms.summerGolden.value = f.golden
    const rain = Math.min(1, Math.max(0, weather?.rain?.value || 0)), overcast = Math.min(1, Math.max(0, weather?.overcast?.value || 0))
    uniforms.rainMist.value = rain
    uniforms.exposureBias.value = 1 - .1 * overcast - .16 * rain
    uniforms.viewToWorld.value.setFromMatrix4(camera.matrixWorld)
    dust.update({ camera, time: time.value, weight: f.dust, breeze: f.breeze, height: 1 / uniforms.pixel.value.y })
    const visible = ctx.water?.prepare()
    ctx.markPass("reflections")
    renderer.setRenderTarget(hdr)
    renderer.render(scene,camera)
    ctx.markPass("eye")
    uniforms.sunView.value.copy(sunDirection).transformDirection(camera.matrixWorldInverse)
    if(visible){
      copyPass(water)
      ctx.water.draw(hdr)
      uniforms.frame.value = water.texture
    }
    lightPass(indirect)
    meterPass(logs)
    uniforms.delta.value = initialized && !reset ? dt : -1
    uniforms.history.value = history[1-which].texture
    adaptPass(history[which])
    uniforms.exposure.value = history[which].texture
    initialized = true
    which = 1 - which
    bloomPass(bright)
    finishPass(null)
    ctx.markPass("waterAndFilm")
  }
  return { resize, draw, hdr, indirect, summer, get composite(){return uniforms.frame.value===hdr.texture?hdr:water}, get meter() { return history[1-which] } }
}
