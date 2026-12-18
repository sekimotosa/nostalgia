import { DataTexture, RedFormat } from 'three'
import { createChunkMeshes } from './chunk-mesh.js'
import { createWorkerStream } from './worker-stream.js'

// One update per frame before both reflection and eye passes. The coverage
// texture shares the CPU mask and changes only when visible tiles change.
export function createTerrainLayer(ctx, options = {}, createStream = createWorkerStream) {
  const stream = createStream({ ...options, ...createChunkMeshes(ctx.scene, ctx.groundMaterial) })
  const { mask } = stream
  const texture = new DataTexture(mask.data, mask.size, mask.size, RedFormat)
  texture.name = '村外の地形の表示範囲'
  texture.needsUpdate = true
  let version = mask.version

  function update(x, z, view) {
    const result = stream.update(x, z, view)
    if (version !== mask.version) {
      texture.needsUpdate = true
      version = mask.version
    }
    return result
  }

  function dispose() {
    stream.dispose()
    texture.dispose()
  }

  return { texture, mask, update, dispose, heightAt: stream.heightAt, coverage: stream.coverage }
}
