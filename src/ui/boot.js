// Boot stages for the status line that index.html starts (window.__boot).
// main.js names each stage; a hang shows which stage (and, with
// ?diagnose=1, which pending preparations) never finished. Nothing here
// changes what is drawn. Messages are trimmed; no stacks or addresses.

const quiet = { detail: false, set() {}, note() {}, fail() {}, done() {}, show() {}, pending: {}, clean: s => String(s ?? '') }
const b = (typeof window !== 'undefined' && window.__boot) || quiet

export const diagnose = !!b.detail

// Called first thing in main.js: every module loaded and evaluated.
export function begin() {
  b.started = true
  b.set('WebGL の準備')
}

export function stage(label) { b.set(label) }
export function note(text) { b.note(text) }

// Counts an unfinished preparation under `label`; resolves/rejects as `p`.
export function track(label, p) {
  if (!p || typeof p.then !== 'function') return p
  b.pending[label] = (b.pending[label] || 0) + 1
  const settle = () => { b.pending[label]--; if (b.detail) b.show() }
  return p.then(v => { settle(); return v }, e => { settle(); throw e })
}

// ctx.ready: promises pushed while a stage runs are tracked under its name.
export function trackReady(list) {
  list.push = (...items) => Array.prototype.push.apply(list, items.map(p => track(b.stage, p)))
  return list
}

export function fail(error, label) {
  const text = error && error.message ? error.message : error
  b.fail(text || '原因不明', label)
}

export function done() { b.done() }

// Context loss can come any time (iOS reclaims GPU memory); show it even
// after a successful start.
export function watchCanvas(canvas) {
  canvas.addEventListener('webglcontextlost', () => {
    b.finished = false
    b.failed = false
    b.fail('GPU の描画が失われました。メモリ不足の可能性。再読み込みしてください', '描画中')
  })
  canvas.addEventListener('webglcontextrestored', () => b.note('描画が復帰'))
}

// ?diagnose=1 only: WebGL capabilities that matter on Safari/iOS.
export function describe(renderer, { low, software }) {
  if (!b.detail) return
  const gl = renderer.getContext()
  const has = name => (gl.getExtension(name) ? '○' : '×')
  const ua = navigator.userAgent
  const os = /OS (\d+)_(\d+)/.exec(ua)
  b.note(`端末：${os ? `iOS ${os[1]}.${os[2]}` : (navigator.platform || '不明')}、画面 ${innerWidth}×${innerHeight} ×${devicePixelRatio}`)
  b.note(`WebGL2：${typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? '○' : '×'}、画質 ${low ? '低' : '高'}${software ? '（ソフト描画）' : ''}`)
  b.note(`最大テクスチャ ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}、float描画 ${has('EXT_color_buffer_float')}、half描画 ${has('EXT_color_buffer_half_float')}、float補間 ${has('OES_texture_float_linear')}`)
}

// ?diagnose=1 only: after a draw, size of the output and failed shaders.
export function report(renderer) {
  if (!b.detail) return
  const gl = renderer.getContext()
  const bad = renderer.info.programs?.filter(p => p.diagnostics && !p.diagnostics.runnable).length ?? 0
  const err = gl.getError()
  b.note(`描画 ${gl.drawingBufferWidth}×${gl.drawingBufferHeight}、呼出 ${renderer.info.render.calls}、テクスチャ ${renderer.info.memory.textures}、シェーダー失敗 ${bad}、GLエラー ${err}`)
}
