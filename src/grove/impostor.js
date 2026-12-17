import { DETAIL, REFLECTION } from '../render/layers.js'
import * as T from 'three'
import { OCT, BANDS } from './impostor-bake.js'
import { cloudMaskGLSL, cloudMaskUniforms } from '../render/clouds.js'
import { sunDirection } from '../render/sky.js'
import { hazeGLSL, hazeUniforms } from '../ridges.js'
import { farShadowGLSL, farShadowDeclGLSL, farShadowUniforms } from '../render/far-shadow.js'
import { onSun, dayUniforms } from '../render/time-of-day.js'

// Instanced octahedral impostors. Each tree is a vertical card cut into strips
// that follow the variant's silhouette. Per instance the vertex shader picks
// the three baked views around the local view direction (barycentric weights
// on the hemi-octahedral grid); the fragment shader intersects the eye ray
// with each view's plane, steps along the baked depth (parallax), blends the
// three, relights with the baked normals and writes the depth of the actual
// crown surface (near LOD), so cards cut into each other and into the slope
// like solid trees would.

const vertexShader = /* glsl */ `
  ${OCT}
  uniform float views;
  uniform vec4 vFrame[NV];   // W, H, centre height, depth range
  uniform vec4 vBox[NV];     // ymin, ymax, radius
  uniform float vBand[NV*${BANDS + 1}];
  uniform vec4 lodInfo;      // px per metre at 1 m, frame px, fade start, fade end
  attribute vec2 corner;
  attribute vec4 iPos;       // base x y z, scale
  attribute vec4 iData;      // yaw, variant, tint, seed
  varying vec3 vLocal;
  varying vec4 vCamL;        // camera in tree space, scale
  varying vec4 vF01;
  varying vec2 vF2;
  varying vec3 vWeights;
  varying vec4 vInfo;        // lod, variant, tint, fade
  varying vec2 vYaw;
  varying vec3 vWorld;
  void main(){
    int v=int(iData.y+.5);
    float s=iPos.w;
    vec3 base=iPos.xyz;
    vec4 F=vFrame[v], B=vBox[v];
    float c=cos(iData.x), sn=sin(iData.x);
    vec3 rel=(cameraPosition-base)/s;
    vec3 camL=vec3(c*rel.x-sn*rel.z,rel.y,sn*rel.x+c*rel.z);
    vec3 toC=camL-vec3(0.,F.z,0.);
    float dist=length(toC);
    vec3 dl=toC/dist;
    vec2 g=hemiOct(dl)*(views-1.);
    vec2 b0=clamp(floor(g),0.,views-2.);
    vec2 f=clamp(g-b0,0.,1.);
    vF01=vec4(b0,b0+(f.x>f.y?vec2(1.,0.):vec2(0.,1.)));
    vF2=b0+1.;
    vWeights=vec3(min(1.-f.x,1.-f.y),abs(f.x-f.y),min(f.x,f.y));
    vec2 h=normalize(toC.xz);
    vec3 right=vec3(h.y,0.,-h.x);
    float te=min(abs(dl.y)/max(length(dl.xz),1e-3),.7);
    float grow=1.+B.z/max(dist,2.*B.z);
    float y0=B.x-B.z*te, y1=B.y+B.z*te;
    float yl=mix(y0,y1,corner.y);
    float bt=clamp((yl-B.x)/(B.y-B.x),0.,1.)*${BANDS}.;
    int bi=int(min(bt,${BANDS - 1}.));
    float hw=max(vBand[v*${BANDS + 1}+bi],vBand[v*${BANDS + 1}+bi+1])*B.z;
    #ifdef FULL_CARD
      hw=B.z;
    #endif
    vec3 local=right*corner.x*hw*grow+vec3(0.,(yl-F.z)*grow+F.z,0.);
    // Nudge the card a little toward the eye so it never sinks behind the
    // slope it stands on; the written depth puts the crown back in place.
    local+=vec3(h.x,0.,h.y)*B.z*.35;
    vLocal=local;
    vCamL=vec4(camL,s);
    vec3 w=vec3(c*local.x+sn*local.z,local.y,-sn*local.x+c*local.z)*s+base;
    vWorld=w;
    vec4 view=viewMatrix*vec4(w,1.);
    gl_Position=projectionMatrix*view;
    float px=F.y*s*lodInfo.x/max(-view.z,1.);
    vInfo=vec4(clamp(log2(lodInfo.y/px),0.,3.),float(v),iData.z,smoothstep(lodInfo.z,lodInfo.w,length(cameraPosition-base)));
    vYaw=vec2(c,sn);
    // Inside the fade start the real trees stand in and every fragment would
    // be dithered away; drop the card before it is rasterised.
    if(vInfo.w<=0.) gl_Position=vec4(2.,2.,2.,1.);
  }
`

