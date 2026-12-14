import { random } from '../land.js'

// 水明: sunlight focused by the ripples into a bright net on the bed.
// A periodic ripple field (integer wave vectors and frequencies, so it tiles
// in space and loops in time) refracts a vertical beam onto a plane below;
// the landing density of a dense grid of rays is the light. Red is a shallow
// focus, green a deeper, more tangled one. Mean 1, stored as intensity*64.
export const tile=.78, loop=4.8
export const size=128, frames=64

export function bakeCaustics(n=size,f=frames,ss=2,seed=6060){
  const rng=random(seed), N=n*ss, waves=[]
  while(waves.length<15){
    const a=rng()*Math.PI*2, k=3+rng()**1.3*9
    const kx=Math.round(k*Math.cos(a)), ky=Math.round(k*Math.sin(a))
    if(!kx&&!ky)continue
    waves.push({kx,ky,m:(2+Math.floor(rng()*5))*(rng()<.5?-1:1),a:Math.hypot(kx,ky)**-1.75,p:rng()*7})
  }
  // Scale so the strongest curvatures just reach a focus at the shallow depth.
  const bend=waves.reduce((s,w)=>s+w.a*(w.kx*w.kx+w.ky*w.ky),0)*2*Math.PI/N
  const focus=[1.7/(ss*bend),3.2/(ss*bend)]
  const cu=new Float32Array(waves.length*N), su=new Float32Array(waves.length*N)
  waves.forEach((w,i)=>{for(let u=0;u<N;u++){const a=2*Math.PI*w.kx*u/N;cu[i*N+u]=Math.cos(a);su[i*N+u]=Math.sin(a)}})
  const W=waves.length, cv=new Float32Array(W), sv=new Float32Array(W)
  const amp=Float32Array.from(waves,w=>w.a), kx=Float32Array.from(waves,w=>w.kx), ky=Float32Array.from(waves,w=>w.ky)
  const out=new Uint8Array(n*n*f*2), acc=[new Float32Array(n*n),new Float32Array(n*n)], tmp=new Float32Array(n*n)
  for(let t=0;t<f;t++){
    acc[0].fill(0); acc[1].fill(0)
    for(let v=0;v<N;v++){
      for(let i=0;i<W;i++){
        const w=waves[i], b=2*Math.PI*(w.ky*v/N-w.m*t/f)+w.p
        cv[i]=Math.cos(b); sv[i]=Math.sin(b)
      }
      for(let u=0;u<N;u++){
        let gx=0, gy=0
        for(let i=0;i<W;i++){
          const c=(cu[i*N+u]*cv[i]-su[i*N+u]*sv[i])*amp[i]
          gx+=kx[i]*c; gy+=ky[i]*c
        }
        for(let d=0;d<2;d++){
          // Light bends towards the crests: the landing point moves up the slope.
          let x=u/ss+focus[d]*gx, y=v/ss+focus[d]*gy
          x=((x%n)+n)%n; y=((y%n)+n)%n
          const i0=x|0, j0=y|0, fx=x-i0, fy=y-j0, i1=(i0+1)%n, j1=(j0+1)%n, a=acc[d]
          a[i0+j0*n]+=(1-fx)*(1-fy); a[i1+j0*n]+=fx*(1-fy); a[i0+j1*n]+=(1-fx)*fy; a[i1+j1*n]+=fx*fy
        }
      }
    }
    for(let d=0;d<2;d++){
      const a=acc[d]
      // A little blur hides the ray grid, then soft-clip the peaks near 3.6
      // and bring the mean back to one.
      for(let j=0;j<n;j++)for(let i=0;i<n;i++)tmp[i+j*n]=(a[(i+n-1)%n+j*n]+2*a[i+j*n]+a[(i+1)%n+j*n])*.25
      for(let j=0;j<n;j++)for(let i=0;i<n;i++)a[i+j*n]=(tmp[i+((j+n-1)%n)*n]+2*tmp[i+j*n]+tmp[i+((j+1)%n)*n])*.25/(ss*ss)
      let sum=0
      for(let k=0;k<n*n;k++){const e=a[k], over=Math.max(0,e-1.6);a[k]=Math.min(e,1.6)+over/(1+over/2.2);sum+=a[k]}
      const g=n*n/sum, base=t*n*n*2
      for(let k=0;k<n*n;k++)out[base+k*2+d]=Math.min(255,Math.round(a[k]*g*64))
    }
  }
  return out
}
