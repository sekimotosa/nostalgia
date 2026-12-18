import * as T from 'three'
import { DETAIL } from '../render/layers.js'
import { butterfly, cicadaBody, cicadaShell, cicadaWings, dragonflyBody, dragonflyWings } from './air-shapes.js'
import { skins } from './air-skin.js'
import { boulders as channelStones } from '../water/channel.js'

const tau = Math.PI * 2
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const turnTo = (a, b, t) => a + (((b - a) % tau + tau * 1.5) % tau - Math.PI) * t
const v3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)

function swarm(ctx, geometry, material, count, share) {
  if (share) for (const k of ['motion', 'kind']) geometry.setAttribute(k, share.geometry.attributes[k])
  else for (const k of ['motion', 'kind']) geometry.setAttribute(k, new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage))
  const mesh = new T.InstancedMesh(geometry, material, count)
  if (share) mesh.instanceMatrix = share.instanceMatrix
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  mesh.layers.set(DETAIL)
  ctx.scene.add(mesh)
  return mesh
}
const touch = (...meshes) => {
  for (const m of meshes) {
    m.instanceMatrix.needsUpdate = true
    m.geometry.attributes.motion.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }
}

// Rain sends the fliers into the grass; a strong wind alone grounds only the
// most timid. weather: ctx.weather (rain, wind .value, eased 0..1). Each
// flier has its own nerve (.1 to .8), so they leave one by one as the rain
// builds and come back the same way as it clears. 0 = flying as on a fine day.
export const shelter = weather =>
  Math.min(1, Math.max(weather?.rain?.value || 0, .45 * (weather?.wind?.value || 0)))
// Dragonflies and butterflies fly by day: they settle into the grass as the
// light goes (from about 18:30, all down by 19:30) and come up again after
// dawn (5:00 to 6:00). hours: ctx.day.hours in [0, 24); unknown = day.
export function roost(hours) {
  if (!Number.isFinite(hours)) return 0
  return Math.max(smooth(18.5, 19.4, hours), 1 - smooth(4.9, 5.9, hours))
}
const coverOf = ctx => Math.max(shelter(ctx.weather), roost(ctx.day?.hours))
export const sheltered = (nerve, cover) => smooth(nerve, nerve + .18, cover)
const nerves = (ctx, seed, n) => { const rng = ctx.random(seed); return Array.from({ length: n }, () => .1 + .7 * rng()) }
const floorOf = ctx => (x, z) => Math.max(ctx.ground(x, z), ctx.waterLine(z))

// The flight out: away from the eye and down toward the grass, until it is
// too far and too small to see. Turns pose.p and returns the yaw it heads on.
// floor: the ground or, over the stream, its water.
const flee = v3()
function takeCover(p, eye, h, reach, floor, fallback) {
  flee.set(p.x - eye.x, 0, p.z - eye.z)
  if (flee.lengthSq() < 1e-6) flee.set(Math.sin(fallback), 0, Math.cos(fallback))
  flee.normalize()
  const e = h * h * (3 - 2 * h)
  p.addScaledVector(flee, reach * e)
  p.y += (floor(p.x, p.z) + .3 - p.y) * e
  return Math.atan2(flee.x, flee.z)
}

// Push anything inside the walker's personal space smoothly out to a shell.
function avoid(p, eye, near, far) {
  const d = p.clone().sub(eye), r = d.length()
  if (r >= far) return 0
  if (r < 1e-4) d.set(0, 1, 0)
  const out = r + near * (1 - r / far) ** 2
  p.copy(eye).addScaledVector(d.normalize(), out)
  return out - r
}

