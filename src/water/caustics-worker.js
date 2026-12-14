// Bakes the caustic net off the main thread.
import { bakeCaustics } from './caustics-bake.js'

const data=bakeCaustics()
postMessage(data,[data.buffer])
