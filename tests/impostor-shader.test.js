import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { impostorMaterials } from '../src/grove/impostor.js'
import { BANDS } from '../src/grove/impostor-bake.js'

// The distant forest is one shader. A uniform declared twice (by the shader
// itself and by a shared chunk such as ridges.js hazeGLSL) fails to compile,
// and then every tree past 64 m silently disappears (2026-12-17, daySun).
const declared = source => {
  const names = []
  const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [, list] of code.matchAll(/^\s*uniform\s+(?:highp\s+|mediump\s+|lowp\s+)?\w+\s+([^;]+);/gm)) {
    for (const part of list.split(',')) names.push(part.trim().replace(/\[.*$/, ''))
  }
  return names
}

test('the impostor shaders declare every uniform once', () => {
  const variant = { rect: new T.Vector4(), W: 1, H: 1, cy: 0, R: 1, ymin: 0, ymax: 1, r: 1, crown: [0, 1, 1], bands: new Float32Array(BANDS + 1), px: [0, 64] }
  const atlas = { variants: [variant, variant], views: 8, width: 64, height: 64, albedo: null, normals: null }
  const ctx = { scene: new T.Scene(), sunlight: { value: 1 } }
  for (const coverage of [false, true]) {
    const mats = impostorMaterials(ctx, atlas, { coverage })
    for (const [name, m] of Object.entries(mats)) {
      if (!(m instanceof T.ShaderMaterial)) continue
      for (const stage of ['vertexShader', 'fragmentShader']) {
        const names = declared(m[stage])
        const twice = names.filter((n, i) => names.indexOf(n) !== i)
        assert.deepEqual(twice, [], `${name} ${stage} (coverage ${coverage})`)
        // Everything the shader declares has a value bound.
        for (const n of names) assert.ok(n in m.uniforms || ['projectionMatrix', 'modelViewMatrix', 'viewMatrix', 'modelMatrix', 'cameraPosition', 'normalMatrix', 'isOrthographic'].includes(n), `${name} ${stage}: ${n} unbound`)
      }
    }
  }
})
