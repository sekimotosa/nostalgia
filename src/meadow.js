import { windGLSL, leafLightGLSL } from './field/glsl.js'
import { partition, fieldTile } from './render/partition.js'
import { DETAIL } from './render/layers.js'
import * as T from 'three'
import { skylight } from './props/sheen.js'
import { riceBeds, canopyMaterial, canopyColor } from './field/rice.js'
import { fieldEdge, random, pathX, pathRadius, crossZ, riverX, riverRadius, ground, noise,
  plotDistance, smooth, puddles, puddleDistance } from './land.js'

// Blades, radial spread, half width, curvature and a pair of leaf colours.
// The wet margin has fine sedges. The drier verge carries plantain rosettes,
// foxtail seed heads and patches of low grass spreading flat over the ground.
const species = [
  [8,.54,.017,.68,0x64932e,0x9ead43],
  [6,.76,.066,.89,0x4d7026,0x819a3b],
  [6,.52,.021,.64,0x808436,0xb5a355],
  [6,.75,.034,.78,0x658836,0x969e42]
]

function grassTuft(kind,simple=false) {
  const rng=random(879+kind*17), points=[], farPoints=[], normals=[], colors=[], index=[]
  const [leaves,spread,blade,arch,light,dark]=species[kind]
  for(let i=0;i<leaves;i++){
    const head=kind===2 && i<2
    const angle=i*2.39996+rng()*.71
    const c=Math.cos(angle),s=Math.sin(angle)
    const branch=rng()
    const sway=.118+spread*branch
    const height=(.92+rng()*.26)*(head?1.14:1.-branch*arch*.91)
    const width=blade*(.64+.68*rng())
    const root=.012+rng()*.13
    const sections=simple?1:kind===1?3:kind===2?4:2
    const color=new T.Color(rng()<.6?light:dark)
    color.multiplyScalar(.67+rng()*.59)
    for(let j=0;j<=sections;j++){
      const h=head && !simple?[0,.52,.76,.9,1][j]:j/sections
      const stem=h*height+arch*h*(1-h)*branch*(head?.6:1.5)
      const across=root+sway*h*(.22+.78*h)
      const shade=.28+h*.85
      const plume=head && h>.75
      const w=width*(head?(plume?1.3:.22):kind===1?(.24+1.02*Math.sin(h*Math.PI)):1.-h*.36)
      const base=points.length/3
      for(const sign of (j===sections?[0]:[-1,1])){
        points.push(c*across+s*sign*w,stem,s*across-c*sign*w)
        // Morph to the far triangle *before* the tile changes level, including
        // its width and height. The far geometry retains every blade and tip.
        const slim=sign*width*(head?.62:1.38)*(1.-h)
        farPoints.push(c*(root+sway*h)+s*slim,h*height,s*(root+sway*h)-c*slim)
        normals.push(c*.52+s*sign*.24,.56+h*.54,s*.52-c*sign*.24)
        if(plume)colors.push(.62*shade,.57*shade,.18*shade)
        else colors.push(color.r*shade*(.8+h*.37),color.g*shade,color.b*shade*.84)
      }
      if(j>0){
        index.push(base-2,base-1,base)
        if(j!==sections)index.push(base-1,base+1,base)
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('farShape',new T.Float32BufferAttribute(farPoints,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(index)
  return g
}

function windMaterial(ctx) {
  const mat=new T.MeshLambertMaterial({name:'そよ風',side:T.DoubleSide,vertexColors:true})
  mat.defines={LEAF_TRANS:'.48',LEAF_GLOSS:'.036'}
  mat.onBeforeCompile=shader=>{
    shader.uniforms.summer=ctx.time
    shader.uniforms.windNoise={value:ctx.noiseTexture}
    shader.uniforms.squall=ctx.weather?.wind??{value:0}
    shader.vertexShader=windGLSL+/*glsl*/`
      attribute vec3 farShape;
      attribute vec4 root;
      attribute vec4 seed;
      varying vec4 vLeaf;
      varying vec4 vTint;
    `+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        mat2 rotate=mat2(seed.x,-seed.y,seed.y,seed.x);
        objectNormal.xz=rotate*objectNormal.xz;
      `)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float distant=smoothstep(8.,15.,distance(cameraPosition,root.xyz));
        vec3 blade=mix(position,farShape,distant);
        float t=blade.y;
        vec3 wind=gust(root.xz);
        float tip=sin(dot(root.xz,vec2(1.71,1.16))-summer*(4.7+1.3*seed.z)+seed.y*2.);
        // Each clump spreads and leans towards its own azimuth. The wind
        // comes from the same field that drives the rice and distant canopy.
        transformed.xz=rotate*blade.xz*(.88+.25*seed.z)+seed.xy*(.097*t);
        transformed.xz+=t*t*(.19*wind.xy+.018*tip*vec2(-WIND.y,WIND.x));
        transformed.y=blade.y*(.95+.12*seed.y)-.088*wind.z*wind.z*t*t;
        transformed=transformed*root.w+root.xyz;
        vColor.xyz*=seed.w*vec3(.75+seed.z*.48,1.06-seed.z*.10,1.08-seed.z*.37);
        vColor.xyz*=1.+t*.074*wind.z;
        vLeaf=vec4(0.,t,.25+.3*seed.z,.32+.68*smoothstep(.03,.91,t));
        vTint=vec4(1.);
      `)
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>',leafLightGLSL)
      .replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
        normal*=faceDirection;
      `)
  }
  return skylight(mat)
}
// Farther than the individual rows, the tips form a waving canopy. The
// underside slopes down to the water on each levee to keep the field edge soft.
function fieldSurface(ctx){
  const positions=[],uv=[],colors=[],covers=[],indices=[], color=new T.Color()
  const step=.698, dim=165, rows=197
  for(let j=0;j<rows;j++){
    const z=(j-Math.floor(rows/2))*step
    for(let i=0;i<dim;i++){
      const x=(i-Math.floor(dim/2))*step
      const edge=fieldEdge(x,z)
      const a=noise(x*.6,z*.6),b=noise(x*.074,z*.081)
      const cover=smooth(-.08,.49,edge)
      positions.push(x,-.253+cover*(.786+.056*a+.073*b),z)
      uv.push(x,z)
      covers.push(cover)
      canopyColor(x,z,cover,a,b,color)
      colors.push(color.r,color.g,color.b)
      const k=i+j*dim
      if(i && j && edge>-.83)indices.push(k-dim-1,k-1,k,k-dim-1,k,k-dim)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setAttribute('cover',new T.Float32BufferAttribute(covers,1))
  g.setIndex(indices)
  g.computeVertexNormals()
  const canopy=new T.Mesh(g,canopyMaterial(ctx))
  canopy.receiveShadow=true
  canopy.name='稲波'
  const tiles=partition(canopy,fieldTile,1.5), eyePass=canopy.material.userData.eyePass
  tiles.traverse(m=>{if(m.isMesh)m.onBeforeRender=(r,s,camera)=>{eyePass.value=camera.layers.isEnabled(DETAIL)?1:0}})
  ctx.scene.add(tiles)
  // The paddy water itself is drawn in the water pass: water/paddy.js.
}

export function banks(ctx,blades) {
  const r=random(673), weeds=species.map(()=>new Map())
  const grass=(x,z,h,tone,shade)=>{
    const y=ground(x,z)
    const wet=Math.abs(x-riverX(z))-riverRadius(z)<.83
    const patch=noise(x*1.56,z*1.56)+tone*.43
    const kind=h<.098?3:wet?0:patch<-.21?2:patch>.57?1:3
    const a=r()*6.283
    const key=Math.floor(x/12)+100*Math.floor(z/12)
    const cells=weeds[kind]
    if(!cells.has(key))cells.set(key,{data:[],box:new T.Box3()})
    const {data,box}=cells.get(key)
    // Bound the full tuft including its maximum sway, for every camera.
    const base=y-Math.min(.038,.009+.083*h)
    const radius=h*1.55
    box.expandByPoint(new T.Vector3(x-radius,base-h*.1,z-radius))
    box.expandByPoint(new T.Vector3(x+radius,base+radius,z+radius))
    data.push(x,base,z,h,Math.cos(a),Math.sin(a),tone,shade)
  }
  for(let i=0;i<41200;i++){
    const z=r()*136-68
    if(Math.abs(z)<2.07)continue
    const side=r()<.5?1:-1, a=r(), d=r()**1.18
    let x,h,brightness,tone=r()
    if(a<.57){
      x=pathX(z)+side*(pathRadius(z)+d*.988-.162)
      if(plotDistance(x,z)<.036)continue
      const grouping=.5+.4*noise(x*1.5,z*.952)
      h=(.057+r()*.38*grouping)*(.45+.85*d)+r()**7*.23
      brightness=.61+r()*.435
      if(d<.19){h*=.32;if(r()<.5)continue}
    }else if(a<.888){
      x=riverX(z)+side*(riverRadius(z)+d*1.44-.054)
      h=(.115+r()*.625)*(.62+noise(x*.76,z*1.2)*.47)
      brightness=.49+r()*.54
    }else{
      if(z<5||noise(.138,z*.78)-r()*.53<-.35)continue
      x=pathX(z)+(r()-.5)*.39
      h=.037+r()*.079
      brightness=.661+r()*.369
      if(puddles.some(p=>Math.abs(z-p[1])<1.3&&puddleDistance(x,z,p)<1.16))continue
    }
    if(fieldEdge(x,z)>.04)continue
    grass(x,z,h,tone,brightness)
  }
  for(let j=0;j<7800;j++){
    const x=r()*106-53
    if(x>-2.28 && x<10.65)continue
    const z=crossZ(x)+(r()>.5?1:-1)*(1.8+r()*.82)
    if(plotDistance(x,z)<.018 || fieldEdge(x,z)>.03)continue
    grass(x,z,.061+r()**2*.326,r(),.64+.41*r())
  }
  // Fill the strip between the track and the river in broken colonies.
  // Leave short, well-trodden openings at the bridge and water's edge.
  for(let i=0;i<16500;i++){
    const z=r()*136-68
    if(Math.abs(z)<2.25)continue
    const track=pathX(z)+pathRadius(z)
    const bank=riverX(z)-riverRadius(z)
    const x=track+.21+(bank-track-.44)*r()
    if(x<track+.19 || x>bank-.16 || plotDistance(x,z)<.065)continue
    const patch=.48+.52*noise(x*1.85,z*1.63)+.25*noise(x*.8,z*.63)
    if(r()*.9>patch)continue
    const h=(.067+r()**1.7*.27)*(.74+patch*.61)*smooth(2.1,3.45,Math.abs(z))
    if(h>.025)grass(x,z,h,r(),.62+r()*.38)
  }
  weeds.forEach((cells,kind)=>{
    // Same seeds, blade count, colour and tips at either level. Only the
    // intermediate bends disappear when the entire cell is far away.
    const levels=[grassTuft(kind),grassTuft(kind,true)]
    for(const {data,box} of cells.values()){
      const buf=new T.InstancedInterleavedBuffer(new Float32Array(data),8)
      const lod=new T.LOD()
      box.getCenter(lod.position)
      const sphere=box.getBoundingSphere(new T.Sphere())
      levels.forEach((tuft,i)=>{
        const g=new T.InstancedBufferGeometry()
        g.index=tuft.index
        for(const [name,attr] of Object.entries(tuft.attributes))g.setAttribute(name,attr)
        g.setAttribute('root',new T.InterleavedBufferAttribute(buf,4,0))
        g.setAttribute('seed',new T.InterleavedBufferAttribute(buf,4,4))
        g.instanceCount=buf.count
        g.boundingSphere=sphere
        const mesh=new T.Mesh(g,blades)
        mesh.position.copy(lod.position).negate()
        mesh.name='畦草 '+kind
        mesh.receiveShadow=true
        lod.addLevel(mesh,i?sphere.radius+18:0,.06)
      })
      ctx.scene.add(lod)
    }
  })
}

export function growFields(ctx) {
  riceBeds(ctx)
  fieldSurface(ctx)
  banks(ctx,windMaterial(ctx))
}