// A looping timetable of hovers, perches and darts. Its pose is a pure function of time.
function itinerary(rng, pick, { total = 200, hold = [.7, 2.6], rest = [5, 14], speed = [2.2, 4.6] }) {
  const stops = []
  for (let time = 0; time < total || stops.length < 3;) {
    const s = pick(stops.length, stops[stops.length - 1])
    s.hold = s.perch ? rest[0] + rng() * (rest[1] - rest[0]) : hold[0] + rng() * (hold[1] - hold[0])
    s.seed = rng() * 100
    stops.push(s)
    time += s.hold + 1
  }
  let time = 0
  stops.forEach((s, i) => {
    const next = stops[(i + 1) % stops.length], prev = stops[(i + stops.length - 1) % stops.length]
    s.dart = s.p.distanceTo(next.p) / (speed[0] + rng() * (speed[1] - speed[0])) + .18
    s.travel = Math.atan2(next.p.x - s.p.x, next.p.z - s.p.z)
    if (!s.perch) s.yaw = Math.atan2(s.p.x - prev.p.x, s.p.z - prev.p.z) + (rng() - .5) * .6
    s.start = time
    time += s.hold + s.dart
  })
  const offset = rng() * time
  return (t, out) => {
    const tau0 = ((t + offset) % time + time) % time
    let lo = 0, hi = stops.length - 1
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (stops[m].start <= tau0) lo = m; else hi = m - 1 }
    const a = stops[lo], b = stops[(lo + 1) % stops.length], s = tau0 - a.start
    if (s < a.hold) {
      out.p.copy(a.p)
      out.yaw = a.yaw
      out.flight = a.perch ? 0 : 1
      out.pitch = a.perch ? (a.pitch || 0) : .06
      if (!a.perch) {
        const k = smooth(0, .5, s) * smooth(a.hold, a.hold - .5, s) * out.drift, q = a.seed
        out.p.x += k * (Math.sin(s * 1.9 + q) * .6 + Math.sin(s * 4.3 + 2 * q) * .25)
        out.p.z += k * (Math.sin(s * 1.6 + 3 * q) * .6 + Math.sin(s * 3.7 + q) * .25)
        out.p.y += k * (Math.sin(s * 2.3 + 5 * q) * .35 + Math.sin(s * 6.1 + q) * .1)
        out.yaw += .12 * Math.sin(s * 1.3 + q)
      }
      return out
    }
    const u = (s - a.hold) / a.dart, e = u * u * (3 - 2 * u)
    out.p.copy(a.p).lerp(b.p, e)
    out.p.y += Math.sin(Math.PI * u) * Math.min(.35, a.p.distanceTo(b.p) * .12) * (a.perch || b.perch ? 1 : .4)
    out.yaw = u < .35 ? turnTo(a.yaw, a.travel, smooth(0, .35, u)) : turnTo(a.travel, b.yaw, smooth(.62, 1, u))
    out.pitch = -.12 * Math.sin(Math.PI * u)
    out.flight = 1
    return out
  }
}

