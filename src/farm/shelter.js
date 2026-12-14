import { Uint8BufferAttribute, Vector3 } from 'three'

// A roof limits the part of the sky visible from the interior. Store its
// soffit height and eave outline in the same local frame as the building.
// Curtains and laundry change position too little to warrant a per-frame bake.
export function roof(f, width, depth, height, frontOnly=false) {
  f.ctx.farmRoofs ??= []
  f.ctx.farmRoofs.push({ x:f.x, z:f.z, c:f.cos, s:f.sin,
    halfW:width*.5, halfD:depth*.5, y:height + f.y, frontOnly })
}

// Approximate the visible cone by the nearest eave. Its solid angle vanishes
// as a point approaches the ceiling, and falls off towards the back of a room.
// A little reflected light remains even behind the counter or under a beam.
export function daylightAt(roofs,x,y,z) {
  let light=1
  for(const cover of roofs) {
    const dy=cover.y-y
    if(dy<=0)continue
    const dx=x-cover.x, dz=z-cover.z
    const a=cover.halfW-Math.abs(dx*cover.c-dz*cover.s)
    const front=dx*cover.s+dz*cover.c
    const b=cover.halfD-Math.abs(front)
    if(a<=0 || b<=0)continue
    // Recessed shop shelves see the street through the front opening only.
    const inside=cover.frontOnly?cover.halfD-front:Math.min(a,b)
    const s=inside/(dy+.29)
    const open=1/(1+1.45*s*s)
    const bounce=.095+.16/(1+inside*inside)
    light=Math.min(light,bounce+(1-bounce)*open)
  }
  return light
}

function underRoof(material) {
  const previous=material.onBeforeCompile
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'|soffit'
  material.onBeforeCompile=(shader,renderer)=>{
    previous.call(material,shader,renderer)
    shader.vertexShader='attribute float skyAccess; varying float vAccess;\n'+shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vAccess=skyAccess;')
    shader.fragmentShader='varying float vAccess;\n'+shader.fragmentShader
      .replace('#include <aomap_fragment>',/*glsl*/`
        #include <aomap_fragment>
        // The last bounce in the shade is warmer than the open sky. Retain
        // specular details in the shade on glass facing the bright outdoors.
        vec3 roomBounce=mix(vec3(1.18,1.,.84),vec3(1.),vAccess);
        reflectedLight.indirectDiffuse*=vAccess*roomBounce;
        reflectedLight.indirectSpecular*=mix(sqrt(vAccess),vAccess,roughnessFactor);
      `)
  }
}

export function bakeShelter(ctx,mats) {
  const materials=new Set(Object.values(mats))
  for(const material of materials)underRoof(material)
  const point=new Vector3()
  ctx.scene.traverse(mesh=>{
    if(!mesh.isMesh || !materials.has(mesh.material))return
    mesh.updateWorldMatrix(true,false)
    const position=mesh.geometry.attributes.position
    const shade=new Uint8BufferAttribute(position.count,1,true)
    for(let i=0;i<position.count;i++) {
      point.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld)
      shade.setX(i,daylightAt(ctx.farmRoofs,point.x,point.y,point.z))
    }
    mesh.geometry.setAttribute('skyAccess',shade)
  })
}
