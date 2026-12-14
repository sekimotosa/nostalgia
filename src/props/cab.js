import * as THREE from 'three';
import { PI, sides, surface } from './mesh.js';

export const body = 0x82bbc4;
const trim = 0xe7e4cf;
const rubber = 0x20201d;
export const silver = 0xd6d2c5;
const handle = 0x34616a;
const across = [0, 0, PI / 2];
const forward = [PI / 2, 0, 0];
const sill = 0.922, eave = 1.554, back = 0.276;
const frontWheel = 0.858;
const cabTaper = y => Math.max(0, (y - sill) / (eave - sill));
const halfWidth = y => 0.643 - 0.049 * cabTaper(y);
const nose = y => 1.439 - 0.139 * cabTaper(y) + (y < sill ? 0.013 * Math.sin((y - 0.25) * 4.69) : 0);
const sideFront = y => nose(y) - 0.169 + 0.021 * cabTaper(y);
const sideRear = y => back + 0.062 + 0.012 * cabTaper(y);

// All neighbouring panels meet on the same tapered, rounded section.
// u runs left to right as seen from outside a given panel.
function front(u, y) {
  const w = halfWidth(y), a = Math.abs(u);
  const t = Math.max(0, (a - 0.762) / 0.238) * PI / 2;
  const x = w * (Math.min(a, 0.762) + 0.238 * Math.sin(t));
  const z = sideFront(y) + (nose(y) - sideFront(y) - 0.017) * Math.cos(t)
    + 0.017 * (1 - Math.min(a / 0.762, 1) ** 2);
  return [Math.sign(u) * x, y, z];
}

function rear(u, y) {
  const w = halfWidth(y), a = Math.abs(u);
  const t = Math.max(0, (a - 0.9) * 10) * PI / 2;
  const x = w * (Math.min(a, 0.9) + 0.1 * Math.sin(t));
  return [-Math.sign(u) * x, y, sideRear(y) - 0.062 * Math.cos(t)];
}

function side(d, u, y) {
  const k = 0.5 + u * d * 0.5;
  return [d * halfWidth(y), y, sideFront(y) * (1 - k) + sideRear(y) * k];
}

// Recessed glass and rolled rubber weather strip. The glass, frame and seal
// all use the same contour, including the rounded corners and A-pillar rake.
function windowPanel(b, s, map, low, high, span, width) {
  const radius = 0.059;
  const edge = y => {
    const d = Math.max(0, radius - Math.min(y - low, high - y));
    return span - (radius - Math.sqrt(Math.max(0, radius ** 2 - d ** 2))) * 2 / width;
  };
  const height = t => low + (high - low) * (1 - Math.cos(t * PI)) * 0.5;
  const metal = (u, y) => [...map(u, y), (1 + u) / 2, (y - 0.24) / 1.33];
  const rows = b.coarse ? 5 : 14;
  for (const [y0, y1] of [[sill, low], [high, eave]]) {
    b.add(s.paint, body, surface(b.coarse ? 12 : 24, 1, (p, q) => metal(p * 2 - 1, y0 + (y1 - y0) * q)));
  }
  for (const d of sides) {
    b.add(s.paint, body, surface(b.coarse ? 2 : 6, rows, (p, q) => {
      const y = height(q);
      const k = d > 0 ? p : 1 - p;
      return metal(d * (k + edge(y) * (1 - k)), y);
    }));
  }
  b.add(s.glass, 0x8aa6a7, surface(b.coarse ? 5 : 12, rows, (p, q) => {
    const y = height(q);
    return map((p * 2 - 1) * edge(y), y);
  }));
  const seal = [];
  for (const d of sides) {
    for (let i = 0; i < 12; i++) {
      const y = d < 0 ? low : high;
      seal.push(map(d * (1 - 2 * i / 12) * edge(y), y));
    }
    for (let i = 0; i < 14; i++) {
      const y = height(d < 0 ? i / 14 : 1 - i / 14);
      seal.push(map(-d * edge(y), y));
    }
  }
  b.pipe(s.rubber, 0x252724, seal, 0.0165, 86, 6, true);
}

