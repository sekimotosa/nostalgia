import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NoColorSpace, SRGBColorSpace, Texture, Vector2, MeshStandardMaterial } from 'three'
import { decodePNG, encodePNG } from '../scripts/tatami/png.mjs'
import {
  inspect, normalConvention, normalToGL, rotateCCW, grainAxis, resize, packORM, toBytes,
  normalError, potSize, albedoGain, image,
} from '../scripts/tatami/convert.mjs'
import { fixtureMaps, woodHeight, normalFromHeight } from '../scripts/tatami/fixture.mjs'
import { readTatami, moduleCode, tatamiPlugin, FORMAT } from '../scripts/tatami/vite-plugin.mjs'
import { engawaMaterial, fallBackToSugi, BOARD_TINT, SUGI_METRES } from '../src/farm/tatami.js'
import { FarmBuilder } from '../src/farm/mesh.js'
import { addHouse } from '../src/farm/home.js'
import { random } from '../src/land.js'

const decodeAll = files => Object.fromEntries(Object.entries(files).map(([k, v]) => [k.replace('.png', ''), decodePNG(v)]))
const fromBytes = (bytes, w, h) => ({ width: w, height: h, pixels: Float32Array.from(bytes, v => v / 255) })

test('PNG: 8-bit RGBA and 16-bit grey decode to the exact samples', () => {
  const rgba = new Uint8ClampedArray([255, 0, 10, 255, 1, 2, 3, 4, 9, 8, 7, 6, 128, 129, 130, 255])
  const img = decodePNG(encodePNG(2, 2, rgba))
  assert.deepEqual(Array.from(img.pixels, v => Math.round(v * 255)), Array.from(rgba))
  const g = decodePNG(encodePNG(2, 1, null, { grey16: new Uint16Array([0, 65535 / 5 | 0]) }))
  assert.equal(g.depth, 16)
  assert.ok(Math.abs(g.pixels[4] - 0.2) < 1e-4, '16-bit precision kept')
  assert.equal(g.pixels[5], g.pixels[4], 'grey expands to all channels')
  assert.throws(() => decodePNG(Buffer.from('not a png at all')), /not a PNG/)
})

test('normal Y: a DirectX map is detected from the height map and flipped to OpenGL', () => {
  const maps = decodeAll(fixtureMaps(96, 96, { grain: 'u', normal: 'dx' }))
  assert.equal(normalConvention(maps.normal, maps.height).convention, 'dx')
  const gl = normalToGL(maps.normal, 'dx')
  const after = normalConvention(gl, maps.height)
  assert.equal(after.convention, 'gl')
  assert.ok(after.green > 0.8 && after.red > 0.8, JSON.stringify(after))
  // The GL map equals one made directly from the height in GL (within 8-bit).
  const h = woodHeight(96, 96, { grain: 'u' })
  const direct = normalFromHeight(h, 96, 96, 'gl')
  assert.ok(normalError(toBytes(gl), direct).mean < 0.6)
  // An OpenGL map is not flipped, and an inverted (depth) height map is noticed.
  const glMaps = decodeAll(fixtureMaps(96, 96, { normal: 'gl' }))
  assert.equal(normalConvention(glMaps.normal, glMaps.height).convention, 'gl')
  const depth = { ...glMaps.height, pixels: glMaps.height.pixels.map((v, i) => (i & 3) === 3 ? v : 1 - v) }
  const inverted = normalConvention(glMaps.normal, depth)
  assert.equal(inverted.heightInverted, true)
  assert.equal(inverted.convention, 'gl')
})

test('quarter turn: rotated normals agree with normals of the rotated height', () => {
  const w = 80, h = 48
  const height = woodHeight(w, h, { grain: 'u' })
  const heightImg = { width: w, height: h, pixels: new Float32Array(w * h * 4).map((_, i) => (i & 3) === 3 ? 1 : height[i >> 2]) }
  const normal = fromBytes(normalFromHeight(height, w, h, 'gl'), w, h)
  const turnedHeight = rotateCCW(heightImg)
  const turnedNormal = rotateCCW(normal, true)
  assert.equal(turnedNormal.width, h)
  assert.equal(turnedNormal.height, w)
  const grey = Float32Array.from({ length: w * h }, (_, i) => turnedHeight.pixels[i * 4])
  const expected = normalFromHeight(grey, h, w, 'gl')
  assert.ok(normalError(toBytes(turnedNormal), expected).mean < 0.6)
  // Grain across the image becomes grain down the image.
  assert.equal(grainAxis(heightImg, heightImg).axis, 'u')
  assert.equal(grainAxis(turnedHeight, turnedHeight).axis, 'v')
})

