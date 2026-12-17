import { paddyDepth, clamp } from '../land.js'

// A moving patch of linear shallow water. Each edge carries the same
// flux for its two cells; a dry neighbour closes that edge. At 9 cm max
// depth the Courant number stays below .53 (2-D limit 1/sqrt(2)).
export const N=96, dx=.06, dt=1/30
const size=N*N, wave=9.81*(dt/dx)**2

export function paddyWaves(depth=paddyDepth){
  let x0=0,z0=0,left=0,remainder=0
  let h=new Float32Array(size), prev=new Float32Array(size), silt=new Float32Array(size)
  const bed=new Float32Array(size), pixels=new Uint8Array(size*4)
  for(let k=0;k<size;k++)pixels[k*4]=pixels[k*4+1]=128
  function move(i0,j0){
    // Grid origins are integer multiples of dx. Remap only on a step
    // outside the central two metres. Preserve waves in the overlap.
    const heights=new Float32Array(size), old=new Float32Array(size), mud=new Float32Array(size)
    for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){
      const k=i+j*N, a=i+i0-x0,b=j+j0-z0
      if(left>0&&a>0&&a<N-1&&b>0&&b<N-1){
        const q=a+b*N
        heights[k]=h[q]; old[k]=prev[q]; mud[k]=silt[q]
      }
      bed[k]=Math.min(.09,depth((i+i0)*dx,(j+j0)*dx))
    }
    h=heights; prev=old; silt=mud
    x0=i0; z0=j0
  }
  function footfall({x,z},run=0){
    if(depth(x,z)<.003)return
    const i=Math.round(x/dx),j=Math.round(z/dx)
    if(!left||Math.max(Math.abs(i-x0-N/2),Math.abs(j-z0-N/2))>16)move(i-N/2,j-N/2)
    left=4
    // A depression and displaced rim at the moment the foot lands.
    for(let b=j-5;b<=j+5;b++)for(let a=i-5;a<=i+5;a++){
      const k=a-x0+(b-z0)*N
      if(!bed[k])continue
      const r2=((a*dx-x)**2+(b*dx-z)**2)/.014
      const pulse=.014*(1+.55*run)*(r2-1)*Math.exp(-r2)
      h[k]+=pulse; prev[k]+=pulse
      silt[k]=Math.max(silt[k],Math.exp(-.37*r2))
    }
  }
  function tick(){
    for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){
      const k=i+j*N, d=bed[k]
      if(!d)continue
      const c=h[k], edge=Math.min(i,j,N-1-i,N-1-j)
      const flux=Math.min(d,bed[k-1])*(h[k-1]-c)+Math.min(d,bed[k+1])*(h[k+1]-c)
        +Math.min(d,bed[k-N])*(h[k-N]-c)+Math.min(d,bed[k+N])*(h[k+N]-c)
      prev[k]=c+(c-prev[k])*(.966-.47*clamp(1-edge/10))+wave*flux
      silt[k]*=.973
    }
    ;[h,prev]=[prev,h]
  }
  function advance(seconds){
    if(!left)return false
    left=Math.max(0,left-seconds)
    if(!left){remainder=0;return false}
    remainder+=seconds
    while(remainder>=dt){tick();remainder-=dt}
    for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){
      const k=i+j*N, scale=1250*clamp(left*2)*clamp(Math.min(i,j,N-1-i,N-1-j)/7)/(2*dx)
      pixels[4*k]=128+Math.round(clamp((h[k+1]-h[k-1])*scale,-127,127))
      pixels[4*k+1]=128+Math.round(clamp((h[k+N]-h[k-N])*scale,-127,127))
      pixels[4*k+2]=255*silt[k]*clamp(left*2)
    }
    return true
  }
  return {pixels,footfall,advance,get x(){return (x0-.5)*dx},get z(){return (z0-.5)*dx}}
}
