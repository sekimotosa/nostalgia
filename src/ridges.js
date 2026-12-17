import { partition } from './render/partition.js'
import * as T from 'three'
import { fractal, smooth, noise, hash, ground, clamp } from './land.js'
import { sunDirection } from './render/sky.js'
import { cloudMaskGLSL, cloudMaskUniforms } from './render/clouds.js'
import { farShadowGLSL, farShadowDeclGLSL, farShadowUniforms } from './render/far-shadow.js'
import { dayUniforms } from './render/time-of-day.js'

// The foothills, wooded ridgeline and blue mountains are separate surfaces.
// Parallax opens and closes the valleys as the walker crosses the bridge.
const SLICES = [663, 497, 381, 347], RINGS = [24, 18, 14, 12], RADIUS = [215, 355, 640, 1170]
const reach = (tier, sx, cz) => .046 * noise(5 * sx + 6, 5 * cz + 4)

function build(tier) {
  const slices = SLICES[tier], rings = RINGS[tier], r = RADIUS[tier]
  const verts = new Float32Array(slices * (rings + 1) * 3)
  let o = 0
  for (let j = 0; j <= rings; j++) {
    const v = j / rings
    for (let i = 0; i < slices; i++) {
      const az = Math.PI * 2 * i / slices
      const sx = Math.sin(az), cz = -Math.cos(az)
      const f = fractal(sx * 3.28 + 134 + tier * 87, cz * 3.28 - 5.2, 6, .582)
      const crest = .704 + .123 * noise(6.31 * sx + tier, 6.31 * cz)
      const side = Math.abs(Math.sin(az + .13 - tier * .13))
      const valley = smooth(.025, .926, side)
      const peak = [
        .088 + valley * .257 + f * .062,
        .178 + valley * .179 + f * .063,
        .237 + valley * .137 + f * .079,
        .306 + valley * .125 + f * .069
      ][tier]
      const k = .49 + v * .67 + reach(tier, sx, cz)
      const dist = r * k
      const x = dist * sx, z = dist * cz
      const slope = 1 - Math.abs(v - crest) / crest
      const rough = fractal(17.4 * x / r + 625, 15.5 * z / r - 88.61, 5, .64)
      const ravine = 1 - Math.abs(fractal(sx * 9.3 + v * .54 + tier, cz * 9.3 + v * .79 + 4.11, 4, .51))
      // Side gullies: narrow V cuts running down the fall line, deepest mid-slope.
      const gully = Math.abs(fractal(az * slices * .021 + tier * 13, v * 1.7 + tier, 3, .5))
      const cut = (1 - smooth(0, .22, gully)) * Math.sin(Math.PI * clamp(v / crest)) * .011
      const y = .605 * r * ((peak + rough * .021 + ravine * .023 - cut) * slope - .041 * (1 - slope)) - .8
      verts[o++] = x; verts[o++] = y; verts[o++] = z
    }
  }
  return { tier, slices, rings, r, verts }
}

let tiers
export function ridgeTiers() {
  return tiers ??= [0, 1, 2, 3].map(build)
}

function geometry({ slices, rings, verts }) {
  const faces = []
  for (let j = 0; j < rings; j++) for (let i = 0; i < slices; i++) {
    const a = j * slices + i, b = j * slices + (i + 1) % slices
    faces.push(a, b, a + slices, b, b + slices, a + slices)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(verts, 3))
  g.setIndex(faces)
  g.computeVertexNormals()
  return g
}

// Height of one tier's surface at (x, z), or -Infinity outside its ring.
// Interpolates the same triangles the mesh is drawn with.
export function tierHeight(t, x, z) {
  const { slices, rings, r, verts } = ridgeTiers()[t]
  const d = Math.hypot(x, z)
  let az = Math.atan2(x, -z)
  if (az < 0) az += Math.PI * 2
  const sx = Math.sin(az), cz = -Math.cos(az)
  const v = (d / r - .49 - reach(t, sx, cz)) / .67
  if (v < 0 || v >= 1) return -Infinity
  const fi = az / (Math.PI * 2) * slices, fj = v * rings
  const i = Math.floor(fi) % slices, j = Math.min(rings - 1, Math.floor(fj))
  const u = fi - Math.floor(fi), w = fj - j
  const i1 = (i + 1) % slices
  const y = (a, b) => verts[((j + b) * slices + a) * 3 + 1]
  // Faces: (a, b, a+s) and (b, b+s, a+s).
  return u + w <= 1
    ? y(i, 0) + u * (y(i1, 0) - y(i, 0)) + w * (y(i, 1) - y(i, 0))
    : y(i1, 1) + (1 - u) * (y(i, 1) - y(i1, 1)) + (1 - w) * (y(i1, 0) - y(i1, 1))
}

// The visible surface: the highest tier, or the valley floor inside its mesh.
export function surfaceHeight(x, z) {
  let y = -Infinity, top = -1
  for (let t = 0; t < 4; t++) {
    const h = tierHeight(t, x, z)
    if (h > y) { y = h; top = t }
  }
  if (Math.abs(x) < 150 && Math.abs(z) < 150) {
    const g = ground(x, z)
    if (g >= y) { y = g; top = -1 }
  }
  return { y, tier: top }
}

