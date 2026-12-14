import * as THREE from 'three';
import { Batch, PI, TAU, sides } from './mesh.js';
import { body, cabin, registration, silver } from './cab.js';

const forward = [PI / 2, 0, 0];
const across = [0, 0, PI / 2];
const tyre = 0x37342f, rim = 0xdcd7c1, blackSteel = 0x38332e;
const wheelY = 0.236;
const axles = [-0.929, 0.858];

function wheel(b, s) {
  if (b.coarse) {
    b.cylinder(s.rubber, tyre, [0, 0, 0], 0.238, 0.124, forward);
    b.cylinder(s.enamel, rim, [0, 0, 0.063], 0.146, 0.009, forward);
    b.cylinder(s.chrome, silver, [0, 0, 0.073], 0.061, 0.018, forward);
    return;
  }
  // Lathed tyre with sidewall bulge, shoulder and circumferential tread cuts.
  b.lathe(s.rubber, tyre, [0, 0, 0], [
    [0.137, -0.045], [0.182, -0.065], [0.217, -0.058], [0.232, -0.045],
    [0.238, -0.036], [0.238, -0.021], [0.232, -0.018], [0.238, -0.015],
    [0.238, 0.015], [0.232, 0.018], [0.238, 0.021], [0.238, 0.036],
    [0.232, 0.05], [0.206, 0.066], [0.18, 0.07], [0.139, 0.059], [0.135, 0.055],
  ], forward, 32);
  b.ring(s.rubber, 0x4a4238, [0, 0, 0.068], 0.185, 0.0036, undefined, 32, 4);
  for (let i = 0; i < 32; i++) {
    const a = i * TAU / 32;
    b.box(s.rubber, 0x292623, [0.237 * Math.cos(a), 0.237 * Math.sin(a), 0], [0.003, 0.011, 0.082], 0,
      [0.165, 0, a, 'ZXY']);
  }
  b.lathe(s.enamel, rim, [0, 0, 0], [
    [0, -0.054], [0.139, -0.054], [0.148, 0.057], [0.144, 0.065],
    [0.127, 0.058], [0.126, 0.033], [0.108, 0.038], [0.091, 0.061],
    [0.075, 0.063], [0.065, 0.055], [0, 0.054],
  ], forward, 28);
  b.ring(s.steel, 0x675d4b, [0, 0, 0.059], 0.133, 0.002, undefined, 28, 4);
  b.lathe(s.chrome, silver, [0, 0, 0.058], [
    [0.056, -0.009], [0.055, 0.012], [0.036, 0.023], [0, 0.027],
  ], forward, 20);
  b.cylinder(s.steel, 0x978574, [0, 0, 0.083], 0.022, 0.011, forward, 14);
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4;
    b.at([0, 0, 0], [0, 0, a], () => {
      b.add(s.rubber, 0x2e302e, new THREE.CircleGeometry(1, 10), [0, 0.108, 0.043], [-0.68, 0, 0], [0.018, 0.012, 1]);
      if (i % 2 === 0) b.cylinder(s.steel, 0x827b72, [0.031, 0.066, 0.064], 0.0104, 0.016, forward, 6);
    });
  }
  b.rod(s.rubber, tyre, [0.106, 0.055, 0.036], [0.097, 0.053, 0.066], 0.004, 5);
}

