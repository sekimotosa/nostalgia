import * as T from 'three'

// Hemi-octahedral impostor bake. Every variant is drawn once per part (wood,
// leaf, petal) as an instanced draw of N*N orthographic views straight into
// its atlas rectangle, colour and normal+depth in one MRT pass. A few
// dilation passes push colour into the transparent texels so mips and
// bilinear taps don't pull in black fringes.
//
// Frames are rectangles fitted to the tree: W = crown diameter, H covers the
// tallest projection (sqrt(h^2/4 + r^2) * 2). Shared GLSL below is used by
// both the bake and the runtime shader, so their bases always agree.

export const OCT = /* glsl */ `
  vec2 hemiOct(vec3 d){ d.y=max(d.y,0.); d/=abs(d.x)+d.y+abs(d.z); return vec2(d.x+d.z,d.x-d.z)*.5+.5; }
  vec3 hemiDir(vec2 g){ g=g*2.-1.; vec3 d=vec3(g.x+g.y,0.,g.x-g.y)*.5; d.y=1.-abs(d.x)-abs(d.z); return normalize(d); }
  void frameBasis(vec3 d,out vec3 r,out vec3 u){ r=normalize(vec3(d.z,0.,-d.x)+vec3(1e-5,0.,0.)); u=cross(d,r); }
  vec2 octEnc(vec3 n){ n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 p=n.y>=0.?n.xz:(1.-abs(n.zx))*vec2(n.x>=0.?1.:-1.,n.z>=0.?1.:-1.); return p*.5+.5; }
  vec3 octDec(vec2 e){ e=e*2.-1.; vec3 n=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y); float t=max(-n.y,0.); n.x+=n.x>=0.?-t:t; n.z+=n.z>=0.?-t:t; return normalize(n); }
`

const bakeVertex = /* glsl */ `
  ${OCT}
  uniform vec4 rect;      // atlas offset and size (0..1)
  uniform vec4 frame;     // W, H, centre height, depth range R
  uniform float views;
  attribute vec3 color;
  varying vec3 vColor, vNormal, vLocal;
  varying vec2 vUv;
  varying float vDepth;
  void main(){
    float i=mod(float(gl_InstanceID),views), j=floor(float(gl_InstanceID)/views);
    vec3 d=hemiDir(vec2(i,j)/(views-1.)), r, u;
    frameBasis(d,r,u);
    vec3 p=position-vec3(0.,frame.z,0.);
    vec2 st=vec2(dot(p,r)/frame.x,dot(p,u)/frame.y)+.5;
    vDepth=dot(p,d)/frame.w;
    vec2 cell=rect.zw/views;
    vec2 q=rect.xy+(vec2(i,j)+st)*cell;
    gl_Position=vec4(q*2.-1.,-vDepth*.98,1.);
    vColor=color; vNormal=normal; vLocal=position; vUv=uv;
  }
`

const bakeFragment = /* glsl */ `
  ${OCT}
  layout(location=0) out vec4 outAlbedo;
  layout(location=1) out vec4 outNormal;
  uniform sampler2D map;
  uniform vec3 tone;
  uniform vec4 crown;     // crown centre height, horizontal radius, half height, trunk ao
  uniform float part;     // 0 wood, 1 leaf, 2 petal
  varying vec3 vColor, vNormal, vLocal;
  varying vec2 vUv;
  varying float vDepth;
  void main(){
    vec4 c=vec4(vColor*tone,1.);
    if(part==1.){ vec4 t=texture(map,vUv); c.rgb*=t.rgb; c.a=t.a; if(c.a<.34) discard; c.a=1.; }
    vec3 n=normalize(vNormal)*(gl_FrontFacing?1.:-1.);
    // Foliage reads as a rounded mass at a distance: bend leaf normals toward
    // the crown ellipsoid, and darken the inside of the crown.
    vec3 e=(vLocal-vec3(0.,crown.x,0.))/vec3(crown.y,crown.z,crown.y);
    float radial=length(e);
    vec3 shell=normalize(e+vec3(0.,.15,0.));
    float ao=part==0.?crown.w:mix(.38,1.,smoothstep(.25,1.,radial));
    if(part>0.) n=normalize(mix(n,shell,.55));
    else n=normalize(mix(n,shell,.25));
    outAlbedo=c;
    outNormal=vec4(octEnc(n),vDepth*.5+.5,ao);
  }
`

