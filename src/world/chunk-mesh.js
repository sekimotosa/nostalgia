import { BufferAttribute, BufferGeometry, Mesh } from 'three'

// Stream callbacks. Keep the worker arrays in the CPU cache, but release
// GPU buffers on hide so the cache byte limit covers everything retained.
export function createChunkMeshes(scene, material) {
  const meshes = new Map()
  function onShow(tile) {
    const geometry = new BufferGeometry()
    const positions = new BufferAttribute(tile.position, 3)
    geometry.setAttribute('position', positions)
    geometry.setAttribute('normal', new BufferAttribute(tile.normal, 3))
    geometry.setIndex(new BufferAttribute(tile.index, 1))
    // No village roads, footprints or puddles yet. Zero bytes convert to
    // float zero for the shared ground shader, including skirt vertices.
    const empty = new BufferAttribute(new Uint8Array(positions.count * 4), 4)
    geometry.setAttribute('roadData', empty)
    geometry.setAttribute('soilData', empty)
    geometry.setAttribute('poolData', new BufferAttribute(new Uint8Array(positions.count), 1))
    const mesh = new Mesh(geometry, material)
    mesh.position.set(tile.origin.x, 0, tile.origin.z)
    mesh.receiveShadow = true
    mesh.name = `村外の地形 ${tile.cx},${tile.cz}`
    meshes.set(tile, mesh)
    scene.add(mesh)
  }
  function onHide(tile) {
    const mesh = meshes.get(tile)
    mesh.removeFromParent()
    mesh.geometry.dispose()
    meshes.delete(tile)
  }
  return { onShow, onHide }
}
