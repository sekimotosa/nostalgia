// Measure presented frames rather than GPU submission time. Two consecutive
// fast windows are required to increase resolution, one slow window to reduce it.
export function resolutionController() {
  let elapsed=0, frames=0, fast=0, scale=1
  return seconds=>{
    if(seconds<=0 || seconds>.5) {
      elapsed=frames=fast=0
      return scale
    }
    elapsed+=seconds
    frames++
    if(elapsed>=1.6){
      const fps=frames/elapsed
      fast=fps>52?fast+1:0
      if(fps<29)scale=Math.max(.625,scale-.125)
      else if(fast>=2){scale=Math.min(1,scale+.125);fast=0}
      elapsed=frames=0
    }
    return scale
  }
}

// Explicit mobile keeps low-detail geometry and shaders in either orientation.
// Captures bypass both the pixel budget and adaptation for repeatability.
export function qualitySettings(quality, software, width, capture) {
  const mobile = quality === 'mobile'
  const low = mobile || quality === 'low' || (quality !== 'high' && (!!software || width < 760))
  return {
    mobile, low,
    adaptive: !capture && (mobile || quality === null || quality === 'auto'),
    budget: mobile ? 640*400 : low ? 920*548 : 1920*1200
  }
}

export function renderSize(width, height, dpr, budget, resolution, capture) {
  const scale = capture ? 1 : Math.min(1.65, dpr, Math.sqrt(budget/(width*height))) * resolution
  return { w: Math.max(1, Math.round(width*scale)), h: Math.max(1, Math.round(height*scale)) }
}

// ?quality=mobile: phones that may run at a few frames per second.
// Differences from the automatic controller:
// - Count slow frames too. A visible tab can take seconds per frame.
//   Reset explicitly on visibility changes and after the viewport settles.
// - The step down is sized by how slow the window was (pixel cost is about
//   proportional to scale², so scale·√(fps/target)), clamped per step.
// - After any change the next `settle` frames are ignored (reallocation and
//   the first frames at the new size are not representative).
// - Raising needs `fastWindows` fast windows and `holdUp` seconds since the
//   last change; a level that had to be undone soon after being reached is
//   not tried again for `retry` seconds. This avoids reallocating render
//   targets back and forth.
// Scales are quantized to `quantum`, so the render size changes only in steps.
export const MOBILE = Object.freeze({
  start:1, min:.5, max:1, quantum:.05, window:2,
  target:30, slow:24, fast:50, fastWindows:2, raise:.1, minDrop:.7, maxDrop:.95,
  settle:3, holdUp:8, retry:90, regret:20
})

export function adaptiveResolution(options={}) {
  const o={...MOBILE,...options}
  const q=s=>Math.round(s/o.quantum)*o.quantum
  const clamp=s=>Math.min(o.max,Math.max(o.min,q(s)))
  let scale=clamp(o.start), clock=0
  let elapsed=0, frames=0, fast=0, skip=o.settle
  let changedAt=-Infinity, raisedAt=-Infinity, raisedTo=0, blocked=Infinity, blockedUntil=-Infinity
  function change(next) {
    next=clamp(next)
    if(Math.abs(next-scale)<o.quantum/2)return
    if(next>scale){ raisedAt=clock; raisedTo=next }
    else if(clock-raisedAt<o.regret && scale>=raisedTo-1e-6){
      // The level just reached was too much: do not try it again for a while.
      blocked=raisedTo; blockedUntil=clock+o.retry
    }
    scale=next
    changedAt=clock
    skip=o.settle
    elapsed=frames=fast=0
  }
  function reset() {
    elapsed=frames=fast=0
    skip=o.settle
  }
  function update(seconds) {
    if(!(seconds>0) || !Number.isFinite(seconds)){ reset(); return scale }
    clock+=seconds
    if(skip>0){ skip--; return scale }
    elapsed+=seconds
    frames++
    if(elapsed>=o.window && frames>=3){
      const fps=frames/elapsed
      elapsed=frames=0
      if(fps<o.slow){
        fast=0
        const factor=Math.min(o.maxDrop,Math.max(o.minDrop,Math.sqrt(fps/o.target)))
        // Always go at least one quantum down, never below min.
        change(Math.min(scale*factor,scale-o.quantum))
      } else if(fps>o.fast){
        fast++
        const next=clamp(scale+o.raise)
        const allowed=clock>=blockedUntil || next<blocked-1e-6
        if(fast>=o.fastWindows && clock-changedAt>=o.holdUp && next>scale && allowed){
          change(next)
        }
      } else fast=0
    }
    return scale
  }
  return { update, reset, get scale(){return scale} }
}
