import * as T from 'three'
import { sheen } from '../props/sheen.js'
import { dayUniforms } from '../render/time-of-day.js'
import { DETAIL } from '../render/layers.js'

// The veranda's summer keepsakes: a half-burnt mosquito coil's ember and its
// smoke, and a well-used radio-exercise attendance card. The static pieces
// (dish, coil, ash, card sheet) are written into the veranda's batches in
// engawa.js; this file holds what moves or needs its own texture.

// Nothing here is hidden at a fixed distance: each piece is skipped only once
// it would cover too little of the screen to show (the eye's frustum skips
// it when out of view), so a taller screen or a narrower view keeps it
// further. pixelScale: pixels spanned by one metre seen from one metre.
const bufferSize = new T.Vector2()
export function pixelScale(ctx, camera) {
  const height = ctx.renderer?.getDrawingBufferSize(bufferSize).y || 540
  return height / (2 * Math.tan(T.MathUtils.degToRad(camera.fov) / 2))
}
// Smoke: pixels per metre at its distance below which it is gone, and above
// which it is at full strength. Its filaments are a few millimetres wide, so
// out here they are already drawn at their 1.3 px floor and correspondingly
// faint (at 540 rows and the eye's 61° this is 9 m and 5.5 m).
export const SMOKE_PX = [51, 83]
// Ember: never drawn narrower than EMBER_PX, its colour scaled by the share
// of that it truly covers (a steady dim point rather than a bead that blinks
// on and off between pixels); skipped when that share is below EMBER_LEAST.
export const EMBER_RADIUS = .0024, EMBER_PX = 1.25, EMBER_LEAST = .01
// Card: skipped below this many pixels of projected area (lying flat, it is
// foreshortened to a sliver from across the yard).
export const CARD_LEAST = .25
export function cardPixels(camera, centre, area, scale) {
  const d = Math.max(.05, camera.position.distanceTo(centre))
  return area * Math.max(0, camera.position.y - centre.y) / d * (scale / d) ** 2
}

// The breeze of the washing and the wind-bell strip (farm/fabric.js), so the
// smoke leans with the strip hanging just above it.
export const gust = t => .16 + .19 * Math.sin(t * .82) + .11 * Math.sin(t * 2.7 + 1.94)

// Coil smoke is a streakline: each point left the ember `age` seconds ago,
// rose as it cooled and was carried by the breeze integrated over its life
// (the integral of gust() is closed-form, so a gust visibly travels up the
// plume). Past the first laminar hand-width it meanders and widens, and a
// sister wisp peels off. Two camera-facing ribbons in one draw call; drawn by
// the eye only (DETAIL layer), never into shadows or reflections.
const LIFE = 7.5, SEGMENTS = 56

const vertexShader = /* glsl */`
  const float LIFE=${LIFE.toFixed(2)};
  attribute float along, side, strand;
  uniform float clock, viewHeight, fade, squall;
  uniform vec3 origin, drift;
  varying float vSide, vAlpha, vAge;
  float windSum(float a,float b){
    // Integral of gust(t) (see engawa-summer.js) from a to b.
    return .16*(b-a)+.19/.82*(cos(.82*a)-cos(.82*b))+.11/2.7*(cos(2.7*a+1.94)-cos(2.7*b+1.94));
  }
  vec3 plume(float age,float s){
    float born=clock-age;
    vec3 p=origin;
    // A strong wind (ctx.weather.wind) flattens the plume: it rises less,
    // streams downwind past the eave and tears into a wider, faster curl.
    p.y+=(.165*age-.0066*age*age)*(1.-.6*squall);
    // Sheltered under the eave: a third of the yard's breeze, leaning out.
    p+=drift*(.33*windSum(born,clock)*smoothstep(0.,.8,age)+squall*.42*age*smoothstep(0.,.6,age));
    float curl=.05*smoothstep(.3,4.5,age)*(1.+1.6*squall);
    p.x+=curl*(sin(1.7*born+.9*age)+.5*sin(3.9*born+2.1*age+1.3));
    p.z+=curl*(cos(1.3*born+1.1*age+.7)+.5*sin(3.1*born-1.7*age+2.));
    // The sister wisp drifts apart on its own slower curl.
    float part=s*smoothstep(1.4,4.2,age)*.075;
    p.x+=part*sin(.9*born+.6*age+2.4);
    p.z+=part*cos(.7*born+.8*age+.3);
    p.y-=part*.4;
    return p;
  }
  void main(){
    float age=along*LIFE;
    vec3 p=plume(age,strand);
    vec3 tangent=normalize(plume(age+.04,strand)-plume(max(age-.04,0.),strand));
    vec3 across=normalize(cross(tangent,cameraPosition-p));
    float width=.0016+.0042*age+.0016*strand*age;
    // Never thinner than ~1.3 px: a sub-pixel filament would flicker, so it
    // is drawn wider and correspondingly fainter.
    float depth=max(.05,-(viewMatrix*vec4(p,1.)).z);
    float pixel=2.*depth/(projectionMatrix[1][1]*viewHeight);
    float drawn=max(width,1.3*pixel);
    float born=clock-age;
    float patches=mix(1.,.45+.55*sin(4.3*born+1.7*strand)*sin(1.9*born+.4),smoothstep(1.,4.,age));
    vAlpha=fade*.3*pow(.0016/width,.55)*(width/drawn)*patches
      *smoothstep(0.,.08,age)*(1.-smoothstep(LIFE*.45,LIFE,age))
      *mix(1.,smoothstep(1.3,3.4,age)*.8,strand);
    vSide=side;
    vAge=age;
    gl_Position=projectionMatrix*viewMatrix*vec4(p+across*side*drawn*.5,1.);
  }`

