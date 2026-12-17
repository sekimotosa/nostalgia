import { wrapHours, hoursLabel } from '../render/time-of-day.js'

// A small clock button; it opens a Showa-era analogue wristwatch. Drag the
// hands (or use the arrow keys) and confirm to move the sun to that time.
// getHours(): current clock; setHours(h): apply.
// The face is sized by the window height (aspect 260:410) so the label and
// buttons under it stay on screen in short windows (960×540 cut them off).
const css = `
#clock-button{position:fixed;right:16px;bottom:16px;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.55);
  background:rgba(24,30,34,.38);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);padding:0;cursor:pointer;opacity:.72;transition:opacity .2s}
#clock-button:hover,#clock-button:focus-visible{opacity:1}
#clock-button svg{width:100%;height:100%;display:block}
#watch{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(10,14,16,.42);z-index:10;
  font-family:"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif;color:#f3ead6}
#watch.open{display:flex}
#watch .panel{display:flex;flex-direction:column;align-items:center;gap:10px;user-select:none;-webkit-user-select:none}
#watch svg.face{height:min(536px,123vw,calc(100vh - 160px));width:auto;touch-action:none;cursor:grab;filter:drop-shadow(0 10px 18px rgba(0,0,0,.45))}
#watch svg.face.dragging{cursor:grabbing}
#watch .hint span{display:inline-block}
#watch .time{font-size:1.35rem;letter-spacing:.08em;text-shadow:0 1px 3px rgba(0,0,0,.6)}
#watch .hint{font-size:.85rem;opacity:.85;max-width:min(34em,92vw);text-align:center;line-height:1.5;text-shadow:0 1px 3px rgba(0,0,0,.6)}
#watch .row{display:flex;gap:12px}
#watch button.act{font:inherit;font-size:1rem;padding:.45em 1.2em;border-radius:6px;border:1px solid rgba(255,255,255,.6);cursor:pointer;
  background:rgba(255,255,255,.12);color:#f3ead6}
#watch button.act.ok{background:#e9dcbc;color:#2c2418;border-color:#e9dcbc}
`

const icon = `<svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="11.5" fill="none" stroke="#f4ecd8" stroke-width="2"/>
<path d="M22 14.5V22l4.6 3" fill="none" stroke="#f4ecd8" stroke-width="2" stroke-linecap="round"/>
<path d="M17.5 8.5h9M17.5 35.5h9" stroke="#f4ecd8" stroke-width="2.4" stroke-linecap="round"/></svg>`