// Forest stands, shared by the tree placement (woodland.js) and the terrain
// shader below. 512² over 3 km: R cedar plantation, G stocking density,
// B bare scar (landslide, rock), A young stand.
// Plantations are cells of a warped Voronoi: sugi fills the lower slopes and
// the hollows in hard-edged blocks; broadleaf keeps the ridges and the steep.
export const MAP_SPAN = 3000, MAP_SIZE = 512
let map
export function forestMap() {
  if (map) return map
  const n = MAP_SIZE, data = new Uint8Array(n * n * 4)
  const heights = new Float32Array(n * n)
  const cell = MAP_SPAN / n
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + .5) * cell - MAP_SPAN / 2, z = (j + .5) * cell - MAP_SPAN / 2
    heights[j * n + i] = surfaceHeight(x, z).y
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + .5) * cell - MAP_SPAN / 2, z = (j + .5) * cell - MAP_SPAN / 2
    const h = heights[j * n + i], o = (j * n + i) * 4
    if (!Number.isFinite(h)) continue
    const at = (a, b) => {
      const v = heights[clamp(j + b, 0, n - 1) * n + clamp(i + a, 0, n - 1)]
      return Number.isFinite(v) ? v : h
    }
    const gx = (at(1, 0) - at(-1, 0)) / (2 * cell), gz = (at(0, 1) - at(0, -1)) / (2 * cell)
    const slope = Math.hypot(gx, gz)
    // Concavity over ~40 m: hollows and valley heads collect the plantations.
    let around = 0
    for (const [a, b] of [[7, 0], [-7, 0], [0, 7], [0, -7]]) around += at(a, b)
    const hollow = clamp((around / 4 - h) / 12 + .5)
    const stand = standAt(x, z)
    const dist = Math.hypot(x, z)
    const relative = clamp(h / (60 + dist * .28))
    const cedar = stand.hash * .9 + .55 * hollow - .55 * relative - .35 * smooth(.9, 1.4, slope) > .6 ? 1 : 0
    const bare = clamp(smooth(.55, .75, noise(Math.atan2(x, -z) * 70, dist * .011) * .5 + noise(x * .02, z * .02) * .5 + .3)
      * smooth(.55, .95, slope) * smooth(150, 300, dist))
    const young = cedar && stand.hash2 > .82 ? 1 : 0
    const density = clamp((cedar ? 1 : .88) - .55 * smooth(.85, 1.6, slope) - .3 * bare - .12 * smooth(.6, 1, relative))
    data[o] = cedar * 255
    data[o + 1] = Math.round(density * 255)
    data[o + 2] = Math.round(bare * 255)
    data[o + 3] = young * 255
  }
  const texture = new T.DataTexture(data, n, n)
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  // Bilinear lookup for the placement (0..1 per channel).
  function sample(x, z) {
    const fx = clamp((x + MAP_SPAN / 2) / cell - .5, 0, n - 1.001), fz = clamp((z + MAP_SPAN / 2) / cell - .5, 0, n - 1.001)
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j
    const out = [0, 0, 0, 0]
    for (let c = 0; c < 4; c++) {
      const g = (a, b) => data[((j + b) * n + i + a) * 4 + c]
      out[c] = ((g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - w) + (g(0, 1) * (1 - u) + g(1, 1) * u) * w) / 255
    }
    return out
  }
  return map = { data, texture, sample, heights }
}

// Warped Voronoi stands, 60–90 m across.
export function standAt(x, z) {
  const wx = x + 28 * fractal(x * .006, z * .006 + 3, 3), wz = z + 28 * fractal(x * .006 + 7, z * .006, 3)
  const size = 74
  const ci = Math.floor(wx / size), cj = Math.floor(wz / size)
  let best = Infinity, id = 0
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const i = ci + a, j = cj + b
    const px = (i + .5 + .4 * hash(i, j)) * size, pz = (j + .5 + .4 * hash(j + 91, i - 17)) * size
    const d = (wx - px) ** 2 + (wz - pz) ** 2
    if (d < best) { best = d; id = i * 7919 + j * 104729 }
  }
  return { hash: hash(id, 3) * .5 + .5, hash2: hash(id, 11) * .5 + .5 }
}

