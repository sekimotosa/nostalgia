// Diagnostic pass readback is opt-in and lives outside the application. Tone
// mapping hides infinities in bloom and makes the source of an edge ambiguous.
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function inspectBuffers(page,dir,shot,keys) {
  for(const key of keys.split(',')){
    const result=await page.evaluate(id=>{
      const {film,ctx}=window.minase
      const target=({hdr:film.hdr,composite:film.composite,gi:film.indirect,meter:film.meter,
        river:ctx.water.river.target,pools:ctx.water.rain.target})[id]
      if(!target)throw new Error('Unknown or unavailable buffer '+id)
      const {width:w,height:h}=target
      const half=target.texture.type===1016
      const data=half?new Uint16Array(w*h*4):new Uint8Array(w*h*4)
      ctx.renderer.readRenderTargetPixels(target,0,0,w,h,data)
      const decode=b=>{
        if(!half)return b/255
        const e=(b>>10)&31,m=b&1023
        if(e===31)return NaN
        return (b&32768?-1:1)*Math.pow(2,e===0?-14:e-15)*(e===0?m/1024:1+m/1024)
      }
      const c=document.createElement('canvas')
      c.width=w;c.height=h
      const canvas=c.getContext('2d')
      const pixels=canvas.createImageData(w,h)
      let invalid=0,peak=0,low=Infinity,negative=0,lowAt=null
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const pixel=4*((h-j-1)*w+i)
        let bad=false
        for(let k=0;k<3;k++){
          const v=decode(data[4*(j*w+i)+k])
          if(!Number.isFinite(v)){bad=true;continue}
          peak=Math.max(peak,v)
          if(v<low){low=v;lowAt=[i,h-j-1]}
          if(v<0)negative++
          pixels.data[pixel+k]=id==='gi'?128+v*700:Math.sqrt(Math.max(v,0))*202
        }
        if(bad){
          invalid++
          pixels.data.set([255,0,255],pixel)
        }else if(id!=='gi'&&[0,1,2].some(k=>decode(data[4*(j*w+i)+k])<0))pixels.data.set([0,255,255],pixel)
        pixels.data[pixel+3]=255
      }
      canvas.putImageData(pixels,0,0)
      return {url:c.toDataURL(),stats:{invalid,negative,peak,low,lowAt,w,h}}
    },key)
    console.log(shot,key,JSON.stringify(result.stats))
    await writeFile(resolve(dir,shot+'-'+key+'.png'),Buffer.from(result.url.split(',')[1],'base64'))
    if(result.stats.invalid&&process.env.INSPECT_ONLY!=="1")throw new Error(shot+' '+key+' contains non-finite pixels')
  }
}
