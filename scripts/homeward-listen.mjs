// 試聴用：試作「あの夏、帰る時間」(src/audio/homeward.js) を短い wav に書き出す。
// 描画はしない。src/ を小さな静的サーバで配り、ヘッドレス Chromium の
// OfflineAudioContext で、ページと同じ scape.js（既存の環境音）と homeward.js を
// 実時間より速く合成する。
//
//   node scripts/homeward-listen.mjs [出力先=test-results/r6-audio-i]
//
// 場面ごとに3通り：scape（既存の環境音のみ＝通常起動相当）、mix（環境音＋試作）、
// alone（試作のみ、同じマスター）。report.json に区間ごとのピーク・RMS、
// 試作の発音時刻、scape と mix の差（試作が鳴る前は 0 のはず＝既存音は不変）。
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join, normalize, resolve } from 'node:path'
import { sunAt } from '../src/render/time-of-day.js'

const root = resolve(new URL('..', import.meta.url).pathname)
const out = resolve(process.argv[2] || join(root, 'test-results/r6-audio-i'))

const page = `<!doctype html><meta charset="utf-8"><script type="module">
import { bakeBank, realize } from '/src/audio/bank.js'
import { createScape, masterChain, MASTER } from '/src/audio/scape.js'
import { bakeHomeward, createHomeward, PARAM } from '/src/audio/homeward.js'
import * as land from '/src/land.js'
window.render = async scenes => {
  const raw = await bakeBank(), extra = bakeHomeward()
  const results = []
  for (const sc of scenes) for (const variant of sc.variants) {
    const t0 = performance.now()
    const ac = new OfflineAudioContext(2, Math.round(sc.seconds * 48000), 48000)
    const chain = masterChain(ac)
    chain.input.gain.value = MASTER
    const world = { ...land, trunks: [] }
    const scape = variant === 'alone' ? null : createScape(ac, realize(raw, ac), world, chain.input)
    const homeward = variant === 'scape' ? null : createHomeward(ac, chain.input, { ground: land.ground, baked: extra })
    const step = .05
    const at = t => {
      const p = sc.path(t), h = sc.hours(t)
      const pose = { x: p[0], y: 1.25, z: p[1], fx: p[2], fy: 0, fz: p[3], ux: 0, uy: 1, uz: 0 }
      const l = ac.listener
      l.positionX.value = pose.x; l.positionY.value = pose.y; l.positionZ.value = pose.z
      l.forwardX.value = pose.fx; l.forwardY.value = 0; l.forwardZ.value = pose.fz
      scape?.update(ac.currentTime, pose, 1, sc.sunHeight)
      homeward?.update(ac.currentTime, pose, h)
    }
    at(0)
    for (let k = 1; k * step < sc.seconds - step; k++) ac.suspend(k * step).then(() => { at(k * step); ac.resume() })
    const buffer = await ac.startRendering()
    results.push({ scene: sc.name, variant, ms: performance.now() - t0, events: homeward?.log ?? [],
      channels: [Array.from(buffer.getChannelData(0)), Array.from(buffer.getChannelData(1))] })
  }
  return results
}
window.ready = true
</script>`

