// Compare two PNGs of the same size: PSNR, share of pixels that differ by more
// than 8/255, and an amplified difference image (×8) next to the pair.
//
//   node scripts/imgdiff.mjs a.png b.png [diff.png]
import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'

const [a, b, out] = process.argv.slice(2)
const url = async p => 'data:image/png;base64,' + (await readFile(p)).toString('base64')
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const result = await page.evaluate(async ([a, b, wantDiff]) => {
    const load = src => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src })
    const [ia, ib] = await Promise.all([load(a), load(b)])
    if (ia.width !== ib.width || ia.height !== ib.height) return { error: 'size differs' }
    const w = ia.width, h = ia.height
    const read = img => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h).data }
    const da = read(ia), db = read(ib)
    const diff = new ImageData(w, h)
    let se = 0, changed = 0
    for (let i = 0; i < da.length; i += 4) {
      let m = 0
      for (let k = 0; k < 3; k++) { const d = da[i + k] - db[i + k]; se += d * d; m = Math.max(m, Math.abs(d)); diff.data[i + k] = Math.min(255, Math.abs(d) * 8) }
      diff.data[i + 3] = 255
      if (m > 8) changed++
    }
    const mse = se / (w * h * 3)
    let png = null
    if (wantDiff) {
      const c = new OffscreenCanvas(w, h)
      c.getContext('2d').putImageData(diff, 0, 0)
      const blob = await c.convertToBlob({ type: 'image/png' })
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
      png = btoa(s)
    }
    return { width: w, height: h, psnr: mse ? 10 * Math.log10(255 * 255 / mse) : Infinity, changedShare: changed / (w * h), png }
  }, [await url(a), await url(b), !!out]).catch(e => ({ error: String(e) }))
  if (result.png) { await writeFile(out, Buffer.from(result.png, 'base64')); delete result.png }
  console.log(JSON.stringify(result))
} finally {
  await browser.close()
}