// Aerial perspective shared with the impostor forest: the near valley uses the
// scene's exponential fog (as the trees and terrain beside it), the mountains
// a bluer haze that saturates slowly with distance.
export const hazeGLSL = /* glsl */ `
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform vec3 daySun;
  uniform vec4 daySky;
  uniform vec3 dayHaze;
  vec3 ridgeAir(vec3 c, vec3 viewpoint, float sunlight){
    float dist=length(viewpoint);
    float haze=1.-exp(-pow(dist*.00149,1.23));
    vec3 air=mix(vec3(.078,.173,.351),vec3(.205,.349,.598),smoothstep(180.,1250.,dist));
    air*=1.-clamp(viewpoint.y/dist,0.,.7)*.31;
    // Dusk: the haze takes the colour of the low sky (render/time-of-day.js).
    air*=dayHaze;
    air*=.84+.16*sunlight;
    vec3 far=mix(c,air,haze);
    float f=1.-exp(-fogDensity*fogDensity*dist*dist);
    vec3 near=mix(c,fogColor,f);
    return mix(near,far,smoothstep(40.,120.,dist));
  }
`
export const hazeUniforms = scene => ({
  ...dayUniforms,
  fogColor: { value: scene.fog?.color ?? new T.Color(.423, .592, .82) },
  fogDensity: { get value() { return scene.fog?.density ?? .00386 } }
})

const vertexShader = /*glsl*/`
  varying vec3 location;
  varying vec3 slope;
  void main(){
    location=position;
    slope=normal;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`

// Ground under and between the impostor trees. It reads as a canopy where
// the trees thin out: stand colour from the forest map, crown-sized cells
// with their own lit and shaded sides, gullies in shade, bare scars.
const fragmentShader = /*glsl*/`
  uniform sampler2D grain, stands;
  uniform vec3 sun;
  SUN_MASK
  FAR_SHADOW
  HAZE
  varying vec3 location;
  varying vec3 slope;
  vec2 cellHash(vec2 p){ return texture2D(grain,(p+.5)/256.).rg; }
  // Distance to the nearest crown centre (cells of 'size' metres) and its id.
  vec3 crowns(vec2 p){
    vec2 c=floor(p), f=p-c; float best=9.; vec2 id=c;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
      vec2 o=vec2(i,j), h=cellHash(c+o);
      vec2 d=o+h*.8+.1-f; float e=dot(d,d);
      if(e<best){best=e;id=c+o;}
    }
    return vec3(sqrt(best),cellHash(id+37.));
  }
  void main(){
    vec3 viewpoint=location-cameraPosition;
    float dist=length(viewpoint);
    vec3 n=normalize(slope);
    vec4 s=texture2D(stands,location.xz/${MAP_SPAN}.+.5);
    vec2 p=location.xz+location.y*vec2(.38,.55);
    vec4 trees=texture2D(grain,p*.00465);
    vec4 bushes=texture2D(grain,p*.00935);
    float woods=texture2D(grain,p*.000154).a;
    vec3 cedar=vec3(.024,.046,.034), broad=vec3(.075,.12,.042), bare=vec3(.2,.18,.15);
    vec3 albedo=mix(broad*(.75+.5*woods),cedar,s.r);
    albedo=mix(albedo,vec3(.09,.15,.05),s.a*.6);
    // Crown texture fades out once a crown is under ~2 px.
    float size=mix(4.2,2.8,s.r);
    float px=dist*.0025/size;
    vec3 cr=crowns(p/size);
    float detail=1.-smoothstep(.25,.7,px);
    float dome=1.-smoothstep(.1,.62,cr.x);
    vec3 leaf=normalize(n+vec3(trees.r-.5,0.,trees.g-.5)*.7);
    float exposed=max(0.,dot(n,sun));
    float lit=max(0.,dot(leaf,sun));
    float sunny=mix(.55,dome*(.6+.6*cr.y),detail);
    float ao=mix(.62,.3+.7*dome,detail)*(.8+.4*bushes.b);
    albedo*=mix(1.,.75+.5*cr.z,detail);
    albedo=mix(albedo,bare*(.8+.4*trees.b),s.b);
    sunny=mix(sunny,1.,s.b);
    ao=mix(ao,1.,s.b*.7);
    float sunlight=cloudMask(location);
    // Static shadow maps (render/far-shadow.js): the forest and the ridges
    // themselves shade the slope, longer as the sun drops.
    float shade=farShadow(location+sun*1.5,n);
    vec3 c=albedo*(vec3(.205,.259,.36)*daySky.rgb*ao+daySun*sunlight*shade*mix(exposed,lit,.64)*1.05*sunny);
    gl_FragColor=vec4(ridgeAir(c,viewpoint,sunlight),1.);
  }
`

export function addRidges(ctx) {
  const material = new T.ShaderMaterial({
    uniforms: {
      grain: { value: ctx.noiseTexture }, stands: { value: forestMap().texture }, sun: { value: sunDirection },
      ...cloudMaskUniforms, ...hazeUniforms(ctx.scene), ...farShadowUniforms
    },
    vertexShader,
    fragmentShader: fragmentShader.replace('SUN_MASK', cloudMaskGLSL).replace('FAR_SHADOW', farShadowDeclGLSL + farShadowGLSL).replace('HAZE', hazeGLSL)
  })
  for (const tier of ridgeTiers()) {
    const mesh = new T.Mesh(geometry(tier), material)
    mesh.name = '山稜 ' + tier.tier
    mesh.renderOrder = 10 + tier.tier
    mesh.userData.castsWide = true
    ctx.scene.add(partition(mesh,(x,z)=>Math.floor(Math.atan2(x,z)*4/Math.PI)))
  }
}