test('colour space: basecolor is averaged in linear light, data maps are not', () => {
  const img = image(2, 1)
  img.pixels.set([0, 0, 0, 1, 1, 1, 1, 1])
  const srgb = resize(img, 1, 1, 'srgb').pixels[0]
  const linear = resize(img, 1, 1, 'linear').pixels[0]
  assert.ok(Math.abs(srgb - 0.7354) < 1e-3, 'mid grey of black and white in sRGB is 0.735, got ' + srgb)
  assert.ok(Math.abs(linear - 0.5) < 1e-6)
  // Packed ORM: red = AO, green = roughness, nothing in blue.
  const ao = image(1, 1, [0.25, 0.25, 0.25, 1]), rough = image(1, 1, [0.75, 0.75, 0.75, 1])
  assert.deepEqual(Array.from(packORM(ao, rough).pixels), [0.25, 0.75, 0, 1])
  assert.equal(potSize(600, 1024), 512)
  assert.equal(potSize(2048, 1024), 1024)
  assert.equal(potSize(1024, 512), 512)
})

test('inspection flags back-facing normals and seams, and measures albedo', () => {
  const maps = decodeAll(fixtureMaps(64, 64))
  const ok = inspect(maps)
  assert.deepEqual(ok.problems, [])
  assert.equal(ok.grain.axis, 'u')
  assert.ok(ok.maps.basecolor.tileSeam.u < 2.5 && ok.maps.basecolor.tileSeam.v < 2.5, 'fixture is seamless')
  assert.ok(ok.albedoLinear.every(v => v > 0.05 && v < 0.5))
  const flat = { ...maps.normal, pixels: maps.normal.pixels.map((v, i) => (i & 3) === 2 ? 0.2 : v) }
  assert.match(inspect({ ...maps, normal: flat }).problems.join(), /do not face outwards/)
  const ramp = { ...maps.basecolor, pixels: maps.basecolor.pixels.map((v, i) => (i & 3) === 3 ? 1 : ((i >> 2) % 64) / 63) }
  assert.match(inspect({ ...maps, basecolor: ramp }).warnings.join(), /basecolor: not seamless/)
  const { gain, raw } = albedoGain([0.02, 0.02, 0.02], 0.2)
  assert.equal(gain, 2)
  assert.ok(raw > 9)
})

// Fake three loader: resolves or fails each URL, never touches the network.
function loader(fail = () => false) {
  const urls = []
  return {
    urls,
    load(url, onLoad, _, onError) {
      urls.push(url)
      const t = new Texture()
      queueMicrotask(() => fail(url) ? onError(new Error('404 ' + url)) : onLoad(t))
      return t
    },
  }
}
const assets = {
  metres: [0.6, 1.2], grainAlongV: true, albedoGain: 0.8, normalScale: 1,
  high: { map: 'h/base.webp', normal: 'h/n.webp', orm: 'h/orm.webp' },
  low: { map: 'l/base.webp', normal: 'l/n.webp', orm: 'l/orm.webp' },
}
const make = (name, params) => new MeshStandardMaterial({ name, vertexColors: true, ...params })
function sugi() {
  const m = make('sugi', { map: new Texture(), normalMap: new Texture(), roughnessMap: new Texture(), normalScale: new Vector2(0.76, 0.76) })
  m.map.colorSpace = SRGBColorSpace
  return m
}

test('runtime: colour spaces, packed ORM, quality level and tint compensation', async () => {
  const ctx = { ready: [], low: false, mobile: false }
  const l = loader()
  const m = engawaMaterial(ctx, assets, make, sugi(), l)
  assert.equal(m.map.colorSpace, SRGBColorSpace)
  assert.equal(m.normalMap.colorSpace, NoColorSpace)
  assert.equal(m.roughnessMap.colorSpace, NoColorSpace)
  assert.equal(m.aoMap, m.roughnessMap, 'one ORM texture serves AO (red) and roughness (green)')
  assert.deepEqual(l.urls, ['h/base.webp', 'h/n.webp', 'h/orm.webp'])
  assert.deepEqual(m.userData.metres, [0.6, 1.2])
  assert.deepEqual(await Promise.all(ctx.ready), ['tatami'])
  // Mean board tint times material colour equals the brightness gain.
  const tint = make('t', { color: BOARD_TINT }).color
  assert.ok(Math.abs(tint.r * m.color.r - 0.8) < 1e-6 && Math.abs(tint.b * m.color.b - 0.8) < 1e-6)
  const low = loader()
  engawaMaterial({ ready: [], low: true }, assets, make, sugi(), low)
  assert.deepEqual(low.urls, ['l/base.webp', 'l/n.webp', 'l/orm.webp'])
  const phone = loader()
  engawaMaterial({ ready: [], mobile: true }, assets, make, sugi(), phone)
  assert.equal(phone.urls[0], 'l/base.webp')
})

