// The shop and veranda have real interiors. For the closed houses, trace a
// sightline through the sliding panes into one shared room per opening. Moving
// past the centre stile doesn't reset the perspective or repeat the curtains.
import { lampUniforms } from '../render/lamps.js'

export function oldWindow(ctx,material) {
  const previous=material.onBeforeCompile
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'|room'
  material.onBeforeCompile=(shader,renderer)=>{
    previous.call(material,shader,renderer)
    shader.uniforms.paneNoise={value:ctx.noiseTexture}
    shader.uniforms.lampsOn=lampUniforms.lampsOn
    const varyings='varying vec2 pane; varying vec3 toPane; varying vec4 opening; varying vec3 roomCentre;\n'
    shader.vertexShader=varyings+'attribute vec4 room;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',/* glsl */`
        #include <begin_vertex>
        vec3 n=normalize(mat3(modelMatrix)*normal);
        vec3 eye=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;
        pane=uv;
        opening=room;
        toPane=vec3(dot(eye,vec3(n.z,0.,-n.x)),eye.y,-dot(eye,n));
        // The same point for every vertex of an opening: it picks the room's lamp.
        roomCentre=eye+cameraPosition-vec3(n.z,0.,-n.x)*(uv.x-.5)*room.x-vec3(0.,(uv.y-.5)*room.y,0.);
      `)
    shader.fragmentShader=varyings+'uniform sampler2D paneNoise;\nuniform float lampsOn;\n'+interior+shader.fragmentShader
      .replace('#include <color_fragment>',/* glsl */`
        #include <color_fragment>
        vec2 p=(pane-.5)*opening.xy;
        vec2 bubbles=texture2D(paneNoise,p*vec2(.024,.014)).gb-.5;
        vec2 waviness=texture2D(paneNoise,p*vec2(.064,.026)).rg-.5;
        vec2 distortion=.021*bubbles+.007*waviness;
        vec2 sight=toPane.xy/max(.01,toPane.z)+distortion;
        vec2 border=opening.xy*(.5-abs(pane));
        float dust=(1.-smoothstep(.015,.092,min(border.x,border.y)))*(.56+.3*waviness.x);
        vec3 roomColor=washitsu(p,sight,opening);
        diffuseColor.rgb=mix(roomColor,diffuseColor.rgb,.09+.28*opening.w);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.244,.18),dust*.34);
      `)
      .replace('#include <normal_fragment_maps>',/* glsl */`
        #include <normal_fragment_maps>
        vec3 vUp=mat3(viewMatrix)*vec3(0.,1.,0.);
        normal=normalize(normal+cross(vUp,normal)*distortion.x+vUp*distortion.y);
      `)
      .replace('#include <emissivemap_fragment>',/* glsl */`
        #include <emissivemap_fragment>
        // Dusk: rooms light up one by one (render/lamps.js); most bulbs are
        // incandescent, a few rooms have a fluorescent ring, some stay dark.
        float seed=fract(sin(dot(floor(roomCentre.xz*.8+.37),vec2(12.9898,78.233)))*43758.5453);
        float lit=smoothstep(.1+.55*seed,.2+.55*seed,lampsOn)*step(.2,seed);
        vec3 lamp=mix(vec3(1.,.5,.2),vec3(.8,.9,1.),step(.82,seed));
        totalEmissiveRadiance+=roomColor*lamp*lit*7.*(1.-(.09+.28*opening.w));
      `)
      .replace('#include <aomap_fragment>',/* glsl */`
        #include <aomap_fragment>
        reflectedLight.directDiffuse*=.085;
      `)
  }
  return material
}

const interior=/* glsl */`
  // A grid of fine kumiko fades into its mean value at grazing angles.
  float lattice(float x,float weight) {
    float a=max(.006,fwidth(x)*.55);
    float gap=abs(fract(x+.5)-.5);
    return mix(1.-smoothstep(weight-a,weight+a,gap),2.*weight,smoothstep(.18,.55,a));
  }

  vec3 washitsu(vec2 p,vec2 slope,vec4 box) {
    float style=box.z;
    float door=step(1.82,box.y);
    vec2 halfSize=.5*box.xy;
    vec2 bounds=halfSize+vec2(.24+.49*style,.18);
    float sill=(1.-door)*.65;
    // First intersection with the side walls, ceiling, floor or far shoji.
    vec2 direction=mix(vec2(-1.),vec2(1.),step(vec2(0.),slope));
    vec2 limit=bounds+vec2(0.,sill*step(slope.y,0.));
    vec2 hit=(limit-direction*p)/max(vec2(.001),abs(slope));
    float farWall=1.36+1.12*style+door*.79;
    float t=min(min(hit.x,hit.y),farWall);
    vec2 q=p+t*slope;
    float panel=max(lattice(q.x*1.18,.024),lattice(q.y*1.87,.022));
    vec3 screen=mix(vec3(.215,.193,.143),vec3(.039,.026,.015),panel);
    vec3 wall=mix(vec3(.095,.083,.054),vec3(.035,.028,.017),lattice(t*1.22,.04));
    vec3 boards=mix(vec3(.049,.034,.023),vec3(.025,.018,.012),lattice(q.x*5.,.063));
    vec3 floorMat=mix(vec3(.22,.18,.099),vec3(.057,.043,.023),lattice(t*1.032,.037));
    if(t>=farWall)wall=screen;
    else if(t>=hit.y)wall=slope.y>0.?boards:floorMat;
    wall*=.48+.52*(1.-t/farWall);
    // Thin cotton curtains hang just inside the lintel. Their folds catch
    // very different amounts of window light as they gather near the ties.
    vec2 hem=p+slope*.116;
    float tied=exp(-pow(abs(hem.y+.17)*2.7,2.));
    float spread=mix(.14,.48,style)*(1.-.53*tied);
    float r=abs(hem.x)/halfSize.x;
    float folds=hem.x*(24.+style*12.)+1.26*tied*sign(hem.x)+.37*hem.y;
    float detail=1.-smoothstep(.25,2.7,fwidth(folds));
    float pleat=.81+detail*(.19*cos(folds)-.12*sin(folds*2.+.55));
    float fabric=smoothstep(1.-spread-.03,1.-spread+.03,r)*(1.-door);
    vec3 cotton=mix(vec3(.4,.44,.38),vec3(.56,.45,.316),style);
    wall=mix(wall,cotton*pleat*(.87-.35*hem.y),fabric);
    float edge=min(halfSize.x-abs(p.x),halfSize.y-abs(p.y));
    return wall*(.5+.5*smoothstep(.0,.11,edge));
  }
`
