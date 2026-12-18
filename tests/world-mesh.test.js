import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene, MeshStandardMaterial, Raycaster, Vector3 } from 'three'
import { createChunkMeshes } from '../src/world/chunk-mesh.js'
import { createChunkStream } from '../src/world/stream.js'
import { createTerrainLayer } from '../src/world/terrain-layer.js'

test('terrain ray hits follow streamed heights and cached revisits release GPU buffers', () => {
  const scene = new Scene(), material = new MeshStandardMaterial()
  const stream = createChunkStream({ step: 4, loadRadius: 0, ...createChunkMeshes(scene, material) })
  let disposed = 0
  material.addEventListener('dispose', () => assert.fail('shared ground material disposed'))
  for (const x of [-673, 673, -673]) {
    stream.update(x, 675)
    scene.updateMatrixWorld()
    assert.equal(scene.children.length, 1)
    const mesh = scene.children[0], g = mesh.geometry
    assert.equal(mesh.material, material)
    assert.ok(mesh.receiveShadow)
    g.addEventListener('dispose', () => disposed++)
    for (const name of ['roadData', 'soilData', 'poolData', 'normal'])
      assert.equal(g.attributes[name].count, g.attributes.position.count)
    const ray = new Raycaster(new Vector3(x, 2000, 675), new Vector3(0, -1, 0))
    const [hit] = ray.intersectObject(mesh)
    assert.ok(Math.abs(hit.point.y - stream.heightAt(x, 675)) < 1e-5)
  }
  assert.equal(stream.stats.cacheHits, 1)
  stream.dispose()
  assert.equal(disposed, 3)
  assert.equal(scene.children.length, 0)
})


test('reflection and eye passes share one coverage texture per visibility change', () => {
  const ctx = { scene: new Scene(), groundMaterial: new MeshStandardMaterial() }
  const layer = createTerrainLayer(ctx, { step: 8, loadRadius: 0 }, createChunkStream)
  const { texture, mask } = layer
  assert.equal(texture.image.data, mask.data)
  const initial = texture.version
  layer.update(0, 0)
  assert.equal(texture.version, initial)
  layer.update(-673, 675)
  assert.ok(mask.covers(-673, 675))
  assert.equal(ctx.scene.children.length, 1)
  assert.equal(texture.version, initial + 1)
  layer.update(-674, 675)
  assert.equal(texture.version, initial + 1)
  layer.update(0, 0)
  assert.equal(texture.version, initial + 2)
  assert.equal(mask.count, 0)
  assert.equal(ctx.scene.children.length, 0)
  let released = false
  texture.addEventListener('dispose', () => { released = true })
  layer.dispose()
  assert.ok(released)
})
