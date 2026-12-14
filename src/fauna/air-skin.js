import * as T from 'three'

// Wing poses: x sweeps about the back (negative is forwards), y raises about the
// body axis. pose = (rest sweep, rest raise, flight sweep, flight raise bias).
const vertexHead = /*glsl*/`
  attribute vec2 wing;
  attribute vec3 hinge;
  attribute vec3 tone;
  attribute float pulse;
  attribute vec4 motion;
  attribute vec4 kind;
  uniform float clock;
  uniform vec4 pose;
  uniform float lag;
  varying vec4 vWing;
`
const fragmentHead = /*glsl*/`
  varying vec4 vWing;
  float speck(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    vec4 h=fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),
      dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+1.,vec2(127.1,311.7))))*43758.5453);
    return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
  }
`
const articulate = /*glsl*/`
  #include <beginnormal_vertex>
  float beat=motion.w*sin(6.28318*motion.z*clock+motion.y+lag*wing.y);
  float sweep=wing.x*mix(pose.x,pose.z,motion.x);
  float raise=wing.x*mix(pose.y,pose.w+beat,motion.x);
  mat3 wingTurn=mat3(cos(raise),sin(raise),0.,-sin(raise),cos(raise),0.,0.,0.,1.)
    *mat3(cos(sweep),0.,-sin(sweep),0.,1.,0.,sin(sweep),0.,cos(sweep));
  objectNormal=wingTurn*objectNormal;
`
const place = /*glsl*/`
  #include <begin_vertex>
  transformed=wingTurn*(transformed-hinge)+hinge;
  vWing=vec4(wing.x,wing.y,uv);
`

