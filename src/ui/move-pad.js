// A small analogue pad for touch screens. Its pointer stays independent of
// the finger dragging on the canvas, even when the two thumbs cross.
const css = `
#move-pad{position:fixed;left:calc(20px + env(safe-area-inset-left));bottom:calc(20px + env(safe-area-inset-bottom));
  width:clamp(94px,23vmin,110px);aspect-ratio:1;z-index:4;touch-action:none;
  border:1px solid #fffc;border-radius:50%;background:#0b202e44;opacity:.6;
  display:grid;place-items:center;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
#move-pad:active{opacity:1}
#move-pad b,#height-pad button{font:600 13px sans-serif;color:white;text-shadow:0 1px 3px #0a142a}
#move-pad b{position:absolute;pointer-events:none}
#move-pad b:nth-of-type(1){top:7%}
#move-pad b:nth-of-type(2){left:9%}
#move-pad b:nth-of-type(3){bottom:7%}
#move-pad b:nth-of-type(4){right:9%}
#height-pad{position:fixed;left:calc(20px + env(safe-area-inset-left));
  bottom:calc(30px + env(safe-area-inset-bottom) + clamp(94px,23vmin,110px));z-index:4}
#height-pad button{width:44px;height:44px;border:1px solid #fffc;background:#0b202e77;opacity:.75;
  border-radius:50%;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;padding:0}
#height-pad button:active{background:#0b202ebb;opacity:1}
#height-pad button+button{margin-left:6px}
#move-pad span{width:36%;aspect-ratio:1;border:1px solid #fff;border-radius:50%;
  background:#ffffff77;box-shadow:0 1px 5px #0005;pointer-events:none}`

export function mountMovePad(doc, onPress) {
  const style = doc.createElement('style')
  style.textContent = css
  doc.head.appendChild(style)
  const pad = doc.createElement('div'), thumb = doc.createElement('span')
  pad.id = 'move-pad'
  pad.setAttribute('role','group')
  pad.setAttribute('aria-label','歩く方向へドラッグ')
  pad.innerHTML='<b>W</b><b>A</b><b>S</b><b>D</b>'
  pad.appendChild(thumb)
  doc.body.appendChild(pad)
  const height = doc.createElement('div')
  height.id = 'height-pad'
  height.hidden = true
  doc.body.appendChild(height)
  const vertical = new Map()
  for (const [key, label, sign] of [['Q↓','下降',-1],['E↑','上昇',1]]) {
    const button=doc.createElement('button')
    button.textContent=key
    button.setAttribute('aria-label',label)
    button.addEventListener('pointerdown',e=>{
      if(height.hidden||e.button!==0)return
      button.setPointerCapture(e.pointerId)
      vertical.set(e.pointerId,sign)
      onPress()
    })
    for(const type of ['pointerup','pointercancel','lostpointercapture']){
      button.addEventListener(type,e=>vertical.delete(e.pointerId))
    }
    height.appendChild(button)
  }
  const axes = {
    forward:0, right:0, reset,
    setFree(enabled){ reset(); height.hidden=!enabled },
    get up(){
      let total=0
      for(const direction of vertical.values())total+=direction
      return Math.sign(total)
    }
  }
  let pointer = null, x, y, radius
  function reset() {
    pointer = null
    vertical.clear()
    axes.forward = axes.right = 0
    thumb.style.transform = ''
  }
  function move(e) {
    if (e.pointerId !== pointer) return
    const dx = e.clientX-x, dy = e.clientY-y
    const length = Math.hypot(dx, dy)
    // A small neutral zone keeps a resting thumb still. Outside the pad the
    // speed stays at a walk and the thumb remains on the circle.
    const gain = Math.max(0, Math.min(1, (length/radius-.15)/.85)) / (length || 1)
    axes.right = dx*gain
    axes.forward = -dy*gain
    thumb.style.transform = `translate(${axes.right*radius}px,${-axes.forward*radius}px)`
  }
  pad.addEventListener('pointerdown', e=>{
    if (pointer !== null || e.button !== 0) return
    const rect = pad.getBoundingClientRect()
    x = rect.left+rect.width/2
    y = rect.top+rect.height/2
    radius = rect.width*.32
    pointer = e.pointerId
    pad.setPointerCapture(pointer)
    move(e)
    onPress()
  })
  pad.addEventListener('pointermove', move)
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    pad.addEventListener(type,e=>{ if (e.pointerId===pointer) reset() })
  }
  return axes
}
