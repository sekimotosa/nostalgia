import * as T from 'three'
import { fractal, noise, smooth } from './land.js'
import { sunDirection } from './render/sky.js'
import { cloudMaskGLSL, cloudMaskUniforms } from './render/clouds.js'
import { hazeGLSL, hazeUniforms, surfaceHeight } from './ridges.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { skinVertex, skinFragment, PARTS } from './daidara-skin.js'

// ダイダラボッチ (REF_INFO4): the giant of the old tales who heaped up the
// mountains, walking far off between the ridges. Built from the folklore, not
// from any film: a living body the size of a mountain, hunched far forward,
// its head thrust out low in front of its shoulders, long arms hanging clear
// of its belly to below the ridge. The mountain it was still rides on its
// back: a wooded hump and a crest of real sugi and broadleaf along its spine,
// shoulders and crown, which lean when it leans. The rest of it is alive and
// translucent (daidara-skin.js): deep water-blue and dense in the middle,
// thin and pale at the edges where the sky shows through; at dusk and in the
// dark its outline glows a cold blue-white and a few motes of light drift
// deep inside it, so even at night it reads as a creature, not as a cloud's
// shadow. It wades through the valleys just behind the far skyline
// (~1.3 km): its legs stay hidden behind the ridge. Its walk is heavy: the
// hips drop hard on each footfall, and the chest, the shoulders and arms, the
// head follow one after another, late.
//
// The air takes it as if it stood at PRESENCE of its distance (at 1.3 km the
// haze alone would leave it the colour of the sky behind it); near the
// skyline it keeps the ridges' haze (waist-deep in the valley's air), so the
// ridge in front never looks paler than the giant behind it. It casts no
// shadow. ?daidara=0 removes it (and its sound, audio/giant.js).
//
// Its walk is a pure function of the scene clock (captures can jump to any
// second): out along an arc behind the skyline and back, a stride every
// PERIOD seconds (about the swing of a pendulum as long as its leg), with
// long rests where it stands still, head turning.

// radius: metres from the village; from/to: azimuths (degrees; 0 = north,
// −z; positive toward +x); speed: m/s along the arc; rest/hide/rise: seconds;
// start: where t = 0 falls in the cycle (it first rises ~40 s in).
export const PATH = { radius: 1300, from: -38, to: 24, speed: 4, rest: 70, hide: 150, rise: 55, start: 110 }
export const PERIOD = 26
// Overall size: ~560 m from the soles to the hump on its back.
export const SCALE = .95
export const PRESENCE = .4
// The listener's usual spot (the lane by the bridge): the skyline is read
// from here to set how deep the giant wades.
export const EYE = { x: 0, y: 1.5, z: 22 }

// The giant's day, a pure function of the scene clock t (seconds):
// hidden behind the far ridge, rising (rise s), across the skyline to `to`,
// a long rest, back to `from`, sinking (rise s), hidden again (hide s).
// Returns azimuth (radians), dir (+1 toward `to`), walking (0..1), stride
// phase (one cycle = two steps), rise (0 = under the ridge, 1 = standing),
// lift (d rise / dt per second: + rising, − sinking).
export function walkAt(t, path = PATH) {
  const span = (path.to - path.from) * Math.PI / 180, length = span * path.radius
  const leg = length / path.speed
  const parts = [path.hide, path.rise, leg, path.rest, leg, path.rise]
  const cycle = parts.reduce((a, b) => a + b)
  let u = (((t + path.start) % cycle) + cycle) % cycle
  let k = 0
  while (k < parts.length - 1 && u >= parts[k]) { u -= parts[k]; k++ }
  const f = u / parts[k], ease = x => x * x * (3 - 2 * x), slope = x => 6 * x * (1 - x)
  let s = 0, dir = 1, walking = 0, rise = 1, lift = 0
  if (k === 0) rise = 0
  else if (k === 1) { rise = ease(f); lift = slope(f) / path.rise }
  else if (k === 2) { s = f; walking = 1 }
  else if (k === 3) s = 1
  else if (k === 4) { s = 1 - f; dir = -1; walking = 1 }
  else { rise = 1 - ease(f); dir = -1; lift = -slope(f) / path.rise }
  const e = ease(s)
  const az = path.from * Math.PI / 180 + span * e
  // Easing in and out of a crossing slows the stride with the ground speed.
  const pace = walking ? Math.min(1, 6 * Math.min(f, 1 - f) + .2) : 0
  // Stride phase: a steady cadence (its leg swings like a pendulum) while it
  // moves — rising, crossing, sinking; it stands still at rest and hidden.
  let moving = 0
  for (let j = 0; j < k; j++) if (j !== 0 && j !== 3) moving += parts[j]
  if (k !== 0 && k !== 3) moving += u
  const phase = moving / PERIOD
  return { az, dir, walking: pace, phase, rise, lift }
}