const fragmentShader = /* glsl */ `
  ${OCT}
  ${cloudMaskGLSL}
  ${hazeGLSL}
  ${farShadowDeclGLSL}
  ${farShadowGLSL}
  uniform mat4 projectionMatrix;
  uniform sampler2D tAlbedo, tNormal;
  uniform float views;
  uniform vec2 atlasSize;
  uniform vec4 vRect[NV];
  uniform vec4 vFrame[NV];
  uniform vec4 vCrown[NV];
  // daySun (the clock's sun, dimmed by the weather) is declared by hazeGLSL.
  uniform vec3 sunDir, sunColor, skyColor, groundColor;
  uniform float sunlightAtEye;
  varying vec3 vLocal;
  varying vec4 vCamL;
  varying vec4 vF01;
  varying vec2 vF2;
  varying vec3 vWeights;
  varying vec4 vInfo;
  varying vec2 vYaw;
  varying vec3 vWorld;

  vec4 accA; vec4 accN; float accT;
  void view(vec2 fid, float w, vec3 P, vec3 r, vec4 F, vec4 rect, float lod){
    if(w<.002) return;
    vec3 D=hemiDir(fid/(views-1.)), ax, ay;
    frameBasis(D,ax,ay);
    float dn=min(dot(r,D),-.02);
    vec3 q=P-vec3(0.,F.z,0.);
    float t=-dot(q,D)/dn;
    q+=t*r;
    vec2 uv=vec2(dot(q,ax)/F.x,dot(q,ay)/F.y)+.5;
    vec2 cell=rect.zw/views, org=rect.xy+fid*cell;
    vec2 inset=.5/(cell*atlasSize);
    #ifdef PARALLAX
      vec2 shift=vec2(dot(r,ax)/F.x,dot(r,ay)/F.y)/dn;
      vec2 uv0=uv;
      float h=(textureLod(tNormal,org+clamp(uv,inset,1.-inset)*cell,lod).b*2.-1.)*F.w;
      uv=uv0+shift*h;
      h=mix(h,(textureLod(tNormal,org+clamp(uv,inset,1.-inset)*cell,lod).b*2.-1.)*F.w,.5);
      uv=uv0+shift*h;
      t+=h/dn;
    #endif
    vec2 at=org+clamp(uv,inset,1.-inset)*cell;
    vec4 a=textureLod(tAlbedo,at,lod);
    vec4 n=textureLod(tNormal,at,lod);
    vec2 e=abs(uv-.5);
    a.a*=step(max(e.x,e.y),.5);
    float k=w*a.a;
    accA+=vec4(a.rgb*k,k);
    accN+=vec4(octDec(n.rg)*k,n.a*k);
    #ifndef PARALLAX
      t+=(n.b*2.-1.)*F.w/dn;
    #endif
    accT+=t*k;
  }

  float dither(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }

  void main(){
    // The fade only depends on the instance: dither before the atlas reads.
    // (With coverage the alpha needs its screen derivative, so it stays below.)
    #ifndef COVERAGE
      if(vInfo.w<1.&&dither(gl_FragCoord.xy)>vInfo.w) discard;
    #endif
    int v=int(vInfo.y+.5);
    vec4 F=vFrame[v];
    vec3 P=vLocal;
    vec3 r=normalize(P-vCamL.xyz);
    accA=vec4(0.); accN=vec4(0.); accT=0.;
    float lod=vInfo.x;
    view(vF01.xy,vWeights.x,P,r,F,vRect[v],lod);
    view(vF01.zw,vWeights.y,P,r,F,vRect[v],lod);
    view(vF2,vWeights.z,P,r,F,vRect[v],lod);
    float alpha=accA.a*(1.+.3*lod);
    #ifdef COVERAGE
      alpha=clamp((alpha-.5)/max(fwidth(alpha),1e-4)+.5,0.,1.);
      if(alpha<.01) discard;
      if(vInfo.w<1.&&dither(gl_FragCoord.xy)>vInfo.w) discard;
    #else
      if(alpha<.5) discard;
    #endif
    #ifdef SHADOW_PASS
      // Depth only: the silhouette is all the shadow maps keep.
      gl_FragColor=vec4(1.);
      return;
    #endif
    float k=max(accA.a,1e-4);
    vec3 albedo=accA.rgb/k*vInfo.z;
    vec3 nl=normalize(accN.xyz+vec3(0.,.02*k,0.));
    float ao=accN.a/k;
    float t=accT/k;
    vec2 cs=vYaw;
    vec3 n=vec3(cs.x*nl.x+cs.y*nl.z,nl.y,-cs.y*nl.x+cs.x*nl.z);
    vec3 S=P+t*r;
    vec3 eye=normalize(vWorld-cameraPosition);
    vec3 world=vWorld+eye*t*vCamL.w;

    // Sun: wrapped leaf diffuse, light through the leaves when back lit, and
    // the crown's own shade on the side away from the sun.
    vec4 cr=vCrown[v];
    vec3 Ls=vec3(cs.x*sunDir.x-cs.y*sunDir.z,sunDir.y,cs.y*sunDir.x+cs.x*sunDir.z);
    vec3 inCrown=(S-vec3(0.,cr.x,0.))/vec3(cr.y,cr.z,cr.y);
    float self=smoothstep(-.6,.6,dot(inCrown,Ls));
    float ndl=dot(n,sunDir);
    vec3 diffuse=vec3(.15+.85*max(ndl,0.))+vec3(1.18,.98,.58)*max(-ndl,0.)*.53;
    float mask=cloudMask(world);
    // Other crowns and the ridges. Stepped toward the sun past the crown's own
    // depth in the map; the crown's self shade is the term above.
    #ifndef SHADOW_PASS
    mask*=farShadow(world+sunDir*(2.5+cr.y*vCamL.w),vec3(0.));
    #endif
    vec3 direct=sunColor*daySun*diffuse*mix(.1,1.,self*ao)*mask;
    vec3 ambient=mix(groundColor,skyColor,.5+.5*n.y)*(.2+.8*ao*ao);
    vec3 c=albedo*(direct+ambient);
    vec3 viewpoint=world-cameraPosition;
    gl_FragColor=vec4(ridgeAir(c,viewpoint,mask),alpha);
    #ifdef DEPTH_OFFSET
      vec4 clip=projectionMatrix*viewMatrix*vec4(world,1.);
      gl_FragDepth=clamp(.5*clip.z/clip.w+.5,0.,1.);
    #endif
  }
`

