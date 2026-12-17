import { clamp, smooth, ground, riverX, riverRadius, waterLine, waterSlope } from '../land.js'

// A D2Q9 lattice-Boltzmann solver on a strip following the course of the river.
// All lengths and speeds in the API use SI units. Within each cell velocities
// are converted to lattice sites per tick and the equilibrium density is one.
export const dx=.16, tick=.036, columns=35, rows=891
export const halfWidth=dx*(columns-1)/2, originZ=-dx*(rows-1)/2
const count=columns*rows
const cx=[0,1,0,-1,0,1,-1,-1,1], cz=[0,0,1,0,-1,1,1,-1,-1]
const opposite=[0,3,4,1,2,7,8,5,6]
const wt=[4/9,1/9,1/9,1/9,1/9,1/36,1/36,1/36,1/36]
const relaxation=1/.716
const drive=9.81*waterSlope*tick*tick/dx
const index=(i,j)=>i+columns*j
const eq=(q,density,u,v)=> {
  const e=cx[q]*u+cz[q]*v
  return wt[q]*density*(1+3*e+4.5*e*e-1.5*(u*u+v*v))
}

export const boulders = [
  [-.77, 17, .39], [.12, 16.63, .22], [1.58, 17.14, .49], [-1.46, 14.16, .22],
  [-1.21, 10.46, .27], [.83, 8.61, .33], [-.01, 6.76, .22], [.61, 5.33, .15],
  [-1.21, 4.83, .33], [-.47, 3.37, .19], [1.46, 3.62, .35], [-1.47, 2.78, .21],
  [-.33,-3.33,.27], [.67,-3.44,.37], [1.52,-6.7,.38], [-.8,-8.7,.2],
  [.85,-12.24,.3], [-.4,-21.89,.22], [1.32,28.62,.35], [-.72,32.75,.42]
]
function obstructed(x,z) {
  return boulders.some(([sx,sz,r])=>Math.abs(sz-z)<r && (x-sx)**2+(z-sz)**2 < r*r*.82)
}
// The lattice is sheared to follow the course: a step along a row is a step
// in x, a step along a column is (riverX'(z), 1). World velocity adds the shear.
const shear=Float32Array.from({length:rows},(_,j)=>{const z=originZ+j*dx;return (riverX(z+.05)-riverX(z-.05))/.1})

// Save just the populations and foam *before* the final warm-up tick. That
// tick reconstructs velocity, head and streamlines without storing them in
// the download. Banks, rocks and the live solver use the same code as in dev.
const settle=92, froth=260
export const riverBytes=count*10*Float32Array.BYTES_PER_ELEMENT

function settleChannel(){
  const flow=createChannel()
  for(let i=0;i<settle;i++)flow.step()
  for(let i=1;i<froth;i++){flow.step();flow.surface(tick)}
  return flow
}

export function bakeChannel(){
  const flow=settleChannel()
  const data=new Float32Array(count*10)
  data.set(flow.populations)
  data.set(flow.foam,count*9)
  return new Uint8Array(data.buffer)
}

export function warmChannel(checkpoint){
  const flow=checkpoint ? createChannel(checkpoint) : settleChannel()
  flow.step()
  flow.surface(tick)
  return flow
}