// Footfalls: the stride phase crosses a half cycle (one foot down). Returns
// the strengths (0..1) of the falls between t0 and t1 (pure; for the sound).
// A gap longer than `jump` seconds (a capture's jump, a stalled tab) hears
// nothing of the steps skipped over.
export function footfalls(t0, t1, path = PATH, jump = 1) {
  const out = []
  if (!(t1 > t0) || t1 - t0 > jump) return out
  const a = walkAt(t0, path), b = walkAt(t1, path)
  const n0 = Math.floor(a.phase * 2), n1 = Math.floor(b.phase * 2)
  if (n0 !== n1) {
    const climbing = Math.max(Math.abs(a.lift), Math.abs(b.lift)) * 40
    const moving = Math.max(a.walking, b.walking, climbing)
    if (moving > .05 && b.rise > .02) out.push(Math.min(1, moving) * (.4 + .6 * b.rise))
  }
  return out
}

// How high the skyline stands (line of sight from the lane, metres) at
// azimuth az and the path's radius; smoothed over ±7°, so the giant does not
// bob with every crown on the ridge. Cached table, one entry per degree.
let skyline
function skylineAt(az, path = PATH) {
  if (!skyline) {
    skyline = new Float32Array(181)
    const raw = new Float32Array(181)
    for (let i = 0; i <= 180; i++) {
      const a = (i - 90) * Math.PI / 180, sx = Math.sin(a), cz = -Math.cos(a)
      let best = 0
      for (let d = 120; d <= 1360; d += 10) {
        const h = surfaceHeight(EYE.x + sx * d, EYE.z + cz * d).y
        if (Number.isFinite(h)) best = Math.max(best, (h - EYE.y) / d)
      }
      raw[i] = best
    }
    for (let i = 0; i <= 180; i++) {
      let s = 0, w = 0
      for (let j = -7; j <= 7; j++) {
        const k = Math.min(180, Math.max(0, i + j)), q = 8 - Math.abs(j)
        s += raw[k] * q; w += q
      }
      skyline[i] = s / w
    }
  }
  const f = Math.min(180, Math.max(0, az * 180 / Math.PI + 90)), i = Math.min(179, Math.floor(f)), u = f - i
  return EYE.y + (skyline[i] * (1 - u) + skyline[i + 1] * u) * path.radius
}

// Where it stands at t (pure): x, z on the arc; y, the level of its soles.
// It wades so that its hips stay a little under the skyline: deeper behind
// the high ridges, more of it shows above the saddles between them. Rising
// and sinking heave it up from and back down into the valley behind.
export const HIPS = 230 * SCALE
export function placeAt(t, path = PATH, w = walkAt(t, path)) {
  const x = Math.sin(w.az) * path.radius, z = -Math.cos(w.az) * path.radius
  const ground = skylineAt(w.az, path) - HIPS - 60 * SCALE
  const y = ground - 720 * SCALE * (1 - w.rise) ** 1.4
  return { x, y, z, ground, distance: Math.hypot(x - EYE.x, z - EYE.z) }
}

