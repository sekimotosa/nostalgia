import { groundSpan, groundContact } from './render/ground-contact.js'
import { DETAIL, REFLECTION } from './render/layers.js'
import * as T from 'three'
import { sheen } from './props/sheen.js'
import { ground, pathX, pathRadius, noise, smooth, puddleDistance, riverX, riverRadius, waterLine, fieldEdge, plotDistance, crossZ, puddles, clamp, random } from './land.js'

// A crack-free rectangular grid with the narrowest cells at the ruts and stream.
function axis(parts) {
  const samples = [parts[0]]
  for (let k=1;k<parts.length;k+=2) {
    const from=parts[k-1], to=parts[k+1], n=Math.ceil((to-from)/parts[k])
    for (let j=1;j<=n;j++) samples.push(from + (to-from)*j/n)
  }
  return samples
}

export function grainMap(seed) {
  const r=random(seed), bytes=new Uint8Array(256*256*4)
  for(let j=0;j<bytes.length;j++)bytes[j]=Math.floor(r()*256)
  const texture=new T.DataTexture(bytes,256,256)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipMapLinearFilter
  texture.generateMipmaps=true
  texture.needsUpdate=true
  return texture
}

function geometry(low) {
  const detail=low?.128:.091
  const xs=axis([-151,2.45,-53,.57,-24,.345,-6,.175,-2.8,detail,2.7,.135,10.65,.25,20,.46,54,2.45,151])
  const zs=axis([-151,2.6,-68,.49,-28,.23,-6,detail,4,.116,26,.32,45,.52,68,2.6,152])
  const cols=xs.length, rows=zs.length, n=cols*rows
  const verts=new Float32Array(n*3), roads=new Float32Array(n*4), soil=new Float32Array(n*4)
  // Depth of the mud below each puddle's water plane (negative = above it).
  // The ground is linear between vertices and the plane is flat, so this
  // interpolates to the exact per-pixel depth the water sheet sees.
  const pools=new Float32Array(n).fill(-1)

  for(let j=0;j<rows;j++){
    const z=zs[j], track=pathX(z), xRiver=riverX(z), radius=riverRadius(z)
    for(let i=0;i<cols;i++){
      const x=xs[i], ix=i+j*cols, p=ix*3, q=ix*4
      const y=ground(x,z)
      verts[p]=x; verts[p+1]=y; verts[p+2]=z
      const dx=Math.abs(x-track), side=Math.abs(z-crossZ(x))
      const road=Math.min(dx-pathRadius(z),side-1.85)
      const inYard=plotDistance(x,z)
      const bank=Math.abs(x-xRiver)-radius
      const yard=smooth(.54,-.3,inYard)
      const bed=bank<1.4 ? smooth(.51,-.06,bank) : 0
      const field=fieldEdge(x,z)
      const soilWater=field>.01? smooth(-.06,.17,field):0
      let wet=Math.max(soilWater*.9,bed*.9)
      for(const puddle of puddles) {
        if(Math.abs(puddle[1]-z)<2 && Math.abs(puddle[0]-x)<1.82) {
          wet=Math.max(wet,smooth(1.86,.71,puddleDistance(x,z,puddle)))
        }
        // The water sheet spans 1.31 radii; a margin keeps whole cells exact.
        if(Math.abs(puddle[0]-x)<puddle[2]*1.31+.4 && Math.abs(puddle[1]-z)<puddle[3]*1.31+.4) {
          pools[ix]=Math.max(pools[ix],puddle[4]-y)
        }
      }
      roads[q]=road
      roads[q+1]=smooth(6.25,3.9,z)
      roads[q+2]=Math.abs(dx-.63)
      roads[q+3]=yard
      soil[q]=bed
      soil[q+1]=wet
      soil[q+2]=soilWater
      soil[q+3]=clamp((waterLine(z)-y)*4.2)*bed
    }
  }
  const indices=new Uint32Array((cols-1)*(rows-1)*6)
  let idx=0
  for(let j=0;j<rows-1;j++)for(let i=0;i<cols-1;i++){
    const ix=i+j*cols
    indices[idx++]=ix; indices[idx++]=ix+cols; indices[idx++]=ix+1
    indices[idx++]=ix+1; indices[idx++]=ix+cols; indices[idx++]=ix+cols+1
  }
  const geo=new T.BufferGeometry()
  geo.setIndex(new T.BufferAttribute(indices,1))
  geo.setAttribute('position',new T.BufferAttribute(verts,3))
  geo.setAttribute('roadData',new T.BufferAttribute(roads,4))
  geo.setAttribute('soilData',new T.BufferAttribute(soil,4))
  geo.setAttribute('poolData',new T.BufferAttribute(pools,1))
  geo.computeVertexNormals()
  return {geo,xs,zs}
}

