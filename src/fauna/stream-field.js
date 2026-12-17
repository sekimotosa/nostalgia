import * as T from 'three'
import { clamp, ground, riverX, waterLine, overBridge } from '../land.js'
import { dx as cell, columns, rows, originZ, halfWidth, tick } from '../water/channel.js'
import { sunDirection } from '../render/sky.js'
import { onSun } from '../render/time-of-day.js'

// A finer grid on the same river-following strip as the fluid solver. It holds
// the bed, the tops of the stones actually in the scene, and two clearance maps:
// how far a point is from anything a fish (or a strider on the film) can't pass.
const step=.06, span=2.88, z0=-30, z1=42
const across=Math.round(span*2/step)+1, along=Math.round((z1-z0)/step)+1
const stones=/^(中州|水ノ瀬橋)/

// Sunlight refracted into the water. Shadows on the bed fall this far
// sideways for every metre of water between the caster and the bed.
export const sunShift=new T.Vector2()
function aim(){
  const sunBelow=Math.hypot(sunDirection.x,sunDirection.z)/1.333
  sunShift.set(-sunDirection.x,-sunDirection.z).normalize().multiplyScalar(sunBelow/Math.sqrt(1-sunBelow*sunBelow))
}
aim()
onSun(aim)

export function streamField(ctx) {
  const n=across*along
  const floor=new Float32Array(n), top=new Float32Array(n).fill(-9), bed=new Float32Array(n)
  for(let j=0;j<along;j++){
    const z=z0+j*step, c=riverX(z)-span
    for(let i=0;i<across;i++)bed[i+j*across]=floor[i+j*across]=ground(c+i*step,z)
  }
  // Rasterise every stone triangle's footprint with its highest point. Coarse,
  // conservative, and it follows whatever bridge.js actually placed.
  ctx.scene.updateMatrixWorld()
  const v=new T.Vector3()
  ctx.scene.traverse(mesh=>{
    if(!mesh.isMesh || mesh.isInstancedMesh || !stones.test(mesh.name))return
    const pos=mesh.geometry.attributes.position, idx=mesh.geometry.index
    const world=new Float32Array(pos.count*3)
    for(let k=0;k<pos.count;k++){
      v.fromBufferAttribute(pos,k).applyMatrix4(mesh.matrixWorld)
      world[k*3]=v.x-riverX(v.z); world[k*3+1]=v.y; world[k*3+2]=v.z
    }
    const count=idx?idx.count:pos.count
    for(let t=0;t<count;t+=3){
      let a=1e9,b=-1e9,c=1e9,d=-1e9,lo=1e9,hi=-1e9
      for(let e=0;e<3;e++){
        const k=(idx?idx.getX(t+e):t+e)*3
        a=Math.min(a,world[k]); b=Math.max(b,world[k])
        c=Math.min(c,world[k+2]); d=Math.max(d,world[k+2])
        lo=Math.min(lo,world[k+1]); hi=Math.max(hi,world[k+1])
      }
      if(b-a>1||d-c>1||d<z0||c>z1||lo>waterLine(c)+.4)continue
      const i0=Math.max(0,Math.floor((a+span)/step)), i1=Math.min(across-1,Math.ceil((b+span)/step))
      const j0=Math.max(0,Math.floor((c-z0)/step)), j1=Math.min(along-1,Math.ceil((d-z0)/step))
      for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
        const k=i+j*across
        if(hi>top[k])top[k]=hi
      }
    }
  })
  const fishBlocked=new Uint8Array(n), skateBlocked=new Uint8Array(n)
  for(let k=0;k<n;k++){
    const surface=waterLine(z0+Math.floor(k/across)*step)
    skateBlocked[k]=surface-floor[k]<.012 || top[k]>surface-.006
    if(top[k]>floor[k])floor[k]=top[k]
    fishBlocked[k]=surface-floor[k]<.055
  }
  const room=chamfer(fishBlocked), skate=chamfer(skateBlocked)

  function lookup(a,x,z){
    const fj=clamp((z-z0)/step,0,along-1.001), fi=clamp((x-riverX(z)+span)/step,0,across-1.001)
    const i=fi|0, j=fj|0, s=fi-i, t=fj-j, k=i+j*across
    return (a[k]*(1-s)+a[k+1]*s)*(1-t)+(a[k+across]*(1-s)+a[k+across+1]*s)*t
  }
  function slope(a,x,z,out){
    const e=step*.75
    out.x=(lookup(a,x+e,z)-lookup(a,x-e,z))/(2*e)
    out.y=(lookup(a,x,z+e)-lookup(a,x,z-e))/(2*e)
    return out
  }
  const {ux,uz}=ctx.flow, scale=cell/tick
  function flow(x,z,out){
    const fj=clamp((z-originZ)/cell,0,rows-1.001), fi=clamp((x-riverX(z)+halfWidth)/cell,0,columns-1.001)
    const i=fi|0, j=fj|0, s=fi-i, t=fj-j, k=i+j*columns, m=k+columns
    out.x=scale*((ux[k]*(1-s)+ux[k+1]*s)*(1-t)+(ux[m]*(1-s)+ux[m+1]*s)*t)
    out.y=scale*((uz[k]*(1-s)+uz[k+1]*s)*(1-t)+(uz[m]*(1-s)+uz[m+1]*s)*t)
    return out
  }
  // The bridge deck shades the bed beneath it, where no small shadow can show.
  const shaded=(x,y,z)=>{
    const rise=(.06-y)/sunDirection.y
    return overBridge(x+sunDirection.x*rise,z+sunDirection.z*rise)
  }
  return {
    floor:(x,z)=>lookup(floor,x,z), room:(x,z)=>lookup(room,x,z), skate:(x,z)=>lookup(skate,x,z),
    bedSlope:(x,z,o)=>slope(bed,x,z,o), roomSlope:(x,z,o)=>slope(room,x,z,o), skateSlope:(x,z,o)=>slope(skate,x,z,o),
    flow, shaded, inside:(x,z)=>z>z0+.5&&z<z1-.5&&Math.abs(x-riverX(z))<span-.2
  }
}

// Two-pass chamfer distance in metres to the nearest blocked cell.
function chamfer(blocked){
  const d=new Float32Array(blocked.length), a=step, b=step*Math.SQRT2
  for(let k=0;k<d.length;k++)d[k]=blocked[k]?0:1e4
  for(let j=1;j<along;j++)for(let i=1;i<across-1;i++){
    const k=i+j*across, u=k-across
    d[k]=Math.min(d[k],d[k-1]+a,d[u]+a,d[u-1]+b,d[u+1]+b)
  }
  for(let j=along-2;j>=0;j--)for(let i=across-2;i>0;i--){
    const k=i+j*across, u=k+across
    d[k]=Math.min(d[k],d[k+1]+a,d[u]+a,d[u-1]+b,d[u+1]+b)
  }
  return d
}