function roof(b, s) {
  const outline = p => {
    const u = (p * 4 % 1) * 2 - 1;
    if (p < 0.25) return front(u, eave);
    if (p < 0.5) return side(1, u, eave);
    if (p < 0.75) return rear(u, eave);
    if (p < 1) return side(-1, u, eave);
    return front(-1, eave);
  };
  const around = (p, fraction, y) => {
    const [x, , z] = outline(p);
    return [x * fraction, y, 0.795 + (z - 0.795) * fraction];
  };
  const rolls = [[1, eave], [1.018, 1.561], [1.021, 1.577], [1.005, 1.584],
    [0.986, 1.604], [0.935, 1.627], [0.85, 1.637], [0.54, 1.649], [0, 1.656]];
  b.add(s.paint, 0xc0d6cf, surface(b.coarse ? 32 : 88, rolls.length - 1, (p, q, i, j) => {
    const point = around(p, ...rolls[j]);
    return [...point, 0.5 + point[0] * 0.76, (point[2] - 0.22) * 0.86];
  }));
  const gutter = Array.from({ length: 80 }, (_, i) => around(i / 80, 1.016, 1.568));
  b.pipe(s.enamel, body, gutter, 0.011, 106, 6, true);
  b.add(s.cloth, 0x695f50, surface(44, 1, (p, q) => around(1 - p, 0.998 - 0.998 * q, eave + 0.005 * q)));
}

function door(b, s, d) {
  const x = d * 0.643;
  // A real wheel opening keeps the fender from clipping into the tyre.
  const arc = 0.296;
  const shape = z => Math.max(0.263, 0.227 + Math.sqrt(Math.max(0, arc ** 2 - (z - frontWheel) ** 2)));
  const panelPoint = (p, q) => {
    const z = sideRear(0.3) + (sideFront(0.3) - sideRear(0.3)) * p;
    const low = shape(z), y = low + q * (sill - low);
    const t = (z - sideRear(0.3)) / (sideFront(0.3) - sideRear(0.3));
    return [x, y, sideRear(y) + (sideFront(y) - sideRear(y)) * t, p, (y - 0.26) / 0.66];
  };
  b.add(s.paint, body, surface(b.coarse ? 18 : 52, b.coarse ? 2 : 4, (p, q) => panelPoint(d > 0 ? 1 - p : p, q)));
  if (b.coarse) {
    b.panel(s.label.door, [d * 0.645, 0.707, 0.807], [0.45, 0.113], [0, d * PI / 2, 0]);
    b.rod(s.chrome, silver, [d * 0.641, 0.89, 1.236], [d * 0.761, 1.174, 1.23], 0.009);
    b.cylinder(s.chrome, silver, [d * 0.761, 1.174, 1.23], 0.069, 0.023, forward);
    return;
  }
  b.add(s.rubber, 0x4e5047, surface(36, 1, (p, q) => {
    const [,, z] = panelPoint(d > 0 ? p : 1 - p, q);
    return [x * 0.975, 0.524 + q * 0.41, z];
  }));
  const arch = [];
  for (let i = 0; i <= 26; i++) {
    const a = 0.114 + (PI - 0.228) * i / 26;
    arch.push([x, 0.227 + arc * Math.sin(a), frontWheel + arc * Math.cos(a)]);
  }
  b.pipe(s.enamel, body, arch, 0.013, 28);
  b.add(s.rubber, 0x272824, surface(22, 1, (p, q) => {
    const a = 0.1 + (PI - 0.2) * (d > 0 ? 1 - p : p);
    return [d * (0.638 - q * 0.2), 0.224 + arc * Math.sin(a), frontWheel + arc * Math.cos(a)];
  }));
  const seam = 0x253f42;
  const trimX = x + 0.002 * d;
  for (const z of [0.399, 1.207]) {
    const z2 = z > 1 ? 1.098 : z;
    b.pipe(s.rubber, seam, [[trimX, 0.276, z], [trimX, 0.862, z], [trimX, 0.922, z],
      [d * halfWidth(1.061), 1.061, z + (z2 - z) * 0.23], [d * 0.597, 1.534, z2]], 0.0029, 11, 5);
  }
  b.rod(s.rubber, seam, [d * 0.597, 1.535, 0.399], [d * 0.597, 1.535, 1.1], 0.0029, 5);
  for (const z of [0.473, 1.185]) {
    b.box(s.enamel, body, [x, 0.294, z], [0.022, 0.025, z < 1 ? 0.249 : 0.164], 0.007);
  }
  b.box(s.enamel, 0x6c9fa8, [x, 0.914, 0.791], [0.018, 0.022, 0.866], 0.008);
  b.box(s.enamel, handle, [d * 0.646, 0.841, 0.532], [0.009, 0.045, 0.146], 0.004);
  b.pipe(s.chrome, silver, [[x, 0.844, 0.456], [d * 0.669, 0.845, 0.471],
    [d * 0.673, 0.845, 0.582], [x, 0.844, 0.619]], 0.0075, 10);
  b.cylinder(s.chrome, silver, [d * 0.651, 0.794, 0.474], 0.012, 0.014, across);
  b.panel(s.label.door, [d * 0.645, 0.707, 0.807], [0.45, 0.113], [0, d * PI / 2, 0]);
  for (const y of [0.405, 0.789]) {
    b.box(s.enamel, body, [d * 0.652, y, 1.205], [0.02, 0.051, 0.04], 0.008);
  }

  // Quarterlight, latch, rain channel and round door mirror.
  const bottom = [d * halfWidth(0.977), 0.977, 1.034];
  const top = [d * halfWidth(1.485), 1.485, 0.965];
  b.rod(s.rubber, rubber, bottom, top, 0.014);
  b.rod(s.chrome, silver, [bottom[0] + d * 0.013, bottom[1], bottom[2]],
    [top[0] + d * 0.013, top[1], top[2]], 0.006);
  b.rod(s.chrome, silver, [d * 0.629, 1.039, 1.019], [d * 0.607, 1.03, 1.076], 0.007);
  b.box(s.steel, silver, [d * 0.613, 1.515, 0.74], [0.041, 0.014, 0.632], 0.004);
  b.cylinder(s.chrome, silver, [d * 0.651, 0.89, 1.236], 0.027, 0.028, across);
  b.pipe(s.chrome, silver, [[d * 0.65, 0.89, 1.236], [d * 0.742, 0.968, 1.266],
    [d * 0.775, 1.078, 1.26], [d * 0.765, 1.133, 1.24]], 0.008, 10, 8);
  b.at([d * 0.761, 1.174, 1.23], [0, d * 0.134, 0], () => {
    b.cylinder(s.chrome, silver, [0, 0, 0], 0.069, 0.023, forward, 24, 0.057);
    b.cylinder(s.lens, 0x8fabb2, [0, 0, -0.012], 0.064, 0.002, forward, 24);
    b.ring(s.rubber, rubber, [0, 0, -0.01], 0.065, 0.003, undefined, 20);
  });
}

