import * as THREE from 'three';

// A subpixel cable breaks into dots if represented by a conventional tube.
// The vertex shader expands its silhouette by one pixel and the fragment
// shader integrates coverage of the original diameter over that pixel.
// position remains a metre-sized ribbon for the ordinary shadow depth pass.
const vertexShader = /* glsl */`
  uniform float viewportHeight;
  attribute vec3 center;
  attribute vec3 direction;
  attribute vec2 transverse;
  varying vec2 band;
  varying vec3 tint;
  #include <fog_pars_vertex>

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(center, 1.);
    vec3 tangent = mat3(modelViewMatrix) * direction;
    vec2 slope = mvPosition.xy * tangent.z - tangent.xy * mvPosition.z;
    vec2 normal = vec2(-slope.y, slope.x) * inversesqrt(dot(slope,slope) + 1e-10);
    float pixel = 2. * max(.01, -mvPosition.z) / (viewportHeight * projectionMatrix[1][1]);
    float radius = transverse.x / pixel;
    band = vec2(radius, transverse.y * (radius + .91));
    mvPosition.xy += normal * band.y * pixel;
    gl_Position = projectionMatrix * mvPosition;
    tint = color;
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */`
  varying vec2 band;
  varying vec3 tint;
  #include <fog_pars_fragment>
  void main() {
    float coverage = smoothstep(-.76, .76, band.x + band.y)
                   - smoothstep(-.76, .76, band.y - band.x);
    // Interpolated bands can leave [0,1] on sliver triangles. Alpha above one
    // makes the blend subtract the background: negative radiance in the HDR
    // target and in the lighting probe, which then spreads it valley-wide.
    gl_FragColor = vec4(tint, clamp(coverage, 0., 1.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class FineLines {
  constructor() {
    this.position = [];
    this.center = [];
    this.direction = [];
    this.transverse = [];
    this.color = [];
    this.indices = [];
  }

  add(points, radius, color = 0x242421) {
    const rgb = new THREE.Color(color);
    const vs = points.map(p => new THREE.Vector3(...p));
    const tangent = new THREE.Vector3();
    const normal = new THREE.Vector3();
    for (let i = 0; i < vs.length; i++) {
      const point = vs[i];
      tangent.subVectors(vs[Math.min(i + 1, vs.length - 1)], vs[Math.max(i - 1, 0)]).normalize();
      normal.set(tangent.z, 0, -tangent.x);
      if (normal.lengthSq() < 1e-6) normal.set(1, 0, 0);
      normal.normalize();
      const id = this.position.length / 3;
      for (const sign of [-1, 1]) {
        this.position.push(...point.clone().addScaledVector(normal, radius * sign).toArray());
        this.center.push(...point.toArray());
        this.direction.push(...tangent.toArray());
        this.transverse.push(radius, sign);
        this.color.push(rgb.r, rgb.g, rgb.b);
      }
      if (i) this.indices.push(id - 2, id - 1, id, id, id - 1, id + 1);
    }
  }

  finish(parent, name, shadow = true) {
    const geometry = new THREE.BufferGeometry();
    for (const key of ['position', 'center', 'direction', 'transverse', 'color']) {
      geometry.setAttribute(key, new THREE.Float32BufferAttribute(this[key], key === 'transverse' ? 2 : 3));
    }
    geometry.setIndex(this.indices);
    const material = new THREE.ShaderMaterial({
      name, uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { viewportHeight: { value: 540 } }]),
      side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
      vertexColors: true, fog: true, vertexShader, fragmentShader,
    });
    const mesh = new THREE.Mesh(geometry, material);
    const viewport = new THREE.Vector4();
    mesh.onBeforeRender = renderer => {
      material.uniforms.viewportHeight.value = renderer.getCurrentViewport(viewport).w;
    };
    mesh.castShadow = shadow;
    mesh.name = name;
    parent.add(mesh);
  }
}
