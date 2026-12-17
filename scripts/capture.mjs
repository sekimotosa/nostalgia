import { inspectBuffers } from './buffers.mjs'
// Load only the production build. Playwright fulfils every request from disk,
// so a test can never silently depend on a CDN, internet access, or a dev server.
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'

const args = process.argv.slice(2)
const tests = {
  feet:[0,11,0,-1.47], shadow:[6.5,0,-.95,-1.16],
  start:[0,22,.06,.044], sky:[.8,14,-.24,.37,20], noon:[1,12,2.18,1.01,71],
  lane:[-.7,11.4,.21,.02], verge:[.34,16,-1.14,-.17], river:[3.27,7,-.81,-.39],
  bridge:[6.7,.8,-2.97,-.19], stream:[6.6,-.94,.09,-.23], mirror:[.5,1.45,-.465,.266],
  farmhouse:[-5.55,2.42,.47,.12], yard:[-8.26,-3.92,.52,.16],
  truck:[-2.01,-1.59,.55,-.073], wall:[-.67,-9.42,.74,.025],
  shop:[16.1,-1.36,-.46,.15], reverse:[-.42,7.7,3.02,.045], path:[.89,33,.11,.039]
}
const width=Number(process.env.WIDTH||960), height=Number(process.env.HEIGHT||540)
const dir=resolve(process.env.OUT||'test-results')
const single=process.env.SINGLE_PROCESS==='1'
const flags=['--enable-unsafe-swiftshader']
if(single)flags.push('--disable-threaded-compositing','--single-process','--no-zygote','--in-process-gpu','--use-angle=swiftshader')
const browser=await chromium.launch({args:flags})
const errors=[]
try{
  const page=await browser.newPage({viewport:{width,height}, deviceScaleFactor:1})
  page.on('pageerror',e=>{errors.push(e);console.error(e)})
  page.on('console',m=>{
    if(m.type()==='error')errors.push(m.text())
    if(!m.text().includes('GPU stall'))console.log(m.type(),m.text().slice(0,3900))
  })
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    const root=resolve(process.env.DIST||'dist')
    const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
    if(!path.startsWith(root+'/')||url.host!=='minase.test')return route.abort()
    try{await route.fulfill({path})}catch(err){errors.push(err);console.error(path,err);await route.abort()}
  })
  await mkdir(dir,{recursive:true})
  const quality=process.env.QUALITY||'low'
  console.time('load')
  await page.goto('http://minase.test/?capture&quality='+quality,{waitUntil:'commit'})
  await page.waitForFunction(()=>window.minase||document.querySelector('#error')?.textContent,null,{timeout:120000,polling:150})
  assert.ok(await page.evaluate(()=>!!window.minase), 'Scene did not initialise')
  console.timeEnd('load')
  // PRE: optional JS run in the page before the shots (debug switches).
  if(process.env.PRE)await page.evaluate(process.env.PRE)
  let suffix=''
  async function shot(name, stats) {
    name+=suffix
    const data=await page.evaluate(()=>window.minase.snapshot())
    await writeFile(resolve(dir,name+'.png'),Buffer.from(data.split(',')[1],'base64'))
    console.log(name,JSON.stringify(stats))
    if(process.env.BUFFERS)await inspectBuffers(page,dir,name,process.env.BUFFERS)
    // POST: optional JS evaluated after each shot; its result is printed.
    if(process.env.POST)console.log(name,'post',JSON.stringify(await page.evaluate(process.env.POST)))
  }
  for(let name of args.length?args:['start','lane','river','bridge','farmhouse','mirror','truck','reverse']){
    const label=name
    console.time(label)
    // name@hours: set the clock first (e.g. start@17.5); the file keeps the
    // suffix. The clock stays set, so later shots without @ keep it in their name.
    if(name.includes('@')){
      const [base,hours]=name.split('@')
      assert.ok(Number.isFinite(Number(hours)),'Bad hours in '+name)
      await page.evaluate(h=>window.minase.setHours(h),Number(hours))
      name=base; suffix='@'+hours
    }
    if(name==='stride'){
      await page.evaluate(()=>window.minase.view(6.5,0,-.95,-1.34))
      for(const key of ['w','s','d','a']){
        await page.keyboard.down(key)
        const frame=await page.evaluate(()=>window.minase.advance(.58))
        await page.keyboard.up(key)
        await shot('stride-'+key,frame)
        await page.evaluate(()=>window.minase.advance(.32))
      }
    }else if(name==='walk'){
      const start=await page.evaluate(()=>window.minase.view(0,22,0,0))
      await page.keyboard.down('w')
      for(let n=0;n<3;n++)await page.evaluate(()=>window.minase.step(1.05))
      await page.keyboard.up('w')
      const end=await page.evaluate(()=>window.minase.advance(.23))
      assert.ok(end.position[2]<start.position[2]-5)
      await shot(name,end)
    }else if(name==='splash'){
      // Back into the puddle at z=8.3, looking at the rings the feet left.
      await page.evaluate(()=>window.minase.view(-1.3,9.6,Math.PI,-.62))
      await page.keyboard.down('s')
      await page.evaluate(()=>window.minase.step(1.3))
      await page.keyboard.up('s')
      await shot(name,await page.evaluate(()=>window.minase.advance(.12)))
    }else if(name==='wade'){
      // From the left bank into the stream at z=7.5, then a few slow steps
      // looking down at the legs, the wake, the rings and the caustics.
      await page.evaluate(()=>window.minase.view(4.05,7.5,-Math.PI/2,-1.2))
      await page.keyboard.down('w')
      await page.evaluate(()=>window.minase.step(1.5))
      await page.keyboard.up('w')
      const mid=await page.evaluate(()=>{const m=window.minase;m.advance(1/30);for(let i=0;i<400;i++)m.ctx.flow.step();return m.advance(1/30)})
      console.log('wade mid',JSON.stringify(mid.position))
      await page.keyboard.down('w')
      let end
      for(let n=0;n<10;n++)end=await page.evaluate(()=>window.minase.advance(1/15))
      await page.keyboard.up('w')
      await shot(name,end)
    }else if(name.startsWith('settle:')){
      // Stand at a spot (in the stream) long enough for the wake to form.
      const view=name.slice(7).split(',').map(Number)
      const end=await page.evaluate(p=>{const m=window.minase;m.view(...p);for(let i=0;i<450;i++)m.ctx.flow.step();for(let i=0;i<5;i++)m.advance(1/30);return m.advance(1/30)},view)
      await shot('settle-'+view.slice(0,4).join('_'),end)
    }else if(name.startsWith('seq:')){
      // Motion check: settle the flow, then `frames` frames `dt` s apart
      // (each frame steps the real loop in slices of at most 0.1 s).
      // seq:x,z,yaw,pitch[,frames[,dt[,seconds]]] -> seq-<view>-NN.png
      const [x,z,yaw,pitch,frames=6,dt=.25,seconds=0]=name.slice(4).split(',').map(Number)
      await page.evaluate(p=>{const m=window.minase;m.view(...p);for(let i=0;i<450;i++)m.ctx.flow.step();for(let i=0;i<5;i++)m.advance(1/30)},[x,z,yaw,pitch,seconds])
      const tag='seq-'+[x,z,yaw,pitch].join('_')
      for(let f=0;f<frames;f++){
        const stats=await page.evaluate(d=>{const m=window.minase;let s;for(let left=d;left>1e-6;left-=.1)s=m.advance(Math.min(.1,left));return s},dt)
        await shot(tag+'-'+String(f).padStart(2,'0'),stats)
      }
    }else{
      const view=tests[name] || name.split(',').map(Number)
      assert.ok(view.length>=4&&view.every(Number.isFinite),'Unknown shot '+name)
      await shot(name, await page.evaluate(p=>window.minase.view(...p), view))
    }
    console.timeEnd(label)
  }
  assert.equal(errors.length,0,'Errors were logged by Chromium')
}finally{
  await browser.close()
}