// A lumpy ellipsoid: radius per axis, displaced by layered noise (muscle,
// old landslides). crown: how much the top bulges; peak: a summit drawn up
// out of the top; crag: terraces of rock; taper: wider at the top than at the
// bottom (a chest over a narrow waist, an arm thickening to the hand: −).
// Its vertices are shared (smooth normals: a wet skin, not cut stone);
// userData.radius keeps the rough shape (daidara-skin.js, the joins).
export function lump(radius, detail, seed, { rough = .12, crown = 0, peak = 0, crag = 0, taper = 0, fine = .035, octaves = 5 } = {}) {
  const sphere = new T.IcosahedronGeometry(1, detail)
  sphere.deleteAttribute('normal')
  sphere.deleteAttribute('uv')
  const g = mergeVertices(sphere)
  sphere.dispose()
  const p = g.attributes.position, v = new T.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const n = v.clone().normalize()
    let r = 1 + rough * fractal(n.x * 2.3 + seed, n.z * 2.3 + n.y * 1.7 - seed, octaves, .55)
    r += fine * noise(n.x * 23 + seed, n.y * 19 + n.z * 7)
    if (crag) r += crag * (Math.abs(noise(n.x * 9 + seed * 3, n.y * 11 - n.z * 6)) ** .6 - .4)
    if (crown) r += crown * smooth(.2, .9, n.y)
    if (peak) r += peak * Math.max(0, n.y - .35) ** 2.2 * (1 + .3 * noise(n.x * 4 + seed, n.z * 4))
    const w = 1 + taper * n.y
    p.setXYZ(i, n.x * r * w * radius[0], n.y * r * radius[1], n.z * r * w * radius[2])
  }
  g.computeVertexNormals()
  g.userData.radius = radius
  return g
}

// Trees on a part: points on its surface, denser on the faces that would be
// up if the giant lay down as a mountain again (its back and shoulders),
// sparse on the flanks, none underneath. Each grows out of the surface, part
// along the normal and part along `up`: they lean with it.
export function forestOn(geometry, count, seed, { up = new T.Vector3(0, 1, 0), lean = .5, under = -.25, shrink = 1 } = {}) {
  const p = geometry.attributes.position, nrm = geometry.attributes.normal
  const index = geometry.index
  const faces = index ? index.count / 3 : p.count / 3
  const corner = (f, k) => index ? index.getX(f * 3 + k) : f * 3 + k
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), n = new T.Vector3(), m = new T.Vector3()
  const out = { cedar: [], broad: [] }
  let s = seed % 2147483646 + 1
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647
  for (let tries = 0, made = 0; tries < count * 10 && made < count; tries++) {
    const f = Math.floor(rand() * faces)
    a.fromBufferAttribute(p, corner(f, 0)); b.fromBufferAttribute(p, corner(f, 1)); c.fromBufferAttribute(p, corner(f, 2))
    n.fromBufferAttribute(nrm, corner(f, 0)).add(m.fromBufferAttribute(nrm, corner(f, 1))).add(m.fromBufferAttribute(nrm, corner(f, 2))).normalize()
    const facing = n.dot(up)
    if (facing < under) continue
    // Fewer on the flanks: accept by how much the face looks up.
    if (rand() > .2 + .8 * smooth(under, Math.max(.55, under + .2), facing)) continue
    let u = rand(), w = rand()
    if (u + w > 1) { u = 1 - u; w = 1 - w }
    const at = a.clone().multiplyScalar(1 - u - w).addScaledVector(b, u).addScaledVector(c, w)
    const grow = n.clone().multiplyScalar(1 - lean).addScaledVector(up, lean).normalize()
    // Clumps: sugi in blocks, broadleaf between (like the ridges' stands).
    const cedar = fractal(at.x * .012 + seed * .01, at.z * .012 + at.y * .009, 3, .5) > -.05
    const height = (cedar ? 17 + 9 * rand() : 11 + 6 * rand()) * shrink
    out[cedar ? 'cedar' : 'broad'].push({ at, grow, height, width: (cedar ? .27 : .62) * height * (.85 + .3 * rand()), spin: rand() * 6.28, tone: rand() })
    made++
  }
  return out
}

