// Shared objects are on layer 0. A close shot needs every blade of grass, but a
// small reflection can use a coarser surface without submitting the same mesh
// three times. The shadow camera uses the same detailed layer as the eye.
export const DETAIL = 1
export const REFLECTION = 2

export function eyeOnly(group){
  group.traverse(m=>{if(m.isMesh)m.layers.set(DETAIL)})
  return group
}
export function reflecting(camera){
  camera.layers.set(0)
  camera.layers.enable(REFLECTION)
}