function dragonflies(ctx, look, mats) {
  const rng = ctx.random(4417), range = (a, b) => a + (b - a) * rng()
  const list = []
  const hero = ctx.trunks.map(p => ({ ...p, crown: p.radius * 24 + 1.2 }))
  const clear = (x, z, y) => !hero.some(p => (x - p.x) ** 2 + (z - p.z) ** 2 < p.crown ** 2 && y > 2) &&
    ctx.plotDistance(x, z) > 1.6
  // シオカラトンボ: patrols over the stream, sitting on boulders between beats.
  const rocks = look.boulders
  for (const zc of [27.5, 15.5, 7.5, -6.5, -15.5]) {
    const mine = rocks.filter(r => Math.abs(r.z - zc) < 3.6)
    list.push({ species: 0, scale: range(.96, 1.04), drift: .07, route: itinerary(rng, i => {
      if (i && mine.length && rng() < .24) {
        const r = mine[Math.floor(rng() * mine.length)]
        return { p: r.top.clone().add(v3(0, .0068, 0)), perch: true, yaw: rng() * tau, pitch: .05 }
      }
      const z = zc + (rng() - .5) * 6.5, x = ctx.riverX(z) + (rng() - .5) * 1.25 * ctx.riverRadius(z)
      let y = ctx.waterLine(z) + range(.22, .62)
      for (const r of rocks) if ((r.x - x) ** 2 + (r.z - z) ** 2 < (r.r + .25) ** 2) y = Math.max(y, r.top.y + .18)
      return { p: v3(x, y, z) }
    }, { speed: [2.6, 5.5] }) })
  }
  // A few hunt over the puddles on the track and bask on the dry earth.
  for (const k of [0, 2, 3]) {
    const [px, pz, rx, rz, water] = ctx.puddles[k]
    list.push({ species: 0, scale: range(.95, 1.03), drift: .06, route: itinerary(rng, i => {
      if (i && rng() < .3) {
        // Bask on the dry rim, never on the water itself.
        const a = rng() * tau, x = px + Math.cos(a) * (rx * 1.3 + .3), z = pz + Math.sin(a) * (rz * 1.3 + .3)
        const yaw = rng() * tau, y = ctx.ground(x, z)
        const tail = Math.max(y, ctx.ground(x - Math.sin(yaw) * .03, z - Math.cos(yaw) * .03))
        if (y > water + .008) return { p: v3(x, Math.max(y + .0068, tail + .0045), z), perch: true, yaw, pitch: .03 }
      }
      const z = pz + (rng() - .5) * 3.6, x = ctx.pathX(z) + (rng() - .5) * 1.5 * ctx.pathRadius(z)
      return { p: v3(x, ctx.ground(x, z) + range(.32, .85), z) }
    }, { rest: [4, 10] }) })
  }
  // ウスバキトンボ and a few early アキアカネ: a loose hovering swarm over the paddies.
  const pegs = look.pegs
  let pegged = 0
  for (const [cx, cz, radius, n, low] of [[-5, 13.5, 4, 5, .95], [-.2, 19.5, 2.6, 3, .9], [-6.5, 4, 4, 3, 1.1],
    [3, 12, 1.8, 2, 1], [-11, -9, 7, 3, 1.2], [21, 17, 8, 3, 1.3], [1.5, -2, 4.5, 2, 1.2]]) {
    for (let j = 0; j < n; j++) {
      const red = rng() < .3, peg = cx > 1 && cx < 4 && red ? pegs[pegged++ % pegs.length] : null
      list.push({ species: 1, red, scale: red ? range(.82, .9) : range(.95, 1.05), drift: .16, glide: !red,
        route: itinerary(rng, i => {
          // Each perching individual owns its peg, so two never sit on one spot.
          if (i && peg && rng() < .35) {
            return { p: peg.p.clone(), perch: true, yaw: peg.yaw, pitch: .04 }
          }
          for (let tries = 0; ; tries++) {
            const a = rng() * tau, d = Math.sqrt(rng()) * radius
            const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, y = Math.max(0, ctx.ground(x, z)) + range(low, 3)
            if (clear(x, z, y) || tries > 60) return { p: v3(x, y, z) }
          }
        }, { hold: [1.2, 4.5], speed: [2, 4.2] }) })
    }
  }
  const body = swarm(ctx, dragonflyBody(), mats.dragonfly, list.length)
  const wings = swarm(ctx, dragonflyWings(), mats.dragonflyWing, list.length, body)
  const kind = body.geometry.attributes.kind, motion = body.geometry.attributes.motion
  list.forEach((d, i) => {
    kind.setXYZW(i, d.species, 0, 0, 0)
    const tint = d.species ? (d.red ? new T.Color(1.15, .62, .45) : new T.Color(1.05, .95, .8)).multiplyScalar(range(.9, 1.08))
      : new T.Color(1, 1, 1).multiplyScalar(range(.9, 1.08))
    body.setColorAt(i, tint)
    wings.setColorAt(i, d.species ? new T.Color(1, .9, .72) : new T.Color(.95, .97, 1))
    d.rate = range(27, 36)
    d.phase = rng() * tau
  })
  const pose = { p: v3(), yaw: 0, pitch: 0, flight: 0, drift: 0 }, m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), s = v3()
  const nerve = nerves(ctx, 4423, list.length), floor = floorOf(ctx)
  ctx.onUpdate((t, dt, camera) => {
    const cover = coverOf(ctx)
    list.forEach((d, i) => {
      pose.drift = d.drift
      d.route(t, pose)
      const pushed = avoid(pose.p, camera.position, .5, 1.15)
      if (pushed > .01) pose.flight = 1
      if (pose.flight) pose.p.y = Math.max(pose.p.y, ctx.ground(pose.p.x, pose.p.z) + .12)
      let glide = d.glide ? smooth(.3, .8, Math.sin(t * .7 + d.phase * 3)) : 0
      const h = cover && sheltered(nerve[i], cover)
      if (h > 0) {
        const yaw = takeCover(pose.p, camera.position, h, 7, floor, d.phase)
        pose.yaw = turnTo(pose.yaw, yaw, smooth(0, .3, h))
        pose.pitch *= 1 - smooth(0, .3, h)
        pose.flight = 1
        glide *= 1 - h
      }
      motion.setXYZW(i, pose.flight, d.phase, d.rate, .62 * (1 - .85 * glide))
      q.setFromEuler(e.set(-pose.pitch, pose.yaw, 0, 'YXZ'))
      body.setMatrixAt(i, m.compose(pose.p, q, s.setScalar(h > .97 ? 0 : d.scale)))
    })
    touch(body, wings)
  })
}