const fragmentShader = /* glsl */`
  uniform vec4 daySky;
  uniform float ember;
  varying float vSide, vAge, vAlpha;
  void main(){
    float a=vAlpha*pow(max(0.,1.-vSide*vSide),1.5);
    if(a<.002)discard;
    // Fine smoke scatters the sky's blue (pale against the dark room, a
    // faint grey veil against the sunlit yard); the ember warms its root.
    vec3 c=.24*daySky.rgb*vec3(.84,.9,1.)+vec3(1.,.36,.1)*ember*.09*exp(-vAge*2.5);
    gl_FragColor=vec4(c,a);
  }`

function smokeGeometry(origin) {
  const along = [], side = [], strand = [], index = []
  for (let k = 0; k < 2; k++) {
    const first = along.length
    for (let i = 0; i <= SEGMENTS; i++) {
      // Denser near the ember where the filament bends most sharply.
      const s = (i / SEGMENTS) ** 1.35
      for (const e of [-1, 1]) { along.push(s); side.push(e); strand.push(k) }
      if (i) {
        const v = first + i * 2
        index.push(v - 2, v - 1, v, v - 1, v + 1, v)
      }
    }
  }
  const g = new T.BufferGeometry()
  // Positions come from the shader; this attribute only sizes the draw.
  g.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(along.length * 3), 3))
  g.setAttribute('along', new T.Float32BufferAttribute(along, 1))
  g.setAttribute('side', new T.Float32BufferAttribute(side, 1))
  g.setAttribute('strand', new T.Float32BufferAttribute(strand, 1))
  g.setIndex(index)
  g.boundingSphere = new T.Sphere(origin.clone().add(new T.Vector3(0, .5, .15)), .75)
  return g
}

