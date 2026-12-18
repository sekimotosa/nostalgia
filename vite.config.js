import { defineConfig, normalizePath } from 'vite'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { bakeChannel } from './src/water/channel.js'
import { bakeVolumes } from './src/render/cloud-volumes.js'
import { tatamiPlugin } from './scripts/tatami/vite-plugin.mjs'

// Rollup emits each snapshot beside the textures, names it by content, and
// resolves the URL relative to the chunk even under a nested base or outDir.
function initialStatePlugin() {
  const urls = normalizePath(fileURLToPath(new URL('./src/initial-urls.js', import.meta.url)))
  return {
    name: 'initial-state',
    apply: 'build',
    load(id) {
      if (id !== urls) return
      const asset = (name, data) => {
        const ref = this.emitFile({ type: 'asset', name, source: gzipSync(data) })
        return 'import.meta.ROLLUP_FILE_URL_' + ref
      }
      const river = asset('river.bin', bakeChannel())
      const clouds = asset('clouds.bin', bakeVolumes())
      return `export default { river: ${river}, clouds: ${clouds} }`
    }
  }
}

export default defineConfig({
  base: './',
  plugins: [initialStatePlugin(), tatamiPlugin()],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: (id) => id.includes('node_modules/three/') ? 'three' : undefined
      }
    },
    chunkSizeWarningLimit: 710
  }
})
