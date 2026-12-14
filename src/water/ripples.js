import * as T from 'three'
import { random } from '../land.js'

// Tiling ripple slopes for the stream and the paddies. Two independent fields
// of integer-wave-vector cosines (so they tile), stored as slopes rather than
// heights: a normal needs one fetch instead of three. rg = d/du, d/dv of a
// broad wind-and-current chop, ba = the same for a finer, sharper field.
// Each slope is normalised to [-1, 1] and stored around 128.
export function rippleMap(n=128){
  const fields=[[2,13,1.55,8101],[4,24,1.25,8102]].map(([k0,k1,falloff,seed])=>{
    const rng=random(seed), waves=[]
    while(waves.length<44){
      const a=rng()*Math.PI*2, k=k0+(k1-k0)*rng()**1.4
      const kx=Math.round(k*Math.cos(a)), ky=Math.round(k*Math.sin(a))
      if(!kx&&!ky)continue
      waves.push([kx,ky,Math.hypot(kx,ky)**-falloff,rng()*6.283])
    }
    const su=new Float32Array(n*n), sv=new Float32Array(n*n)
    let peak=0
    for(let v=0;v<n;v++)for(let u=0;u<n;u++){
      let gu=0, gv=0
      for(const [kx,ky,a,p] of waves){
        const s=-a*Math.sin(2*Math.PI*(kx*u+ky*v)/n+p)
        gu+=kx*s; gv+=ky*s
      }
      su[u+v*n]=gu; sv[u+v*n]=gv
      peak=Math.max(peak,Math.abs(gu),Math.abs(gv))
    }
    return [su,sv,1/peak]
  })
  const bytes=new Uint8Array(n*n*4)
  for(let k=0;k<n*n;k++)fields.forEach(([su,sv,g],f)=>{
    bytes[k*4+f*2]=Math.round(127.5+127*su[k]*g)
    bytes[k*4+f*2+1]=Math.round(127.5+127*sv[k]*g)
  })
  const t=new T.DataTexture(bytes,n,n)
  t.wrapS=t.wrapT=T.RepeatWrapping
  t.magFilter=T.LinearFilter
  t.minFilter=T.LinearMipMapLinearFilter
  t.generateMipmaps=true
  t.needsUpdate=true
  return t
}