// tip: world position of the coil's burning end.
export function coilSmoke(ctx, tip) {
  const origin = new T.Vector3(...tip)
  const uniforms = {
    clock: ctx.time, viewHeight: { value: 540 }, fade: { value: 0 }, ember: { value: 1 },
    origin: { value: origin.clone().add(new T.Vector3(0, .003, 0)) },
    // The breeze of farm/fabric.js blows to +z with a touch of -x.
    drift: { value: new T.Vector3(-.2, 0, 1).normalize() },
    squall: { value: 0 },
    daySky: dayUniforms.daySky
  }
  const smoke = new T.Mesh(smokeGeometry(origin), new T.ShaderMaterial({
    vertexShader, fragmentShader, uniforms,
    transparent: true, depthWrite: false, side: T.DoubleSide, fog: false
  }))
  smoke.name = '蚊取り線香の煙'
  smoke.renderOrder = 4
  const size = new T.Vector2()
  smoke.onBeforeRender = renderer => {
    const target = renderer.getRenderTarget()
    uniforms.viewHeight.value = target ? target.height : renderer.getDrawingBufferSize(size).y
  }
  // The ember: a glowing bead at the end of the coil, brighter in each puff.
  const glow = new T.Color(1, .2, .045)
  const ember = new T.Mesh(new T.SphereGeometry(1, 8, 6),
    new T.MeshBasicMaterial({ color: glow, fog: false, toneMapped: false }))
  ember.name = '蚊取り線香の火'
  ember.position.copy(origin)
  const shape = new T.Vector3(1, .002 / EMBER_RADIUS, 1).multiplyScalar(EMBER_RADIUS)
  ember.scale.copy(shape)
  for (const m of [smoke, ember]) {
    m.layers.set(DETAIL)
    m.castShadow = m.receiveShadow = false
    ctx.scene.add(m)
  }
  let first = true
  ctx.onUpdate((time, dt, camera) => {
    // Both programs compile with the first frame (which compiles anyway),
    // not with a hitch when the player first walks up: drawn once whatever
    // the distance (far away the smoke's fade is 0 and every pixel discards).
    const compile = first
    first = false
    uniforms.squall.value = Math.min(1, Math.max(0, ctx.weather?.wind?.value || 0))
    smoke.frustumCulled = ember.frustumCulled = !compile
    // Sized by what the eye resolves (see pixelScale), not by distance.
    const perMetre = pixelScale(ctx, camera) / Math.max(.05, camera.position.distanceTo(origin))
    uniforms.fade.value = T.MathUtils.smoothstep(perMetre, SMOKE_PX[0], SMOKE_PX[1])
    smoke.visible = compile || uniforms.fade.value > 0
    const across = 2 * EMBER_RADIUS * perMetre, drawn = Math.max(across, EMBER_PX)
    const cover = (across / drawn) ** 2
    ember.visible = compile || cover >= EMBER_LEAST
    if (!ember.visible) return
    ember.scale.copy(shape).multiplyScalar(drawn / across)
    const breath = .78 + .55 * Math.max(0, Math.min(.5, gust(time))) +
      .07 * Math.sin(time * 13.1) * Math.sin(time * 7.3)
    uniforms.ember.value = breath
    ember.material.color.copy(glow).multiplyScalar(1.7 * breath * cover)
  })
  return { smoke, ember }
}