// Find the exact bark under a cicada so neither its feet nor its belly float.
function barkSeat(look, trunk, h, angle, lift = 0) {
  const c = trunk.atHeight(h), r = c.radius
  const axis = trunk.atHeight(h + .06).sub(trunk.atHeight(h - .06)).normalize()
  const out = v3(Math.cos(angle), 0, Math.sin(angle))
  out.addScaledVector(axis, -out.dot(axis)).normalize()
  const hit = look.cast(c.clone().addScaledVector(out, r * 1.8 + .06), out.clone().negate(), r * 1.8 + .06)
  if (!hit || hit.point.distanceTo(c) > r * 1.45) return null
  const n = hit.face.normal.clone()
  n.addScaledVector(axis, -n.dot(axis)).normalize()
  if (n.dot(out) < .5) return null
  const side = v3().crossVectors(n, axis).normalize()
  let rise = -1
  for (const [a, b] of [[0, 0], [.007, .016], [-.007, .016], [.007, -.012], [-.007, -.012], [0, .03]]) {
    const o = hit.point.clone().addScaledVector(side, a).addScaledVector(axis, b)
    const h2 = look.cast(o.clone().addScaledVector(n, .08), n.clone().negate(), .14)
    if (h2) rise = Math.max(rise, h2.point.sub(hit.point).dot(n))
  }
  return { p: hit.point.addScaledVector(n, Math.max(0, rise) + lift), n, axis, side }
}