// Watch face: polished case, cream dial, applied baton indices, dauphine hands.
function face() {
  const ticks = []
  for (let i = 0; i < 60; i++) {
    const a = i * 6, major = i % 5 === 0
    if (major) {
      const w = i % 15 === 0 ? 5 : 3.4
      ticks.push(`<rect x="${-w / 2}" y="-86" width="${w}" height="${i === 0 ? 17 : 13}" rx=".8" fill="url(#steel)" stroke="#6b6250" stroke-width=".5" transform="rotate(${a})"/>`)
    } else ticks.push(`<line y1="-88" y2="-84.5" stroke="#5d5444" stroke-width=".8" transform="rotate(${a})"/>`)
  }
  return `<svg class="face" viewBox="-130 -205 260 410" role="img" aria-label="腕時計">
<defs>
  <linearGradient id="strap" x1="0" x2="1"><stop offset="0" stop-color="#4a2c19"/><stop offset=".5" stop-color="#6e4427"/><stop offset="1" stop-color="#43281a"/></linearGradient>
  <radialGradient id="dial" cx=".42" cy=".38" r=".75"><stop offset="0" stop-color="#f7f0dc"/><stop offset=".7" stop-color="#ebdfc2"/><stop offset="1" stop-color="#d7c7a3"/></radialGradient>
  <linearGradient id="case" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f4f0"/><stop offset=".35" stop-color="#a9aaa6"/><stop offset=".6" stop-color="#e2e2dd"/><stop offset="1" stop-color="#7d7e7a"/></linearGradient>
  <linearGradient id="steel" x1="0" x2="1"><stop offset="0" stop-color="#8d8f8c"/><stop offset=".5" stop-color="#f3f3ef"/><stop offset="1" stop-color="#7a7c79"/></linearGradient>
  <radialGradient id="glass" cx=".35" cy=".25" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".45" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
</defs>
<path d="M-52 -200 L52 -200 L58 -95 L-58 -95 Z" fill="url(#strap)"/>
<path d="M-58 95 L58 95 L52 200 L-52 200 Z" fill="url(#strap)"/>
<g stroke="#2e1a0e" stroke-width=".8" stroke-dasharray="3 3" fill="none" opacity=".7">
  <path d="M-45 -200 L-50 -100 M45 -200 L50 -100 M-50 100 L-45 200 M50 100 L45 200"/></g>
<circle cx="0" cy="150" r="3.4" fill="#2a170c"/><circle cx="0" cy="172" r="3.4" fill="#2a170c"/>
<path d="M-62 -104 Q0 -122 62 -104 L66 -80 L-66 -80 Z M-62 104 Q0 122 62 104 L66 80 L-66 80 Z" fill="url(#case)"/>
<circle r="108" fill="url(#case)" stroke="#5f605c" stroke-width="1.2"/>
<rect x="104" y="-9" width="13" height="18" rx="3" fill="url(#steel)" stroke="#5f605c" stroke-width=".8"/>
<circle r="97" fill="#c9c9c4"/>
<circle r="94" fill="url(#dial)"/>
${ticks.join('')}
<text y="-44" text-anchor="middle" font-size="9.5" letter-spacing="2.5" fill="#3a3326" font-family="Georgia,serif">AUTOMATIC</text>
<text y="50" text-anchor="middle" font-size="8" letter-spacing="1.5" fill="#5a4f3c" font-family="Georgia,serif">21 JEWELS</text>
<text y="62" text-anchor="middle" font-size="8" fill="#5a4f3c">防水</text>
<g transform="translate(58 0)"><rect x="-9" y="-8" width="20" height="16" fill="#fbf8ef" stroke="#8b826d" stroke-width=".8"/>
<text class="date" x="1" y="4.5" text-anchor="middle" font-size="11" fill="#2a2418" font-family="Georgia,serif">8</text></g>
<g class="hour"><path d="M0 12 L-5.5 0 L0 -54 L5.5 0 Z" fill="url(#steel)" stroke="#4d4b45" stroke-width=".7"/><path d="M0 -50 L0 2" stroke="#fff" stroke-width=".8" opacity=".6"/></g>
<g class="minute"><path d="M0 14 L-4.5 0 L0 -82 L4.5 0 Z" fill="url(#steel)" stroke="#4d4b45" stroke-width=".7"/><path d="M0 -78 L0 2" stroke="#fff" stroke-width=".7" opacity=".6"/></g>
<g class="second"><path d="M0 22 L0 -86" stroke="#b3261e" stroke-width="1.3"/><circle r="3.2" fill="#b3261e"/></g>
<circle r="2" fill="#e8e4d8"/>
<circle r="94" fill="url(#glass)" pointer-events="none"/>
</svg>`
}

// Whether the watch was moved off the minute it opened at.
export const changed = (opened, chosen) => Math.abs(chosen - opened) >= .5 / 60