// The forest on its back: sugi cones and rounder broadleaf, instanced.
const treeVertex = /* glsl */`
  attribute float tone;
  varying vec3 location;
  varying vec3 slope;
  varying float shade;
  varying float skirt;
  void main(){
    vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);
    skirt=1.-smoothstep(0.,.7,position.y);
    vec3 nn=mat3(modelMatrix)*mat3(instanceMatrix)*normal;
    location=w.xyz;
    slope=normalize(nn);
    // Crown: the light catches the tip, the skirt sits in its own shadow.
    shade=(.45+.55*smoothstep(-.2,1.,position.y))*(.75+.5*tone);
    gl_Position=projectionMatrix*viewMatrix*w;
  }
`
// The stands of the ridges (dark sugi, lighter broadleaf), crowns that catch
// the sun; at night the skirts take a little of the body's cold light.
const treeFragment = /* glsl */`
  uniform vec3 sun;
  uniform vec3 tint;
  uniform float presence;
  uniform float mist;
  uniform float night;
  SUN_MASK
  HAZE
  varying vec3 location;
  varying vec3 slope;
  varying float shade;
  varying float skirt;
  void main(){
    vec3 n=normalize(slope);
    vec3 viewpoint=location-cameraPosition;
    float sunlight=cloudMask(location);
    float wrap=max(0.,dot(n,sun)*.6+.4);
    vec3 c=tint*shade*(vec3(.205,.259,.36)*daySky.rgb*(.6+.4*n.y)+daySun*sunlight*wrap*1.05);
    // At night the body's cold light comes up through the skirts.
    c+=(vec3(.004,.016,.03)*(1.25-shade)+vec3(.004,.03,.04)*skirt)*night;
    float air=mix(1.,presence*mix(.45,.65,night),smoothstep(mist-25.,mist+35.,location.y));
    gl_FragColor=vec4(ridgeAir(c,viewpoint*air,sunlight),1.);
  }
`

// One InstancedMesh of a tree shape for a list of trees (in the part's space).
function stand(shape, list, material) {
  const mesh = new T.InstancedMesh(shape, material, Math.max(1, list.length))
  const m = new T.Matrix4(), q = new T.Quaternion(), turn = new T.Quaternion(), y = new T.Vector3(0, 1, 0), size = new T.Vector3()
  const tones = new Float32Array(Math.max(1, list.length))
  list.forEach((tree, i) => {
    q.setFromUnitVectors(y, tree.grow).multiply(turn.setFromAxisAngle(y, tree.spin))
    // Rooted a little into the slope.
    const at = tree.at.clone().addScaledVector(tree.grow, -.15 * tree.height)
    m.compose(at, q, size.set(tree.width, tree.height, tree.width))
    mesh.setMatrixAt(i, m)
    tones[i] = tree.tone
  })
  mesh.count = list.length
  shape.setAttribute('tone', new T.InstancedBufferAttribute(tones, 1))
  mesh.castShadow = mesh.receiveShadow = false
  // Drawn after the body (daidara.js, tree): the trees behind its near
  // surface, through its thin skin, are hidden by its depth (no dark spots).
  mesh.renderOrder = 1
  // Culled by the bounds of its trees: the giant is skipped in the passes
  // that look elsewhere (the probe's cube faces, the reflections).
  mesh.computeBoundingSphere()
  return mesh
}

// The resting shape (radians): how far the torso leans over the hips, the
// neck out of the chest, the head on the neck, the arms hanging from the
// shoulders (forward of plumb) and the forearm from the elbow.
export const BEARING = { lean: .52, neck: .5, head: -.62, arm: -.6, elbow: -.1 }
// How late each part follows the footfall (fractions of a stride): the hips
// take the weight, the chest sags after them, the shoulders and arms swing
// later, the forearms trail, the head comes last.
export const LAG = { torso: .08, arm: .2, forearm: .34, neck: .26, head: .38 }

// A heavy step: 1 when a foot comes down (the stride phase crosses a half
// cycle, as in footfalls), falling off quickly as the body vaults over.
const settle = a => 1 - Math.abs(Math.sin(a)) ** .55

