// The giant's skin (daidara.js): a living body like deep water, not rock. It
// is translucent and wet: dense and dark blue in the middle, thin and pale at
// the edges where the sky shows through, and its surface shines like a wet
// thing's (the sky and the sun glint on slow swells that drift over it). Deep
// inside, darker currents wind slowly through it, and here and there its own
// light runs along them, pulse after slow pulse, faint by day and plain in the
// dark, when its outline burns a cold blue-white and motes of light drift
// inside it. So even at night it reads as a creature, not as a cloud's shadow.
// The forest it still carries on its back (daidara.js) keeps the mountain's
// serrated crest.
//
// Drawn as a transparent body that still writes depth: the ridges in front
// cover it, the sky and the clouds behind show through it, and the film's
// aerial perspective reads it at its true distance. Its parts first lay down
// their depth together, so only the nearest surface of the whole body is
// shaded; where one part runs into another (a shoulder into the chest, the
// hump into the back) the pale edge fades, so the joins don't show as seams.

// Value noise and motes. Motes: a lattice of cells in the giant's frame,
// sliced by the view ray at a few depths behind the surface. A cell holds a
// mote now and then; the lattice drifts up and sways, so motes slide through
// the slices and come and go. Size is held to at least about a pixel, energy
// kept.
const motes = /* glsl */`
  float moteHash(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
  float smoothNoise(vec3 p){
    vec3 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(mix(moteHash(i),moteHash(i+vec3(1,0,0)),f.x),mix(moteHash(i+vec3(0,1,0)),moteHash(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(moteHash(i+vec3(0,0,1)),moteHash(i+vec3(1,0,1)),f.x),mix(moteHash(i+vec3(0,1,1)),moteHash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  float motesAt(vec3 q, float cell, float chance, float radius){
    vec3 id=floor(q/cell), f=q/cell-id;
    float h=moteHash(id);
    if(h<1.-chance) return 0.;
    vec3 c=vec3(fract(h*13.17),fract(h*71.71),fract(h*37.37))*.6+.2;
    c+=.12*vec3(sin(time*.31+h*40.),sin(time*.23+h*17.),cos(time*.27+h*29.));
    float d=length(f-c)*cell;
    float twinkle=.55+.45*sin(time*(.6+h)+h*91.);
    return exp(-d*d/(radius*radius))*twinkle;
  }
`

// How many parts the body has at most (daidara.js fills `bodies`).
export const PARTS = 16

// part: which of `bodies` this vertex belongs to (the same for a whole part).
export const skinVertex = /* glsl */`
  attribute float part;
  varying vec3 location;
  varying vec3 slope;
  varying vec3 local;
  varying float partId;
  void main(){
    vec4 w=modelMatrix*vec4(position,1.);
    location=w.xyz;
    local=position;
    partId=part;
    slope=normalize(mat3(modelMatrix)*normal);
    gl_Position=projectionMatrix*viewMatrix*w;
  }
`