// Strip card (BANDS strips) and a plain quad for the far LOD.
function card(strips) {
  const corner = [], index = []
  for (let k = 0; k <= strips; k++) corner.push(-1, k / strips, 1, k / strips)
  for (let k = 0; k < strips; k++) index.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2)
  return { corner: new T.Float32BufferAttribute(corner, 2), index }
}

export function impostorMaterials(ctx, atlas, { coverage }) {
  const nv = atlas.variants.length
  const pad = (list, f) => Array.from({ length: nv }, (_, i) => f(list[i]))
  const bands = new Float32Array(nv * (BANDS + 1))
  atlas.variants.forEach((v, i) => bands.set(v.bands, i * (BANDS + 1)))
  const sun = new T.Color(0xfff1d9).multiplyScalar(4.65 / Math.PI)
  const uniforms = {
    tAlbedo: { value: atlas.albedo }, tNormal: { value: atlas.normals },
    views: { value: atlas.views }, atlasSize: { value: new T.Vector2(atlas.width, atlas.height) },
    vRect: { value: pad(atlas.variants, v => v.rect) },
    vFrame: { value: pad(atlas.variants, v => new T.Vector4(v.W, v.H, v.cy, v.R)) },
    vBox: { value: pad(atlas.variants, v => new T.Vector4(v.ymin, v.ymax, v.r, 0)) },
    vCrown: { value: pad(atlas.variants, v => new T.Vector4(v.crown[0], Math.max(.6, v.crown[1]), Math.max(.6, v.crown[2]), 0)) },
    vBand: { value: bands },
    lodInfo: { value: new T.Vector4(540, atlas.variants[0].px[1], 0, 0) },
    daySun: dayUniforms.daySun, sunDir: { value: sunDirection }, sunColor: { value: sun },
    skyColor: { value: new T.Color(0xc8ddff).multiplyScalar(.79 * 1.39 / Math.PI) },
    groundColor: { value: new T.Color(0xc6a978).multiplyScalar(.79 * 1.39 / Math.PI) },
    sunlightAtEye: ctx.sunlight,
    ...cloudMaskUniforms, ...hazeUniforms(ctx.scene), ...farShadowUniforms
  }
  // The clock tints the sun and the sky light (render/time-of-day.js).
  const base = { sky: uniforms.skyColor.value.clone(), ground: uniforms.groundColor.value.clone() }
  onSun(d => {
    uniforms.skyColor.value.copy(base.sky).multiply(d.skyTint)
    uniforms.groundColor.value.copy(base.ground).multiplyScalar(d.ground)
  })
  const make = defines => new T.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    defines: { NV: nv, ...defines, ...(coverage ? { COVERAGE: 1 } : {}) },
    alphaToCoverage: !!coverage, side: T.DoubleSide
  })
  // Silhouette from the sun for the wide static shadow map (render/far-shadow.js).
  // In that pass cameraPosition is the light's, so each card turns to the sun.
  const shadow = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader, defines: { NV: nv, PARALLAX: 1, SHADOW_PASS: 1 }, side: T.DoubleSide })
  return {
    uniforms, shadow,
    near: make({ PARALLAX: 1, DEPTH_OFFSET: 1 }),
    mid: make({ PARALLAX: 1 }),
    far: make({})
  }
}