const dilateFragment = /* glsl */ `
  layout(location=0) out vec4 outAlbedo;
  layout(location=1) out vec4 outNormal;
  uniform sampler2D albedo, normals;
  uniform vec2 texel;
  uniform float stride, last;
  in vec2 uvScreen;
  void main(){
    vec4 a=texture(albedo,uvScreen), n=texture(normals,uvScreen);
    if(a.a>0.||dot(a.rgb,a.rgb)>0.){ outAlbedo=a; outNormal=n; return; }
    vec4 sa=vec4(0.), sn=vec4(0.);
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 q=uvScreen+vec2(x,y)*texel*stride;
      vec4 b=texture(albedo,q);
      if(dot(b.rgb,b.rgb)>0.){ sa+=vec4(b.rgb,1.); sn+=texture(normals,q); }
    }
    if(sa.w>0.){ outAlbedo=vec4(sa.rgb/sa.w,0.); outNormal=vec4(sn.xyz/sa.w,0.); }
    else { outAlbedo=vec4(0.); outNormal=last>.5?vec4(.5,1.,.5,0.):vec4(0.); }
  }
`

const quadVertex = 'out vec2 uvScreen; void main(){ uvScreen=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }'

// Bounds of a variant from its batches (tree local, root at the origin).
export function measure(parts) {
  let ymin = Infinity, ymax = -Infinity, r = 0
  let cy0 = Infinity, cy1 = -Infinity, cr = 0
  for (const [name, b] of Object.entries(parts)) {
    const p = b.positions
    for (let i = 0; i < p.length; i += 3) {
      const h = Math.hypot(p[i], p[i + 2]), y = p[i + 1]
      ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); r = Math.max(r, h)
      if (name !== 'wood') { cy0 = Math.min(cy0, y); cy1 = Math.max(cy1, y); cr = Math.max(cr, h) }
    }
  }
  ymin = Math.max(ymin, -.3)
  return { ymin, ymax, r, crown: [(cy0 + cy1) / 2, cr, (cy1 - cy0) / 2] }
}

// Half widths of the silhouette in 8 bands, conservative for views up to ~35°
// above or below the horizon. The runtime card is cut into strips that follow
// it, so little of a cedar's empty frame is ever shaded.
export const BANDS = 8
export function profile(parts, m) {
  const bands = new Float32Array(BANDS + 1)
  const reach = m.r * Math.tan(35 * Math.PI / 180)
  const span = m.ymax - m.ymin
  for (const b of Object.values(parts)) {
    const p = b.positions
    for (let i = 0; i < p.length; i += 3) {
      const h = Math.hypot(p[i], p[i + 2]), y = p[i + 1]
      for (let k = 0; k <= BANDS; k++) {
        const yk = m.ymin + span * k / BANDS
        if (Math.abs(y - yk) <= reach + span / BANDS) bands[k] = Math.max(bands[k], h)
      }
    }
  }
  for (let k = 0; k <= BANDS; k++) bands[k] = Math.min(m.r, bands[k] * 1.04 + .05) / m.r
  return bands
}

