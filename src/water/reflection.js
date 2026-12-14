import { reflecting } from '../render/layers.js'
import * as T from 'three'

// Reflect an eye, view vector and up vector in an arbitrary water plane.
// Oblique near-plane clipping (Eric Lengyel) excludes the river bed and the
// underside of each bank from the reflected image.
export function reflectedView(camera, plane, reflected, vp) {
  const n=plane.normal
  reflected.position.copy(camera.position).addScaledVector(n,-2*plane.distanceToPoint(camera.position))
  reflected.up.set(0,1,0).applyQuaternion(camera.quaternion).reflect(n)
  const look=camera.getWorldDirection(new T.Vector3()).reflect(n)
  reflected.lookAt(look.add(reflected.position))
  reflected.updateMatrixWorld()
  reflected.projectionMatrix.copy(camera.projectionMatrix)
  // Leave a small guard band for the ripples at the edge of the frame.
  const p=reflected.projectionMatrix.elements
  p[0]*=.946
  p[5]*=.946
  const oblique = plane.clone().applyMatrix4(reflected.matrixWorldInverse)
  const v=new T.Vector4(...oblique.normal.toArray(),oblique.constant)
  const q=new T.Vector4((Math.sign(v.x)+p[8])/p[0],(Math.sign(v.y)+p[9])/p[5],-1,(1+p[10])/p[14])
  v.multiplyScalar(2/v.dot(q))
  p[2]=v.x
  p[6]=v.y
  p[10]=v.z+1
  p[14]=v.w
  reflected.projectionMatrixInverse.copy(reflected.projectionMatrix).invert()
  vp.multiplyMatrices(reflected.projectionMatrix,reflected.matrixWorldInverse)
}

export function reflection(ctx, plane, scale) {
  const {renderer, scene, camera}=ctx
  const target=new T.WebGLRenderTarget(1,1,{type:ctx.hdrType})
  const reflected=camera.clone()
  reflecting(reflected)
  const matrix=new T.Matrix4()
  let last=-Infinity, lastWidth=0, lastHeight=0
  const position=new T.Vector3(), rotation=new T.Quaternion()
  const draw=(t, boxes, margin)=>{
    const {width,height}=renderer.domElement
    if(width===lastWidth && height===lastHeight && t>=last && t-last<.14 && rotation.angleTo(camera.quaternion)<.001 &&
      position.distanceToSquared(camera.position)<.000045)return
    lastWidth=width;lastHeight=height
    target.setSize(Math.max(96,Math.ceil(width*scale)),Math.max(64,Math.ceil(height*scale)))
    reflectedView(camera,plane,reflected,matrix)
    if(!cropReflection(reflected,target,matrix,boxes,margin))return
    renderer.setRenderTarget(target)
    renderer.render(scene,reflected)
    position.copy(camera.position)
    rotation.copy(camera.quaternion)
    last=t
  }
  return {draw, target, matrix, plane}
}

// Bound the pixels a water sheet can read, with a margin for wave distortion.
// Using the same pixel rectangle as viewport and scissor leaves the original
// texture coordinates unchanged while narrowing the reflection's view frustum.
export function cropReflection(camera, target, matrix, boxes, margin) {
  const {width:w,height:h}=target
  const v=new T.Vector3()
  let l=1,r=-1,b=1,t=-1
  for(const box of boxes){
    for(let k=0;k<8;k++){
      v.set((k&1?box.max:box.min).x,(k&2?box.max:box.min).y,(k&4?box.max:box.min).z)
      const m=matrix.elements
      if(m[3]*v.x+m[7]*v.y+m[11]*v.z+m[15]<.04){
        l=b=-1;r=t=1;break
      }
      v.applyMatrix4(matrix)
      l=Math.min(l,v.x);r=Math.max(r,v.x);b=Math.min(b,v.y);t=Math.max(t,v.y)
    }
  }
  const x=Math.max(0,Math.floor(w*(.5*l+.5-margin))-3)
  const y=Math.max(0,Math.floor(h*(.5*b+.5-margin))-3)
  const right=Math.min(w,Math.ceil(w*(.5*r+.5+margin))+3)
  const top=Math.min(h,Math.ceil(h*(.5*t+.5+margin))+3)
  const width=right-x,height=top-y
  if(width<=0||height<=0)return false
  target.viewport.set(x,y,width,height)
  target.scissor.copy(target.viewport)
  target.scissorTest=true
  camera.projectionMatrix.premultiply(new T.Matrix4().set(
    w/width,0,0,(w-x-right)/width,
    0,h/height,0,(h-y-top)/height,
    0,0,1,0, 0,0,0,1
  ))
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  return true
}
