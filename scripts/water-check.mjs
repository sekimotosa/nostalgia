// Water / flicker / load check (第6回 水面担当の専用検証スクリプト).
// Loads a production build from disk (DIST) in Playwright Chromium, like capture.mjs.
//
//   DIST=<build> OUT=<dir> QUALITY=low|high node scripts/water-check.mjs <shot>...
//
// Shots:
//   name | x,z,yaw,pitch[,seconds]       still frame (named views as in capture.mjs)
//   walk:x,z,yaw,pitch,keys,frames[,dt]  hold keys (e.g. w or wd) and record `frames`
//                                         frames dt apart (default 1/30 s)
//   hold:x,z,yaw,pitch,frames[,dt]       stand still, time runs
// Sequences write NN.png frames, a heat map of the temporal second difference
// |a-2b+c| (smooth motion is nearly linear; flicker is not) and print the mean
// and the 99th percentile of that difference, overall and over the lower half.
// Every shot prints triangles per pass and the wall time of the frame.
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'

const views={
  start:[0,22,.06,.044], lane:[-.7,11.4,.21,.02], river:[3.27,7,-.81,-.39],
  bridge:[6.7,.8,-2.97,-.19], down:[6.5,1.18,3.14,-.49], mirror:[.5,1.45,-.465,.266],
  farmhouse:[-5.55,2.42,.47,.12], truck:[-2.01,-1.59,.55,-.073], shop:[16.1,-1.36,-.46,.15],
  reverse:[-.42,7.7,3.02,.045], path:[.89,33,.11,.039], paddy:[-2.8,10,1.65,-.65]
}
const width=Number(process.env.WIDTH||960), height=Number(process.env.HEIGHT||540)
const dir=resolve(process.env.OUT||'/tmp/water6/out')
const root=resolve(process.env.DIST||'/tmp/water6/dist')
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const errors=[], report=[]
try{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1})
  page.on('pageerror',e=>{errors.push(e);console.error(e)})
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}})
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
    if(!path.startsWith(root+'/')||url.host!=='water.test')return route.abort()
    await route.fulfill({path})
  })
  await mkdir(dir,{recursive:true})
  const hour=process.env.HOUR?'&hour='+process.env.HOUR:''
  await page.goto('http://water.test/?capture&quality='+(process.env.QUALITY||'low')+hour,{waitUntil:'commit'})
  await page.waitForFunction(()=>window.minase||document.querySelector('#error')?.textContent,null,{timeout:180000,polling:200})
  assert.ok(await page.evaluate(()=>!!window.minase),'Scene did not initialise')
  if(process.env.PRE){const r=await page.evaluate(process.env.PRE);if(r!==undefined)console.log("PRE",JSON.stringify(r))}
  await page.evaluate(g=>{window.__gain=g},process.env.HEAT||'6')
  // Helpers inside the page: luminance of the canvas, second differences.
  await page.evaluate(()=>{
    const c=document.createElement('canvas'), g=c.getContext('2d',{willReadFrequently:true})
    window.__luma=()=>{
      const src=window.minase.ctx.renderer.domElement
      c.width=src.width;c.height=src.height
      g.drawImage(src,0,0)
      const d=g.getImageData(0,0,c.width,c.height).data, out=new Float32Array(c.width*c.height)
      for(let i=0;i<out.length;i++)out[i]=.2126*d[i*4]+.7152*d[i*4+1]+.0722*d[i*4+2]
      return out
    }
    window.__seq={frames:[],heat:null}
    window.__push=()=>{
      const s=window.__seq, f=window.__luma()
      s.frames.push(f)
      if(s.frames.length>3)s.frames.shift()
      if(s.frames.length<3)return null
      const [a,b,cc]=s.frames
      if(!s.heat)s.heat=new Float32Array(f.length)
      const w=c.width,h=c.height, all=[], low=[]
      for(let i=0;i<f.length;i++){
        const v=Math.abs(a[i]-2*b[i]+cc[i])
        s.heat[i]+=v
        if((i&7)===0){all.push(v);if(i/w>h/2)low.push(v)}
      }
      const stat=x=>{x.sort((p,q)=>p-q);return{mean:+(x.reduce((p,q)=>p+q,0)/x.length).toFixed(3),p99:+x[Math.floor(x.length*.99)].toFixed(1)}}
      return{all:stat(all),lower:stat(low)}
    }
    window.__heat=(n,gain=6)=>{
      const s=window.__seq, w=c.width,h=c.height, img=g.createImageData(w,h)
      for(let i=0;i<w*h;i++){const v=Math.min(255,s.heat[i]/n*gain);img.data[i*4]=v;img.data[i*4+1]=v*.5;img.data[i*4+2]=0;img.data[i*4+3]=255}
      g.putImageData(img,0,0)
      const url=c.toDataURL('image/png')
      window.__seq={frames:[],heat:null}
      return url
    }
  })
  // A/B of alphaToCoverage on the rice cards and grove leaves (claude-e).
  // Needs a build whose materials set alphaToCoverage (the 第6回 trial, reverted
  // after this A/B showed no gain); with none, `ab:` compares a build to itself.
  // The targets are the Lambert materials built with alphaToCoverage (high
  // quality only; the impostors are ShaderMaterials and are left alone).
  // __mask() draws the same pose with the targets hidden; pixels that change
  // are the rice/leaf region (their own shadows are cast by separate depth
  // materials and stay).
  await page.evaluate(()=>{
    const list=new Set()
    window.minase.ctx.scene.traverse(o=>{for(const m of [].concat(o.material||[]))if(m.isMeshLambertMaterial&&m.alphaToCoverage)list.add(m)})
    window.__a2c=[...list]
    window.__setA2C=on=>{for(const m of window.__a2c){m.alphaToCoverage=on;m.needsUpdate=true}return window.__a2c.map(m=>m.name||m.type)}
    window.__hide=hidden=>{for(const m of window.__a2c)m.visible=!hidden}
  })
  // Called after the visible frame of `at`: keeps its luma and the region mask
  // of this pose under window.__ab[variant][f]. Hiding the leaves also moves
  // the auto exposure a little everywhere, so only large changes (>12 and
  // >20%) count as the region.
  const keep=async(at,variant)=>page.evaluate(([at,variant])=>{
    const m=window.minase, lit=window.__luma()
    window.__hide(true);m.view(...at);const bare=window.__luma();window.__hide(false)
    const mask=new Uint8Array(lit.length)
    for(let i=0;i<lit.length;i++){const d=Math.abs(lit[i]-bare[i]);mask[i]=d>12&&d>.2*Math.max(lit[i],bare[i])?1:0}
    ;((window.__ab||={})[variant]||=[]).push({lit,mask})
  },[at,variant])
  // Second differences on the union of both variants' masks over the three
  // frames, so on and off are measured on exactly the same pixels.
  const score=async()=>page.evaluate(()=>{
    const ab=window.__ab, out={}, n=ab.on.length
    const region=[]
    for(let f=1;f<n-1;f++){
      const u=new Uint8Array(ab.on[f].mask.length)
      for(const k of ['on','off'])for(const g of [f-1,f,f+1]){const mk=ab[k][g].mask;for(let i=0;i<u.length;i++)u[i]|=mk[i]}
      region.push(u)
    }
    for(const k of ['on','off']){
      const rows=[]
      for(let f=1;f<n-1;f++){
        const a=ab[k][f-1].lit,b=ab[k][f].lit,c=ab[k][f+1].lit,u=region[f-1],v=[]
        for(let i=0;i<b.length;i++)if(u[i])v.push(Math.abs(a[i]-2*b[i]+c[i]))
        v.sort((p,q)=>p-q)
        rows.push({frac:v.length/b.length,mean:v.reduce((p,q)=>p+q,0)/Math.max(1,v.length),
          p99:v.length?v[Math.floor(v.length*.99)]:0,pop:v.filter(x=>x>24).length/Math.max(1,v.length)})
      }
      const avg=key=>+(rows.reduce((q,r)=>q+r[key],0)/rows.length).toFixed(4)
      out[k]={frac:avg('frac'),mean:avg('mean'),p99:avg('p99'),pop:avg('pop'),rows:rows.map(r=>[+r.mean.toFixed(3),+r.pop.toFixed(4)])}
    }
    // Mask of the middle frame as an image (white = rice/leaf region).
    const c=document.createElement('canvas'),w=window.minase.ctx.renderer.domElement.width,h=window.minase.ctx.renderer.domElement.height
    c.width=w;c.height=h;const g=c.getContext('2d'),img=g.createImageData(w,h),u=region[Math.floor(region.length/2)]
    for(let i=0;i<w*h;i++){const x=u[i]*255;img.data[i*4]=img.data[i*4+1]=img.data[i*4+2]=x;img.data[i*4+3]=255}
    g.putImageData(img,0,0);out.mask=c.toDataURL('image/png')
    window.__ab=null
    return out
  })
  const save=async(name,url)=>writeFile(resolve(dir,name+'.png'),Buffer.from(url.split(',')[1],'base64'))
  const frame=async(fn,arg)=>page.evaluate(([fn,arg])=>{
    const t0=performance.now()
    const s=window.minase[fn](...arg)
    window.minase.ctx.renderer.getContext().finish()
    return {ms:Math.round(performance.now()-t0),triangles:s.triangles,draws:s.draws,passes:{...s.passes},position:s.position.map(v=>+v.toFixed(3))}
  },[fn,arg])
  for(const name of process.argv.slice(2)){
    const [kind,rest]=name.includes(':')?name.split(':'):['still',name]
    if(kind==='still'){
      const v=views[name]||name.split(',').map(Number)
      assert.ok(v.length>=4&&v.every(Number.isFinite),'Unknown shot '+name)
      await frame('view',v) // warm (shader compile, mirror)
      const s=await frame('view',v)
      await save(name,await page.evaluate(()=>window.minase.snapshot()))
      // MIRROR=river|rain: also save that reflection target (tone-mapped,
      // scaled so its mean sits at mid grey) and print its mean colour.
      if(process.env.MIRROR){
        const m=await page.evaluate(which=>{
          const {renderer,water}=window.minase.ctx, t=water[which].target, w=t.width,h=t.height
          const half=t.texture.type===1016, raw=half?new Uint16Array(w*h*4):new Float32Array(w*h*4)
          renderer.readRenderTargetPixels(t,0,0,w,h,raw)
          const f=half?v=>{const s=v>>15,e=(v>>10)&31,m=v&1023;return (s?-1:1)*(e?Math.pow(2,e-15)*(1+m/1024):Math.pow(2,-14)*m/1024)}:v=>v
          const px=new Float32Array(w*h*3);let sum=[0,0,0],n=0
          for(let i=0;i<w*h;i++)for(let k=0;k<3;k++){const v=f(raw[i*4+k]);px[i*3+k]=v;if(Number.isFinite(v)){sum[k]+=v;if(!k)n++}}
          const mean=sum.map(v=>v/n), g=.18/Math.max(1e-6,.2126*mean[0]+.7152*mean[1]+.0722*mean[2])
          const c=document.createElement('canvas');c.width=w;c.height=h
          const x=c.getContext('2d'), img=x.createImageData(w,h)
          for(let j=0;j<h;j++)for(let i=0;i<w;i++)for(let k=0;k<3;k++){const v=px[(i+(h-1-j)*w)*3+k]*g;img.data[(i+j*w)*4+k]=255*Math.pow(v/(1+v),1/2.2)}
          for(let i=0;i<w*h;i++)img.data[i*4+3]=255
          x.putImageData(img,0,0)
          return {url:c.toDataURL('image/png'),mean:mean.map(v=>+v.toPrecision(3))}
        },process.env.MIRROR)
        await save(name+'-mirror-'+process.env.MIRROR,m.url)
        s.mirrorMean=m.mean
      }
      console.log(name,JSON.stringify(s));report.push({name,...s})
      continue
    }
    const p=rest.split(',')
    const v=p.slice(0,4).map(Number)
    if(kind==='ab'){
      // ab:x,z,yaw,pitch,mode,amount,frames — alphaToCoverage on/off over the
      // same frozen-time sequence, measured only on the rice/leaf region.
      // mode move: eye slides `amount` m per frame (translation, has parallax);
      // mode turn: yaw changes `amount` rad per frame (rotation, no parallax,
      // the image moves almost uniformly); mode still: same pose (noise floor).
      const mode=p[4], amount=Number(p[5])||0, frames=Number(p[6])||12
      const tag='ab-'+mode+'-'+v.join('_')+'-'+amount
      const out={name:tag}
      for(const variant of (process.env.AB_ORDER||'on,off').split(',')){
        const names=await page.evaluate(on=>window.__setA2C(on),variant==='on')
        out.targets=names
        for(let f=0;f<frames;f++){
          const d=mode==='move'?amount*f:0
          const at=[v[0]-Math.sin(v[2])*d,v[1]-Math.cos(v[2])*d,v[2]+(mode==='turn'?amount*f:0),v[3],1]
          if(f===0)await frame('view',at) // compile the variant
          await frame('view',at)
          if(f<3||process.env.ALL_FRAMES)await save(tag+'-'+variant+'-'+String(f).padStart(2,'0'),await page.evaluate(()=>window.minase.snapshot()))
          await keep(at,variant)
        }
      }
      const sc=await score()
      await save(tag+'-mask',sc.mask);delete sc.mask
      Object.assign(out,sc)
      if(out.on&&out.off)out.ratio={mean:+(out.on.mean/out.off.mean).toFixed(3),pop:+(out.on.pop/Math.max(1e-6,out.off.pop)).toFixed(3)}
      console.log(tag,JSON.stringify({...out,on:{...out.on,rows:undefined},off:{...out.off,rows:undefined}}));report.push(out)
      await page.evaluate(()=>window.__setA2C(true))
      continue
    }
    if(kind==='move'){
      // Time frozen at t=1 s, the eye slides forward `step` m per frame: smooth
      // content changes little and linearly; aliasing and pops do not.
      const step=Number(p[4])||.02, frames=Number(p[5])||16
      const tag='move-'+v.join('_')
      const metrics=[]
      let s
      for(let f=0;f<frames;f++){
        const d=step*f, at=[v[0]-Math.sin(v[2])*d,v[1]-Math.cos(v[2])*d,v[2],v[3],1]
        s=await frame('view',at)
        const m=await page.evaluate(()=>window.__push())
        if(m)metrics.push(m)
        if(f<3||process.env.ALL_FRAMES)await save(tag+'-'+String(f).padStart(2,'0'),await page.evaluate(()=>window.minase.snapshot()))
      }
      await save(tag+'-heat',await page.evaluate(n=>window.__heat(n,Number(window.__gain||6)),metrics.length))
      const avg=(x,f)=>+(x.reduce((p,q)=>p+f(q),0)/x.length).toFixed(3)
      const out={name:tag,triangles:s.triangles,passes:s.passes,
        flicker:{mean:avg(metrics,m=>m.all.mean),p99:avg(metrics,m=>m.all.p99),lowerMean:avg(metrics,m=>m.lower.mean),lowerP99:avg(metrics,m=>m.lower.p99)}}
      console.log(tag,JSON.stringify(out));report.push(out)
      continue
    }
    const keys=kind==='walk'?p[4]:''
    const frames=Number(kind==='walk'?p[5]:p[4])||24
    const dt=Number(kind==='walk'?p[6]:p[5])||1/30
    const tag=kind+'-'+v.join('_')+(keys?'-'+keys:'')
    await page.evaluate(v=>{const m=window.minase;m.view(...v);for(let i=0;i<300;i++)m.ctx.flow.step();for(let i=0;i<4;i++)m.advance(1/30)},v)
    for(const k of keys)await page.keyboard.down(k)
    const ms=[],metrics=[]
    let s
    for(let f=0;f<frames;f++){
      s=await frame('advance',[dt])
      ms.push(s.ms)
      const m=await page.evaluate(()=>window.__push())
      if(m)metrics.push(m)
      if(f<6||process.env.ALL_FRAMES)await save(tag+'-'+String(f).padStart(2,'0'),await page.evaluate(()=>window.minase.snapshot()))
    }
    for(const k of keys)await page.keyboard.up(k)
    await save(tag+'-heat',await page.evaluate(n=>window.__heat(n,Number(window.__gain||6)),metrics.length))
    const avg=(x,f)=>+(x.reduce((p,q)=>p+f(q),0)/x.length).toFixed(3)
    const out={name:tag,ms:Math.round(ms.slice(2).reduce((a,b)=>a+b,0)/(ms.length-2)),triangles:s.triangles,passes:s.passes,
      flicker:{mean:avg(metrics,m=>m.all.mean),p99:avg(metrics,m=>m.all.p99),lowerMean:avg(metrics,m=>m.lower.mean),lowerP99:avg(metrics,m=>m.lower.p99)},end:s.position}
    console.log(tag,JSON.stringify(out));report.push(out)
  }
  await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,1))
  assert.equal(errors.length,0,'Errors were logged by Chromium')
}finally{
  await browser.close()
}