function cicadas(ctx, look, mats) {
  const rng = ctx.random(80731), range = (a, b) => a + (b - a) * rng()
  const near = (x, z) => ctx.trunks.reduce((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 < (b.x - x) ** 2 + (b.z - z) ** 2 ? a : b)
  const heroes = [[near(-2.93, 19.19), 5, 3], [near(9.46, 10.3), 3, 1]]
  const others = ctx.trunks.filter(p => !heroes.some(h => h[0] === p) && Math.abs(p.z) < 48 &&
    Math.abs(p.x - ctx.pathX(p.z)) < 12).sort((a, b) => Math.abs(a.x - ctx.pathX(a.z)) - Math.abs(b.x - ctx.pathX(b.z)))
  const plan = [...heroes, ...others.slice(0, 9).map((p, i) => [p, i % 3 ? 1 : 2, i % 4 ? 0 : 1])]
  const sitters = [], shells = []
  for (const [trunk, n, m] of plan) {
    const facing = Math.atan2((trunk === heroes[0][0] ? 22 : trunk.z + 2) - trunk.z, ctx.pathX(trunk.z) - trunk.x)
    for (let k = 0, tries = 0; k < n + m && tries < 40; tries++) {
      const shell = k >= n
      const h = shell ? range(.3, 1.05) : trunk === heroes[0][0] ? [1.4, 1.75, 2.15, 2.7, 1.2][k] + range(-.1, .1) : range(1.05, 2.5)
      const angle = facing + (rng() - .5) * (k === n - 1 && !shell && n > 2 ? 4.5 : 2.6)
      const seat = barkSeat(look, trunk, h, angle, shell ? .0004 : .0003)
      if (!seat) continue
      const all = shell ? shells : sitters
      if ([...sitters, ...shells].some(s => s.p.distanceTo(seat.p) < .07)) continue
      // Heads up the trunk, with the slight sideways set real cicadas have.
      const yaw = (rng() - .5) * (shell ? 1.1 : .5)
      const z = seat.axis.clone().applyAxisAngle(seat.n, yaw), x = v3().crossVectors(seat.n, z)
      all.push({ ...seat, basis: new T.Matrix4().makeBasis(x, seat.n, z), scale: shell ? range(.92, 1.02) : range(.93, 1.06),
        minmin: rng() < .3 || (trunk === heroes[0][0] && k === 1), shy: k === 0 || rng() < .2, trunk })
      k++
    }
  }
  const body = swarm(ctx, cicadaBody(), mats.cicada, sitters.length)
  const wings = swarm(ctx, cicadaWings(), mats.cicadaWing, sitters.length, body)
  const kind = body.geometry.attributes.kind, motion = body.geometry.attributes.motion
  const m = new T.Matrix4(), s = v3(), q = new T.Quaternion()
  sitters.forEach((c, i) => {
    kind.setXYZW(i, c.minmin ? 1 : 0, rng() * 20, rng() < .75 ? 1 : 0, c.minmin ? range(14, 19) : range(40, 55))
    body.setColorAt(i, new T.Color(1, 1, 1).multiplyScalar(range(.85, 1.1)))
    c.state = 'sit'
    c.home = m.copy(c.basis).setPosition(c.p).scale(s.setScalar(c.scale)).clone()
    body.setMatrixAt(i, c.home)
    // The escape climbs out to a point in the crown, where it waits out of sight.
    c.away = c.p.clone().addScaledVector(c.n, range(1.8, 3)).add(v3(range(-1.5, 1.5), range(2.6, 3.8), range(-1.5, 1.5)))
    c.rate = range(38, 48)
  })
  const shellMesh = swarm(ctx, cicadaShell(), mats.shell, shells.length)
  shells.forEach((c, i) => shellMesh.setMatrixAt(i, m.copy(c.basis).setPosition(c.p).scale(s.setScalar(c.scale))))
  touch(shellMesh)

  let last = 0
  const p = v3(), ahead = v3(), lookAt = new T.Matrix4()
  const curve = (c, u) => {
    const a = c.p, d = c.away
    const b = a.clone().addScaledVector(c.n, .7).add(v3(0, .3, 0)), k = 1 - u
    return a.clone().multiplyScalar(k * k * k).addScaledVector(b, 3 * k * k * u)
      .addScaledVector(d.clone().add(v3(0, -.8, 0)), 3 * k * u * u).addScaledVector(d, u * u * u)
  }
  ctx.onUpdate((t, dt, camera) => {
    if (t < last - 1e-3) for (const c of sitters) c.state = 'sit'
    last = t
    sitters.forEach((c, i) => {
      const eye = camera.position
      if (c.state === 'sit' && c.shy && c.p.distanceTo(eye) < 1.5) Object.assign(c, { state: 'flee', since: t })
      if (c.state === 'flee' && t - c.since > 1.6) Object.assign(c, { state: 'gone', since: t })
      if (c.state === 'gone' && t - c.since > 18 && c.p.distanceTo(eye) > 3.2) Object.assign(c, { state: 'back', since: t })
      if (c.state === 'back' && t - c.since > 1.9) c.state = 'sit'
      if (c.state === 'sit') {
        body.setMatrixAt(i, c.home)
        motion.setXYZW(i, 0, 0, c.rate, 0)
        return
      }
      if (c.state === 'gone') {
        body.setMatrixAt(i, m.makeScale(0, 0, 0))
        return
      }
      const u = c.state === 'flee' ? smooth(0, 1.6, t - c.since) ** .8 : 1 - smooth(0, 1.9, t - c.since)
      p.copy(curve(c, u))
      ahead.copy(curve(c, Math.min(1, u + .02))).sub(curve(c, Math.max(0, u - .02)))
      if (c.state === 'back') ahead.negate()
      const settle = c.state === 'back' ? smooth(.25, 0, u) : smooth(.12, 0, u)
      lookAt.lookAt(v3(), ahead, v3(0, 1, 0))
      q.setFromRotationMatrix(lookAt.multiply(m.makeRotationY(Math.PI)))
      q.slerp(new T.Quaternion().setFromRotationMatrix(c.basis), settle)
      body.setMatrixAt(i, m.compose(p, q, s.setScalar(c.scale)))
      motion.setXYZW(i, 1 - settle, i, c.rate, .7)
    })
    touch(body, wings)
  })
}

// モンシロチョウ: fluttering along the verges, one pair chasing.
function butterflies(ctx, mats) {
  const rng = ctx.random(6061)
  const fly = [
    { x: -1.9, z: 13.5, span: 3, side: -1 }, { x: -1.9, z: 13.5, span: 3, side: -1, partner: 0 },
    { x: 2.3, z: 25, span: 2.5, side: 1 }, { x: -4.8, z: 22.2, span: 1.2, side: -1 }
  ].map(f => ({ ...f, phase: rng() * tau, rate: 8.5 + rng() * 2.5, seed: rng() * 50 }))
  const mesh = swarm(ctx, butterfly(), mats.butterfly, fly.length)
  const motion = mesh.geometry.attributes.motion, kind = mesh.geometry.attributes.kind
  fly.forEach((f, i) => { kind.setXYZW(i, 0, 0, 0, 0); mesh.setColorAt(i, new T.Color(1, 1, 1)) })
  const at = (f, t, out) => {
    const q = f.seed
    out.set(f.x + .9 * Math.sin(t * .23 + q) + .3 * Math.sin(t * 1.1 + 2 * q) + .12 * Math.sin(t * 2.9 + q),
      0, f.z + f.span * Math.sin(t * .11 + 3 * q) + .4 * Math.sin(t * .9 + q) + .15 * Math.sin(t * 3.3 + q))
    out.y = ctx.ground(out.x, out.z) + .55 + .62 * smooth(-.5, .25, ctx.fieldEdge(out.x, out.z)) + .2 * Math.sin(t * .37 + q) + .1 * Math.sin(t * 1.7 + 2 * q)
    return out
  }
  const p = v3(), a = v3(), b = v3(), s = v3(), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler()
  const nerve = nerves(ctx, 6067, fly.length), floor = floorOf(ctx)
  ctx.onUpdate((t, dt, camera) => {
    const cover = coverOf(ctx)
    fly.forEach((f, i) => {
      const lead = f.partner === undefined ? f : fly[f.partner]
      at(lead, t, p)
      if (lead !== f) p.add(v3(.22 * Math.cos(t * 2.3 + f.seed), .12 * Math.sin(t * 3.1), .22 * Math.sin(t * 2.3 + f.seed)))
      const beat = Math.sin(tau * f.rate * t + f.phase)
      p.y += .012 * beat
      avoid(p, camera.position, .5, 1.05)
      p.y = Math.max(p.y, ctx.ground(p.x, p.z) + .18)
      at(lead, t + .1, a).sub(at(lead, t - .1, b))
      let yaw = Math.atan2(a.x, a.z)
      // A pair leaves together, on the leader's nerve.
      const h = cover && sheltered(nerve[f.partner ?? i], cover)
      if (h > 0) yaw = turnTo(yaw, takeCover(p, camera.position, h, 5, floor, f.seed), smooth(0, .3, h))
      q.setFromEuler(e.set(-.25 - .15 * beat, yaw, .2 * Math.sin(t * 1.3 + f.seed), 'YXZ'))
      mesh.setMatrixAt(i, m.compose(p, q, s.setScalar(h > .97 ? 0 : .95 + .1 * (i % 2))))
      motion.setXYZW(i, 1, f.phase, f.rate, .88)
    })
    touch(mesh)
  })
}

// Exact surfaces to sit on: bark, the tops of boulders and the climbing steps of a pole.
function survey(ctx) {
  ctx.scene.updateMatrixWorld(true)
  const wood = [], stone = []
  ctx.scene.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return
    if (/^grove\/.*\/wood$/.test(o.name)) wood.push(o)
    if (o.material?.name === '川原の石') stone.push(o)
  })
  const ray = new T.Raycaster()
  const hit = (meshes, origin, dir, far) => {
    ray.set(origin, dir)
    ray.far = far
    return ray.intersectObjects(meshes, false)[0]
  }
  const boulders = []
  for (const [across, z, r] of channelStones) {
    if (r < .2) continue
    const x = ctx.riverX(z) + across
    const top = hit(stone, v3(x, ctx.waterLine(z) + 1.5, z), v3(0, -1, 0), 3)
    if (top && top.point.y > ctx.waterLine(z) + .04) boulders.push({ x, z, r, top: top.point })
  }
  const pegs = []
  for (const z of [13.5, -6]) {
    const x = ctx.pathX(z) + (z < 4 ? 2.35 : 2.36), y = ctx.ground(x, z)
    for (let i = 0; i < 3; i++) {
      const sign = i % 2 ? -1 : 1
      pegs.push({ p: v3(x + sign * .25, y + 2.22 + i * .49 + .012 + .0068, z + (i % 2 ? -.0104 : .0104)), yaw: i % 2 ? 0 : Math.PI })
    }
  }
  return { boulders, pegs, cast: (o, d, far) => hit(wood, o, d, far) }
}

export function buildInsects(ctx) {
  const look = survey(ctx)
  const mats = skins(ctx)
  dragonflies(ctx, look, mats)
  cicadas(ctx, look, mats)
  butterflies(ctx, mats)
}
