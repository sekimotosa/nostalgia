// What a footfall at (x, z) lands on. Mirrors the masks in land.js/terrain.js:
// the lane is asphalt south of z≈4 and gravel north of it; yards are beaten earth.
import { overBridge, ground, paddyDepth, waterLine, pathX, pathRadius, crossZ, plotDistance, puddles, puddleDistance } from '../land.js'

export function surfaceAt(x, z) {
  if (overBridge(x, z)) return 'concrete'
  if (paddyDepth(x, z) > .003) return 'puddle'
  if (ground(x, z) < waterLine(z) - .015) return 'water'
  for (const p of puddles) {
    if (Math.abs(z - p[1]) < p[3] * 1.5 && Math.abs(x - p[0]) < p[2] * 1.5 && puddleDistance(x, z, p) < 1) return 'puddle'
  }
  if (Math.abs(x - pathX(z)) < pathRadius(z) || Math.abs(z - crossZ(x)) < 1.85) return z < 4.5 ? 'asphalt' : 'gravel'
  if (plotDistance(x, z) < .05) return 'yard'
  return 'grass'
}