// A radio-exercise attendance card (ラジオ体操出席カード) for 21 July to 31
// August: 42 days in a 6×7 grid, stamped most mornings up to mid-August, a
// couple of oversleeps, nothing yet after Obon. Yellowed, creased across the
// middle where it was folded into a pocket, a punched hole for its string.
function drawCard(rng) {
  const W = 256, H = 352
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const g = canvas.getContext('2d')
  const paper = g.createRadialGradient(W * .45, H * .5, 40, W * .5, H * .5, 230)
  paper.addColorStop(0, '#ebdcb4')
  paper.addColorStop(.75, '#e0cc9c')
  paper.addColorStop(1, '#c6aa76')
  g.fillStyle = paper
  g.fillRect(0, 0, W, H)
  // Handling grime and a faint ring where a wet glass once stood.
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(110,85,50,${.025 + rng() * .04})`
    g.beginPath()
    g.ellipse(rng() * W, rng() * H, 6 + rng() * 26, 4 + rng() * 18, rng() * 3, 0, 7)
    g.fill()
  }
  g.strokeStyle = 'rgba(120,95,55,.16)'
  g.lineWidth = 2.5
  g.beginPath(); g.arc(196, 300, 30, .4, 5.6); g.stroke()
  const font = (size, weight = '') =>
    `${weight} ${size}px "Hiragino Sans","Yu Gothic","Noto Sans CJK JP","WenQuanYi Zen Hei",sans-serif`
  // Title band with a rising sun.
  g.fillStyle = '#3f78b5'
  g.fillRect(14, 30, W - 28, 44)
  g.fillStyle = '#f0a43a'
  g.beginPath(); g.arc(38, 52, 13, 0, 7); g.fill()
  g.strokeStyle = '#f0a43a'; g.lineWidth = 2.4
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4
    g.beginPath(); g.moveTo(38 + Math.cos(a) * 16, 52 + Math.sin(a) * 16)
    g.lineTo(38 + Math.cos(a) * 21, 52 + Math.sin(a) * 21); g.stroke()
  }
  g.fillStyle = '#fbf6e8'
  g.textBaseline = 'middle'
  g.font = font(25, 'bold')
  g.fillText('ラジオ体操', 60, 50)
  g.fillStyle = '#c73a2e'
  g.font = font(17, 'bold')
  g.fillText('しゅっせきカード', 70, 92)
  g.fillStyle = '#2f3d52'
  g.font = font(12)
  g.fillText('なまえ', 22, 118)
  g.strokeStyle = '#4a5468'; g.lineWidth = 1
  g.beginPath(); g.moveTo(62, 126); g.lineTo(W - 22, 126); g.stroke()
  // Pencil, in a child's hand.
  g.fillStyle = 'rgba(70,70,78,.8)'
  g.font = font(15)
  g.save(); g.translate(92, 116); g.rotate(-.04); g.fillText('かわせ', 0, 0); g.restore()
  // The grid.
  const x0 = 16, y0 = 140, cw = (W - 32) / 6, ch = 30
  g.strokeStyle = '#5b7aa6'; g.lineWidth = 1.2
  for (let i = 0; i <= 6; i++) { g.beginPath(); g.moveTo(x0 + i * cw, y0); g.lineTo(x0 + i * cw, y0 + 7 * ch); g.stroke() }
  for (let j = 0; j <= 7; j++) { g.beginPath(); g.moveTo(x0, y0 + j * ch); g.lineTo(x0 + 6 * cw, y0 + j * ch); g.stroke() }
  const missed = new Set([6, 16])
  g.font = font(9)
  for (let n = 0; n < 42; n++) {
    const cx = x0 + (n % 6) * cw, cy = y0 + Math.floor(n / 6) * ch
    const date = n < 11 ? 21 + n : n - 10
    g.fillStyle = '#4a6a98'
    g.fillText((date === 1 ? '8/' : n === 0 ? '7/' : '') + date, cx + 3, cy + 7)
    // Stamped up to 14 August (n = 24).
    if (n > 24 || missed.has(n)) continue
    g.save()
    g.translate(cx + cw / 2 + (rng() - .5) * 6, cy + ch / 2 + 2 + (rng() - .5) * 4)
    g.rotate((rng() - .5) * .9)
    const ink = .7 + rng() * .3
    g.strokeStyle = g.fillStyle = `rgba(200,28,30,${ink})`
    g.lineWidth = 2.6
    g.beginPath(); g.arc(0, 0, 11.5, 0, 7); g.stroke()
    g.font = font(14, 'bold')
    g.textAlign = 'center'
    g.fillText(n % 7 === 3 ? '◎' : '出', 0, .5)
    // A dry stamp leaves gaps in its ring.
    g.globalCompositeOperation = 'destination-out'
    for (let k = 0; k < 4; k++) {
      g.fillStyle = `rgba(0,0,0,${.3 + rng() * .5})`
      g.beginPath(); g.arc((rng() - .5) * 20, (rng() - .5) * 20, 1.5 + rng() * 3, 0, 7); g.fill()
    }
    g.restore()
  }
  g.textAlign = 'left'
  g.fillStyle = '#2f3d52'
  g.font = font(9)
  g.fillText('あさ 6:30　じんじゃのひろば', 18, H - 14)
  // Fold crease across the middle, a darker valley with a lit shoulder.
  g.fillStyle = 'rgba(90,70,40,.22)'; g.fillRect(0, H / 2 - 1, W, 2)
  g.fillStyle = 'rgba(255,250,235,.25)'; g.fillRect(0, H / 2 + 1, W, 1.5)
  // Punched hole for the string, and dirt darkening the edges.
  g.fillStyle = '#5a4630'
  g.beginPath(); g.arc(W / 2, 13, 4.5, 0, 7); g.fill()
  g.strokeStyle = 'rgba(105,80,45,.35)'; g.lineWidth = 6
  g.strokeRect(0, 0, W, H)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  tex.name = 'radio card'
  return tex
}

export function cardMaterial(ctx) {
  const map = typeof document === 'undefined' ? null : drawCard(ctx.random(7421))
  return sheen(new T.MeshStandardMaterial({ name: 'farm/radio card', vertexColors: true, map, roughness: .86 }))
}
