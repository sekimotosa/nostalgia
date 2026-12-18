// Development-time import of Comfy Tatami PBR maps for the farmhouse veranda
// boards (src/farm/home.js platform). See notes/TATAMI_IMPORT.md.
//
//   node scripts/tatami-import.mjs [--maps DIR] [--out DIR] [--metres W,H]
//        [--normal dx|gl|auto] [--keep-albedo] [--dry-run]
//
// Reads basecolor.png normal.png roughness.png ao.png height.png, inspects
// them, converts (DirectX -> OpenGL normals, grain turned to run down the
// image like sugi.webp, power-of-two sizes, AO+roughness packed), encodes WebP
// with the local headless Chromium (no server, no network), decodes every file
// again to verify it, and writes manifest.json + report.json. Nothing is
// written unless every step succeeds. The game itself only loads the result.
import { chromium } from 'playwright'
import { readFile, writeFile, mkdir, access } from 'node:fs/promises'
import { resolve, relative, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { decodePNG } from './tatami/png.mjs'
import { plainWebP } from './tatami/webp.mjs'
import {
  inspect, normalToGL, rotateCCW, resize, potSize, packORM, toBytes, normalError,
  srgbToLinear, luminance, albedoGain,
} from './tatami/convert.mjs'

export const FORMAT = 'minase-tatami/1'
const NAMES = ['basecolor', 'normal', 'roughness', 'ao', 'height']
const ROOT = resolve(new URL('..', import.meta.url).pathname)
// The approved veranda look: sugi.webp tinted by the board colour in home.js.
const BOARD_TINT = 0xba9571

function args(argv) {
  const o = { maps: 'test-results/r9/tatami/maps', out: 'src/farm/tatami', metres: null, normal: 'dx', keepAlbedo: false, dryRun: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--maps') o.maps = argv[++i]
    else if (a === '--out') o.out = argv[++i]
    else if (a === '--metres') o.metres = argv[++i].split(',').map(Number)
    else if (a === '--normal') o.normal = argv[++i]
    else if (a === '--keep-albedo') o.keepAlbedo = true
    else if (a === '--dry-run') o.dryRun = true
    else throw new Error('unknown argument ' + a)
  }
  if (!['dx', 'gl', 'auto'].includes(o.normal)) throw new Error('--normal must be dx, gl or auto')
  if (o.metres && (o.metres.length !== 2 || !o.metres.every(v => v > 0.02 && v < 20))) throw new Error('--metres W,H in metres, e.g. 0.9,0.9')
  return o
}

const hexToLinear = hex => [16, 8, 0].map(s => srgbToLinear((hex >> s & 255) / 255))

async function main() {
  const o = args(process.argv.slice(2))
  const mapsDir = resolve(o.maps), outDir = resolve(o.out)
  const missing = []
  for (const n of NAMES) await access(`${mapsDir}/${n}.png`).catch(() => missing.push(n + '.png'))
  if (missing.length) {
    console.error(`素材が足りません（${mapsDir}）：${missing.join(' ')}。何も書き込みません。`)
    process.exit(2)
  }
  const fixture = await access(`${mapsDir}/FIXTURE`).then(() => true, () => false)
  if (fixture && !o.dryRun && !relative(ROOT, outDir).startsWith('test-results' + sep)) {
    console.error('試験用素材（FIXTURE）は test-results/ の外へ書き出しません。')
    process.exit(2)
  }
  const files = {}, maps = {}
  for (const n of NAMES) {
    files[n] = await readFile(`${mapsDir}/${n}.png`)
    maps[n] = decodePNG(files[n])
  }
  const report = inspect(maps)
  report.fixture = fixture
  report.source = Object.fromEntries(NAMES.map(n => [n + '.png', createHash('sha256').update(files[n]).digest('hex').slice(0, 16)]))

  // Normal convention: declared DirectX, cross-checked against the height map.
  const measured = report.normal.height.convention
  let convention = o.normal
  if (o.normal === 'auto') convention = measured === 'unclear' ? 'dx' : measured
  else if (measured !== 'unclear' && measured !== o.normal) {
    report.problems.push(`normal: declared ${o.normal} but the height map says ${measured} (red r=${report.normal.height.red.toFixed(2)}, green r=${report.normal.height.green.toFixed(2)}); check the export or pass --normal ${measured}`)
  }
  report.normal.used = convention
  if (!o.metres) {
    o.metres = [1, 1]
    report.warnings.push('--metres not given: the tile is assumed to cover 1 m x 1 m')
  }
  console.log(JSON.stringify(report, null, 1))
  if (report.problems.length) {
    console.error('問題があるため中止します：\n- ' + report.problems.join('\n- '))
    process.exit(1)
  }
  if (o.dryRun) return

  // Common size, OpenGL normals, grain down the image.
  const base = maps.basecolor
  let set = {
    basecolor: base,
    normal: normalToGL(resize(maps.normal, base.width, base.height, 'normal'), convention),
    roughness: resize(maps.roughness, base.width, base.height),
    ao: resize(maps.ao, base.width, base.height),
  }
  let metres = o.metres
  if (report.grain.axis === 'u') {
    set = {
      basecolor: rotateCCW(set.basecolor), normal: rotateCCW(set.normal, true),
      roughness: rotateCCW(set.roughness), ao: rotateCCW(set.ao),
    }
    metres = [metres[1], metres[0]]
    report.rotated = 'ccw'
  }
  const levels = { high: 1024, low: 512 }
  const outputs = {}
  for (const [level, cap] of Object.entries(levels)) {
    const w = potSize(set.basecolor.width, cap), h = potSize(set.basecolor.height, cap)
    const hw = Math.max(16, w / 2), hh = Math.max(16, h / 2)
    outputs[level] = {
      map: { img: resize(set.basecolor, w, h, 'srgb'), kind: 'color' },
      normal: { img: resize(set.normal, w, h, 'normal'), kind: 'normal' },
      orm: { img: packORM(resize(set.ao, hw, hh), resize(set.roughness, hw, hh)), kind: 'data' },
    }
  }

  const browser = await chromium.launch()
  const written = {}
  try {
    const page = await browser.newPage()
    await page.goto('about:blank')
    // Bytes cross the page boundary as base64 (page.evaluate takes JSON).
    await page.evaluate(() => {
      window.toB64 = u => {
        let s = ''
        for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768))
        return btoa(s)
      }
      window.fromB64 = b64 => Uint8ClampedArray.from(atob(b64), c => c.charCodeAt(0))
    })
    const webpOf = (bytes, width, height, quality) => page.evaluate(async ([b64, width, height, quality]) => {
      const canvas = new OffscreenCanvas(width, height)
      canvas.getContext('2d').putImageData(new ImageData(fromB64(b64), width, height), 0, 0)
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality })
      return [toB64(new Uint8Array(await blob.arrayBuffer())), blob.type]
    }, [Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64'), width, height, quality])
    // Decode a file exactly as the game will receive it (no colour conversion).
    const pixelsOf = webp => page.evaluate(async b64 => {
      const blob = new Blob([fromB64(b64)], { type: 'image/webp' })
      const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
      const check = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      check.drawImage(bitmap, 0, 0)
      return toB64(check.getImageData(0, 0, bitmap.width, bitmap.height).data)
    }, webp.toString('base64'))
    const encode = async (bytes, width, height, quality) => {
      const [file, type] = await webpOf(bytes, width, height, quality)
      if (type !== 'image/webp') throw new Error('this Chromium cannot encode WebP')
      const { webp, lossless } = plainWebP(Buffer.from(file, 'base64'))
      const back = new Uint8ClampedArray(Buffer.from(await pixelsOf(webp), 'base64'))
      if (back.length !== bytes.length) throw new Error('decoded size differs')
      return { webp, back, lossless }
    }
    report.encoded = {}
    for (const [level, set] of Object.entries(outputs)) {
      for (const [key, { img, kind }] of Object.entries(set)) {
        const bytes = toBytes(img)
        let result
        if (kind === 'color') {
          result = await encode(bytes, img.width, img.height, 0.9)
          let err = 0
          for (let i = 0; i < bytes.length; i++) if ((i & 3) !== 3) err += Math.abs(bytes[i] - result.back[i])
          result.check = { meanAbs8bit: +(err / (img.width * img.height * 3)).toFixed(2) }
        } else if (kind === 'normal') {
          const lossy = await encode(bytes, img.width, img.height, 0.95)
          const e = normalError(bytes, lossy.back)
          if (e.mean <= 1.5 && e.p99 <= 6) result = { ...lossy, check: { degreesMean: +e.mean.toFixed(2), degreesP99: +e.p99.toFixed(2) } }
          else {
            result = await encode(bytes, img.width, img.height, 1)
            const l = normalError(bytes, result.back)
            result.check = { degreesMean: +l.mean.toFixed(3), degreesP99: +l.p99.toFixed(3), lossyRejected: { degreesMean: +e.mean.toFixed(2), degreesP99: +e.p99.toFixed(2), bytes: lossy.webp.length } }
          }
        } else {
          result = await encode(bytes, img.width, img.height, 1)
          let err = 0
          for (let i = 0; i < bytes.length; i++) if ((i & 3) < 2) err = Math.max(err, Math.abs(bytes[i] - result.back[i]))
          result.check = { maxAbs8bit: err }
          if (err > 2) throw new Error(`orm (${level}) did not survive lossless WebP (max error ${err})`)
        }
        const name = `engawa-${key}${level === 'low' ? '-low' : ''}.webp`
        written[name] = result.webp
        report.encoded[name] = { size: [img.width, img.height], bytes: result.webp.length, lossless: result.lossless, ...result.check }
        ;(outputs[level].files ??= {})[key] = name
      }
    }
    // Brightness of the approved board: mean of sugi.webp in linear light times the tint.
    const sugi = await readFile(resolve(ROOT, 'public/farm/sugi.webp'))
    const d = Buffer.from(await pixelsOf(sugi), 'base64')
    const sugiMean = [0, 0, 0]
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sugiMean[k] += srgbToLinear(d[i + k] / 255)
    for (let k = 0; k < 3; k++) sugiMean[k] /= d.length / 4
    const tint = hexToLinear(BOARD_TINT)
    const target = luminance(sugiMean.map((v, k) => v * tint[k]))
    report.albedoMatch = { sugiLinear: sugiMean.map(v => +v.toFixed(5)), targetLuminance: +target.toFixed(5), ...albedoGain(report.albedoLinear, target) }
  } finally {
    await browser.close()
  }

  const gain = o.keepAlbedo ? 1 : report.albedoMatch.gain
  const manifest = {
    format: FORMAT, target: 'engawa', fixture,
    // Tile size on the board: [across the grain, along the grain] in metres.
    metres, grainAlongV: true, albedoGain: +gain.toFixed(4), normalScale: 1,
    high: outputs.high.files, low: outputs.low.files,
    source: report.source,
  }
  await mkdir(outDir, { recursive: true })
  for (const [name, data] of Object.entries(written)) await writeFile(`${outDir}/${name}`, data)
  await writeFile(`${outDir}/manifest.json`, JSON.stringify(manifest, null, 1) + '\n')
  await writeFile(`${outDir}/report.json`, JSON.stringify(report, null, 1) + '\n')
  console.log(`書き出し：${relative(process.cwd(), outDir)}（${Object.keys(written).length} 枚、計 ${Object.values(written).reduce((s, b) => s + b.length, 0)} バイト）`)
  for (const w of report.warnings) console.warn('注意：' + w)
}

main().catch(e => { console.error(e); process.exit(1) })
