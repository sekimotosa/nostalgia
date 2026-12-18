// node scripts/world-mesh-check.mjs
// Isolated worker + GPU lifecycle check without booting the village.
import { build } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

const root = resolve('test-results/world-mesh')
await build({
  configFile: false, base: './', publicDir: false,
  build: {
    outDir: root, emptyOutDir: false,
    lib: { entry: 'scripts/world-mesh-browser.js', formats: ['es'], fileName: () => 'check.js' }
  }
})

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname
    return path === '/'
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
      : route.fulfill({ path: resolve(root, '.' + path) })
  })
  await page.goto('http://localhost/')
  const result = await page.evaluate(async () => (await import('/check.js')).check())
  console.log(result)
  await page.locator('canvas').screenshot({ path: resolve(root, 'terrain.png') })
  assert.deepEqual(errors, [])
  for (const frame of result.frames) {
    assert.deepEqual(frame, { calls: 1, geometries: 1, textures: 1, empty: 0, error: 0 })
  }
  assert.deepEqual(result.after, { geometries: 0, textures: 0 })
} finally {
  await browser.close()
}