function chassis(b, s) {
  for (const d of sides) {
    b.box(s.lead, blackSteel, [d * 0.342, 0.368, -0.029], [0.085, 0.13, 2.77]);
    b.box(s.rubber, 0x312d29, [d * 0.433, 0.363, 0.027], [0.088, 0.196, 0.512], 0.029);
    b.box(s.rubber, tyre, [d * 0.549, 0.224, -1.214], [0.164, 0.235, 0.017], 0, [0.09, 0, 0]);
    for (const z of axles) {
      b.at([d * 0.557, wheelY, z], [0, d * PI / 2, 0], () => wheel(b, s));
      b.panel(s.shadow, [d * 0.525, 0.004, z], [0.53, 0.51], [-PI / 2, 0, 0], 0x130f0b);
      b.pipe(s.lead, blackSteel, [[d * 0.345, 0.32, z - 0.354], [d * 0.345, 0.227, z],
        [d * 0.345, 0.32, z + 0.354]], 0.032, 8, 5);
    }
    b.pipe(s.lead, blackSteel, [[d * 0.584, 0.303, -1.219], [d * 0.584, 0.482, -1.185],
      [d * 0.584, 0.531, -0.929], [d * 0.584, 0.482, -0.698],
      [d * 0.584, 0.291, -0.643]], 0.024, 16, 6);
  }
  for (const z of axles) {
    b.cylinder(s.lead, blackSteel, [0, wheelY, z], 0.045, 1.062, across);
    b.cylinder(s.lead, blackSteel, [0, wheelY, z], 0.091, 0.204, across);
  }
  b.box(s.lead, 0x39362d, [0.4, 0.388, -0.296], [0.28, 0.226, 0.52], 0.058);
  for (const z of [-0.491, -0.113]) b.box(s.steel, 0x76624e, [0.545, 0.388, z], [0.017, 0.203, 0.031]);
  b.cylinder(s.steel, 0xaf9975, [0.556, 0.414, -0.367], 0.041, 0.056, across, 12);
  b.cylinder(s.lead, 0x695a46, [-0.317, 0.242, -1.129], 0.048, 0.476, forward, 12);
  b.cylinder(s.steel, 0x786755, [-0.317, 0.231, -1.408], 0.023, 0.178, forward);
  b.cylinder(s.rubber, 0x171817, [-0.317, 0.231, -1.498], 0.017, 0.003, forward);
  // Additional soft contact under the shaded axle cavity.
  b.panel(s.shadow, [0, 0.003, -0.01], [2.13, 4.14], [-PI / 2, 0, 0], 0x21160c);
}

// Each stamped panel has a raised perimeter, rolled lip and separate catches.
function gate(b, s, length, count) {
  b.box(s.paint, body, [0, 0.753, 0], [length, 0.288, 0.044], 0.011);
  b.box(s.enamel, 0x7ba8ac, [0, 0.894, 0], [length + 0.019, 0.031, 0.057], 0.009);
  b.box(s.enamel, 0x5c8d90, [0, 0.624, 0], [length, 0.026, 0.049], 0.006);
  if (b.coarse) return;
  const step = length / count;
  for (let i = 0; i < count; i++) {
    const dx = step * (i + 0.5 - count / 2);
    b.box(s.enamel, 0x669499, [dx, 0.752, 0.022], [step - 0.057, 0.146, 0.013], 0.006);
    b.box(s.paint, 0x87b8bd, [dx, 0.757, 0.026], [step - 0.07, 0.13, 0.014], 0.007);
  }
  for (const d of sides) {
    const x = d * (length * 0.5 - 0.043);
    b.box(s.steel, 0x6c6a57, [x, 0.825, 0.026], [0.038, 0.081, 0.023], 0.004);
    b.rod(s.steel, 0xa69375, [x, 0.834, 0.041], [x - 0.074 * d, 0.781, 0.045], 0.008);
    b.cylinder(s.lead, 0x594734, [x, 0.826, 0.04], 0.009, 0.017, forward, 7);
  }
  for (const f of [-0.37, 0, 0.37]) {
    const x = f * length;
    b.box(s.enamel, 0x547e87, [x, 0.628, 0.027], [0.074, 0.094, 0.021], 0.006);
    b.cylinder(s.lead, 0x967457, [x, 0.61, 0.039], 0.017, 0.127, across, 10);
    b.cylinder(s.steel, silver, [x, 0.649, 0.038], 0.006, 0.008, forward, 6);
  }
}

