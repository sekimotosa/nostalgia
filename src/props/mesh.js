import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const PI = Math.PI;
export const TAU = 2 * PI;
export const sides = [-1, 1];
const origin = [0, 0, 0];
const unit = [1, 1, 1];
const up = new THREE.Vector3(0, 1, 0);
const cube = new THREE.BoxGeometry();
const plane = new THREE.PlaneGeometry();
const cylinders = new Map();
const vector = point => new THREE.Vector3(...point);

function transform(p, r, s = unit) {
  const q = r.isQuaternion ? r : new THREE.Quaternion().setFromEuler(new THREE.Euler(...r));
  return new THREE.Matrix4().compose(vector(p), q, vector(s));
}

// p increases along columns, q along rows. The outward normal is dp × dq.
export function surface(cols, rows, sample) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const p = i / cols, q = j / rows;
      const point = sample(p, q, i, j);
      const k = pos.length / 3;
      pos.push(point[0], point[1], point[2]);
      uv.push(point[3] ?? p, point[4] ?? q);
      if (i < cols && j < rows) {
        idx.push(k, k + 1, k + cols + 1, k + 1, k + cols + 2, k + cols + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Geometry is baked once, so hundreds of small fasteners, lamps, cables and
// trim pieces can share a few indexed draw calls and regular Three.js lighting.
export class Batch {
  constructor(coarse = false) {
    this.coarse = coarse;
    this.frame = new THREE.Matrix4();
    this.parts = new Map();
  }

  at(p, rotation, draw) {
    const parent = this.frame;
    this.frame = parent.clone().multiply(transform(p, rotation));
    draw();
    this.frame = parent;
  }

  add(style, color, geom, p = origin, r = origin, s = unit) {
    const m = this.frame.clone().multiply(transform(p, r, s));
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(m);
    const tint = new THREE.Color(color);
    const { material, uvRect, texel } = style;
    let a = this.parts.get(material);
    if (!a) {
      a = { pos: [], nor: [], col: [], uv: [], idx: [] };
      this.parts.set(material, a);
    }
    const base = a.pos.length / 3;
    const { position, normal, uv, color: shade } = geom.attributes;
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(m);
      a.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
      a.nor.push(v.x, v.y, v.z);
      if (shade) a.col.push(tint.r * shade.getX(i), tint.g * shade.getY(i), tint.b * shade.getZ(i));
      else a.col.push(tint.r, tint.g, tint.b);
      if (texel != null) a.uv.push(texel, 0.5);
      else if (uvRect) a.uv.push(uvRect[0] + uvRect[2] * uv.getX(i), uvRect[1] + uvRect[3] * uv.getY(i));
      else a.uv.push(uv.getX(i), uv.getY(i));
    }
    if (geom.index) {
      for (const i of geom.index.array) a.idx.push(base + i);
    } else {
      for (let i = 0; i < position.count; i++) a.idx.push(base + i);
    }
  }

  box(style, color, p, size, bevel = 0, r = origin, sections = 1) {
    if (this.coarse && Math.max(...size) < 0.037) return;
    if (this.coarse) {
      if (bevel < 0.034) bevel = 0;
      sections = 1;
    }
    if (bevel > 0) this.add(style, color, new RoundedBoxGeometry(...size, sections, bevel), p, r);
    else this.add(style, color, cube, p, r, size);
  }

  panel(style, p, size, r = origin, color = 0xffffff) {
    this.add(style, color, plane, p, r, [size[0], size[1], 1]);
  }

  cylinder(style, color, p, radius, length, r = origin, sides = 12, top = radius) {
    if (this.coarse && radius < 0.008) return;
    if (this.coarse) sides = Math.min(sides, radius < 0.07 ? 6 : 12);
    const key = sides + '-' + (top / radius);
    let g = cylinders.get(key);
    if (!g) {
      g = new THREE.CylinderGeometry(top / radius, 1, 1, sides);
      cylinders.set(key, g);
    }
    this.add(style, color, g, p, r, [radius, length, radius]);
  }

  rod(style, color, start, end, radius, sides = 7, top = radius) {
    const a = vector(start), b = vector(end);
    const delta = b.clone().sub(a), length = delta.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(up, delta.normalize());
    this.cylinder(style, color, a.lerp(b, 0.5).toArray(), radius, length, quat, sides, top);
  }

  pipe(style, color, points, radius, segments = 16, sides = 6, closed = false) {
    if (this.coarse) {
      if (radius < 0.007) return;
      segments = Math.max(4, Math.floor(segments / 3));
      sides = 4;
    }
    const curve = new THREE.CatmullRomCurve3(points.map(vector), closed);
    this.add(style, color, new THREE.TubeGeometry(curve, segments, radius, sides, closed));
  }

  ring(style, color, p, radius, tube, r = origin, segments = 24, sides = 6) {
    if (this.coarse) {
      if (tube < 0.008) return;
      segments = Math.min(segments, 12);
      sides = 4;
    }
    this.add(style, color, new THREE.TorusGeometry(radius, tube, sides, segments), p, r);
  }

  lathe(style, color, p, profile, r = origin, sides = 24) {
    const path = profile.map(([x, y]) => new THREE.Vector2(x, y));
    this.add(style, color, new THREE.LatheGeometry(path, sides), p, r);
  }

  finish(parent, name) {
    for (const [material, a] of this.parts) {
      const g = new THREE.BufferGeometry();
      for (const [key, values, stride] of [
        ['position', a.pos, 3], ['normal', a.nor, 3], ['color', a.col, 3], ['uv', a.uv, 2],
      ]) {
        g.setAttribute(key, new THREE.Float32BufferAttribute(values, stride));
      }
      g.setIndex(a.idx);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      mesh.name = name + ' · ' + material.name;
      mesh.castShadow = !material.transparent && !material.alphaTest;
      mesh.receiveShadow = !material.isMeshBasicMaterial;
      parent.add(mesh);
    }
    this.parts.clear();
  }
}
