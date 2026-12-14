import * as THREE from 'three';
import { Batch, PI, sides, surface, TAU } from './mesh.js';
import { sheet, texture } from './materials.js';
import { sheen } from './sheen.js';

const granite = 0xa49d89, darkStone = 0x665f50, paleStone = 0xb9b4a5;
const bib = 0xcb291b, hem = 0xe99468;
const wood = 0x886b4c, shade = 0x544436;
const sphere = new THREE.SphereGeometry(1, 12, 8);
const horizontal = [PI / 2, 0, 0];

function oldStone(rng) {
  const c = sheet(256, 256);
  c.fillStyle = '#d3cfc2';
  c.fillRect(0, 0, 256, 256);
  for (let layer = 0; layer < 6; layer++) {
    const size = 8 * 2 ** layer;
    const cell = sheet(size, size);
    const data = cell.createImageData(size, size);
    for (let i = 0; i < data.data.length; i += 4) {
      const v = 255 - (rng() ** 2) * (layer > 3 ? 229 : 167);
      data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
      data.data[i + 3] = 255;
    }
    cell.putImageData(data, 0, 0);
    c.globalAlpha = layer === 5 ? 0.46 : 0.26;
    c.drawImage(cell.canvas, 0, 0, 256, 256);
  }
  for (let i = 0; i < 49; i++) {
    const x = rng() * 256, y = rng() * 256;
    c.fillStyle = i % 3 ? '#5d6240a0' : '#463d2ed2';
    for (let j = 0; j < 19; j++) c.fillRect(x + rng() * 13, y + rng() * 12, 1 + rng() * 4, 1 + rng() * 3);
  }
  const map = texture(c.canvas, true);
  const material = new THREE.MeshStandardMaterial({
    name: '苔むした石', vertexColors: true, map, bumpMap: map, bumpScale: 0.003, roughness: 0.94,
  });
  return { material: sheen(material) };
}

function shelter(b, s, stone) {
  // The deep back edge meets the bank as it drops into the paddy.
  b.box(stone, 0x767955, [0, -0.073, 0], [0.929, 0.47, 0.61], 0.024);
  b.box(stone, 0xa89e86, [0, 0.184, 0], [0.96, 0.084, 0.638], 0.016);
  b.box(stone, 0x96917d, [0, 0.262, 0], [0.865, 0.078, 0.553], 0.009);
  for (const x of sides) {
    for (const z of sides) {
      b.box(s.cedar, wood, [x * 0.37, 0.752, z * 0.202], [0.06, 0.938, 0.06]);
      b.box(s.timber, shade, [x * 0.37, 0.326, z * 0.202], [0.067, 0.053, 0.067]);
    }
    b.box(s.timber, 0x564732, [x * 0.369, 1.181, 0], [0.072, 0.082, 0.68]);
    b.box(s.timber, 0x534431, [0, 1.165, x * 0.204], [0.933, 0.088, 0.062]);
    b.box(s.timber, 0x62533d, [0, 1.254, x * 0.2], [0.052, 0.166, 0.053]);
    for (let i = 0; i < 5; i++) {
      b.box(s.cedar, 0x66523f, [x * 0.373, 0.712, -0.127 + 0.053 * i], [0.023, 0.856, 0.049]);
    }
    b.box(s.timber, shade, [x * 0.383, 0.678, 0], [0.044, 0.041, 0.386]);
    // An old sheet-metal gable, pitched either side of the cedar ridge.
    b.at([x * 0.266, 1.284, 0], [0, 0, -x * 0.43], () => {
      b.box(s.timber, wood, [0, 0, 0], [0.596, 0.031, 0.717]);
      b.box(s.paint, 0x59665f, [0, 0.024, 0], [0.603, 0.015, 0.748]);
      for (const z of sides) b.box(s.timber, 0x695038, [0, -0.003, z * 0.354], [0.608, 0.071, 0.027]);
      for (let i = -2; i <= 2; i++) {
        b.box(s.lead, 0x556158, [0, 0.037, i * 0.172], [0.599, 0.019, 0.008]);
        b.box(s.timber, shade, [0, -0.037, i * 0.141], [0.553, 0.052, 0.027]);
      }
      b.box(s.lead, 0x554b36, [x * 0.291, 0.017, 0], [0.015, 0.034, 0.747]);
    });
  }
  for (let i = -4; i <= 4; i++) b.box(s.cedar, 0x5a4330, [0.0757 * i, 0.714, -0.217], [0.073, 0.857, 0.023]);
  b.box(s.timber, shade, [0, 0.647, -0.228], [0.755, 0.053, 0.044]);
  b.cylinder(s.lead, 0x4b564d, [0, 1.433, 0], 0.036, 0.796, horizontal, 10);
}

