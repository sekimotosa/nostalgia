import * as T from 'three'
import { clamp } from '../land.js'

// Bake the diffuse sky occluded near a building, trunk or boulder into a
// single-channel ground texture. Unlike a projected quad this follows the
// terrain, works in the planar mirrors and needs no extra render passes.
export const groundSpan=160

export function bakeContact(shapes,size=2048){
  const texels=new Uint8Array(size*size)
  const scale=size/groundSpan, center=size/2
  for(const {x,z,w,d,angle=0,strength=.55,falloff=.5,round=false} of shapes){
    const s=Math.sin(angle), c=Math.cos(angle)
    const rx=w*.5, rz=d*.5
    const bx=Math.abs(c)*rx+Math.abs(s)*rz+falloff, bz=Math.abs(s)*rx+Math.abs(c)*rz+falloff
    const i0=Math.max(1,Math.floor((x-bx)*scale+center)), i1=Math.min(size-2,Math.ceil((x+bx)*scale+center))
    const j0=Math.max(1,Math.floor((z-bz)*scale+center)), j1=Math.min(size-2,Math.ceil((z+bz)*scale+center))
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const dx=(i+.5-center)/scale-x, dz=(j+.5-center)/scale-z
      const u=Math.abs(c*dx-s*dz), v=Math.abs(s*dx+c*dz)
      const dist=round?Math.max(0,Math.sqrt(u*u+v*v)-rx):
        Math.sqrt(Math.max(0,u-rx)**2+Math.max(0,v-rz)**2)
      const f=1-clamp(dist/falloff)
      const k=j*size+i
      // Combine overlapping parts of the same house without dark seams.
      texels[k]=Math.max(texels[k],Math.round(255*strength*f*f))
    }
  }
  return texels
}

export function groundContact(ctx){
  const shapes=ctx.footprints.slice()
  for(const {x,z,radius} of ctx.trunks){
    shapes.push({x,z,w:2*radius,d:2*radius,round:true,falloff:.36+radius*1.8,strength:.66})
  }
  const size=ctx.low?2048:3072
  const map=new T.DataTexture(bakeContact(shapes,size),size,size,T.RedFormat)
  map.name='地面の接地影'
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  return map
}
