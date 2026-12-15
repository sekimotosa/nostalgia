import { partition } from './render/partition.js'
import * as T from 'three'
import { Batch } from './props/mesh.js'
import { sheet, texture } from './props/materials.js'
import { sheen, weather } from './props/sheen.js'
import { random, noise, riverX, riverRadius, waterLine, ground, pathX, pathRadius, puddles, puddleDistance } from './land.js'
import { boulders } from './water/channel.js'

// Weathering follows the object in world units, including the exposed faces
// and the damp lower edge that spends part of the year in the water.
function masonry(ctx) {
  const mat=new T.MeshStandardMaterial({vertexColors:true,name:'洗い出しコンクリート',roughness:.93})
  mat.onBeforeCompile=shader=>{
    shader.uniforms.grain={value:ctx.noiseTexture}
    shader.vertexShader='varying vec3 concrete;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n concrete=position;')
    shader.fragmentShader='uniform sampler2D grain; varying vec3 concrete;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',/*glsl*/`
        #include <color_fragment>
        vec3 p=concrete;
        float top=abs(normalize(cross(dFdx(p),dFdy(p))).y);
        vec2 across=top>.59?p.xz:vec2(p.x+p.z,p.y);
        vec4 coarse=texture2D(grain,across*.0127);
        vec4 aggregate=texture2D(grain,across*.149);
        vec4 speckle=texture2D(grain,across*.73);
        float run=mix(texture2D(grain,vec2((p.x+p.z)*.058,p.y*.0044)).r,coarse.r,top);
        float stain=coarse.b*.41+aggregate.g*.14+run*.45;
        float chips=smoothstep(.74,.92,speckle.x);
        diffuseColor.rgb*=(.43+stain*.76+aggregate.r*.27+speckle.b*.31-chips*.39);
        float moss=1.-smoothstep(-.078,.29,p.y+.51*(stain-.48)+.074*aggregate.r);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.059,.091,.024)*(.29+run+.51*speckle.g),moss*.74);
        diffuseColor.rgb*=.52+.48*smoothstep(-.269,.146,p.y);
        float height=aggregate.r*.53+speckle.x*.21+chips*.26;
      `)
      .replace('#include <normal_fragment_maps>',/*glsl*/`
        vec3 d1=dFdx(-vViewPosition);
        vec3 d2=dFdy(-vViewPosition);
        float area=dot(d1,cross(d2,normal));
        normal=normalize(abs(area)*normal-sign(area)*.0026*(dFdx(height)*cross(d2,normal)+dFdy(height)*cross(normal,d1)));
      `)
  }
  return {material:weather(sheen(mat),ctx,{splash:.3,streaks:.9,base:-.25})}
}
function nameplate() {
  const c=sheet(384,720)
  c.fillStyle='#3c4841'
  c.fillRect(0,0,384,720)
  const rng=random(777)
  for(let j=0;j<6000;j++){
    c.fillStyle=rng()<.5?'#1d241c2a':'#46ae8e19'
    c.fillRect(rng()*384,rng()*720,rng()*18,rng()*21)
  }
  for(let j=0;j<2;j++){
    const x=96+j*192
    c.strokeStyle='#978762'
    c.lineWidth=6
    c.strokeRect(x-82,14,164,692)
    const text=j===0?'水ノ瀬橋':'昭和四十一年八月'
    c.textAlign='center'
    c.textBaseline='middle'
    c.font='bold '+(j===0?123:73)+'px "Yu Mincho","Hiragino Mincho ProN",serif'
    for(let i=0;i<text.length;i++){
      const y=62+(i+.5)*596/text.length
      c.fillStyle='#191c17'
      c.fillText(text[i],x+2,y+5)
      c.fillStyle='#c0b28e'
      c.fillText(text[i],x,y)
    }
    for(const y of [39,680])for(const a of [-56,56]){
      c.fillStyle='#b0a883'
      c.beginPath();c.arc(x+a,y,6,0,2*Math.PI);c.fill()
    }
  }
  const map=texture(c.canvas,true)
  const material=sheen(new T.MeshStandardMaterial({name:'橋名板',metalness:.55,roughness:.45,map,bumpMap:map,bumpScale:.002}))
  return [0,1].map(i=>({material,uvRect:[i*.5,0,.5,1]}))
}

export function addBridge(ctx) {
  const b=new Batch(), stone=masonry(ctx), plates=nameplate()
  const metal={material:weather(sheen(new T.MeshStandardMaterial({vertexColors:true,metalness:.5,roughness:.55,name:'鉄部'})),ctx,{splash:.1,streaks:.9,rust:1})}
  b.box(stone,0x817c70,[6.5,-.056,0],[7.49,.215,3.69],.026)
  b.box(stone,0x908c7f,[6.5,.035,0],[7.46,.04,3.38],.004)
  for(const s of [-1,1]){
    const z=s*1.733
    b.box(stone,0x83796b,[6.5,.095,z],[7.43,.155,.224],.021)
    b.box(stone,0x716d5e,[6.5,-.187,z*.63],[7.39,.22,.295],.022)
    ctx.block(6.5,z,7.52,.24)
    for(let i=0;i<=5;i++){
      const x=2.98+i*1.408, end=!i || i===5
      const a=end?.335:.173, top=end?.945:.81
      b.box(stone,end?0x918d80:0x9a9486,[x,top*.5,z],[a,top,a],.018)
      b.box(stone,0xaca698,[x,top,z],[a+.038,.055,a+.032],.009)
      if(end){
        const face=i?1:-1
        b.box(metal,0x504f43,[x+face*.168,.52,z],[.021,.561,.171],.006)
        b.panel(plates[s*face>0?0:1],[x+face*.18,.52,z],[.16,.55],[0,face*Math.PI/2,0])
      }
      if(i<5) {
        b.box(stone,0xa39c87,[x+.704,.748,z],[1.34,.105,.117],.012)
        b.box(stone,0x827e71,[x+.704,.443,z],[1.34,.082,.089],.009)
      }
    }
    for(const x of [3.49,9.51]){
      b.box(stone,0x837e72,[x,-.417,0],[.722,.83,3.6],.025)
      b.box(stone,0x6d685c,[x,-.404,z*1.21],[.514,.824,.936],.024,[0,Math.sign(x-6)*s*.29,0])
    }
    b.box(metal,0x423f35,[6.5+3.66*s,.056,0],[.018,.003,3.29])
  }
  b.finish(ctx.scene,'水ノ瀬橋')
  addStones(ctx)
}