function windscreenWipers(b, s) {
  for (const d of sides) {
    const px = d * 0.261 + 0.132, py = 0.933;
    const point = (x, y, depth) => {
      const [u, v, z] = front(x / halfWidth(y), y);
      return [u, v, z + depth];
    };
    b.cylinder(s.chrome, silver, point(px, py, 0.011), 0.019, 0.036, forward);
    b.rod(s.lead, 0x49483e, point(px, py, 0.029), point(px - 0.164, 1.04, 0.025), 0.007);
    const blade = [];
    for (let i = 0; i <= 6; i++) blade.push(point(px + 0.018 - 0.365 * i / 6, 1.022 + i * 0.006, 0.011));
    b.pipe(s.rubber, 0x191b19, blade, 0.007, 9, 5);
    b.pipe(s.steel, silver, [blade[1], point(px - 0.164, 1.04, 0.029), blade[5]], 0.005, 7, 5);
  }
}

function lamp(b, s, x, y, z) {
  b.cylinder(s.rubber, 0x252621, [x, y, z], 0.113, 0.061, forward, 30);
  b.ring(s.chrome, silver, [x, y, z + 0.032], 0.103, 0.013, undefined, 36, 8);
  b.ring(s.lead, 0x302c25, [x, y, z + 0.035], 0.09, 0.005, undefined, 32);
  const lens = new THREE.SphereGeometry(0.284, b.coarse ? 12 : 24, b.coarse ? 2 : 6, 0, 2 * PI, 0, 0.316);
  lens.rotateX(PI / 2);
  lens.translate(0, 0, -0.27);
  const {position, uv} = lens.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, 0.5 + position.getX(i) / 0.177, 0.5 + position.getY(i) / 0.177);
  b.add(s.label.headlamp, 0xf8f8f3, lens, [x, y, z + 0.036]);
  for (const d of sides) b.cylinder(s.steel, silver, [x + d * 0.102, y, z + 0.044], 0.004, 0.006, forward, 6);
}

