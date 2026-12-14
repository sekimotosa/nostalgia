import * as T from 'three'

// Keep one copy of the vertex attributes. Assign each triangle to exactly
// one cell, bounding *all* its vertices so long triangles never pop at a seam.
export function partition(mesh, key, padding=0) {
  const src=mesh.geometry, pos=src.attributes.position, indices=src.index.array
  const cells=new Map(), point=new T.Vector3()
  for(let i=0;i<indices.length;i+=3){
    point.fromBufferAttribute(pos,indices[i])
    const id=key(point.x,point.z)
    let cell=cells.get(id)
    if(!cell){
      cell={box:new T.Box3(),faces:[]}
      cells.set(id,cell)
    }
    for(let j=i;j<i+3;j++){
      cell.faces.push(indices[j])
      cell.box.expandByPoint(point.fromBufferAttribute(pos,indices[j]))
    }
  }
  const group=new T.Group()
  group.name=mesh.name
  for(const {box,faces} of cells.values()){
    const g=new T.BufferGeometry()
    for(const [name,a] of Object.entries(src.attributes))g.setAttribute(name,a)
    g.setIndex(faces)
    g.boundingBox=box.expandByScalar(padding)
    g.boundingSphere=box.getBoundingSphere(new T.Sphere())
    const part=mesh.clone(false)
    part.geometry=g
    part.frustumCulled=true
    group.add(part)
  }
  return group
}

export const fieldTile=(x,z)=>Math.floor(x/28)+16*Math.floor(z/28)