function figure(b, s, stone) {
  b.lathe(stone, 0x8a896a, [0, 0, 0], [
    [0.174, 0.298], [0.183, 0.329], [0.172, 0.342], [0.149, 0.349],
    [0.168, 0.376], [0.167, 0.396], [0.081, 0.409], [0, 0.409],
  ], undefined, 22);
  for (let i = 0; i < 13; i++) {
    const a = i * TAU / 13;
    b.at([Math.sin(a) * 0.152, 0.373, Math.cos(a) * 0.152], [0, a, 0], () => {
      b.add(stone, granite, sphere, [0, 0, 0], [-0.259, 0, 0.039], [0.041, 0.027, 0.018]);
    });
  }
  // A robe cut with irregular flutes which fade into the shoulders.
  const profile = [0.132, 0.144, 0.141, 0.131, 0.12, 0.132, 0.149, 0.127, 0.076, 0.066];
  b.add(stone, granite, surface(42, profile.length - 1, (p, t, i, j) => {
    const a = (p - 0.5) * TAU;
    const r = profile[j] + (1 - t) * 0.009 * Math.cos(13 * a + 2 * t + 0.9 * Math.sin(a * 3));
    return [Math.sin(a) * r, 0.399 + 0.449 * t, Math.cos(a) * r * 0.79, p * 1.9, t];
  }));
  for (const d of sides) {
    b.add(stone, granite, sphere, [0.109 * d, 0.617, 0.037], [0.48, 0, -d * 0.34], [0.063, 0.12, 0.069]);
    b.add(stone, granite, sphere, [0.082 * d, 0.586, 0.107], [-0.518, 0.719 * d, d * 0.885], [0.058, 0.105, 0.054]);
  }

  // The cloth hangs lower in front. Its folded edge follows the same section.
  const cloth = (p, t) => {
    const a = (p - 0.5) * 3.8;
    const c = Math.cos(a), radius = 0.089 + (1 - t) * (0.085 + 0.007 * Math.cos(14 * a));
    return [Math.sin(a) * radius, 0.829 - (1 - t) * (0.148 + 0.039 * c) - 0.012 * c,
      radius * c * 0.825 + 0.019];
  };
  b.add(s.cloth, bib, surface(34, 6, cloth));
  b.pipe(s.cloth, hem, Array.from({ length: 32 }, (_, i) => cloth(i / 31, 0)), 0.003, 32, 5);
  b.ring(s.cloth, 0xb21d10, [0, 0.818, 0], 0.087, 0.009, horizontal, 22, 5);
  // Joined palms and a worn groove at the thumbs.
  for (const d of sides) {
    b.add(stone, paleStone, sphere, [0.022 * d, 0.68, 0.154], [0.067, 0, d * 0.117], [0.024, 0.075, 0.039]);
    b.add(stone, granite, sphere, [0.022 * d, 0.655, 0.184], [0.15, d * 0.141, d * 0.38], [0.015, 0.041, 0.012]);
  }

  const face = (x, y) => {
    const fill = Math.max(0, 1 - x * x - y * y);
    const nose = 0.022 * Math.exp(-46 * x * x - 17 * (y + 0.18) ** 2);
    const bridge = 0.009 * Math.exp(-63 * x * x - 9 * (y - 0.07) ** 2);
    const brow = 0.005 * Math.exp(-12 * (Math.abs(x) - 0.35) ** 2 - 68 * (y - 0.146) ** 2);
    const cheek = 0.01 * Math.exp(-12 * (Math.abs(x) - 0.35) ** 2 - 23 * (y + 0.229) ** 2);
    return [x * 0.128, 0.939 + y * 0.134, 0.015 + Math.sqrt(fill) * 0.117 + nose + bridge + brow + cheek];
  };
  b.add(stone, paleStone, surface(34, 24, (p, t) => {
    const angle = (p - 0.5) * TAU, y = -Math.cos(PI * t);
    const x = Math.sin(angle) * Math.sin(PI * t);
    const point = face(x, y);
    if (Math.cos(angle) < 0) point[2] = 0.015 + Math.cos(angle) * Math.sin(PI * t) * 0.117;
    return point;
  }));
  for (const d of sides) {
    b.add(stone, granite, sphere, [d * 0.122, 0.907, 0], [-0.15, 0, 0], [0.022, 0.047, 0.024]);
    const lid = [];
    for (let i = -4; i <= 4; i++) lid.push(face(d * (0.352 + i * 0.044), -0.084 + i * i * 0.0031));
    b.pipe(s.timber, 0x4d493e, lid, 0.0025, 8, 5);
  }
  const smile = [];
  for (let i = -4; i <= 4; i++) smile.push(face(i * 0.043, -0.403 + i * i * 0.003));
  b.pipe(s.timber, darkStone, smile, 0.0021, 8, 5);
  b.add(s.cloth, 0xb8291b, surface(36, 8, (p, t) => {
    const a = (p - 0.5) * TAU, f = t * PI / 2;
    const r = (0.126 + 0.004 * Math.sin(a * 12 + t)) * Math.cos(f);
    return [r * Math.sin(a), 0.985 + 0.108 * Math.sin(f) + 0.007 * Math.cos(a), 0.01 + r * Math.cos(a)];
  }));
  b.ring(s.cloth, 0xce301e, [0, 0.983, 0.01], 0.124, 0.009, [PI / 2 - 0.064, 0, 0], 24);
}

