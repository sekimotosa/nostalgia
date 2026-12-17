// Weather button beside the clock (REF_INFO3 天気). One round button shows the
// current sky; it opens a small panel: 晴れ / 曇り / 雨 (one of three) and 強風
// (on/off, independent of the sky). R opens it from the keyboard while the
// mouse is captured for looking around.
// weather: ctx.weather from render/weather.js.
const css = `
#weather-button{position:fixed;right:68px;bottom:16px;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.55);
  background:rgba(24,30,34,.38);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);padding:0;cursor:pointer;opacity:.72;transition:opacity .2s;color:#f4ecd8}
#weather-button:hover,#weather-button:focus-visible,#weather-button[aria-expanded="true"]{opacity:1}
#weather-button svg{width:100%;height:100%;display:block}
#weather-panel{position:fixed;right:16px;bottom:70px;display:none;flex-direction:column;gap:8px;padding:10px;border-radius:10px;z-index:9;
  background:rgba(16,22,26,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.25);
  font-family:"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif;color:#f3ead6;user-select:none;-webkit-user-select:none}
#weather-panel.open{display:flex}
#weather-panel .row{display:flex;gap:6px}
#weather-panel button{font:inherit;font-size:.95rem;min-width:58px;min-height:44px;padding:4px 8px;border-radius:7px;cursor:pointer;
  border:1px solid rgba(255,255,255,.45);background:rgba(255,255,255,.08);color:#f3ead6;display:flex;flex-direction:column;align-items:center;gap:1px}
#weather-panel button svg{width:24px;height:24px}
#weather-panel button[aria-checked="true"],#weather-panel button[aria-pressed="true"]{background:#e9dcbc;color:#2c2418;border-color:#e9dcbc}
#weather-panel .wind{flex-direction:row;justify-content:center;gap:6px;width:100%}
@media (max-width:350px){
  #weather-panel{bottom:122px}
}
`

const g = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'
const sun = `<circle cx="12" cy="12" r="4.2"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>`
const cloud = `<path d="M7.2 17.5h9.6a3.7 3.7 0 0 0 .4-7.4 5.2 5.2 0 0 0-10-.8 3.9 3.9 0 0 0 0 8.2z"/>`
const rain = `<path d="M7.2 14.5h9.6a3.4 3.4 0 0 0 .4-6.8 4.9 4.9 0 0 0-9.4-.7 3.6 3.6 0 0 0-.6 7.5z"/><path d="M8.5 17.5l-1 2.5M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5"/>`
const wind = `<path d="M3 9h10.5a2.6 2.6 0 1 0-2.6-2.6M3 13h15a2.8 2.8 0 1 1-2.8 2.8M3 17h7"/>`
export const ICONS = { sunny: sun, cloudy: cloud, rainy: rain, wind }
export const LABELS = { sunny: '晴れ', cloudy: '曇り', rainy: '雨' }
const svg = (body, size = 24) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><g ${g}>${body}</g></svg>`

export function mountWeather(weather, { onOpen } = {}) {
  const style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)
  const button = document.createElement('button')
  button.id = 'weather-button'
  button.type = 'button'
  button.setAttribute('aria-haspopup', 'true')
  button.setAttribute('aria-expanded', 'false')
  button.setAttribute('aria-controls', 'weather-panel')
  const panel = document.createElement('div')
  panel.id = 'weather-panel'
  panel.setAttribute('role', 'group')
  panel.setAttribute('aria-label', '天気')
  panel.innerHTML = `<div class="row" role="radiogroup" aria-label="空">${['sunny', 'cloudy', 'rainy'].map(m =>
    `<button type="button" role="radio" data-mode="${m}">${svg(ICONS[m])}<span>${LABELS[m]}</span></button>`).join('')}</div>
<button type="button" class="wind" aria-pressed="false">${svg(ICONS.wind)}<span>強風</span></button>`
  document.body.append(button, panel)
  const windButton = panel.querySelector('.wind')
  let open = false

  function show() {
    const mode = weather.mode, strong = weather.strong
    // The button: the sky icon, plus a small wind mark when the wind is up.
    button.innerHTML = `<svg viewBox="0 0 44 44" aria-hidden="true"><g transform="translate(10 ${strong ? 7 : 10})" ${g}>${ICONS[mode]}</g>${
      strong ? `<g transform="translate(14 27) scale(.66)" ${g}>${wind}</g>` : ''}</svg>`
    const text = `天気：${LABELS[mode]}${strong ? '・強風' : ''}`
    button.title = `${text}（R キー）`
    button.setAttribute('aria-label', `${text}。天気を変える（R キー）`)
    for (const b of panel.querySelectorAll('[data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === mode))
    windButton.setAttribute('aria-pressed', String(strong))
  }
  function openPanel() {
    if (open) return
    open = true
    panel.classList.add('open')
    button.setAttribute('aria-expanded', 'true')
    document.exitPointerLock?.()
    onOpen?.(true)
    panel.querySelector(`[data-mode="${weather.mode}"]`)?.focus()
  }
  function closePanel() {
    if (!open) return
    open = false
    panel.classList.remove('open')
    button.setAttribute('aria-expanded', 'false')
    onOpen?.(false)
    button.blur()
    document.querySelector('canvas')?.focus()
  }
  button.addEventListener('click', e => { e.stopPropagation(); open ? closePanel() : openPanel() })
  button.addEventListener('pointerdown', e => e.stopPropagation())
  panel.addEventListener('pointerdown', e => e.stopPropagation())
  panel.addEventListener('click', e => {
    e.stopPropagation()
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.mode) weather.set(b.dataset.mode)
    else if (b === windButton) weather.setStrong(!weather.strong)
    show()
  })
  // Keys stay in the panel (the walker does not move); arrows walk the sky options.
  panel.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.key === 'Escape' || e.code === 'KeyR') { closePanel(); e.preventDefault(); return }
    const modes = ['sunny', 'cloudy', 'rainy']
    const i = modes.indexOf(weather.mode)
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const next = modes[(i + (e.key === 'ArrowRight' ? 1 : 2)) % 3]
      weather.set(next); show()
      panel.querySelector(`[data-mode="${next}"]`)?.focus()
      e.preventDefault()
    }
  })
  panel.addEventListener('keyup', e => e.stopPropagation())
  // A click anywhere else closes the panel.
  window.addEventListener('pointerdown', e => { if (open && !panel.contains(e.target) && e.target !== button) closePanel() })
  window.addEventListener('keydown', e => {
    if (open || e.code !== 'KeyR' || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return
    if (document.querySelector('#watch.open,dialog[open]')) return
    e.preventDefault()
    openPanel()
  })
  weather.onChange?.(show)
  show()
  return { open: openPanel, close: closePanel, get isOpen() { return open } }
}