export function mountWatch({ getHours, setHours, onOpen, date = 8 }) {
  const style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)
  const button = document.createElement('button')
  button.id = 'clock-button'
  button.type = 'button'
  button.title = '時計（T キー）'
  button.setAttribute('aria-label', '時計を出して、時刻を変える（T キー）')
  button.innerHTML = icon
  const root = document.createElement('div')
  root.id = 'watch'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', '腕時計')
  root.innerHTML = `<div class="panel">${face()}<div class="time" aria-live="polite"></div>
<div class="hint"><span>針をドラッグして時刻を合わせます。</span><span>12時を越えると午前・午後が替わります</span><span>（矢印キーでも動かせます）</span></div>
<div class="row"><button type="button" class="act cancel">やめる</button><button type="button" class="act ok">この時刻にする</button></div></div>`
  document.body.append(button, root)
  const svg = root.querySelector('svg.face')
  root.querySelector('.date').textContent = String(date)
  const hand = name => root.querySelector('.' + name)
  const label = root.querySelector('.time')
  let chosen = 13, opened = 13, open = false, drag = null, timer = 0

  function show() {
    const h = chosen, m = h * 60
    hand('hour').setAttribute('transform', `rotate(${(h % 12) * 30})`)
    hand('minute').setAttribute('transform', `rotate(${(m % 60) * 6})`)
    label.textContent = hoursLabel(h)
  }
  function tick() {
    const s = new Date().getSeconds()
    hand('second').setAttribute('transform', `rotate(${s * 6})`)
  }
  function openWatch() {
    if (open) return
    open = true
    chosen = opened = wrapHours(Math.round(getHours() * 60) / 60)
    show(); tick()
    timer = setInterval(tick, 1000)
    root.classList.add('open')
    document.exitPointerLock?.()
    onOpen?.(true)
    root.querySelector('.ok').focus()
  }
  function closeWatch(apply) {
    if (!open) return
    open = false
    clearInterval(timer)
    root.classList.remove('open')
    // Confirming the time it already showed changes nothing: setting the clock
    // redraws every sun-dependent cache at once (render/daylight.js).
    if (apply && changed(opened, chosen)) setHours(chosen)
    onOpen?.(false)
    button.blur()
    document.querySelector('canvas')?.focus()
  }
  // The whole day, [0, 24): turning past midnight goes on into the next
  // morning (the dial shows twelve hours; the label says 午前 or 午後).
  const clamp = h => wrapHours(Math.round(h * 3600) / 3600)

  function angleAt(e) {
    const r = svg.getBoundingClientRect()
    // viewBox centre (0,0) sits at 130/260 across and 205/410 down.
    const x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2)
    return Math.atan2(x, -y)
  }
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
  svg.addEventListener('pointerdown', e => {
    const a = angleAt(e)
    const hourA = (chosen % 12) / 12 * 2 * Math.PI, minA = (chosen * 60 % 60) / 60 * 2 * Math.PI
    const r = svg.getBoundingClientRect()
    const dist = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) / (r.width / 260)
    // Near the centre or close to the hour hand's angle: the hour hand.
    const which = Math.abs(wrap(a - hourA)) < Math.abs(wrap(a - minA)) && dist < 70 ? 'hour' : 'minute'
    drag = { which, last: a }
    svg.setPointerCapture(e.pointerId)
    svg.classList.add('dragging')
    e.preventDefault()
  })
  svg.addEventListener('pointermove', e => {
    if (!drag) return
    const a = angleAt(e), d = wrap(a - drag.last)
    drag.last = a
    chosen = clamp(chosen + d / (2 * Math.PI) * (drag.which === 'hour' ? 12 : 1))
    show()
  })
  const end = () => { drag = null; svg.classList.remove('dragging'); chosen = wrapHours(Math.round(chosen * 60) / 60); show() }
  svg.addEventListener('pointerup', end)
  svg.addEventListener('pointercancel', end)
  button.addEventListener('click', e => { e.stopPropagation(); openWatch() })
  button.addEventListener('pointerdown', e => e.stopPropagation())
  root.querySelector('.ok').addEventListener('click', () => closeWatch(true))
  root.querySelector('.cancel').addEventListener('click', () => closeWatch(false))
  root.addEventListener('pointerdown', e => { if (e.target === root) closeWatch(false) })
  // Keys stay inside the dialog so the walker does not move.
  root.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.key === 'Escape') closeWatch(false)
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { chosen = clamp(chosen + 5 / 60); show(); e.preventDefault() }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { chosen = clamp(chosen - 5 / 60); show(); e.preventDefault() }
  })
  root.addEventListener('keyup', e => e.stopPropagation())
  // While the mouse is captured for looking around, the button can't be
  // clicked: T opens the watch from the keyboard as well.
  window.addEventListener('keydown', e => {
    if (open || e.code !== 'KeyT' || document.querySelector('#weather-panel.open,dialog[open]') || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    openWatch()
  })
  return { open: openWatch, close: closeWatch, get isOpen() { return open } }
}