const varyings=/*glsl*/`
  varying vec2 groundUv;
  varying vec4 roads;
  varying vec4 soil;
  varying float pool;
`
const functions=/*glsl*/`
  uniform sampler2D groundShade;
  uniform sampler2D surfaceAtlas;
  uniform sampler2D grain;
  uniform float elapsed, rainfall, soak, pond;
  vec3 surface(vec2 coord, vec2 quadrant) {
    vec2 p=abs(fract(.5*coord)*2.-1.);
    vec2 uv=quadrant+(.004+p*.492);
    return textureGrad(surfaceAtlas,uv,dFdx(coord)*.492,dFdy(coord)*.492).rgb;
  }
  vec3 tiling(vec2 p,vec2 q,float f){
    mat2 r=mat2(.76,-.65,.65,.76);
    vec3 a=surface(p,q);
    vec3 b=surface(r*p*.746+.19,q);
    return mix(a,b,smoothstep(.23,.71,f));
  }
`
const albedo=/*glsl*/`
  vec2 p=groundUv;
  vec4 micro=texture2D(grain,p*.0751);
  vec4 medium=texture2D(grain,p*.0156);
  vec4 macro=texture2D(grain,p*.00187);
  float broken=(micro.x-.5)*.176+(medium.y-.5)*.205+(macro.z-.5)*.19;
  float wet=clamp(soil.g+broken*.72,0.,1.);
  float grass=smoothstep(-.27,.12,roads.x+broken*1.8)*(1.-roads.w);
  float median=smoothstep(.32,.593,roads.z+broken*.71)*(1.-roads.y);
  float rut=smoothstep(.1,.46,roads.z);
  float patches=smoothstep(.26,.84,medium.w*.61+macro.g*.555);
  grass=max(grass,median*(.23+.67*patches)*(1.-wet));
  grass*=1.-soil.b;
  grass=mix(grass,.24*medium.w,roads.w);
  float asphalt=roads.y*(1.-smoothstep(-.17,.015,roads.x+broken*.34));
  float rocks=smoothstep(.043,.98,soil.r+broken);
  vec3 earth=tiling(p*.71,vec2(0.,.5),macro.x);
  earth*=vec3(.995,1.015,1.05)*(.94+.19*medium.r+.08*micro.z-.17*rut);
  earth+=vec3(.048,.043,.038)*smoothstep(.34,.03,roads.z);
  vec3 stone=tiling(p*.857,vec2(.5,.5),macro.y)*vec3(.60,.602,.606);
  vec3 grassland=tiling(p*.814,vec2(.5,0.),macro.z)*vec3(.69,.825,.61);
  vec3 gravel=tiling(p*.526,vec2(0.),macro.g);
  vec3 base=mix(earth,grassland,grass);
  base=mix(base,stone,asphalt);
  base=mix(base,gravel,rocks);
  base=mix(base,vec3(.085,.079,.034)*(.52+medium.r*.6),soil.b);
  base*=mix(1.,.36,wet*(1.-rocks*.57));
  base*=mix(vec3(1.),vec3(.93,.96,1.),wet);
  base*=mix(.745,1.23,macro.w)*(.911+macro.z*.19);
  // Projective light caustics over the shallow shoal, under the moving surface.
  if(soil.a>0.){
    vec2 ca=p*15.;
    float s=sin(ca.x*.52+ca.y*.88+elapsed*1.54)+sin(ca.y*.61-ca.x*.69-elapsed*1.21);
    s+=.68*sin(s*2.+ca.y*1.33+elapsed*1.93)+.64*sin(ca.x*1.41+elapsed*2.03);
    float rays=pow(max(0.,1.-abs(s)*1.75),3.);
    base*=mix(vec3(1.),vec3(.6,.884,.746)*(.89+.86*rays),soil.a);
  }
  float contact=texture2D(groundShade,p/${groundSpan.toFixed(1)}+.5).r;
  // Rain on dusty, sun-baked earth (weather soak, 0..1 over a couple of
  // minutes): first the drops spot it, a few centimetres each, then the
  // spots merge, hollows and bare earth before the grass and the shade of
  // trees and eaves (contact). Damp mud turns glossy, so the grey sky smears
  // across it in long broken streaks.
  float drops=smoothstep(.0,.08,soak*1.5-texture2D(grain,p*.69).g);
  float sheltered=contact*.6;
  float merged=smoothstep(.25,.95,soak*(1.15-sheltered)+(medium.x-.5)*.45+(macro.y-.5)*.25-grass*.12)*smoothstep(0.,.15,soak);
  float shower=max(drops*.75,merged)*(1.-wet)*(.8+.2*micro.z)*(1.-.7*sheltered);
  // Standing water (pond): the ruts fill first, then the low, trodden patches
  // of the lane and the yards; with long rain the films join up into puddles.
  float lane=(1.-grass)*(1.-asphalt)*(1.-rocks)*(1.-soil.b);
  float low=(1.-smoothstep(.06,.36,roads.z+(macro.y-.5)*.22))*(1.-smoothstep(-.3,.2,roads.x))*.85;
  low=max(low,(roads.w*.7+(1.-smoothstep(-.4,.25,roads.x))*.45)*smoothstep(.45,.75,medium.z+macro.x*.35));
  float film=lane*smoothstep(.0,.07,pond*1.25-(1.-low)*.9-(medium.y-.5)*.5-(micro.x-.5)*.12)*(1.-sheltered)*smoothstep(0.,.12,pond);
  base*=1.-.31*shower;
  base=mix(base,base*vec3(.55,.56,.6),film);
  diffuseColor.rgb*=base*(1.-contact*.2);
  float damp=max(smoothstep(.15,.85,wet),film);
  float rough=clamp(1.-.84*damp-.5*shower*(1.-damp)-.1*asphalt+.06*micro.z-.25*damp*(micro.w-.5),.07,1.);
  rough=mix(rough,.03,film);
  float relief=dot(base,vec3(.24,.63,.13));
`