function offerings(b, s) {
  // Flowers cut from the verge and put into an old metal tumbler.
  b.cylinder(s.steel, 0x7b8379, [-0.243, 0.372, 0.126], 0.043, 0.144, undefined, 16, 0.036);
  b.cylinder(s.rubber, 0x323a34, [-0.243, 0.444, 0.126], 0.035, 0.002);
  b.ring(s.chrome, 0xabac9a, [-0.243, 0.444, 0.126], 0.036, 0.003, horizontal, 14, 5);
  for (let i = 0; i < 5; i++) {
    const x = -0.244 + Math.sin(i * 4.1) * 0.061, y = 0.561 + i * 0.029, z = 0.112 + 0.058 * Math.cos(i * 3);
    b.rod(s.timber, 0x52602c, [-0.242, 0.437, 0.126], [x, y, z], 0.0027, 5);
    b.add(s.timber, 0x606c2d, sphere, [(x - 0.242) / 2, (y + 0.44) / 2, (z + 0.126) / 2],
      [0.307, 0, i % 2 ? -0.774 : 0.836], [0.012, 0.045, 0.004]);
    const flower = surface(24, 3, (p, q, j) => {
      const a = p * TAU, radius = q * (j % 2 ? 0.018 : 0.026);
      return [Math.sin(a) * radius, Math.cos(a) * radius, q * q * 0.011];
    });
    b.add(s.cloth, i % 2 ? 0xffc033 : 0xfff5de, flower, [x, y, z], [-0.669, i * 0.39 - 0.78, 0.3]);
    b.add(s.enamel, 0xb38021, sphere, [x, y, z], [0, 0, 0], [0.009, 0.009, 0.009]);
  }
  b.lathe(s.porcelain, 0xf2ecd8, [0.218, 0.301, 0.13], [
    [0.027, 0], [0.027, 0.009], [0.038, 0.017], [0.043, 0.075], [0.04, 0.075], [0.035, 0.015], [0, 0.012],
  ], undefined, 18);
  for (const y of [0.351, 0.364]) b.ring(s.porcelain, 0x34507d, [0.218, y, 0.13], 0.042, 0.0018, horizontal, 18, 4);
  b.cylinder(s.lens, 0x746d42, [0.218, 0.354, 0.13], 0.038, 0.001, undefined, 18);
  b.lathe(s.porcelain, 0xdfded3, [0, 0.301, 0.18], [
    [0.047, 0], [0.049, 0.008], [0.076, 0.027], [0.074, 0.029], [0.046, 0.016], [0, 0.015],
  ], undefined, 18);
  for (const d of sides) b.add(s.cloth, 0xe7d3ab, sphere, [d * 0.024, 0.335, 0.182], [0, 0, 0], [0.024, 0.022, 0.024]);
  b.add(s.cloth, 0xf0e2be, sphere, [0, 0.369, 0.184], [0, 0, 0], [0.024, 0.022, 0.024]);
}

export function buildWayside(ctx, s) {
  const b = new Batch();
  const z = 35, x = ctx.pathX(z) - 1.64, yaw = 1.74;
  const stone = oldStone(ctx.random(352));
  b.at([x, ctx.ground(x, z), z], [0, yaw, 0], () => {
    shelter(b, s, stone);
    b.at([0, 0, -0.003], [0, 0, 0], () => figure(b, s, stone));
    offerings(b, s);
  });
  b.finish(ctx.scene, '田の神さまの辻のお地蔵さん');
  ctx.block(x, z, 0.953, 0.637, yaw);
}
