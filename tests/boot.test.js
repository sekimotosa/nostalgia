import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// Runs the classic boot script from index.html against a tiny fake DOM.
function page(search = '') {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const code = /<script>\s*([\s\S]*?)<\/script>/.exec(html)[1]
  const listeners = {}
  const body = { children: [], appendChild(el) { el.parentNode = body; this.children.push(el) } }
  const document = {
    body,
    createElement: () => ({ id: '', className: '', textContent: '', parentNode: null, setAttribute() {},
      remove() { body.children = body.children.filter(c => c !== this); this.parentNode = null } }),
    addEventListener() {}
  }
  const timers = []
  const window = {
    location: { search }, document, Date,
    addEventListener: (type, fn) => { listeners[type] = fn },
    setInterval: () => 1, clearInterval() {}, setTimeout: fn => timers.push(fn)
  }
  window.window = window
  vm.runInNewContext(code, window)
  return { boot: window.__boot, body, listeners, window, timers }
}

test('the status line names the stage and disappears on success', () => {
  const { boot, body } = page()
  assert.match(body.children[0].textContent, /^準備中：プログラムの読み込み/)
  boot.started = true
  boot.set('森の準備')
  assert.equal(body.children[0].textContent, '準備中：森の準備')
  boot.done()
  assert.equal(body.children.length, 0)
})

test('a module that fails to load is reported without its address', () => {
  const { boot, body, listeners, window } = page()
  listeners.error({ target: { tagName: 'SCRIPT' } })
  assert.equal(boot.failed, true)
  assert.equal(body.children[0].textContent, '起動に失敗：プログラムの読み込み（ファイルを読み込めません）')
  const other = page()
  other.listeners.error({ target: other.window, message: "SyntaxError: Unexpected token at http://192.168.0.5:5173/src/main.js:3" })
  assert.equal(other.body.children[0].textContent, '起動に失敗：プログラムの読み込み（SyntaxError: Unexpected token at）')
  assert.ok(!window.__boot.reason.includes('192.168'))
})

test('diagnose lists timings and pending work, then fades later', () => {
  const { boot, body, timers } = page('?diagnose=1')
  boot.started = true
  boot.set('WebGL の準備')
  boot.pending['森の準備'] = 2
  boot.note('WebGL2：○')
  const text = body.children[0].textContent
  assert.match(text, /準備中：WebGL の準備/)
  assert.match(text, /・プログラムの読み込み \d+\.\d秒/)
  assert.match(text, /待ち：森の準備×2/)
  assert.match(text, /WebGL2：○/)
  boot.pending['森の準備'] = 0
  boot.done()
  assert.match(body.children[0].textContent, /^起動完了/)
  timers.forEach(fn => fn())
  assert.equal(body.children.length, 0)
})

test('a failure after success shows again (context loss)', () => {
  const { boot, body } = page()
  boot.done()
  boot.finished = false
  boot.fail('GPU の描画が失われました', '描画中')
  assert.equal(body.children[0].textContent, '起動に失敗：描画中（GPU の描画が失われました）')
})

test('boot.js tracks ready promises under the current stage', async () => {
  const { boot: state } = page()
  globalThis.window = { __boot: state }
  const boot = await import('../src/ui/boot.js')
  boot.begin()
  boot.stage('森の準備')
  const ready = boot.trackReady([])
  let finish
  ready.push(new Promise(r => { finish = r }), Promise.resolve(2))
  assert.equal(state.pending['森の準備'], 2)
  finish(1)
  assert.deepEqual(await Promise.all(ready), [1, 2])
  assert.equal(state.pending['森の準備'], 0)
  await assert.rejects(boot.track('空', Promise.reject(new Error('x'))))
  assert.equal(state.pending['空'], 0)
  delete globalThis.window
})