export function registration(b, s, x, y, z) {
  b.box(s.enamel, 0xd8d1bc, [x, y, z], [0.235, 0.129, 0.011], 0.005);
  b.panel(s.label.license, [x, y, z + 0.0064], [0.23, 0.125]);
  for (const d of sides) b.cylinder(s.steel, 0x907b60, [x + d * 0.093, y + 0.042, z + 0.008], 0.0047, 0.009, forward, 6);
}

function fascia(b, s) {
  b.add(s.paint, body, surface(b.coarse ? 16 : 36, b.coarse ? 3 : 8, (p, q) => front(2 * p - 1, 0.263 + q * (sill - 0.263))));
  b.box(s.rubber, 0x34332b, [0, 0.58, 1.356], [1.086, 0.649, 0.095], 0.04);
  b.box(s.enamel, trim, [0, 0.313, 1.419], [1.282, 0.116, 0.147], 0.048, [0, 0, 0], 3);
  b.box(s.chrome, silver, [0, 0.355, 1.471], [1.227, 0.012, 0.025], 0.006);
  registration(b, s, 0, 0.321, 1.493);
  for (const d of sides) {
    b.box(s.enamel, trim, [d * 0.599, 0.313, 1.359], [0.085, 0.115, 0.169], 0.041, [0, 0, 0], 2);
    b.box(s.chrome, silver, [d * 0.391, 0.329, 1.485], [0.044, 0.137, 0.038], 0.014);
    b.box(s.rubber, rubber, [d * 0.391, 0.329, 1.505], [0.024, 0.099, 0.009], 0.004);
    lamp(b, s, d * 0.478, 0.626, 1.428);
    b.box(s.chrome, silver, [d * 0.477, 0.816, 1.421], [0.151, 0.058, 0.049], 0.023, [0, d * 0.12, 0], 2);
    b.box(s.porcelain, 0xe48016, [d * 0.476, 0.816, 1.442], [0.128, 0.046, 0.027], 0.013, [0, d * 0.12, 0], 2);
    for (let i = -2; i <= 2; i++) {
      b.rod(s.lens, 0xf1a83f, [d * (0.476 + i * 0.016), 0.802, 1.456 - 0.002 * i],
        [d * (0.476 + i * 0.016), 0.83, 1.456 - 0.002 * i], 0.0026, 5);
    }
  }
  b.box(s.chrome, silver, [0, 0.608, 1.447], [0.667, 0.189, 0.036], 0.017, [0, 0, 0], 2);
  b.box(s.rubber, 0x1e211f, [0, 0.608, 1.46], [0.641, 0.163, 0.017], 0.007);
  for (let i = -10; i <= 10; i++) b.box(s.lead, 0x444641, [i * 0.03, 0.608, 1.469], [0.007, 0.158, 0.005]);
  for (let i = -2; i <= 2; i++) b.box(s.chrome, silver, [0, 0.608 + 0.029 * i, 1.474], [0.64, 0.009, 0.014]);
  b.box(s.chrome, silver, [0, 0.608, 1.482], [0.146, 0.064, 0.015], 0.007);
  b.box(s.enamel, 0x9f3021, [0, 0.608, 1.49], [0.133, 0.052, 0.006], 0.003);
  b.panel(s.label.badge, [0, 0.608, 1.494], [0.107, 0.042]);
  for (const d of sides) {
    b.pipe(s.chrome, silver, [[0, 0.792, 1.451], [d * 0.086, 0.827, 1.45],
      [d * 0.248, 0.838, 1.442]], 0.007, 9);
  }
  b.cylinder(s.chrome, silver, [0, 0.812, 1.452], 0.031, 0.019, forward, 18);
  b.cylinder(s.enamel, 0x2c535a, [0, 0.812, 1.463], 0.022, 0.005, forward, 18);
}