// Reuse eight different eroded stones. Asymmetric compression and banding
// distinguish the low, smooth river gravel from loose chips on the track.
function stoneShapes(rng) {
  return Array.from({length:8},(_,k)=>{
    const geo=new T.IcosahedronGeometry(1,k<5?2:0)
    const p=geo.attributes.position
    const colors=[]
    for(let j=0;j<p.count;j++){
      const x=p.getX(j),y=p.getY(j),z=p.getZ(j)
      const m=1+noise(x*3.2+y+35*k,z*2.4-y)*.174
      p.setXYZ(j,(x+.11*y)*m,y*m,(z-.14*x)*m)
      const f=(.81+.12*noise(11*x,11*z))*(1+.32*y)
      colors.push(f,f,f)
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geo.computeVertexNormals()
    const normal=geo.attributes.normal
    for(let j=0;j<p.count;j++){
      const n=new T.Vector3().fromBufferAttribute(normal,j).lerp(new T.Vector3().fromBufferAttribute(p,j).normalize(),.79).normalize()
      normal.setXYZ(j,n.x,n.y,n.z)
    }
    return geo
  })
}

function addStones(ctx) {
  const rng=random(45124), shapes=stoneShapes(rng), rocks=new Batch()
  const gravel={material:sheen(new T.MeshStandardMaterial({name:'砂利',vertexColors:true,roughness:.86}))}
  const style={material:new T.MeshStandardMaterial({name:'川原の石',vertexColors:true,roughness:.76})}
  style.material.onBeforeCompile=shader=>{
    shader.uniforms.grain={value:ctx.noiseTexture}
    shader.vertexShader='varying vec3 granite;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n granite=position;')
    shader.fragmentShader='uniform sampler2D grain; varying vec3 granite;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 uvRock=granite.xz+granite.y*vec2(.79,.4);
        vec4 a=texture2D(grain,uvRock*.049);
        vec4 b=texture2D(grain,uvRock*.289);
        float vein=smoothstep(.87,.97,sin(granite.x*25.+granite.z*15.+granite.y*9.+a.r*2.+b.r*1.11));
        // Height above the stream surface (land.js waterLine). Splash keeps a
        // few ragged centimetres dark and glossy; above that the stone is dry.
        float above=granite.y+.385+.0028*granite.z;
        float wet=smoothstep(.012,.04,above-.035*(a.g-.5)-.03*(b.g-.5));
        diffuseColor.rgb*=.46+.32*a.b+.39*b.r+.13*b.b+.18*vein;
        diffuseColor.rgb*=mix(vec3(.37,.42,.41),vec3(1.),wet);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.073,.102,.031),smoothstep(.68,.924,a.g*.754+b.g*.3)*wet*.77);`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(.12+.1*b.r,.8+.15*b.r,wet);')
  }
  sheen(style.material)
  const tints=[0x837a6b,0x958a76,0x6f6a5e,0x76695e,0x675e51,0xa49784,0xaaa593,0x82776d]
  const tint=()=>tints[Math.floor(rng()*tints.length)]
  const rotation=()=>[rng()*.49-.24,rng()*Math.PI*2,rng()*.4-.2]
  for(const [across,z,r] of boulders){
    const x=riverX(z)+across
    rocks.add(style,tint(),shapes[Math.floor(rng()*5)],[x,waterLine(z)-r*.27,z],rotation(),[r,r*(.66+rng()*.31),r*.95])
  }
  for(let j=0;j<525;j++){
    const z=(rng()-.5)*104+7
    const r=.039+rng()**2*.29
    const x=riverX(z)+(rng()>.5?1:-1)*(riverRadius(z)+rng()*.71-.47)
    const y=ground(x,z)
    rocks.add(style,tint(),shapes[r>.225?Math.floor(rng()*5):5+Math.floor(rng()*3)],[x,y-r*.21,z],rotation(),[r*.91,r*(.54+rng()*.25),r*1.37])
  }
  const cluster=new T.Group()
  rocks.finish(cluster,'中州')
  ctx.scene.add(partition(cluster.children[0],(_,z)=>Math.floor(z/17)))
  const chips=new Batch()
  for(let j=0;j<2650;j++){
    const z=3+rng()*38
    const across=rng()>.45?(rng()-.5)*pathRadius(z)*2.23:(.83+.4*rng())*(rng()<.5?-1:1)
    const x=pathX(z)+across
    const r=.006+rng()**3*.046
    if(Math.abs(across)>.47 && Math.abs(across)<.84 && rng()>.41)continue
    if(puddles.some(p=>Math.abs(z-p[1])<1.6&&puddleDistance(x,z,p)<.93))continue
    const y=ground(x,z)
    chips.add(gravel,tint(),shapes[5+Math.floor(rng()*3)],[x,y,z],rotation(),[r,.55*r,r*.79])
  }
  const group=new T.Group()
  chips.finish(group,'轍の砂利')
  ctx.scene.add(partition(group.children[0],(_,z)=>Math.floor(z/9)))
}