// trees: Float32Array of 8 floats per tree (x y z scale yaw variant tint seed).
// Chunks are sectors around the valley × distance bands, each one instanced
// draw, culled by three against its bounding sphere and switched between
// LOD materials/geometry by its distance from the eye.
export function impostorField(ctx, atlas, trees, { coverage = false, fade = [0, 0] } = {}) {
  const mats = impostorMaterials(ctx, atlas, { coverage })
  const strip = card(BANDS), quad = card(1)
  const count = trees.length / 8
  const SECTORS = 32, RINGS = [0, 130, 260, 480, 800, 1200, 4000]
  const bins = new Map()
  for (let i = 0; i < count; i++) {
    const x = trees[i * 8], z = trees[i * 8 + 2]
    const d = Math.hypot(x, z)
    const ring = RINGS.findIndex((r, k) => d >= r && d < RINGS[k + 1])
    const sectors = ring < 2 ? SECTORS / 2 : SECTORS
    const sector = Math.floor(((Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1) * sectors)
    const key = ring * 100 + sector
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key).push(i)
  }
  const group = new T.Group()
  group.name = '杉と雑木の遠景 (impostors)'
  const chunks = []
  let maxScale = 0
  for (let i = 0; i < count; i++) maxScale = Math.max(maxScale, trees[i * 8 + 3])
  const maxHeight = Math.max(...atlas.variants.map(v => v.ymax)) * maxScale
  const maxR = Math.max(...atlas.variants.map(v => v.r)) * maxScale
  for (const [key, list] of [...bins].sort((a, b) => a[0] - b[0])) {
    // Front to back from the valley, so early depth rejects hidden crowns.
    list.sort((a, b) => Math.hypot(trees[a * 8], trees[a * 8 + 2]) - Math.hypot(trees[b * 8], trees[b * 8 + 2]))
    const pos = new Float32Array(list.length * 4), data = new Float32Array(list.length * 4)
    const box = new T.Box3()
    list.forEach((t, k) => {
      const o = t * 8
      pos.set([trees[o], trees[o + 1], trees[o + 2], trees[o + 3]], k * 4)
      data.set([trees[o + 4], trees[o + 5], trees[o + 6], trees[o + 7]], k * 4)
      box.expandByPoint(new T.Vector3(trees[o], trees[o + 1], trees[o + 2]))
    })
    box.min.x -= maxR; box.min.z -= maxR; box.max.x += maxR; box.max.z += maxR
    box.min.y -= 2; box.max.y += maxHeight
    const iPos = new T.InstancedBufferAttribute(pos, 4), iData = new T.InstancedBufferAttribute(data, 4)
    const sphere = box.getBoundingSphere(new T.Sphere())
    const geo = shape => {
      const g = new T.InstancedBufferGeometry()
      g.setAttribute('corner', shape.corner)
      g.setIndex(shape.index)
      g.setAttribute('iPos', iPos)
      g.setAttribute('iData', iData)
      g.instanceCount = list.length
      g.boundingSphere = sphere
      g.boundingBox = box
      return g
    }
    const near = new T.Mesh(geo(strip), mats.near), far = new T.Mesh(geo(quad), mats.far)
    const ring = Math.floor(key / 100)
    for (const m of [near, far]) {
      m.renderOrder = 20 + ring
      m.name = 'impostors ' + key
      group.add(m)
    }
    near.layers.set(DETAIL)
    near.customDepthMaterial = mats.shadow
    near.userData.castsFar = true
    near.userData.castsWide = true
    far.layers.set(REFLECTION)
    chunks.push({ near, far, box, ring, count: list.length })
  }
  ctx.scene.add(group)

  const size = new T.Vector2()
  const camera = ctx.camera
  ctx.onUpdate(() => {
    ctx.renderer.getDrawingBufferSize(size)
    const u = mats.uniforms
    u.lodInfo.value.set(.5 * size.y * camera.projectionMatrix.elements[5], atlas.variants[0].px[1], fade[0], fade[1])
    for (const c of chunks) {
      const d = c.box.distanceToPoint(camera.position)
      const mat = d < 220 ? mats.near : d < 520 ? mats.mid : mats.far
      c.near.material = mat
      c.near.visible = d < 900
      // At reflection resolution one quad per tree is sufficient.
      if (c.near.visible) c.far.layers.disable(DETAIL)
      else c.far.layers.enable(DETAIL)
    }
  })
  return { group, chunks, materials: mats, count }
}