// variants: [{ name, parts: { wood, leaf, petal } (Batch), tone? }]
// Returns atlas textures and per-variant frame data for the runtime shader.
export function bakeImpostors(renderer, variants, { views = 8, frameHeight = 128, leafMap, barkTone }) {
  const started = performance.now()
  const metas = variants.map(v => {
    const m = measure(v.parts)
    const hh = (m.ymax - m.ymin) / 2
    const W = 2 * m.r * 1.03, H = 2 * Math.hypot(hh, m.r) * 1.03
    const px = [Math.max(16, Math.round(frameHeight * W / H / 2) * 2), frameHeight]
    return { ...v, m, W, H, cy: (m.ymin + m.ymax) / 2, R: Math.hypot(hh, m.r) * 1.05, px, bands: profile(v.parts, m) }
  })
  // Shelf packing, at most 2048 wide.
  const maxW = 2048
  let x = 0, y = 0, shelf = 0, width = 0
  for (const v of metas) {
    const w = v.px[0] * views, h = v.px[1] * views
    if (x + w > maxW) { x = 0; y += shelf; shelf = 0 }
    v.at = [x, y]
    x += w; shelf = Math.max(shelf, h); width = Math.max(width, x)
  }
  const height = y + shelf
  for (const v of metas) {
    v.rect = new T.Vector4(v.at[0] / width, v.at[1] / height, v.px[0] * views / width, v.px[1] * views / height)
  }

  const target = (mips, samples = 0) => {
    const rt = new T.WebGLRenderTarget(width, height, {
      count: 2, samples, depthBuffer: samples > 0 || !mips, type: T.UnsignedByteType,
      minFilter: mips ? T.LinearMipmapLinearFilter : T.NearestFilter,
      magFilter: mips ? T.LinearFilter : T.NearestFilter, generateMipmaps: mips
    })
    rt.textures[0].colorSpace = T.SRGBColorSpace
    for (const t of rt.textures) { t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.anisotropy = 1 }
    return rt
  }
  const gl = renderer.getContext()
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0)
  const raw = target(false, samples)
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, -1, 1)
  const disposables = []
  for (const v of metas) {
    const common = {
      rect: { value: v.rect }, frame: { value: new T.Vector4(v.W, v.H, v.cy, v.R) },
      views: { value: views }, map: { value: leafMap },
      crown: { value: new T.Vector4(v.m.crown[0], Math.max(.5, v.m.crown[1]), Math.max(.5, v.m.crown[2]), .42) }
    }
    for (const [name, batch] of Object.entries(v.parts)) {
      if (!batch.indices.length) continue
      const src = batch.finish()
      const g = new T.InstancedBufferGeometry()
      for (const k of ['position', 'normal', 'color', 'uv']) g.setAttribute(k, src.getAttribute(k))
      g.setIndex(src.getIndex())
      g.instanceCount = views * views
      const part = { wood: 0, leaf: 1, petal: 2 }[name]
      const mat = new T.ShaderMaterial({
        glslVersion: T.GLSL3, vertexShader: bakeVertex, fragmentShader: bakeFragment,
        uniforms: { ...common, part: { value: part }, tone: { value: part === 0 ? barkTone : new T.Color(1, 1, 1) } },
        side: T.DoubleSide, alphaToCoverage: part === 1 && samples > 0
      })
      const mesh = new T.Mesh(g, mat)
      mesh.frustumCulled = false
      scene.add(mesh)
      disposables.push(g, src, mat)
    }
  }
  const old = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new T.Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear, shadows: renderer.shadowMap.autoUpdate }
  renderer.setRenderTarget(raw)
  renderer.setClearColor(0x000000, 0)
  renderer.clear(true, true, false)
  renderer.render(scene, camera)

  // Dilate colour outward (1, 2, 4, 8 texels); the last pass builds mips.
  const plane = new T.BufferGeometry()
  plane.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const dilate = new T.ShaderMaterial({
    glslVersion: T.GLSL3, vertexShader: quadVertex, fragmentShader: dilateFragment, depthTest: false, depthWrite: false,
    uniforms: { albedo: { value: null }, normals: { value: null }, texel: { value: new T.Vector2(1 / width, 1 / height) }, stride: { value: 1 }, last: { value: 0 } }
  })
  const quad = new T.Mesh(plane, dilate)
  quad.frustumCulled = false
  const ping = target(false), done = target(true)
  let from = raw
  const strides = [1, 2, 4, 8]
  strides.forEach((s, k) => {
    const to = k === strides.length - 1 ? done : (k % 2 ? raw : ping)
    if (to === from) throw new Error('impostor dilation ping-pong')
    dilate.uniforms.albedo.value = from.textures[0]
    dilate.uniforms.normals.value = from.textures[1]
    dilate.uniforms.stride.value = s
    dilate.uniforms.last.value = k === strides.length - 1 ? 1 : 0
    renderer.setRenderTarget(to)
    renderer.render(quad, camera)
    from = to
  })
  renderer.setRenderTarget(old.target)
  renderer.setClearColor(old.color, old.alpha)
  gl.finish?.()
  for (const d of disposables) d.dispose()
  raw.dispose(); ping.dispose(); dilate.dispose(); plane.dispose()
  const ms = performance.now() - started
  return {
    albedo: done.textures[0], normals: done.textures[1], target: done, views, width, height, ms,
    bytes: Math.round(width * height * 8 * 4 / 3),
    variants: metas.map(v => ({ name: v.name, rect: v.rect, W: v.W, H: v.H, cy: v.cy, R: v.R, ymin: v.m.ymin, ymax: v.m.ymax, r: v.m.r, crown: v.m.crown, bands: v.bands, px: v.px }))
  }
}
