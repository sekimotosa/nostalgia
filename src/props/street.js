import * as THREE from 'three';
import { Batch, PI, sides, surface } from './mesh.js';

const horizontal = [PI / 2, 0, 0];
const steel = 0x717268, dark = 0x493e2e, orange = 0xf46a20;

function bend(width, height, y0, radius, segments = 16) {
  return surface(segments, 1, (p, q) => {
    const angle = (p - 0.5) * width / radius;
    return [Math.sin(angle) * radius, y0 + q * height, Math.cos(angle) * radius];
  });
}

function foot(b, s, radius, y = 0.13) {
  b.cylinder(s.timber, 0x8f8d80, [0, y * 0.5 - 0.06, 0], radius, y + 0.12, undefined, 16, radius * 0.94);
  b.cylinder(s.steel, dark, [0, y + 0.008, 0], radius * 0.71, 0.022, undefined, 14);
  for (const x of sides) {
    for (const z of sides) b.cylinder(s.lead, 0x877265, [x * radius * 0.35, y + 0.024, z * radius * 0.35], 0.012, 0.018, undefined, 6);
  }
}

function mail(ctx, b, s) {
  const x = -2.335, z = -11.12;
  const red = 0xcb301b, oxide = 0x802715;
  b.at([x, ctx.ground(x, z), z], [0, 1.08, 0], () => {
    b.cylinder(s.timber, 0x969385, [0, -0.022, 0], 0.253, 0.165, undefined, 24, 0.24);
    b.lathe(s.paint, red, [0, 0, 0], [
      [0.224, 0.056], [0.223, 0.085], [0.21, 0.098], [0.208, 0.143], [0.188, 0.159],
      [0.183, 0.17], [0.183, 0.798], [0.19, 0.805], [0.192, 0.837], [0.182, 0.85],
      [0.184, 1.216], [0.20, 1.23], [0.214, 1.254], [0.217, 1.28], [0.16, 1.313],
      [0.092, 1.331], [0, 1.34],
    ], undefined, 36);
    for (const [r, y] of [[0.208, 0.109], [0.192, 0.823], [0.217, 1.265]]) {
      b.ring(s.enamel, 0xb6301d, [0, y, 0], r, 0.008, horizontal, 28);
    }
    b.add(s.lead, oxide, bend(0.273, 0.111, 1.08, 0.193));
    b.add(s.rubber, 0x100f0e, bend(0.245, 0.076, 1.092, 0.196));
    b.add(s.enamel, red, bend(0.219, 0.028, 1.094, 0.201));
    b.box(s.enamel, red, [0, 1.194, 0.18], [0.263, 0.025, 0.104], 0.01, [0.195, 0, 0]);
    b.add(s.label.post, 0xffffff, bend(0.168, 0.195, 0.866, 0.1854));
    b.add(s.lead, 0x551f14, bend(0.30, 0.50, 0.243, 0.1854));
    b.add(s.paint, 0xb12613, bend(0.289, 0.486, 0.249, 0.19));
    b.cylinder(s.steel, 0x886039, [0, 0.678, 0.194], 0.024, 0.019, horizontal);
    b.box(s.lead, 0x302116, [0, 0.677, 0.205], [0.004, 0.02, 0.002]);
    b.box(s.enamel, oxide, [0, 0.506, 0.186], [0.159, 0.191, 0.035], 0.009);
    b.panel(s.label.collection, [0, 0.506, 0.2045], [0.146, 0.177]);
    for (const d of sides) {
      b.cylinder(s.enamel, oxide, [d * 0.071, 0.24, 0.176], 0.014, 0.061, [0, 0, PI / 2]);
    }
  });
  ctx.block(x, z, 0.426, 0.426);
}

function busStop(ctx, b, s) {
  const x = -2.36, z = -17.07;
  b.at([x, ctx.ground(x, z), z], [0, 0.72, -0.027], () => {
    foot(b, s, 0.207, 0.162);
    b.cylinder(s.paint, 0xc8c4a9, [0, 1.043, 0], 0.032, 1.8, undefined, 14);
    b.cylinder(s.paint, 0x394e52, [0, 0.39, 0], 0.035, 0.46);
    for (const y of [0.69, 0.965, 1.335, 1.717]) {
      b.cylinder(s.lead, dark, [0, y, 0], 0.039, 0.027, undefined, 10);
    }
    b.cylinder(s.paint, 0x7e2916, [0, 1.98, 0], 0.275, 0.076, horizontal, 40);
    for (const d of sides) {
      b.at([0, 0, 0], [0, d < 0 ? PI : 0, 0], () => {
        b.panel(s.label.bus, [0, 1.98, 0.039], [0.552, 0.552]);
        b.ring(s.enamel, 0xaf4527, [0, 1.98, 0.041], 0.271, 0.006, undefined, 36);
        for (const y of [1.745, 2.201]) b.cylinder(s.lead, dark, [0, y, 0.04], 0.007, 0.008, horizontal, 7);
      });
    }
    b.box(s.paint, 0x36535b, [0, 1.195, 0.039], [0.405, 0.47, 0.039], 0.011);
    b.panel(s.label.times, [0, 1.195, 0.0595], [0.369, 0.435]);
    b.box(s.enamel, 0x586761, [0, 1.431, 0.048], [0.429, 0.014, 0.079], 0.003, [0.143, 0, 0]);
    for (const y of [1.001, 1.388]) {
      for (const d of sides) b.cylinder(s.steel, dark, [d * 0.193, y, 0.059], 0.005, 0.009, horizontal, 6);
    }
  });
  ctx.block(x, z, 0.37, 0.37);
}