export function insectSkin(ctx, name, { physical = false, fragment = '', vertex = '', define = {},
  pose = [0, 0, 0, 0], lag = 0, translucent = false, glint = .45, backlit = 0, ...options }) {
  const Material = physical ? T.MeshPhysicalMaterial : T.MeshStandardMaterial
  const mat = new Material({ name, vertexColors: true, ...options })
  if (translucent) Object.assign(mat, { transparent: true, depthWrite: false, premultipliedAlpha: true, forceSinglePass: true })
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { clock: ctx.time, pose: { value: new T.Vector4(...pose) }, lag: { value: lag } })
    shader.defines = { ...shader.defines, ...define }
    shader.vertexShader = vertexHead + shader.vertexShader
      .replace('#include <beginnormal_vertex>', articulate)
      .replace('#include <begin_vertex>', place + vertex)
      .replace('#include <color_vertex>', /*glsl*/`
        vColor=vec4(mix(color,tone,kind.x),1.);
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb*=instanceColor.rgb;
        #endif
      `)
    shader.fragmentShader = fragmentHead + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + fragment)
    // Thin white scales pass sunlight through: light the shaded face of a wing too.
    if (backlit) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      if(abs(vWing.x)>.5 && dot(normal,directionalLights[0].direction)<0.){
        normal=-normal;
        diffuseColor.rgb*=${backlit.toFixed(3)};
      }`)
    if (translucent) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      // Keep the specular glint at full strength on an almost clear membrane.
      `gl_FragColor=vec4(outgoingLight-totalSpecular*(1.-${glint.toFixed(3)}/max(diffuseColor.a,.04)),diffuseColor.a);`)
  }
  mat.customProgramCacheKey = () => 'insect/' + name
  return mat
}

export function skins(ctx) {
  return {
    dragonfly: insectSkin(ctx, 'トンボ', { roughness: .48, metalness: 0, pose: [-.1, -.08, 0, .1] }),
    // Fore and hind pairs beat about a quarter cycle apart.
    dragonflyWing: insectSkin(ctx, 'トンボの翅', {
      physical: true, translucent: true, glint: .7, side: T.DoubleSide, roughness: .22, iridescence: .75,
      iridescenceIOR: 1.33, iridescenceThicknessMinimum: 160, iridescenceThicknessMaximum: 460, pose: [-.1, -.08, 0, .1], lag: -1.6,
      fragment: /*glsl*/`
        float u=vWing.z, v=vWing.w, aa=clamp(1.-fwidth(u)*11.,0.,1.);
        float costa=smoothstep(.09,.0,v)*.85+smoothstep(.9,1.,v)*.25;
        float veins=aa*(smoothstep(.82,.97,abs(fract(u*13.+v*1.7)-.5)*2.)*.3+smoothstep(.8,.97,abs(fract(v*4.-u*1.3)-.5)*2.)*.25);
        float stigma=smoothstep(.79,.81,u)*smoothstep(.9,.88,u)*smoothstep(.25,.2,v);
        float root=smoothstep(.2,.0,u)*(.35+.4*vWing.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.025,.022,.02),smoothstep(0.,.35,costa+veins));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.06,.03,.015),stigma);
        diffuseColor.a=clamp(.09+root*.2+costa*.55+veins*.3+stigma,0.,1.);
      ` }),
    cicada: insectSkin(ctx, 'セミ', {
      roughness: .55, side: T.DoubleSide, pose: [0, 0, -1.35, .05], lag: 0,
      // Clear-winged species draw their wings in the translucent pass instead.
      vertex: /*glsl*/`
        if(kind.x>.5 && abs(wing.x)>.5) transformed=hinge;
        float song=motion.x<.5?kind.z*smoothstep(.1,.5,sin(clock*.31+kind.y*7.)):0.;
        transformed.y+=pulse*.0013*song*(.5+.5*sin(clock*kind.w+kind.y));
      `,
      fragment: /*glsl*/`
        if(abs(vWing.x)>.5){
          vec2 q=vWing.zw;
          float m=speck(q*vec2(9.,4.))*.6+speck(q*vec2(23.,9.))*.4;
          float veins=smoothstep(.9,.98,abs(fract(q.y*3.+q.x*.6)-.5)*2.)+smoothstep(.06,.0,q.y)+smoothstep(.95,1.,q.x);
          diffuseColor.rgb*=mix(.55,1.25,smoothstep(.3,.75,m))*(1.-.45*clamp(veins,0.,1.));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.07,.09,.04),smoothstep(.15,.0,q.x)*.6);
        }
      ` }),
    cicadaWing: insectSkin(ctx, 'ミンミンゼミの翅', {
      physical: true, translucent: true, glint: .25, side: T.DoubleSide, roughness: .35, iridescence: .4,
      iridescenceIOR: 1.33, iridescenceThicknessMinimum: 200, iridescenceThicknessMaximum: 400, pose: [0, 0, -1.35, .05],
      vertex: 'if(kind.x<.5) transformed=hinge;',
      fragment: /*glsl*/`
        vec2 q=vWing.zw;
        float aa=clamp(1.-fwidth(q.x)*6.,0.,1.);
        float veins=clamp(smoothstep(.12,.0,q.y)+smoothstep(.9,1.,q.x)*.7+aa*(smoothstep(.84,.97,abs(fract(q.y*3.5+q.x*.4)-.5)*2.)*.7
          +step(.5,q.x)*smoothstep(.9,.98,abs(fract(q.x*2.4+q.y*.3)-.5)*2.)*.6),0.,1.);
        float root=smoothstep(.22,.0,q.x);
        diffuseColor.rgb=mix(mix(vec3(.3,.34,.3),vec3(.02,.035,.02),smoothstep(0.,.3,veins)),vec3(.05,.16,.04),root);
        diffuseColor.a=.1+.8*veins+.45*root;
      ` }),
    shell: insectSkin(ctx, '抜け殻', { roughness: .5, translucent: true, glint: .6, side: T.FrontSide,
      fragment: 'diffuseColor.a=.8;' }),
    butterfly: insectSkin(ctx, 'モンシロチョウ', {
      roughness: .8, side: T.DoubleSide, pose: [0, 1.35, 0, .55], lag: 0, backlit: .7,
      fragment: /*glsl*/`
        if(abs(vWing.x)>.5){
          vec2 q=vWing.zw;
          float scales=.94+.06*speck(q*60.);
          vec3 white=vec3(.88,.88,.84)*scales;
          if(vWing.y<.5){
            float apex=smoothstep(.02,.08,q.x*.55+q.y*.9-.47);
            float spot=smoothstep(.075,.055,length(q-vec2(.6,-.2)))+smoothstep(.06,.045,length(q-vec2(.47,-.34)))*.8;
            white=mix(white,vec3(.11,.11,.1),clamp(apex*.85+spot,0.,1.));
          }else{
            white=mix(white,vec3(.12),smoothstep(.06,.045,length(q-vec2(.36,.01)))*.8);
            if(!gl_FrontFacing) white*=vec3(1.,.98,.78);
          }
          white=mix(white,vec3(.25,.25,.24),smoothstep(.16,.02,length(q))*.8);
          diffuseColor.rgb=white;
        }
      ` })
  }
}