function cargoBed(b, s) {
  b.box(s.paint, body, [0, 0.581, -0.617], [1.254, 0.073, 1.71], 0.011);
  for (let i = -6; i <= 6; i++) b.box(s.enamel, 0x688f93, [i * 0.088, 0.621, -0.627], [0.039, 0.01, 1.632]);
  for (const d of sides) {
    b.at([d * 0.61, 0, -0.604], [0, d * PI / 2, 0], () => gate(b, s, 1.662, 3));
    b.box(s.paint, body, [d * 0.562, 1.02, 0.223], [0.044, 0.841, 0.047], 0.006);
    b.rod(s.enamel, 0x70a3ac, [d * 0.562, 1.09, 0.224], [d * 0.56, 0.634, -0.042], 0.013);
    b.rod(s.enamel, body, [d * 0.562, 1.417, 0.221], [d * 0.562, 1.446, 0.164], 0.015);
    for (let k = 0; k < 4; k++) {
      const z = -1.311 + 0.467 * k;
      b.pipe(s.steel, 0x5d5e56, [[d * 0.611, 0.564, z], [d * 0.63, 0.517, z],
        [d * 0.651, 0.522, z], [d * 0.657, 0.552, z]], 0.007, 7, 4);
    }
  }
  for (const y of [0.94, 1.171, 1.407]) b.box(s.enamel, body, [0, y, 0.222], [1.137, 0.029, 0.035], 0.008);
  b.at([0, 0, -1.46], [0, PI, 0], () => {
    gate(b, s, 1.256, 2);
    b.panel(s.label.weight, [0.442, 0.732, 0.034], [0.138, 0.048]);
    b.box(s.lead, blackSteel, [0, 0.463, -0.073], [1.192, 0.168, 0.09], 0.014);
    b.box(s.steel, 0x6e837b, [0, 0.375, -0.065], [1.149, 0.051, 0.072], 0.009);
    registration(b, s, 0, 0.452, -0.021);
    b.box(s.enamel, body, [0, 0.52, -0.002], [0.095, 0.024, 0.061], 0.01);
    for (const d of sides) {
      b.box(s.rubber, tyre, [d * 0.446, 0.468, -0.028], [0.21, 0.113, 0.033], 0.015);
      b.box(s.porcelain, 0xb61c0d, [d * 0.415, 0.468, -0.012], [0.118, 0.089, 0.03], 0.014);
      b.box(s.porcelain, 0xe8770e, [d * 0.511, 0.468, -0.012], [0.06, 0.089, 0.03], 0.012);
      b.cylinder(s.chrome, silver, [d * 0.338, 0.619, 0.035], 0.034, 0.022, forward, 15);
      b.cylinder(s.lens, 0xd92717, [d * 0.338, 0.619, 0.048], 0.028, 0.012, forward, 15);
    }
  });
}

function melon(b, s, p, tilt) {
  const g = new THREE.SphereGeometry(1, 26, 13);
  const pos = g.getAttribute('position'), colors = [];
  const dark = new THREE.Color(0x1e4226), light = new THREE.Color(0x849847);
  const mixed = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const phase = 7 * Math.atan2(z, x) + 0.63 * Math.sin(y * 19 + x * 8) + tilt * 5;
    mixed.copy(dark).lerp(light, Math.min(1, Math.max(0, 0.64 + Math.sin(phase) * 1.39)));
    mixed.multiplyScalar(0.84 + 0.16 * Math.cos(x * 79 + z * 81) - 0.38 * Math.abs(y) ** 12);
    colors.push(mixed.r, mixed.g, mixed.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  b.add(s.enamel, 0xffffff, g, p, [0.45 + tilt, 0.25, 0.55 - tilt], [0.118, 0.133, 0.118]);
}

function crate(b, s, rng, withMelons) {
  const board = new THREE.BoxGeometry(1, 1, 1);
  const uv = board.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 0.115, 0.33 + uv.getX(i) * 0.32);
  b.box(s.timber, 0x956b3d, [0, 0.014, 0], [0.553, 0.028, 0.55]);
  for (const d of sides) {
    for (const f of sides) b.box(s.cedar, 0xe1b26e, [d * 0.242, 0.144, f * 0.241], [0.041, 0.286, 0.041]);
  }
  for (let i = 0; i < 4; i++) {
    b.at([0, 0, 0], [0, i * PI / 2, 0], () => {
      for (let level = 0; level < 3; level++) {
        const y = 0.063 + level * 0.092;
        const wood = rng() > 0.5 ? 0xd89b56 : 0xe6b875;
        b.add(s.cedar, wood, board, [0, y, 0.27], [0, 0, 0], [0.548, 0.078, 0.017]);
        for (const d of sides) b.cylinder(s.lead, 0x524732, [d * 0.246, y, 0.279], 0.004, 0.004, forward, 5);
      }
      b.panel(s.label.produce, [0, 0.246, 0.2795], [0.215, 0.064]);
    });
  }
  if (!withMelons) return;
  for (const d of sides) {
    for (const f of sides) melon(b, s, [d * 0.127, 0.158, f * 0.127], rng() - 0.45);
  }
  melon(b, s, [0.005, 0.342, 0.006], 0.48);
}