const types = { '.js': 'text/javascript', '.mjs': 'text/javascript' }
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page) }
  const file = normalize(join(root, url.pathname))
  if (!file.startsWith(join(root, 'src'))) { res.writeHead(404); return res.end() }
  try { res.writeHead(200, { 'content-type': types[file.slice(file.lastIndexOf('.'))] || 'text/plain' }); res.end(await readFile(file)) }
  catch { res.writeHead(404); res.end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port

// Scenes (functions are sent as source and rebuilt in the page).
const FRAME_HOURS = 3 / 3600 // CLOCK_RATE: clock hours per real second
const scenes = [
  // From the lane into the Kawase yard at a walk, stop facing the open bay.
  { name: 'glass', seconds: 12, sunHeight: sunAt(13).y, variants: ['scape', 'mix', 'alone'],
    path: `t => { const u = Math.min(1, t / 5.4), x = -1.5 - 7.5 * u, z = -6 - .5 * u, dx = -12.5 - x, dz = -11.9 - z, d = Math.hypot(dx, dz); return [x, z, dx / d, dz / d] }`,
    hours: `t => 13 + t * ${FRAME_HOURS}` },
  // On the lane, the clock creeping across 17:00 about 1 s in.
  { name: 'chime', seconds: 14, sunHeight: sunAt(17).y, variants: ['scape', 'mix', 'alone'],
    path: `t => [0, 10, 0, -1]`,
    hours: `t => 17 - 1 * ${FRAME_HOURS} + t * ${FRAME_HOURS}` },
  // The watch jumps from 16:30 to 17:30: the skipped chime must not play.
  { name: 'skip', seconds: 4, sunHeight: sunAt(17.5).y, variants: ['alone'],
    path: `t => [0, 10, 0, -1]`,
    hours: `t => t < 1 ? 16.5 : 17.5 + (t - 1) * ${FRAME_HOURS}` },
]

function wav(channels, rate = 48000) {
  const n = channels[0].length, data = Buffer.alloc(44 + n * 4)
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 4, 4); data.write('WAVE', 8)
  data.write('fmt ', 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22)
  data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 4, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34)
  data.write('data', 36); data.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(channels[c][i] * 32767))), 44 + i * 4 + c * 2)
  return data
}
const db = v => v > 0 ? +(20 * Math.log10(v)).toFixed(1) : -Infinity
function level(channels, a, b, rate = 48000) {
  let peak = 0, sum = 0, n = 0
  for (const ch of channels) for (let i = Math.round(a * rate); i < Math.min(ch.length, Math.round(b * rate)); i++) { peak = Math.max(peak, Math.abs(ch[i])); sum += ch[i] * ch[i]; n++ }
  return { peak: db(peak), rms: db(Math.sqrt(sum / Math.max(1, n))) }
}

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-gpu'] })
try {
  const tab = await browser.newPage()
  tab.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('page:', m.text()) })
  tab.on('pageerror', e => { console.log('pageerror:', e.message); process.exitCode = 1 })
  await tab.goto(`http://127.0.0.1:${port}/`)
  await tab.waitForFunction(() => window.ready)
  const results = await tab.evaluate(async list => window.render(list.map(s => ({ ...s, path: eval(s.path), hours: eval(s.hours) }))), scenes)
  await mkdir(out, { recursive: true })
  const report = []
  const byScene = {}
  for (const r of results) {
    (byScene[r.scene] ??= {})[r.variant] = r
    const f = join(out, `${r.scene}-${r.variant}.wav`)
    await writeFile(f, wav(r.channels))
    const sc = scenes.find(s => s.name === r.scene), windows = []
    for (let a = 0; a < sc.seconds; a += 1) windows.push([a, level(r.channels, a, a + 1).rms])
    report.push({ file: f.slice(root.length + 1), ms: Math.round(r.ms), events: r.events.map(e => ({ name: e.name, at: +e.when.toFixed(2) })),
      whole: level(r.channels, 0, sc.seconds), rmsPerSecond: windows })
  }
  // Existing sounds unchanged: scape vs mix before the prototype's first sound.
  for (const [name, v] of Object.entries(byScene)) {
    if (!v.scape || !v.mix) continue
    const first = v.mix.events[0]?.when ?? Infinity, end = Math.min(first, v.mix.channels[0].length / 48000)
    let max = 0
    for (let c = 0; c < 2; c++) for (let i = 0; i < Math.round(end * 48000); i++) max = Math.max(max, Math.abs(v.mix.channels[c][i] - v.scape.channels[c][i]))
    report.push({ check: `${name}: scape と mix の最大差（試作の最初の音 ${first.toFixed(2)} s より前）`, maxDiff: max })
  }
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 1))
  for (const r of report) console.log(JSON.stringify(r.rmsPerSecond ? { ...r, rmsPerSecond: r.rmsPerSecond.map(w => w[1]).join(' ') } : r))
} finally {
  await browser.close()
  server.close()
}
