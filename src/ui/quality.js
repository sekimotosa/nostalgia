import './quality.css'

const presets = [
  ['auto', '自動', '端末に合わせる'],
  ['high', '高画質', '光と影を細やかに'],
  ['low', '低画質', '描画の負荷を抑える'],
  ['mobile', 'モバイル', '動きに合わせて軽く']
]

export function skipTitle(query) {
  return query.has('capture') || query.has('quality') || query.has('diagnose') || query.has('perf')
}

export function chooseQuality(parent, current) {
  const picker = document.createElement('section')
  picker.className = 'choose-quality'
  picker.innerHTML = `<h2>${current ? '画質を変更する' : '画質を選んで歩き出す'}</h2>
    <div class="options">${presets.map(([key,title,subtitle]) => `<button type="button" data-quality="${key}"
      ${key===current ? 'aria-current="true"' : ''}>
      <strong>${title}</strong><small>${subtitle}</small>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${key===current?'M4 11L10 17L20 6':'M4 12H20M13 5L20 12L13 19'}"/></svg>
    </button>`).join('')}</div>`
  if(current){
    picker.innerHTML += '<p>画質を変えると、今いる場所から風景を読み込み直します。</p><button type="button" class="dismiss">戻る</button>'
  }
  parent.appendChild(picker)
  return new Promise(resolve=>{
    function finish(value){
      picker.remove()
      parent.removeEventListener('cancel',cancel)
      resolve(value)
    }
    function cancel(e){ e.preventDefault(); finish(null) }
    if(current)parent.addEventListener('cancel',cancel)
    picker.addEventListener('click',e=>{
      const button=e.target.closest('button')
      if(button)finish(button.dataset.quality || null)
    })
  })
}

// The world, shader variants and shadow sizes are built for one preset.
// Restore the current view once after rebuilding, without persisting it on
// visits from a bookmark or altering the normal spawn location.
export function readView() {
  const state=history.state
  if(!state?.minaseView)return null
  const {minaseView:view,...rest}=state
  history.replaceState(rest,'')
  return view
}

export function qualityUrl(current, quality, hours, weather) {
  const url = new URL(current)
  url.searchParams.set('quality', quality)
  url.searchParams.set('hour', hours.toFixed(5))
  if(weather){
    url.searchParams.set('weather',weather.mode)
    url.searchParams.set('wind',weather.strong?'1':'0')
  }
  return url
}

function tool(id, title, drawing) {
  const button=document.createElement('button')
  button.id=id
  button.className='view-tool'
  button.type='button'
  button.title=title
  button.setAttribute('aria-label', title)
  button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${drawing}</svg>`
  document.body.appendChild(button)
  return button
}

export function mountViewTools(ctx,walk,quality) {
  const fly=tool('free-button','自由視点を切り替える（F）',
    '<path d="M2 12Q12 -1 22 12Q12 25 2 12Z"/><circle cx="12" cy="12" r="3.5"/>')
  const choose=tool('quality-button','画質を変更する（G）',
    '<path d="M3 6H6M10 6H21M3 12H14M18 12H21M3 18H8M12 18H21"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>')
  const help=document.createElement('div')
  help.id='flight-help'
  help.setAttribute('role','status')
  help.hidden=true
  const menu=document.createElement('dialog')
  menu.id='quality-dialog'
  menu.setAttribute('aria-label','画質を変更する')
  menu.addEventListener('keydown',e=>e.stopPropagation())
  document.body.append(help,menu)
  let timer
  fly.setAttribute('aria-pressed',String(ctx.freeCamera))
  function toggle(){
    walk.setFree(!ctx.freeCamera)
    fly.setAttribute('aria-pressed',String(ctx.freeCamera))
    help.textContent=ctx.freeCamera?'自由視点　Q 下降・E 上昇　もう一度押すと出発点へ':'出発点に戻りました'
    help.hidden=false
    clearTimeout(timer)
    timer=setTimeout(()=>{help.hidden=true},3800)
    fly.blur()
  }
  async function change(){
    if(menu.open)return
    document.exitPointerLock?.()
    walk.clearKeys()
    const selection=chooseQuality(menu,quality)
    menu.showModal()
    const next=await selection
    menu.close()
    choose.blur()
    if(!next || next===quality)return
    const {x,y,z}=walk.pos
    const minaseView={x,y,z,yaw:walk.yaw,pitch:walk.pitch,free:ctx.freeCamera}
    const url=qualityUrl(location.href,next,ctx.day.hours,ctx.weather)
    history.replaceState({...history.state,minaseView},'',url)
    location.reload()
  }
  fly.addEventListener('click',toggle)
  choose.addEventListener('click',change)
  window.addEventListener('keydown',e=>{
    if(e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented)return
    if(menu.open || document.querySelector('#watch.open,#weather-panel.open,dialog[open]'))return
    if(e.code==='KeyF')toggle()
    if(e.code==='KeyG')change()
  })
}
