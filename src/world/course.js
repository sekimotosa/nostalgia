// The river and the lane beyond the village: one main river along z, endless
// up- and downstream. Pure (no three). Contract (tests/world-height.test.js):
//  - |z| <= JOIN: riverCourse === riverX and pathCourse === pathX exactly.
//  - JOIN..BLEND: C¹ blend into the route (no kink, no jump).
//  - Inside the mountain rings the route follows the lowest saddles of the
//    drawn ridges (ROUTE, fixed: independent of the seed, because the
//    mountains seen from the village are). Beyond the rings: seeded meander.
//  - riverCourse is a function of z, so the river never folds back.
//  - The lane keeps to the west bank, at least LANE_GAP m from the centre.
import { riverX, pathX, waterLine, waterSlope, clamp, smooth, mix } from '../land.js'
import { ridgeBase } from './ridge-field.js'
import { noise1, SALT, WORLD_SEED } from './seed.js'

export const JOIN = 75          // ground() still draws the village channel up to |z|≈73
export const BLEND = 140        // fully on the route from here
export const ROUTE_STEP = 25
export const ROUTE_END = 1200   // last z of the fixed route (before the far blend)
export const FREE = [1100, 1300] // route -> seeded meander
export const LANE_GAP = 6.5

// Height used by the route search: continuous ridges, the valley floor (0)
// where no tier exists near the village.
function routeCost(x, z) {
  let c = 0
  for (const dx of [-30, 0, 30]) {
    const y = ridgeBase(x + dx, z).y
    c += Number.isFinite(y) ? Math.max(y, 0) : 0
  }
  return c / 3 + .01 * Math.abs(x)
}

// Lowest-saddle route through the rings, for one direction (sign ±1).
// Dynamic programming over x every ROUTE_STEP m of z, |Δx| <= 12 per step.
function searchRoute(sign) {
  const xs = []
  for (let x = -520; x <= 520; x += 4) xs.push(x)
  const zs = []
  for (let z = JOIN; z <= ROUTE_END; z += ROUTE_STEP) zs.push(sign * z)
  const n = xs.length, start = riverX(sign * JOIN)
  let cost = xs.map(x => Math.abs(x - start) <= 12 ? routeCost(x, zs[0]) + .05 * (x - start) ** 2 : Infinity)
  const back = []
  for (let k = 1; k < zs.length; k++) {
    const next = new Array(n).fill(Infinity), from = new Int16Array(n)
    for (let i = 0; i < n; i++) {
      let best = Infinity, arg = i
      for (let a = Math.max(0, i - 3); a <= Math.min(n - 1, i + 3); a++) {
        const c = cost[a] + .05 * (xs[i] - xs[a]) ** 2
        if (c < best) { best = c; arg = a }
      }
      if (best < Infinity) { next[i] = best + routeCost(xs[i], zs[k]); from[i] = arg }
    }
    back.push(from); cost = next
  }
  let i = cost.indexOf(Math.min(...cost))
  const path = [xs[i]]
  for (let k = back.length - 1; k >= 0; k--) { i = back[k][i]; path.unshift(xs[i]) }
  // Ease the 4 m lattice steps: two passes of a 5-point average.
  let p = path
  for (let pass = 0; pass < 2; pass++)
    p = p.map((_, k) => { let s = 0; for (let d = -2; d <= 2; d++) s += p[clamp(k + d, 0, p.length - 1)]; return s / 5 })
  return Float64Array.from(p)
}

let routes
export function routeTable() {
  return routes ??= { south: searchRoute(1), north: searchRoute(-1) }
}

// Catmull-Rom through the route points (C¹). a = |z|.
function routeAt(table, a) {
  const f = clamp((a - JOIN) / ROUTE_STEP, 0, table.length - 1)
  const k = Math.min(table.length - 2, Math.floor(f)), t = f - k
  const p = i => table[clamp(i, 0, table.length - 1)]
  const p0 = p(k - 1), p1 = p(k), p2 = p(k + 1), p3 = p(k + 2)
  const t2 = t * t, t3 = t2 * t
  return .5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3)
}

// Beyond the rings: the river wanders slowly (period ~0.5–2 km), anchored at
// the route's end so it leaves the mountains where the route does.
function meander(seed, table, z) {
  const a = Math.abs(z), salt = SALT.course + (z < 0 ? 1 : 0)
  const end = table[table.length - 1]
  const w = t => 260 * noise1(seed, salt, t / 1900) + 90 * noise1(seed, salt + 2, t / 610) + 25 * noise1(seed, salt + 4, t / 230)
  return end + w(a) - w(FREE[0])
}

export function riverCourse(z, seed = WORLD_SEED) {
  const a = Math.abs(z)
  if (a <= JOIN) return riverX(z)
  const table = z < 0 ? routeTable().north : routeTable().south
  const route = a >= FREE[1] ? 0 : routeAt(table, a)
  const far = a <= FREE[0] ? 0 : meander(seed, table, z)
  const out = mix(route, far, smooth(FREE[0], FREE[1], a))
  return mix(riverX(z), out, smooth(JOIN, BLEND, a))
}

// The lane runs on the west bank, close to the river through the exit
// (inside the village rectangle, z < 152) and 7–23 m away beyond it.
export const EXIT_END = 152
export function laneOffset(z, seed = WORLD_SEED) {
  const wander = 15 + 8 * noise1(seed, SALT.course + 9, Math.abs(z) / 180)
  return mix(7, wander, smooth(EXIT_END, 320, Math.abs(z)))
}

export function pathCourse(z, seed = WORLD_SEED) {
  const a = Math.abs(z)
  if (a <= JOIN) return pathX(z)
  const generated = riverCourse(z, seed) - laneOffset(z, seed)
  // pathX keeps drifting outside the village; blend from it over the same span.
  return mix(pathX(z), generated, smooth(JOIN, BLEND, a))
}

// Water surface: the village's constant slope, endless. Keeping the slope
// lets the existing river reflection plane (water/index.js channelPlane) serve
// every reach of the generated river.
export const waterLevel = z => waterLine(z)
export { waterSlope }

// Floodplain datum: 0 in the village (|z| <= 70; the water is 0.19 m below
// it at the north end and 0.58 m at the south end), then easing to a uniform
// FLOOD_MARGIN above the water up- and downstream.
export const FLOOD_MARGIN = .5
export function floodLevel(z) {
  const village = -waterLine(clamp(z, -70, 70))
  return waterLine(z) + mix(village, FLOOD_MARGIN, smooth(70, 250, Math.abs(z)))
}

// Half-width of the valley floor (from the river centre). Through the exit
// only the river and the lane (keeps the cut in the village rectangle
// narrow), seeded 20–120 m beyond.
export function valleyHalfWidth(z, seed = WORLD_SEED) {
  const a = Math.abs(z)
  const wide = 70 + 50 * noise1(seed, SALT.valley + (z < 0 ? 1 : 0), a / 700)
  return mix(6, wide, smooth(EXIT_END, 420, a)) + laneOffset(z, seed) * smooth(JOIN, BLEND, a)
}