test('fallback: no assets means no material; a failed load falls back to sugi without blocking', async () => {
  assert.equal(engawaMaterial({ ready: [] }, null, make, sugi(), loader()), null)
  const ctx = { ready: [] }
  const s = sugi()
  const m = engawaMaterial(ctx, assets, make, s, loader(url => url.includes('orm')))
  assert.deepEqual(await Promise.all(ctx.ready), ['sugi'], 'ready resolves, never rejects')
  assert.equal(m.userData.fallback, true)
  assert.equal(m.map.source, s.map.source, 'shares the loaded sugi image')
  assert.equal(m.map.colorSpace, SRGBColorSpace)
  assert.equal(m.normalMap.colorSpace, NoColorSpace)
  assert.equal(m.aoMap, null)
  assert.equal(m.color.getHex(), 0xffffff)
  assert.ok(m.normalScale.equals(s.normalScale))
  // Tatami tile units -> sugi tile units.
  assert.ok(Math.abs(m.map.repeat.x - 0.6 / SUGI_METRES[0]) < 1e-9 && Math.abs(m.map.repeat.y - 1.2 / SUGI_METRES[1]) < 1e-9)
  assert.equal(s.map.repeat.x, 1, 'the shared sugi texture is untouched')
  const again = fallBackToSugi(make('x', {}), s)
  assert.equal(again.aoMap, null)
})

test('vite plugin: nothing imported -> null module; a valid manifest -> URL imports', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tatami-'))
  try {
    assert.equal(readTatami(join(dir, 'absent')).reason, 'no manifest')
    assert.equal(moduleCode(readTatami(dir)), 'export default null\n')
    const names = { map: 'engawa-map.webp', normal: 'engawa-normal.webp', orm: 'engawa-orm.webp' }
    const low = { map: 'engawa-map-low.webp', normal: 'engawa-normal-low.webp', orm: 'engawa-orm-low.webp' }
    const manifest = { format: FORMAT, metres: [0.6, 1.2], grainAlongV: true, albedoGain: 0.9, normalScale: 1, high: names, low }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
    assert.match(readTatami(dir).reason, /missing engawa-map.webp/)
    for (const n of [...Object.values(names), ...Object.values(low)]) writeFileSync(join(dir, n), 'x')
    const code = moduleCode(readTatami(dir))
    assert.equal((code.match(/\?url"/g) || []).length, 6)
    assert.match(code, /"albedoGain":0.9/)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, high: { ...names, map: '../../etc/passwd.webp' } }))
    assert.match(readTatami(dir).reason, /bad file name/)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, format: 'other/9' }))
    assert.match(readTatami(dir).reason, /unknown manifest format/)
    const plugin = tatamiPlugin({ dir: join(dir, 'absent'), log: {} })
    assert.equal(plugin.resolveId('virtual:tatami-engawa'), '\0virtual:tatami-engawa')
    assert.equal(plugin.load('\0virtual:tatami-engawa'), 'export default null\n')
  } finally {
    rmSync(dir, { recursive: true })
  }
})

// Builds the farmhouse into batches (no three scene needed).
function house(withTatami) {
  const ctx = { random, block() {}, footprints: [] }
  const mats = { sugi: { userData: {} } }
  if (withTatami) mats.engawa = { userData: { metres: [0.6, 1.2], grainAlongV: true } }
  const root = new FarmBuilder(ctx, mats, 752), detail = new FarmBuilder(ctx, mats, 753)
  addHouse(root, detail)
  return root.group
}

test('farmhouse: only the seven veranda boards move to the Tatami material', () => {
  const before = house(false), after = house(true)
  assert.equal(before.has('engawa'), false, 'without maps the house is built exactly as before')
  const boards = after.get('engawa')
  assert.equal(boards.positions.length / 3, 7 * 24, 'seven boxes of 24 vertices')
  for (const [key, batch] of before) {
    if (key === 'sugi') continue
    assert.deepEqual(after.get(key).positions, batch.positions, key + ' unchanged (same random sequence)')
    assert.deepEqual(after.get(key).uvs, batch.uvs, key)
  }
  assert.equal(after.get('sugi').positions.length + boards.positions.length, before.get('sugi').positions.length)
  // The top of a 7.4 m board spans 7.405/1.2 tiles along v (grain along the board).
  const vs = []
  for (let i = 0; i < 24; i++) vs.push(boards.uvs[i * 2 + 1])
  const spans = []
  for (let f = 0; f < 6; f++) spans.push(Math.max(...vs.slice(f * 4, f * 4 + 4)) - Math.min(...vs.slice(f * 4, f * 4 + 4)))
  assert.ok(spans.some(s => Math.abs(s - 7.405 / 1.2) < 1e-6), spans.join(' '))
})
