import * as T from 'three'
import { onSun, wrapHours } from './time-of-day.js'

// Dusk lamps. Spots are registered by the builders (props/lines.js street
// lamps, farm/home.js genkan, farm/hamlet.js porches, farm/store.js eave
// tube) as ctx.lampSpots. Bulbs are emissive meshes, so the water and the
// mirror reflect them; a few point lights throw their light on the ground.
// By day the point lights are out of the scene: even at zero intensity every
// lit fragment would evaluate them. Adding them changes the light count, which
// needs new programs for every lit material, so as dusk nears they are first
// compiled in the background (compileAsync with the lights in a side scene)
// and join the scene once ready.
//
// lampsOn (0..1) follows the sun (render/time-of-day.js day.dusk); windows
// (farm/window.js) light their rooms with it, each at its own moment. Late
// at night the houses go to bed: lampsOn falls back and the windows go out
// in the reverse order, a few staying lit; the farmers are up before dawn.
// The street lamps, the genkan and the shop's tube burn all night.
export const lampUniforms = { lampsOn: { value: 0 } }
export function awake(hours) {
  // Hours since noon: 21:30 is 9.5, midnight 12, 4:00 is 16.
  const e = wrapHours(hours - 12), s = T.MathUtils.smoothstep
  if (e < 12) return 1 - .7 * s(e, 9.5, 11.5)
  return .3 + .35 * s(e, 16, 17)
}
onSun(d => { lampUniforms.lampsOn.value = d.dusk * awake(d.hours) })

// Linear radiance of the glowing parts and candela of the lights. The scene
// at dusk sits around 1/20 of noon, so a bulb at ~30 blooms and pools.
const KINDS = {
  // Incandescent under an enamel shade on a wooden pole.
  street: { color: new T.Color(1, .55, .24), glow: 34, candela: 7.5, reach: 17, at: .3, light: true, radius: .05 },
  // The bare bulb at the Kawase genkan.
  genkan: { color: new T.Color(1, .5, .2), glow: 26, candela: 3.2, reach: 9, at: .45, light: true, radius: .042 },
  // Bare bulbs over the village doors: bulbs only.
  porch: { color: new T.Color(1, .5, .2), glow: 24, candela: 0, reach: 0, at: .5, light: false, radius: .04 },
  // A cool-white fluorescent tube under the shop's eave.
  shop: { color: new T.Color(.82, .95, 1), glow: 16, candela: 5, reach: 11, at: .25, light: true, tube: .9 }
}

export function addLamps(ctx) {
  const spots = ctx.lampSpots ?? []
  const rng = ctx.random(40417)
  const group = new T.Group()
  group.name = '夕方の明かり'
  const lamps = []
  // Holds the point lights while they are not in the scene.
  const spare = new T.Scene()
  const sphere = new T.SphereGeometry(1, 12, 8)
  const tube = new T.CylinderGeometry(.016, .016, 1, 8).rotateZ(Math.PI / 2)
  for (const spot of spots) {
    const kind = KINDS[spot.kind]
    if (!kind) continue
    const material = new T.MeshBasicMaterial({ color: 0, fog: false, toneMapped: false })
    const bulb = new T.Mesh(kind.tube ? tube : sphere, material)
    bulb.position.fromArray(spot.position)
    if (kind.tube) bulb.scale.set(kind.tube, 1, 1)
    else bulb.scale.setScalar(kind.radius)
    bulb.visible = false
    group.add(bulb)
    let light = null
    if (kind.light) {
      light = new T.PointLight(kind.color, 0, kind.reach, 2)
      light.position.fromArray(spot.position)
      light.position.y -= .06
      spare.add(light)
    }
    // Each lamp switches on at its own point of the dusk.
    lamps.push({ kind, bulb, light, at: kind.at + (rng() - .5) * .3 })
  }
  ctx.scene.add(group)
  const lights = lamps.filter(l => l.light)
  // Start compiling a little before the first light comes on.
  const warm = Math.min(...lights.map(l => l.at)) - .1
  let state = 'off', first = true, target = null
  // Once in, the lighting probe (render/daylight.js) is rebaked so the valley's
  // ambient light and wet reflections take the lamps' pools as well: the bake
  // done when the watch was set ran before the lights could join, and at
  // night the sun no longer changes the lighting, so it would not trigger another.
  const attach = () => { for (const { light } of lights) group.add(light); state = 'on'; ctx.refreshProbe?.() }
  function prepare() {
    const { renderer, scene, camera } = ctx
    // Programs depend on the target: the eye and reflection passes draw into
    // linear HDR targets, so compile into one as well.
    target ??= new T.WebGLRenderTarget(1, 1, { type: ctx.hdrType })
    spare.fog = scene.fog
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    // Two variants: standard/lambert/phong programs key on the environment
    // map, and the probe draws its faces with scene.environment = null.
    const ready = []
    for (const environment of new Set([scene.environment, null])) {
      spare.environment = environment
      ready.push(renderer.compileAsync(scene, camera, spare))
    }
    spare.environment = null
    renderer.setRenderTarget(previous)
    state = 'compiling'
    Promise.all(ready).then(() => { if (state === 'compiling') attach() })
  }
  onSun(d => {
    for (const { kind, bulb, light, at } of lamps) {
      const on = T.MathUtils.smoothstep(d.dusk, at, at + .12)
      bulb.visible = on > 0
      bulb.material.color.copy(kind.color).multiplyScalar(kind.glow * on)
      if (light) light.intensity = kind.candela * on
    }
    if (lights.length) {
      const needed = d.dusk > warm
      // Before the first frame and in captures the lights join at once (the
      // first draw compiles anyway; captures must be deterministic).
      if (needed && state === 'off') first || ctx.frozenClock ? attach() : prepare()
      else if (!needed && state !== 'off') { for (const { light } of lights) spare.add(light); state = 'off' }
    }
    first = false
  })
  return lamps
}