export const skinFragment = /* glsl */`
  #define PARTS ${PARTS}
  uniform vec3 sun;
  uniform float presence;
  uniform float mist;
  uniform float time;
  uniform float night;
  uniform float pixel;
  uniform vec3 origin;
  uniform vec4 eyes;
  uniform vec3 gain;
  uniform vec3 water;
  // World to each part's unit ellipsoid (its rough shape).
  uniform mat4 bodies[PARTS];
  SUN_MASK
  HAZE
  varying vec3 location;
  varying vec3 slope;
  varying vec3 local;
  varying float partId;
  ${motes}
  void main(){
    vec3 n=normalize(slope);
    vec3 viewpoint=location-cameraPosition;
    float dist=length(viewpoint);
    vec3 v=viewpoint/dist;
    if(dot(n,v)>0.) n=-n;
    float facing=clamp(-dot(n,v),0.,1.);
    // Where this part runs into another, it is no edge: the join.
    float joined=0.;
    for(int i=0;i<PARTS;i++){
      if(abs(float(i)-partId)<.5) continue;
      float e=length((bodies[i]*vec4(location,1.)).xyz);
      joined=max(joined,1.-smoothstep(.96,1.16,e));
    }
    float open=1.-joined;
    // Thin where the view grazes it: the edge.
    float thin=pow(1.-facing,2.)*open;
    float edge=pow(1.-facing,3.5)*open;
    float sunlight=cloudMask(location);
    vec3 g=location-origin;

    // Slow swells drifting over the wet skin (tens of metres, half a minute
    // or more): they tilt the surface the sky and the sun glint on.
    vec3 sp=g*.011+vec3(0.,-time*.016,0.);
    vec3 swell=vec3(smoothNoise(sp),smoothNoise(sp+vec3(4.1,2.3,-1.7)),smoothNoise(sp+vec3(-3.7,1.9,5.3)))-.5;
    vec3 wet=normalize(n+swell*.9);
    vec3 r=reflect(v,wet);

    // Inside: dark currents winding through the deep, seen a little behind
    // the surface (they slide against the skin as it turns), slowly flowing.
    vec3 ip=(g+v*30.)*.014;
    vec3 warp=vec3(smoothNoise(ip*1.7+vec3(0.,time*.007,0.)),smoothNoise(ip*1.7+vec3(7.1,-time*.006,2.9)),0.)-.5;
    float relief=smoothNoise(ip+warp*.9+vec3(0.,-time*.004,0.))+.45*smoothNoise(ip*2.6+warp*1.4+3.1);
    float vein=1.-smoothstep(.015,.06,abs(relief-.95));
    float ink=max(smoothstep(1.02,1.16,relief),vein);
    float current=smoothNoise(g*.0065+vec3(.3,-time*.012,.7));
    // Its own light runs along some currents: slow pulses climbing the body.
    float lane=1.-smoothstep(.05,.2,abs(relief-.5));
    float pulse=smoothstep(.55,1.,sin(g.y*.022-time*.21+relief*6.)*.5+.5);
    float runs=lane*pulse*smoothstep(.25,.6,smoothNoise(ip*.8+vec3(1.3,-time*.01,4.2)));

    // By day: deep water-blue lit from the sky; the sun passes through the
    // thin edges (strongest from behind), so its outline is the palest part.
    vec3 ambient=vec3(.205,.259,.36)*daySky.rgb;
    float lit=max(0.,dot(n,sun)*.6+.4);
    float through=.4+1.5*pow(max(0.,dot(v,sun)),2.);
    vec3 deep=vec3(.012,.045,.12)*mix(.4,1.,night)*(1.-.6*ink)*(1.-.35*vein)*(.8+.4*current);
    vec3 c=deep*(ambient*(1.1+.3*n.y)+daySun*sunlight*lit*.7);
    // Light scattered in its depth: the sunlit flanks glow teal from within.
    float sunward=max(0.,dot(n,sun));
    c+=vec3(.003,.03,.05)*daySun*sunlight*sunward*(.6+.4*current)*(1.-.5*ink);
    // Clear deep water: skylight scattered inside tints it teal, enough to
    // read through the summer air at its distance (film.js lifts anything
    // that far toward the grey-blue of the far ridges); the dark currents
    // hold less of it.
    c+=water*daySky.rgb*(1.-night)*(.6+.4*current)*(1.-.8*ink);
    // Sunlight bent by the swells inside it: a slow net of brighter water.
    float cn=smoothNoise(ip*2.3+warp*2.+vec3(time*.009,0.,-time*.007));
    float caustic=pow(1.-abs(cn*2.-1.),6.);
    c+=vec3(.02,.12,.13)*daySun*sunlight*caustic*(.35+.65*sunward)*(1.-.5*ink)*(1.-night);
    vec3 pale=vec3(.4,.72,.86);
    c=mix(c,pale*(ambient*.75+daySun*sunlight*through*.1),thin*mix(.3,.5,night));

    // In the dark: its own cold light. A faint inner glow that the dark
    // currents break up, the edge burning blue-white, motes deep inside.
    vec3 inner=vec3(.0002,.0035,.016)*(.15+.85*current*current)*(1.-.95*ink)*(.3+.7*thin);
    vec3 rim=vec3(.28,.62,.78)*(.02*thin+.3*edge);
    vec3 glow=(inner*gain.x+rim*gain.y)*night;
    // The running light: faint by day, plain at night.
    glow+=vec3(.09,.42,.4)*runs*mix(.08,.7,night);
    // Motes: three slices behind the surface, drifting up; fine sparks just
    // under the skin, many near the thin edge.
    vec3 q=g-vec3(0.,time*1.6,0.);
    float rad=max(2.4,1.1*pixel*dist), energy=min(1.,5.8/(rad*rad));
    float m=motesAt(q+v*24.,28.,.4,rad)+motesAt(q+v*62.+vec3(17.,5.,3.),34.,.4,rad)*.75+motesAt(q+v*120.+vec3(3.,29.,11.),40.,.4,rad)*.5;
    m+=(.6+1.4*thin)*(motesAt(q+v*6.+vec3(9.,1.,4.),14.,.16+.5*thin,rad*.7)+motesAt(q+v*14.+vec3(2.,7.,5.),11.,.12+.4*thin,rad*.6));
    vec3 light=vec3(.5,.75,.7)*m*energy*(1.-.3*edge)*gain.z;
    #ifdef EYES
      // Two pale eyes under the brow, sunk in dark hollows.
      vec3 e=vec3(abs(local.x),local.yz)-eyes.xyz;
      float eyeDist=length(e);
      float hollow=1.-smoothstep(eyes.w*.9,eyes.w*2.2,eyeDist);
      c*=1.-.6*hollow;
      float pupil=1.-smoothstep(eyes.w*.35,eyes.w,eyeDist);
      glow+=vec3(.75,.95,.85)*pupil*(.05+1.2*night);
      c+=vec3(.5,.56,.5)*pupil*.04*(1.-night);
    #endif

    // The wet sheen: the sky mirrored on the swells (strongest where the
    // view grazes it), and the sun glinting on them.
    float fresnel=(.03+.97*pow(1.-clamp(-dot(v,wet),0.,1.),5.))*(.35+.65*open)*.7;
    vec3 skyMirror=mix(vec3(.3,.42,.55),vec3(.1,.2,.42),smoothstep(-.05,.6,r.y))*daySky.rgb*smoothstep(-.35,.05,r.y);
    skyMirror+=vec3(.006,.02,.035)*night;
    float glint=max(0.,dot(r,sun));
    vec3 sheen=skyMirror*fresnel*.9+daySun*sunlight*(pow(glint,220.)*5.+pow(glint,28.)*.2)*(.3+.7*fresnel);

    // Waist-deep in the valley's air: near the skyline it takes the haze of
    // the ridge in front of it, and rises out of it, clearer, above.
    float air=mix(1.,presence*mix(.45,.65,night),smoothstep(mist-25.,mist+35.,location.y));
    // The thin edge lets the sky through; the dense middle hardly. By day it
    // is denser: a sunlit cloud behind is many times brighter than the body,
    // and even a tenth of it through the middle would unmake it.
    float alpha=mix(mix(.97,.88,night),mix(.72,.48,night),thin)*(1.-.25*edge*night);
    // The sheen lies on the surface: it does not fade with the body's alpha.
    vec3 col=ridgeAir(c+glow*.4+sheen/alpha,viewpoint*air,sunlight);
    // Its light crosses the air better than its body's colour does: the
    // outline and the motes stay sharp where the body pales.
    float haze=1.-exp(-pow(dist*air*.00149,1.23));
    col+=(glow*.6+light*(.06+.94*night))*(1.-.55*haze);
    gl_FragColor=vec4(col,alpha);
  }
`
