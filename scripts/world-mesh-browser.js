import * as T from 'three'
import { createTerrainLayer } from '../src/world/terrain-layer.js'

export async function check() {
  const scene = new T.Scene(), groundMaterial = new T.MeshNormalMaterial()
  const renderer = new T.WebGLRenderer({ preserveDrawingBuffer: true })
  const size = 192
  renderer.setSize(size, size)
  document.body.appendChild(renderer.domElement)
  const camera = new T.OrthographicCamera(-32, 32, 32, -32, 1, 3000)
  camera.up.set(0, 0, -1)
  const frames = []
  for (const step of [1, 2]) {
    const layer = createTerrainLayer({ scene, groundMaterial }, { step, loadRadius: 0 })
    try {
      for (const x of [-672, 672, -672]) {
        const deadline = performance.now() + 15000
        while (true) {
          layer.update(x, 672)
          if (layer.coverage(x, 672) === 'shown') break
          if (performance.now() > deadline) throw new Error('Missing terrain at x=' + x)
          await new Promise(requestAnimationFrame)
        }
        camera.position.set(x, 2000, 672)
        camera.lookAt(x, 0, 672)
        renderer.initTexture(layer.texture)
        renderer.render(scene, camera)
        // Upward-facing normals have a positive blue channel in this view.
        const gl = renderer.getContext(), pixels = new Uint8Array(size * size * 4)
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        let empty = 0
        for (let i = 2; i < pixels.length; i += 4) if (!pixels[i]) empty++
        frames.push({ calls: renderer.info.render.calls, ...renderer.info.memory, empty, error: gl.getError() })
      }
    } finally {
      layer.dispose()
    }
  }
  groundMaterial.dispose()
  const after = { ...renderer.info.memory }
  renderer.dispose()
  return { frames, after }
}