// The giant's pose at t (pure): joint angles and the drop of the hips (m).
export function poseAt(t, w = walkAt(t)) {
  const TAU = Math.PI * 2, a = w.phase * TAU, late = d => a - d * TAU
  // Rising, it climbs: heavy steps, bent far over, arms reaching forward.
  const climbing = Math.min(1, Math.abs(w.lift) * 40) * (1 - w.rise * .6)
  const k = Math.max(w.walking, climbing)
  const idle = Math.sin(t * .05) * .45 + Math.sin(t * .021 + 1) * .25
  const breath = Math.sin(t * .13)
  const arms = [-1, 1].map(s => {
    const side = s > 0 ? Math.PI : 0
    return {
      s,
      hip: .38 * k * Math.sin(a + side),
      // The arm swings against its leg, late; the forearm trails further and
      // bends forward on the back swing.
      shoulder: BEARING.arm - .55 * climbing - .2 * k * Math.sin(late(LAG.arm) + side) + .03 * Math.sin(t * .3 + s),
      elbow: BEARING.elbow - .5 * climbing - .16 * k * (.5 + .5 * Math.sin(late(LAG.forearm) + side)) - .02 * (1 + breath),
      splay: s * (.1 + .025 * Math.sin(t * .17 + s))
    }
  })
  return {
    k, climbing, idle,
    drop: 22 * k * settle(a),
    roll: .05 * k * Math.sin(a),
    lean: BEARING.lean + .22 * climbing + .07 * k * settle(late(LAG.torso)) + .02 * breath,
    twist: .06 * k * Math.sin(late(LAG.torso)),
    neck: BEARING.neck - .12 * climbing + .09 * k * settle(late(LAG.neck)) + .06 * Math.sin(t * .07),
    head: BEARING.head - .1 * k * settle(late(LAG.head)) + .04 * Math.sin(t * .11 + 2),
    look: (1 - k) * idle * .7 + .1 * Math.sin(t * .09) + .05 * k * Math.sin(late(LAG.neck)),
    arms
  }
}

