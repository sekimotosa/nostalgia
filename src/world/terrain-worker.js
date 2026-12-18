import { chunkTerrain, transferList } from './chunk-terrain.js'

self.onmessage = ({ data: { cx, cz, options } }) => {
  try {
    const terrain = chunkTerrain(cx, cz, options)
    self.postMessage({ terrain }, transferList(terrain))
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
