import * as T from 'three'

// Cross-section of the solid concrete slab at y=0, inset from its bevels.
// Project the view and each water box onto that plane. Their intersection
// bounds every possible sightline through the slab, including at its edges.
const slab=new T.Box2(new T.Vector2(2.81,-1.79),new T.Vector2(10.19,1.79))
export function deckOcclusion(){
  const view=new T.Box2(), projected=new T.Box2()
  const corner=new T.Vector3(), point=new T.Vector2(), eye=new T.Vector3()
  function update(camera){
    eye.copy(camera.position)
    view.makeEmpty()
    if(eye.y<camera.near*2)return
    for(const x of [-1,1])for(const y of [-1,1]){
      corner.set(x,y,0).unproject(camera).sub(eye)
      if(corner.y>=-1e-7){
        view.min.set(-Infinity,-Infinity)
        view.max.set(Infinity,Infinity)
        return
      }
      corner.multiplyScalar(-eye.y/corner.y).add(eye)
      view.expandByPoint(point.set(corner.x,corner.z))
    }
  }
  function hidden(box){
    if(view.isEmpty()||box.max.y>=0)return false
    if(slab.containsBox(view))return true
    projected.makeEmpty()
    for(const y of [box.min.y,box.max.y]){
      const t=eye.y/(eye.y-y)
      for(const p of [box.min,box.max]){
        projected.expandByPoint(point.set(eye.x+(p.x-eye.x)*t,eye.z+(p.z-eye.z)*t))
      }
    }
    projected.intersect(view)
    return !projected.isEmpty() && slab.containsBox(projected)
  }
  return {update,hidden}
}
