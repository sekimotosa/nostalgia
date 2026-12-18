// Bundles the imported Tatami maps for the veranda boards, if there are any.
// `import tatami from 'virtual:tatami-engawa'` is null when the directory (env
// TATAMI_DIR, default src/farm/tatami) has no valid manifest, so the build and
// the picture stay exactly as before and nothing is requested at runtime.
import { readFileSync, existsSync } from 'node:fs'
import { resolve, basename } from 'node:path'

export const FORMAT = 'minase-tatami/1'
const ID = 'virtual:tatami-engawa'
const KEYS = ['map', 'normal', 'orm']

// Returns { manifest, files } or { reason } (why the boards stay sugi).
export function readTatami(dir) {
  const path = resolve(dir, 'manifest.json')
  if (!existsSync(path)) return { reason: 'no manifest' }
  let manifest
  try { manifest = JSON.parse(readFileSync(path, 'utf8')) } catch (e) { return { reason: 'manifest unreadable: ' + e.message } }
  if (manifest?.format !== FORMAT) return { reason: 'unknown manifest format ' + manifest?.format }
  if (!Array.isArray(manifest.metres) || manifest.metres.length !== 2 || !manifest.metres.every(v => v > 0)) return { reason: 'bad metres' }
  const files = {}
  for (const level of ['high', 'low']) {
    files[level] = {}
    for (const key of KEYS) {
      const name = manifest[level]?.[key]
      // Plain file names only: the manifest cannot point outside its directory.
      if (typeof name !== 'string' || basename(name) !== name || !name.endsWith('.webp')) return { reason: `bad file name for ${level}.${key}` }
      const file = resolve(dir, name)
      if (!existsSync(file)) return { reason: `missing ${name}` }
      files[level][key] = file
    }
  }
  return { manifest, files }
}

export function moduleCode(found) {
  if (!found.manifest) return 'export default null\n'
  const { manifest, files } = found
  const lines = [], ref = {}
  let n = 0
  for (const level of ['high', 'low']) {
    ref[level] = {}
    for (const key of KEYS) {
      const id = 'u' + n++
      lines.push(`import ${id} from ${JSON.stringify(files[level][key] + '?url')}`)
      ref[level][key] = id
    }
  }
  const level = l => `{ ${KEYS.map(k => `${k}: ${ref[l][k]}`).join(', ')} }`
  const meta = {
    metres: manifest.metres, grainAlongV: manifest.grainAlongV !== false,
    albedoGain: +manifest.albedoGain || 1, normalScale: +manifest.normalScale || 1,
    fixture: !!manifest.fixture,
  }
  lines.push(`export default { ...${JSON.stringify(meta)}, high: ${level('high')}, low: ${level('low')} }`)
  return lines.join('\n') + '\n'
}

export function tatamiPlugin({ dir = process.env.TATAMI_DIR || 'src/farm/tatami', log = console } = {}) {
  const root = resolve(dir)
  return {
    name: 'tatami-engawa',
    resolveId(id) { return id === ID ? '\0' + ID : undefined },
    load(id) {
      if (id !== '\0' + ID) return
      this.addWatchFile?.(resolve(root, 'manifest.json'))
      const found = readTatami(root)
      if (found.manifest) log.info?.(`[tatami] veranda boards from ${root}${found.manifest.fixture ? ' (TEST FIXTURE)' : ''}`)
      else if (found.reason !== 'no manifest') log.warn?.(`[tatami] ${root}: ${found.reason}; the boards keep the sugi maps`)
      return moduleCode(found)
    },
  }
}