function interior(b, s) {
  const seat = 0x604233, vinyl = 0x352d26;
  if (b.coarse) {
    b.box(s.rubber, vinyl, [0, 0.711, 0.476], [1.09, 0.836, 0.19]);
    b.box(s.rubber, 0x3b3a32, [0, 0.858, 1.239], [1.172, 0.148, 0.212]);
    return;
  }
  b.box(s.rubber, 0x2c2d29, [0, 0.436, 0.795], [0.92, 0.28, 1.01], 0.044);
  for (const d of sides) {
    const x = d * 0.293;
    b.box(s.rubber, vinyl, [x, 0.598, 0.719], [0.551, 0.153, 0.503], 0.06, [0.05, 0, 0], 2);
    b.at([x, 0.878, 0.446], [-0.128, 0, 0], () => {
      b.box(s.rubber, seat, [0, 0, 0], [0.544, 0.513, 0.135], 0.06, [0, 0, 0], 2);
      for (let i = -3; i <= 3; i++) {
        b.box(s.rubber, i % 2 ? 0x604233 : 0x66493b, [i * 0.059, 0.017, 0.056], [0.056, 0.369, 0.032], 0.016);
      }
      b.pipe(s.enamel, 0xb4a78e, [[-0.249, -0.217, 0.041], [-0.247, 0.196, 0.041], [-0.219, 0.224, 0.05],
        [0.217, 0.224, 0.05], [0.247, 0.196, 0.041], [0.249, -0.217, 0.041]], 0.0035, 24, 4);
    });
    b.box(s.rubber, 0x433c31, [d * 0.619, 0.725, 0.807], [0.023, 0.345, 0.798], 0.01);
    b.rod(s.chrome, silver, [d * 0.596, 0.737, 0.794], [d * 0.596, 0.795, 0.871], 0.009);
    b.cylinder(s.rubber, rubber, [d * 0.589, 0.795, 0.871], 0.017, 0.03, across);
    b.box(s.rubber, 0x544f41, [d * 0.273, 1.517, 1.196], [0.385, 0.06, 0.118], 0.022);
  }
  b.box(s.rubber, 0x3b3a32, [0, 0.858, 1.239], [1.172, 0.148, 0.212], 0.044);
  b.box(s.enamel, 0x587e81, [0, 0.801, 1.211], [1.12, 0.088, 0.182], 0.018);
  b.cylinder(s.rubber, rubber, [-0.296, 0.916, 1.208], 0.107, 0.163, forward, 20);
  b.cylinder(s.chrome, silver, [-0.296, 0.916, 1.128], 0.089, 0.036, forward, 20);
  b.add(s.label.dial, 0xffffff, new THREE.CircleGeometry(0.084, 24), [-0.296, 0.916, 1.108], [0, PI, 0]);
  for (let i = -2; i <= 2; i++) b.cylinder(s.rubber, rubber, [0.052 + i * 0.043, 0.841, 1.122], 0.013, 0.035, forward);
  b.rod(s.lead, 0x3a3833, [-0.296, 0.672, 1.24], [-0.296, 1.016, 0.996], 0.026);
  b.at([-0.296, 1.013, 0.996], [0.867, 0, 0], () => {
    b.ring(s.rubber, 0x272722, [0, 0, 0], 0.174, 0.012, undefined, 32, 8);
    for (const d of sides) b.rod(s.chrome, silver, [0, 0, 0], [d * 0.163, 0.04, 0], 0.012);
    b.cylinder(s.rubber, rubber, [0, 0, 0], 0.041, 0.044, forward, 14);
    b.cylinder(s.chrome, silver, [0, 0, -0.024], 0.032, 0.011, forward, 12);
  });
  b.rod(s.steel, silver, [0, 0.535, 1.019], [0, 0.808, 0.812], 0.009);
  b.cylinder(s.rubber, rubber, [0, 0.809, 0.81], 0.029, 0.04);
  b.rod(s.steel, silver, [0, 1.523, 1.273], [0, 1.436, 1.146], 0.009);
  b.box(s.rubber, rubber, [0, 1.431, 1.145], [0.209, 0.067, 0.026], 0.013);
  b.box(s.chrome, silver, [0, 1.431, 1.132], [0.195, 0.056, 0.004]);
}

export function cabin(b, s) {
  fascia(b, s);
  b.add(s.paint, body, surface(28, 2, (p, q) => rear(2 * p - 1, 0.262 + q * (sill - 0.262))));
  windowPanel(b, s, front, 0.97, 1.498, 0.846, 1.238);
  windowPanel(b, s, rear, 1.064, 1.432, 0.745, 1.243);
  for (const d of sides) {
    door(b, s, d);
    windowPanel(b, s, (u, y) => side(d, u, y), 0.974, 1.485, 0.79, 0.906);
  }
  roof(b, s);
  interior(b, s);
  if (!b.coarse) windscreenWipers(b, s);
}
