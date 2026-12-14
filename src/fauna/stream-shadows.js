import * as T from 'three'
import { cloudMaskGLSL, cloudMaskUniforms } from '../render/clouds.js'

// Small shadows multiplied into the HDR bed before the water sheet refracts it.
// Kind 0 is a blurred fish silhouette. Kind 1 is a water strider: the dimples
// under its feet focus the sun into dark discs ringed with light.
const vertexShader=/*glsl*/`
  attribute vec4 place, shape;
  attribute vec3 tilt;
  varying vec2 local;
  varying vec4 form;
  varying float kind;
  varying vec3 bed;
  void main(){
    kind=tilt.z;
    form=shape;
    vec2 size=kind<.5?vec2(shape.y,shape.x)+shape.z*2.6:vec2(.052,.058)+shape.z*2.;
    local=position.xz*size;
    float c=cos(place.w), s=sin(place.w);
    vec2 w=vec2(c*local.x+s*local.y,-s*local.x+c*local.y);
    bed=vec3(place.x+w.x,place.y,place.z+w.y);
    vec4 p=viewMatrix*vec4(place.x+w.x,place.y+.006+dot(tilt.xy,w),place.z+w.y,1.);
    // Slide towards the eye along the view ray: the same pixels, but in front
    // of the bumps of the bed that a flat quad would cut into.
    p.xyz*=1.-.05/length(p.xyz);
    gl_Position=projectionMatrix*p;
  }
`
const fragmentShader=/*glsl*/`
  SUN_MASK
  varying vec3 bed;
  varying vec2 local;
  varying vec4 form;
  varying float kind;
  float dimple(vec2 p,vec2 c,float r,float blur){
    float e=length(p-c);
    return -.8*(1.-smoothstep(r*.45,r+blur,e))+.75*smoothstep(r*.75,r*1.1+blur,e)*(1.-smoothstep(r*1.2+blur,r*1.75+blur*2.,e));
  }
  void main(){
    float shade=1.;
    float blur=form.z;
    if(kind<.5){
      vec2 q=local/(form.yx*.5);
      q.x/=mix(1.,.38,1.-smoothstep(-1.,.15,q.y));
      float d=(length(q)-1.)*form.y*.5;
      shade-=form.w*(1.-smoothstep(-blur*.4-.002,blur,d));
    }else{
      vec2 p=vec2(abs(local.x),local.y);
      float f=dimple(p,vec2(.0045,.011),.0028,blur)+dimple(p,vec2(.018,-.006),.0042,blur)+dimple(p,vec2(.011,-.022),.0042,blur);
      float body=1.-smoothstep(.0012,.0035+blur,length(local*vec2(1.,.22)));
      shade+=form.w*(f-.35*body);
    }
    shade=mix(1.,shade,cloudMask(bed));
    gl_FragColor=vec4(vec3(max(shade,0.)),1.);
  }
`

export function bedShadows(ctx,capacity){
  const g=new T.InstancedBufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([-.5,0,-.5,.5,0,-.5,-.5,0,.5,.5,0,.5],3))
  g.setIndex([0,2,1,1,2,3])
  const place=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
  const shape=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
  const tilt=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3)
  for(const a of [place,shape,tilt]){a.setUsage(T.DynamicDrawUsage);g.setAttribute(a.name=a===place?'place':a===shape?'shape':'tilt',a)}
  g.instanceCount=0
  g.boundingSphere=new T.Sphere()
  const mesh=new T.Mesh(g,new T.ShaderMaterial({
    vertexShader,fragmentShader:fragmentShader.replace('SUN_MASK',cloudMaskGLSL),uniforms:{...cloudMaskUniforms},
    transparent:true,depthWrite:false,blending:T.CustomBlending,
    blendSrc:T.DstColorFactor,blendDst:T.ZeroFactor
  }))
  mesh.name='川底の影'
  mesh.renderOrder=1
  const box=new T.Box3(), p=new T.Vector3()
  let count=0
  return {mesh,
    begin(){count=0; box.makeEmpty()},
    add(x,y,z,yaw,length,width,blur,strength,gx,gz,kind){
      if(count>=capacity||strength<.01)return
      place.array.set([x,y,z,yaw],count*4)
      shape.array.set([length,width,blur,strength],count*4)
      tilt.array.set([gx,gz,kind],count*3)
      box.expandByPoint(p.set(x,y,z))
      count++
    },
    end(){
      g.instanceCount=count
      for(const a of [place,shape,tilt]){a.clearUpdateRanges();a.addUpdateRange(0,count*a.itemSize);a.needsUpdate=true}
      box.getBoundingSphere(g.boundingSphere).radius+=.2
      mesh.visible=count>0
    }
  }
}