export function addDaidarabotchi(ctx) {
  const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null
  if (query?.get('daidara') === '0') return null
  const shared = {
    grain: { value: ctx.noiseTexture }, sun: { value: sunDirection }, presence: { value: PRESENCE }, mist: { value: 0 },
    time: { value: 0 }, night: { value: 0 }, gain: { value: new T.Vector3(7, 2.2, .8) }, water: { value: new T.Vector3(.025, .2, .28) }, pixel: { value: .002 }, origin: { value: new T.Vector3() },
    // Unused entries map everything far outside (no join).
    bodies: { value: Array.from({ length: PARTS }, () => new T.Matrix4().makeScale(0, 0, 0).setPosition(1e4, 0, 0)) },
    ...cloudMaskUniforms, ...hazeUniforms(ctx.scene)
  }
  const glsl = source => source.replace('SUN_MASK', cloudMaskGLSL).replace('HAZE', hazeGLSL)
  const skin = (defines = {}, extra = {}) => new T.ShaderMaterial({
    defines, uniforms: { ...shared, eyes: { value: new T.Vector4() }, ...extra },
    vertexShader: skinVertex, fragmentShader: glsl(skinFragment),
    transparent: true, depthWrite: true
  })
  const material = skin()
  // Transparent only to be drawn after the body (alpha stays 1).
  const tree = tint => new T.ShaderMaterial({ uniforms: { ...shared, tint: { value: tint } }, vertexShader: treeVertex, fragmentShader: glsl(treeFragment), transparent: true })
  const cedarMaterial = tree(new T.Vector3(.02, .04, .03))
  const broadMaterial = tree(new T.Vector3(.06, .1, .035))
  // Fine enough that its pale edge runs smooth (the edge shows every facet).
  const detail = 5
  // Fewer, larger trees on the low setting: the crest stays serrated.
  const density = ctx.low ? .45 : 1, big = ctx.low ? 1.3 : 1
  const cone = new T.ConeGeometry(1, 1, 7, 1, true).translate(0, .5, 0)
  // Broadleaf as a squat cone too: round crowns on its smooth skin read as
  // spots, points read as a forest's edge.
  const blob = new T.ConeGeometry(.5, 1, 6, 1, true).translate(0, .5, 0)
  // Only the nearest surface of the whole body is shaded: its parts first
  // lay down their depth together (drawn after the sky, before any skin), so
  // a shoulder inside the chest leaves no outline through it, while the near
  // arm still passes over the belly with its own pale edge.
  // Same vertex code as the skin (the depths must match to the bit), and
  // pushed back a hair, so the skin passes over its own depth everywhere.
  const depth = new T.ShaderMaterial({
    vertexShader: skinVertex, fragmentShader: 'void main(){ gl_FragColor=vec4(0.); }',
    colorWrite: false, transparent: true, depthWrite: true,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2
  })
  const parts = []
  const part = (geometry, name, owner, x = 0, y = 0, z = 0, skinOf = material) => {
    if (parts.length >= PARTS) throw new Error('daidara: too many parts')
    geometry.setAttribute('part', new T.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count).fill(parts.length), 1))
    const m = new T.Mesh(geometry, skinOf)
    parts.push(m)
    m.name = 'ダイダラボッチ・' + name
    m.castShadow = m.receiveShadow = false
    m.position.set(x, y, z)
    const d = new T.Mesh(geometry, depth)
    d.name = 'ダイダラボッチ・深度'
    d.renderOrder = -1
    d.castShadow = d.receiveShadow = false
    m.add(d)
    owner.add(m)
    return m
  }
  const joint = (owner, x, y, z) => {
    const g = new T.Group()
    g.position.set(x, y, z)
    owner.add(g)
    return g
  }
  // Trees for the parts that share one frame (positions in that frame).
  const trees = (owner, pieces, seed, options = {}) => {
    const all = { cedar: [], broad: [] }
    pieces.forEach(([mesh, count], k) => {
      mesh.updateMatrix()
      const f = forestOn(mesh.geometry, Math.round(count * density), seed + k * 101, { ...options, shrink: (options.shrink ?? 1) * big })
      for (const kind of ['cedar', 'broad']) for (const tree of f[kind]) {
        tree.at.applyMatrix4(mesh.matrix)
        tree.grow.applyQuaternion(mesh.quaternion).normalize()
        all[kind].push(tree)
      }
    })
    const c = stand(cone.clone(), all.cedar, cedarMaterial), b = stand(blob.clone(), all.broad, broadMaterial)
    c.name = b.name = 'ダイダラボッチ・森'
    owner.add(c, b)
  }
  // Units: metres. The body leans forward over the hips (+z is forward).
  const giant = new T.Group()
  giant.name = 'ダイダラボッチ'
  giant.scale.setScalar(SCALE)
  const hips = joint(giant, 0, 230, 0)
  const torso = joint(hips, 0, 0, 0)
  // A deep chest over a narrow waist.
  const body = part(lump([112, 182, 86], detail, 3.1, { rough: .1, taper: .3, fine: .01, octaves: 3 }), '胴', torso, 0, 140, 0)
  // The mountain it was, riding on its back: a wooded hump.
  const back = part(lump([84, 100, 74], detail - 1, 7.7, { rough: .16, peak: .9, crag: .04 }), '背の山', torso, -8, 236, -50)
  back.rotation.set(-.45, .3, .08)
  // Shoulders: two humps the arms hang from, set out from the chest.
  for (const s of [-1, 1]) part(lump([60, 50, 58], detail - 1, 13 + s, { rough: .1, fine: .01, octaves: 3 }), '肩', torso, s * 122, 236, 34)
  // Neck: long and low, out of the top of the chest; the head hangs forward
  // at the end of it, lower than the hump.
  const neck = joint(torso, 0, 262, 70)
  const throat = part(lump([42, 78, 46], detail - 1, 4.4, { rough: .1, taper: -.2, fine: .01, octaves: 3 }), '首', neck, 0, 42, 6)
  const head = joint(neck, 0, 104, 18)
  const skull = part(lump([36, 31, 60], detail - 1, 9.2, { rough: .1, fine: .012, octaves: 3 }), '頭', head, 0, 0, 22,
    skin({ EYES: '' }))
  skull.material.uniforms.eyes.value.set(17, 7, 46, 7)
  // A brow of rock jutting over the eyes: they sit in its shadow.
  const brow = part(lump([42, 11, 20], detail - 2, 2.6, { rough: .2, crag: .06 }), '眉', head, 0, 17, 52)
  brow.rotation.x = .25
  // Arms: long, hanging clear of the belly to below the ridge, a heavy hand
  // at the end; legs, hidden behind the ridge, carry it.
  const limbs = []
  for (const s of [-1, 1]) {
    const shoulder = joint(torso, s * 140, 232, 40)
    const name = s < 0 ? '左' : '右'
    part(lump([31, 92, 33], detail - 1, 5 + s, { rough: .08, taper: .15, fine: .008, octaves: 3 }), name + '上腕', shoulder, 0, -84, 0)
    const elbow = joint(shoulder, 0, -172, 0)
    part(lump([26, 90, 28], detail - 1, 6 + s, { rough: .08, taper: -.15, fine: .008, octaves: 3 }), name + '前腕', elbow, 0, -86, 0)
    part(lump([38, 34, 30], detail - 2, 8 + s, { rough: .14, fine: .01, octaves: 3 }), name + '手', elbow, 0, -186, 8)
    const hip = joint(hips, s * 70, 0, 0)
    part(lump([58, 150, 60], detail - 2, 11 + s, { rough: .14 }), name + '脚', hip, 0, -130, 0)
    limbs.push({ s, shoulder, elbow, hip })
  }
  // The forest: along the spine, on the hump, the shoulders, the nape and
  // the crown (none on the living arms and face).
  const dorsal = new T.Vector3(0, .7, -.71).normalize()
  trees(torso, [[body, 260], [back, 1400]], 77, { up: dorsal, lean: .55, under: .58 })
  trees(neck, [[throat, 60]], 31, { up: dorsal, shrink: .8, under: .62 })
  trees(head, [[skull, 40]], 53, { up: new T.Vector3(0, .9, -.43).normalize(), shrink: .65, under: .62 })
  ctx.scene.add(giant)
  const size = new T.Vector2(), unit = new T.Matrix4()
  ctx.onUpdate(t => {
    const w = walkAt(t), at = placeAt(t, PATH, w)
    giant.position.set(at.x, at.y, at.z)
    giant.visible = w.rise > 0
    shared.mist.value = at.ground + HIPS + 60 * SCALE
    if (!giant.visible) return
    shared.time.value = t
    shared.origin.value.copy(giant.position)
    // Dusk and night: its own light shows.
    shared.night.value = 1 - smooth(-.02, .22, sunDirection.y)
    ctx.renderer.getDrawingBufferSize(size)
    shared.pixel.value = 2 * Math.tan(ctx.camera.fov * Math.PI / 360) / Math.max(1, size.y)
    // Facing along the skyline, turned a little toward the valley.
    const heading = Math.atan2(Math.cos(w.az) * w.dir, Math.sin(w.az) * w.dir)
    const p = poseAt(t, w)
    const toward = Math.atan2(EYE.x - at.x, EYE.z - at.z)
    giant.rotation.y = w.walking > 0 ? heading + .3 * w.dir : toward + .9 + p.idle * .4
    hips.position.y = 230 - p.drop
    hips.rotation.z = p.roll
    torso.rotation.set(p.lean, p.twist, -.5 * p.roll)
    for (const [i, { shoulder, elbow, hip }] of limbs.entries()) {
      const arm = p.arms[i]
      hip.rotation.x = arm.hip
      shoulder.rotation.set(arm.shoulder, 0, arm.splay)
      elbow.rotation.x = arm.elbow
    }
    // The head swings slowly, as if listening; resting, it stops to look down
    // the valley, toward the village.
    neck.rotation.set(p.neck, p.look, 0)
    head.rotation.x = p.head
    // Each part's rough shape in the world, for the joins.
    giant.updateMatrixWorld(true)
    parts.forEach((m, i) => {
      const [a, b, c] = m.geometry.userData.radius
      shared.bodies.value[i].copy(m.matrixWorld).invert().premultiply(unit.makeScale(1 / a, 1 / b, 1 / c))
    })
  })
  return giant
}