function harvest(b, s, rng) {
  if (b.coarse) {
    b.box(s.timber, 0xae7e48, [0, 0.766, -0.296], [1.111, 0.281, 0.566]);
    b.cylinder(s.timber, 0xd2a957, [0.367, 0.955, -0.206], 0.149, 0.114, undefined, 10, 0.082);
    b.add(s.enamel, 0x527037, new THREE.SphereGeometry(0.122, 8, 5), [-0.28, 0.967, -0.284]);
    return;
  }
  b.at([-0.283, 0.626, -0.289], [0, 0.016, 0], () => crate(b, s, rng, true));
  b.at([0.278, 0.626, -0.305], [0, -0.021, 0], () => crate(b, s, rng, false));
  // A sun-bleached straw hat left on the rim of the empty crate.
  b.at([0.367, 0.907, -0.206], [0.014, 0, 0], () => {
    b.lathe(s.timber, 0xd2a957, [0, 0, 0], [
      [0.084, 0.001], [0.206, 0.004], [0.209, 0.009], [0.2, 0.014],
      [0.116, 0.017], [0.115, 0.057], [0.098, 0.099], [0.061, 0.116], [0, 0.122],
    ], undefined, 28);
    b.cylinder(s.cloth, 0x363b45, [0, 0.037, 0], 0.118, 0.026, undefined, 24, 0.117);
    for (let i = 0; i < 6; i++) {
      b.ring(s.timber, 0xb17e39, [0, 0.017, 0], 0.12 + i * 0.016, 0.0018, forward, 28, 4);
    }
  });
  const twine = 0xb49461;
  for (let j = 0; j < 6; j++) {
    b.ring(s.cloth, twine, [-0.115 + 0.017 * rng(), 0.634 + j * 0.013, -0.923],
      0.16 + rng() * 0.023, 0.008, [PI / 2 + 0.014, 0, 0], 26, 4);
  }
  b.pipe(s.cloth, twine, [[-0.116, 0.701, -0.753], [0.114, 0.658, -0.798],
    [0.258, 0.632, -1.074], [0.412, 0.628, -1.202]], 0.008, 22, 5);
}

export function buildTruck(ctx, surfaces) {
  const s = { ...surfaces, paint: surfaces.dusty };
  const x = -4.5, z = -5.5, angle = -0.514;
  const truck = new THREE.LOD();
  truck.position.set(x, ctx.ground(x, z), z);
  truck.rotation.y = angle;
  for (const coarse of [false, true]) {
    const b = new Batch(coarse);
    chassis(b, s);
    cabin(b, s);
    cargoBed(b, s);
    harvest(b, s, ctx.random(360));
    const level = new THREE.Group();
    b.finish(level, '川瀬農園の軽トラック');
    truck.addLevel(level, coarse ? (ctx.low ? 10 : 16) : 0, 0.09);
  }
  ctx.scene.add(truck);
  ctx.block(x, z, 1.326, 3.02, angle);
}