export async function addGround(ctx) {
  const tex=await new T.TextureLoader().loadAsync(import.meta.env.BASE_URL+'ground.webp')
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=Math.min(8,ctx.renderer.capabilities.getMaxAnisotropy())
  ctx.surfaceAtlas=tex
  const material=new T.MeshStandardMaterial({color:0xffffff})
  ctx.groundMaterial=material
  // Build once, after all lots and plants have registered their footprints.
  let shade
  material.onBeforeCompile=shader=>{
    shade ??= groundContact(ctx)
    Object.assign(shader.uniforms,{
      rainfall:ctx.weather?.rain??{value:0},soak:ctx.weather?.soak??{value:0},pond:ctx.weather?.pond??{value:0},groundShade:{value:shade},grain:{value:ctx.noiseTexture},surfaceAtlas:{value:tex},elapsed:ctx.time
    })
    shader.vertexShader=varyings+'attribute vec4 roadData;attribute vec4 soilData;attribute float poolData;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        groundUv=position.xz+modelMatrix[3].xz;roads=roadData;soil=soilData;pool=poolData;`)
    shader.fragmentShader=varyings+functions+shader.fragmentShader
      .replace('#include <map_fragment>',albedo)
      .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        reflectedLight.indirectDiffuse*=1.-contact;
        reflectedLight.indirectSpecular*=1.-.76*contact;
        // Under a puddle the mud meets water, not air, and their refractive
        // indices are close: its own mirror nearly vanishes. The water sheet
        // already reflects the sky; left glossy, the drowned mud mirrors the
        // probe (street lamps included) through it, a second, golden image.
        float drowned=.94*smoothstep(0.,.004,pool);
        reflectedLight.indirectSpecular*=1.-drowned;
        reflectedLight.directSpecular*=1.-drowned;`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=rough;')
      .replace('#include <normal_fragment_maps>',/*glsl*/`
        vec3 a=dFdx(-vViewPosition), b=dFdy(-vViewPosition);
        vec3 s=cross(b,normal), t=cross(normal,a);
        float det=dot(a,s);
        vec3 differential=dFdx(relief)*s+dFdy(relief)*t;
        normal=normalize(abs(det)*normal-sign(det)*differential*mix(.0052,.011,rocks)*(1.-.75*damp)*(1.-film));`)
  }
  sheen(material)
  const {geo,xs,zs}=geometry(ctx.low)
  const cols=xs.length,rows=zs.length
  // Share vertex attributes between tiles. Their edge samples (and normals)
  // are identical, but culling no longer submits the entire valley per view.
  function tile(x1,z1,x2,z2,stride,layer) {
    const g=new T.BufferGeometry()
    for(const [attr,data] of Object.entries(geo.attributes))g.setAttribute(attr,data)
    const faces=[]
    for(let j=z1;j<z2;j+=stride)for(let i=x1;i<x2;i+=stride) {
      const a=i+j*cols,b=Math.min(i+stride,x2)+j*cols
      const advance=Math.min(z2-j,stride)*cols
      faces.push(a,a+advance,b,b,a+advance,b+advance)
    }
    g.setIndex(faces)
    const box=new T.Box3(new T.Vector3(xs[x1],-1.4,zs[z1]),new T.Vector3(xs[x2],1.2,zs[z2]))
    if(xs[x1]<-58||xs[x2]>58||zs[z1]<-67||zs[z2]>67)box.max.y=24
    g.boundingSphere=box.getBoundingSphere(new T.Sphere())
    const mesh=new T.Mesh(g,material)
    mesh.receiveShadow=true
    mesh.layers.set(layer)
    mesh.name=layer===DETAIL?'畦と轍':'水面に映る畦'
    ctx.scene.add(mesh)
  }
  const size=86
  for(let j=0;j<rows-1;j+=size)for(let i=0;i<cols-1;i+=size){
    tile(i,j,Math.min(cols-1,i+size),Math.min(rows-1,j+size),1,DETAIL)
  }
  tile(0,0,cols-1,rows-1,5,REFLECTION)
}
