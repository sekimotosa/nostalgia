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