export function createChannel(checkpoint) {
  let current=new Float32Array(count*9), next=new Float32Array(count*9)
  const dry=new Uint8Array(count), friction=new Float32Array(count)
  // Moving obstacles (a wading child's legs): a porous drag towards the leg's
  // own velocity on the cells a disc covers, softened at its rim so a leg
  // smaller than a cell still sweeps smoothly through the lattice.
  const drag=new Float32Array(count), dragU=new Float32Array(count), dragV=new Float32Array(count)
  let touched=[], legs=[]
  const ux=new Float32Array(count), uz=new Float32Array(count), head=new Float32Array(count)
  const rgba=new Uint8Array(count*4)
  // The visible surface: foam carried by the current (a scalar advected
  // semi-Lagrangian on the lattice, fed where the water tears round stones,
  // over shallow riffles, in eddies and round legs) and the stream function
  // across each row, so foam lines can follow the streamlines.
  let foam=new Float32Array(count), spare=new Float32Array(count)
  const psi=new Float32Array(count), rim=new Float32Array(count), riffle=new Float32Array(count)
  const surfaceRGBA=new Uint8Array(count*4)
  const link=new Int32Array(count*9)
  let time=0
  for(let j=0;j<rows;j++){
    const z=originZ+j*dx, center=riverX(z), w=riverRadius(z)
    for(let i=0;i<columns;i++){
      const x=i*dx-halfWidth
      const k=index(i,j), depth=waterLine(z)-ground(x+center,z)
      dry[k]=Number(depth<.014 || obstructed(x,z) || !i || i===columns-1)
      friction[k]=.0035+.018*Math.pow(1-clamp(depth/.27),2)
      riffle[k]=dry[k]?0:clamp((.16-depth)/.1)
      uz[k]=dry[k]?0:.071*clamp(1-Math.pow(x/w,4))
      head[k]=1
      for(let q=0;q<9;q++)current[k*9+q]=eq(q,1,0,uz[k])
    }
  }
  if(checkpoint){
    // After 351 swaps, the original array is the scratch buffer. In
    // particular the dry cells in it have never been overwritten.
    ;[current,next]=[next,current]
    const data=new Float32Array(checkpoint)
    current.set(data.subarray(0,count*9))
    foam.set(data.subarray(count*9))
    // Retain the accumulated solver clock exactly (pulse / wake phase).
    for(let i=1;i<settle+froth;i++)time+=tick
  }
  // Precompute no-slip bounce-back links once. The two ends of the strip are
  // open reservoirs and have their own inlet and outlet boundary conditions.
  for(let j=1;j<rows-1;j++)for(let i=1;i<columns-1;i++){
    const k=index(i,j)
    if(dry[k]) continue
    for(let q=0;q<9;q++){
      const neighbor=k+cx[q]+cz[q]*columns
      link[k*9+q]=dry[neighbor]?k*9+opposite[q]:neighbor*9+q
    }
  }
  // Wet cells that touch a boulder shed foam into the current.
  for(let j=1;j<rows-1;j++)for(let i=1;i<columns-1;i++){
    const k=index(i,j)
    if(dry[k])continue
    for(let q=1;q<9;q++){
      const n=k+cx[q]+cz[q]*columns, z=originZ+(j+cz[q])*dx
      if(dry[n]&&obstructed((i+cx[q])*dx-halfWidth,z))rim[k]=Math.max(rim[k],q<5?1:.7)
    }
  }
  // list: [{x, z, u, v, r}] in metres and m/s, or [] when nobody is in the water.
  function wade(list){ legs=list }
  function stamp(){
    for(const k of touched)drag[k]=0
    touched=[]
    for(const {x,z,u,v,r} of legs){
      const j0=Math.round((z-originZ)/dx)
      for(let j=Math.max(1,j0-2);j<=Math.min(rows-2,j0+2);j++){
        const cz=originZ+j*dx, c=riverX(cz)-halfWidth
        for(let i=Math.max(1,Math.round((x-c)/dx)-2),i1=Math.min(columns-2,i+4);i<=i1;i++){
          const k=index(i,j), d=Math.hypot(c+i*dx-x,cz-z)
          const cover=clamp((r+dx*.6-d)/(dx*.9))
          if(dry[k]||cover<=0)continue
          if(!drag[k])touched.push(k)
          // Lateral wobble at a Strouhal-like rate sheds a meandering wake.
          const wobble=.012*Math.sin(time*2.3+x*7)
          drag[k]=Math.min(1.25,drag[k]+1.25*cover)
          dragU[k]=clamp(u*tick/dx+wobble,-.1,.1)
          dragV[k]=clamp(v*tick/dx,-.1,.1)
        }
      }
    }
  }
  function step() {
    const end=count-columns
    stamp()
    for(let k=columns;k<end;k++){
      if(dry[k])continue
      const p=k*9
      const f0=current[p],f1=current[p+1],f2=current[p+2],f3=current[p+3],f4=current[p+4]
      const f5=current[p+5],f6=current[p+6],f7=current[p+7],f8=current[p+8]
      const rho=f0+f1+f2+f3+f4+f5+f6+f7+f8
      const u=(f1-f3+f5-f6-f7+f8)/rho
      const v=(f2-f4+f5+f6-f7-f8)/rho
      // Bed shear counteracts downhill gravity, especially in shallow water.
      let ax=-u*friction[k], az=drive-v*friction[k]
      const d=drag[k]
      if(d){ax+=d*(dragU[k]-u);az+=d*(dragV[k]-v)-drive}
      const su=u+ax/relaxation, sv=v+az/relaxation
      const base=1-1.5*(su*su+sv*sv)
      ux[k]=u+ax*.5
      uz[k]=v+az*.5
      head[k]=rho
      for(let q=0;q<9;q++){
        const e=cx[q]*su+cz[q]*sv
        const equilibrium=wt[q]*rho*(base+3*e+4.5*e*e)
        const old=current[p+q]
        next[link[p+q]]=old+relaxation*(equilibrium-old)
      }
    }
    for(let i=1;i<columns-1;i++){
      // Pin the free surface at both ends. Let the velocity adapt to the
      // local cross section so a narrowing cannot increase total mass forever.
      const a=columns+i, b=end-columns+i
      const pulse=.0028*Math.sin(time*1.5+i*.29)
      for(let q=0;q<9;q++){
        if(!dry[a] && cz[q]===1)next[a*9+q]=eq(q,1.003,0,clamp(uz[a]+pulse,.02,.086))
        if(!dry[b] && cz[q]===-1)next[b*9+q]=eq(q,1,ux[b],clamp(uz[b],.02,.1))
      }
    }
    const tmp=current; current=next; next=tmp
    time+=tick
  }
  function encode(){
    for(let k=columns;k<count-columns;k++){
      if(dry[k]) continue
      const vorticity=Math.abs((uz[k+1]-uz[k-1])-(ux[k+columns]-ux[k-columns]))
      rgba[k*4]=clamp(128+ux[k]*998,1,255)
      rgba[k*4+1]=clamp(128+uz[k]*998,1,255)
      rgba[k*4+2]=clamp(128+(head[k]-1)*1490,0,255)
      rgba[k*4+3]=clamp(vorticity*2832,0,255)
    }
    return rgba
  }
  // Advance the foam by dt seconds and refresh the stream function.
  function surface(dt){
    const n=dt/tick, keep=Math.exp(-dt/14), w=columns
    for(let j=1;j<rows-1;j++){
      let sum=0
      for(let i=1;i<w-1;i++){
        const k=index(i,j)
        if(dry[k]){spare[k]=0;psi[k]=sum;continue}
        const u=ux[k], v=uz[k]
        // Back-trace one interval and interpolate the old foam.
        const bi=clamp(i-u*n,0,w-1.001), bj=clamp(j-v*n,0,rows-1.001)
        const i0=bi|0, j0=bj|0, s=bi-i0, t=bj-j0, a=i0+j0*w
        const old=(foam[a]*(1-s)+foam[a+1]*s)*(1-t)+(foam[a+w]*(1-s)+foam[a+w+1]*s)*t
        const speed=Math.hypot(u,v)*dx/tick
        const vort=Math.abs((uz[k+1]-uz[k-1])-(ux[k+w]-ux[k-w]))*11.1
        const source=rim[k]*smooth(.04,.24,speed)*2.2+riffle[k]*smooth(.12,.32,speed)*.4+
          smooth(.5,1,vort)*.5+drag[k]*1.6
        spare[k]=Math.min(1.4,old*keep+source*dt)
        sum+=v
        psi[k]=sum-v*.5
      }
      // Normalise by the flux through the row: 0 at the left bank, 1 at the right.
      const total=sum>.05?1/sum:0
      for(let i=0;i<w;i++){const k=index(i,j);psi[k]=total?clamp(psi[k]*total):i/(w-1)}
    }
    const tmp=foam; foam=spare; spare=tmp
  }
  // World velocity (m/s, x200 around 128), foam, stream function.
  function encodeSurface(){
    const scale=dx/tick*200
    for(let k=columns;k<count-columns;k++){
      const o=k*4, j=(k/columns)|0
      if(dry[k]){surfaceRGBA[o]=surfaceRGBA[o+1]=128;surfaceRGBA[o+2]=0;surfaceRGBA[o+3]=psi[k]*255;continue}
      surfaceRGBA[o]=clamp(128+(ux[k]+shear[j]*uz[k])*scale,0,255)
      surfaceRGBA[o+1]=clamp(128+uz[k]*scale,0,255)
      surfaceRGBA[o+2]=clamp(foam[k]*182,0,255)
      surfaceRGBA[o+3]=psi[k]*255
    }
    return surfaceRGBA
  }
  // Bilinear world velocity in m/s at (x, z); out = {x, y} (y is along z).
  function velocity(x,z,out={x:0,y:0}){
    const fj=clamp((z-originZ)/dx,0,rows-1.001), fi=clamp((x-riverX(z)+halfWidth)/dx,0,columns-1.001)
    const i=fi|0, j=fj|0, s=fi-i, t=fj-j, k=i+j*columns, m=k+columns, scale=dx/tick
    const u=(ux[k]*(1-s)+ux[k+1]*s)*(1-t)+(ux[m]*(1-s)+ux[m+1]*s)*t
    const v=(uz[k]*(1-s)+uz[k+1]*s)*(1-t)+(uz[m]*(1-s)+uz[m+1]*s)*t
    out.x=(u+shear[j]*v)*scale
    out.y=v*scale
    return out
  }
  function sample(x,z){
    const i=clamp(Math.round((x-riverX(z)+halfWidth)/dx),0,columns-1)
    const j=clamp(Math.round((z-originZ)/dx),0,rows-1)
    const k=index(i,j)
    return {u:ux[k]*dx/tick,v:uz[k]*dx/tick,density:head[k],solid:!!dry[k]}
  }
  return {step,encode,surface,encodeSurface,sample,velocity,wade,dry,ux,uz,head,
    get populations(){return current}, get foam(){return foam}, get time(){return time}}
}
