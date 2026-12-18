// Bakes the giant's sounds off the main thread and transfers the arrays.
import { bakeGiant } from './giant-bake.js'

const baked = bakeGiant()
postMessage(baked, Object.values(baked).flat().map(x => x.buffer))