function curveMirror(ctx, b, s) {
  const x = 2.4, z = -2.4, y = ctx.ground(x, z);
  const yaw = -0.56, pitch = 0.195, height = 2.6, reach = 0.286;
  const radius = 0.40, curvature = 1.21;
  b.at([x, y, z], [0, yaw, 0], () => {
    foot(b, s, 0.158);
    b.cylinder(s.paint, orange, [0, 1.476, 0], 0.046, 2.74, undefined, 16);
    b.cylinder(s.enamel, 0x98451d, [0, 2.856, 0], 0.051, 0.034, undefined, 18);
    for (const h of [0.22, 1.39, 1.79, 2.51, 2.7]) {
      b.cylinder(s.steel, steel, [0, h, 0], 0.051, 0.033, undefined, 14);
    }
    b.box(s.paint, 0x786954, [0, 1.59, 0.054], [0.17, 0.515, 0.02], 0.008);
    b.panel(s.label.caution, [0, 1.59, 0.065], [0.165, 0.508]);
    for (const h of [1.39, 1.79]) {
      for (const d of sides) b.cylinder(s.steel, steel, [d * 0.067, h, 0.066], 0.006, 0.012, horizontal, 6);
    }
    for (const h of [2.51, 2.7]) b.rod(s.steel, steel, [0, h, 0], [0, 2.613, reach - 0.091], 0.032);
    b.at([0, height, reach], [pitch, 0, 0], () => {
      b.lathe(s.paint, orange, [0, 0, 0], [
        [0, -0.143], [0.113, -0.141], [0.162, -0.118], [0.325, -0.076],
        [0.412, -0.031], [0.431, -0.016], [0.432, 0.016], [0.41, 0.028], [0.4, 0.026],
      ], horizontal, 48);
      b.ring(s.enamel, 0xe65d19, [0, 0, 0.009], 0.416, 0.02, undefined, 52, 8);
      b.ring(s.rubber, 0x372d21, [0, 0, 0.013], 0.400, 0.007, undefined, 52);
      for (let i = 0; i < 10; i++) {
        const a = i * PI / 5;
        b.cylinder(s.steel, steel, [0.417 * Math.cos(a), 0.417 * Math.sin(a), 0.029], 0.005, 0.006, horizontal, 6);
      }
      // Folded sun lip. Both faces are visible from the road below.
      for (const d of sides) {
        b.add(s.enamel, d > 0 ? 0xed5e15 : 0xa73b15, surface(30, 1, (u, v) => {
          const a = ((d > 0 ? u : 1 - u) - 0.5) * 2.68;
          const r = d > 0 ? 0.43 : 0.425;
          return [Math.sin(a) * r, Math.cos(a) * r, 0.01 + v * (0.015 + 0.087 * Math.cos(a))];
        }));
      }
    });
  });
  ctx.block(x, z, 0.24, 0.24);

  // A true spherical cap gives a varying normal for the live reflection.
  // Keep it separate from the frame to hide it during probe capture.
  const cap = new THREE.SphereGeometry(curvature, 64, 12, 0, 2 * PI, 0, Math.asin(radius / curvature));
  cap.rotateX(PI / 2);
  cap.translate(0, 0, 0.014 - Math.sqrt(curvature * curvature - radius * radius));
  const mirror = new THREE.Mesh(cap, new THREE.MeshStandardMaterial({
    name: 'polished stainless', color: 0xf0f5f7, metalness: 1, roughness: 0.04,
  }));
  mirror.name = '水ノ瀬橋のカーブミラー';
  mirror.rotation.set(pitch, yaw, 0, 'YXZ');
  mirror.position.set(x + Math.sin(yaw) * reach, y + height, z + Math.cos(yaw) * reach);
  ctx.scene.add(mirror);
  ctx.mirror(mirror);
}

export function buildStreet(ctx, s) {
  const b = new Batch();
  mail(ctx, b, s);
  busStop(ctx, b, s);
  curveMirror(ctx, b, s);
  b.finish(ctx.scene, '水ノ瀬橋');
}
