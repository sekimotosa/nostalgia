// ?perf=1: a small, low-frequency readout in the top-left corner (measured
// FPS, internal resolution, draw calls / triangles, start-up seconds) and a
// history kept in localStorage so a phone's runs can be read later: tap the
// readout to open the list of recent sessions (with the boot stages that
// ?diagnose=1 shows only briefly). Nothing here changes what is drawn; the
// readout only reads renderer.info after a frame. window.minasePerf gives the
// same history to a desktop console.

export const KEY = 'minase.perf.v1'
const SESSIONS = 6, SAMPLES = 180, EVENTS = 60

const CSS = `
#perf{position:fixed;left:max(6px,env(safe-area-inset-left));top:max(6px,env(safe-area-inset-top));z-index:9;
  max-width:calc(100% - 12px);padding:3px 6px;border-radius:4px;background:rgba(12,20,26,.65);color:#eef4f6;
  font:11px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
#perf summary{cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:manipulation}
#perf[open]{max-height:70vh;overflow:auto;background:rgba(12,20,26,.9)}
#perf[open] summary{position:sticky;top:0;background:#182830}
#perf button{font:inherit;color:inherit;background:rgba(255,255,255,.14);border:0;border-radius:3px;padding:1px 6px;margin:4px 6px 0 0}
`

export function loadHistory(storage) {
  try {
    const list = JSON.parse(storage?.getItem(KEY) || '[]')
    return Array.isArray(list) ? list.filter(s => s && Array.isArray(s.samples) &&
      s.samples.every(Array.isArray) && Array.isArray(s.boot) && s.boot.every(Array.isArray) &&
      Array.isArray(s.events) && s.events.every(Array.isArray) && Array.isArray(s.notes)).slice(-SESSIONS) : []
  } catch { return [] }
}

function saveHistory(storage, list) {
  try { if (storage) { storage.setItem(KEY, JSON.stringify(list)); return true } } catch {}
  return false
}

export const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d
export function count(n) {
  if (n >= 1e6) return `${round(n / 1e6, 2)}M`
  if (n >= 1e3) return `${round(n / 1e3, 1)}k`
  return String(n)
}

export function line(s, startup) {
  const scale = s.scale < 1 ? `(×${s.scale.toFixed(2).replace(/^0/, '')})` : ''
  return `${s.fps.toFixed(1)}fps ${s.w}×${s.h}${scale} 描画${s.calls} 三角形${count(s.triangles)}` +
    (startup != null ? ` 起動${Math.round(startup)}s` : '')
}

const median = a => {
  if (!a.length) return 0
  const b = [...a].sort((x, y) => x - y), i=b.length >> 1
  return b.length % 2 ? b[i] : (b[i-1]+b[i])/2
}

// Human-readable history (newest first).
export function describeHistory(list) {
  if (!list.length) return '履歴なし'
  const out = []
  for (const s of [...list].reverse()) {
    const fps = s.samples.map(x => x[1])
    const last = s.samples[s.samples.length - 1]
    out.push(`■ ${s.date} 画質 ${s.quality}${s.device ? ` ${s.device}` : ''}`)
    out.push(`  起動 ${s.startup != null ? round(s.startup) + '秒' : '未完了'}、計測 ${s.samples.length}回、` +
      `FPS 中央 ${round(median(fps))} 最低 ${round(fps.length ? Math.min(...fps) : 0)}` +
      (last ? `、最長 ${Math.max(...s.samples.map(x=>x[2]))}ms、最後 ${last[3]}×${last[4]}(×${last[5]}) 描画${last[6]} 三角形${count(last[7])}` : ''))
    for (const e of s.events || []) out.push(`  ${round(e[0])}秒 ${e[1]}`)
    if (s.boot?.length) out.push('  起動段階：' + s.boot.map(([name, sec]) => `${name} ${round(sec)}`).join('、'))
    for (const n of s.notes || []) out.push('  ' + n)
  }
  return out.join('\n')
}

// clock: seconds (performance.now()/1000 in the page). storage: localStorage
// or a stand-in. doc: document (null in tests that only use the data side).
export function createPerf({ storage, doc, clock, quality = '自動', device = '', interval = 2, date = new Date() } = {}) {
  const session = {
    date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ` +
      `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
    quality, device, startup: null, boot: [], notes: [], samples: [], events: []
  }
  let history = loadHistory(storage)
  history.push(session)
  while (history.length > SESSIONS) history.shift()
  let frames = 0, elapsed = 0, worst = 0, lastSave = -Infinity, latest = null, summary = null

  const save = () => { lastSave = clock(); return saveHistory(storage, history) }

  function event(text) {
    session.events.push([round(clock()), text])
    if (session.events.length > EVENTS) session.events.shift()
  }

  function render() {
    if (!summary) return
    summary.textContent = latest ? line(latest, session.startup) : `計測中…${session.startup != null ? ` 起動${Math.round(session.startup)}s` : ''}`
  }

  if (doc) {
    const style = doc.createElement('style')
    style.textContent = CSS
    doc.head.appendChild(style)
    const box = doc.createElement('details')
    box.id = 'perf'
    summary = doc.createElement('summary')
    const clear = doc.createElement('button'), report = doc.createElement('div')
    clear.textContent = '過去の履歴を消す'
    clear.addEventListener('click', () => {
      history = [session]
      save()
      report.textContent = describeHistory(history)
    })
    // Read the full history only on demand, so a slow phone can scroll it undisturbed.
    box.addEventListener('toggle', () => {
      if (box.open) report.textContent = describeHistory(history)
    })
    box.append(summary, clear, report)
    doc.body.appendChild(box)
    render()
  }

  return {
    session,
    get history() { return history },
    // Boot stages and diagnose notes from index.html's window.__boot.
    started(seconds, boot) {
      session.startup = round(seconds, 2)
      if (boot) {
        session.boot = (boot.log || []).map(([name, ms]) => [name, round(ms / 1000, 2)]).filter(([, s]) => s >= .05)
        session.notes = (boot.notes || []).filter(s => !/^(未処理|エラー)：/.test(s)).slice(0, 24)
      }
      save(); render()
    },
    event,
    reset() { frames = elapsed = worst = 0 },
    // After each displayed frame. info: renderer.info.render; size {w,h,scale}.
    frame(seconds, info, size) {
      if (!(seconds > 0) || !Number.isFinite(seconds)) return
      frames++
      elapsed += seconds
      worst = Math.max(worst, seconds)
      if (elapsed < interval) return
      latest = { fps: frames / elapsed, worst: worst * 1000, w: size.w, h: size.h, scale: size.scale, calls: info.calls, triangles: info.triangles }
      session.samples.push([round(clock()), round(latest.fps), Math.round(latest.worst), latest.w, latest.h, round(latest.scale, 2), latest.calls, latest.triangles])
      if (session.samples.length > SAMPLES) session.samples.shift()
      frames = elapsed = worst = 0
      if (clock() - lastSave >= 10) save()
      render()
    },
    save
  }
}

export function mountPerf(quality) {
  let storage
  // Private browsing and managed devices may deny access to localStorage.
  try { storage = window.localStorage } catch {}
  const perf = createPerf({storage, doc:document, quality, clock:()=>performance.now()/1000})
  window.minasePerf = perf
  window.addEventListener('pagehide', perf.save)
  document.addEventListener('visibilitychange', () => { if (document.hidden) perf.save() })
  return perf
}
