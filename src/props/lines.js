import { FineLines } from './wires.js';
import { Batch, PI, TAU, sides, surface } from './mesh.js';

const iron = 0x574f42, zinc = 0x878880, wire = 0x262629;
const transverse = [0, 0, PI / 2];
const horizontal = [PI / 2, 0, 0];
const main = [-0.82, -0.39, 0.79], lower = [-0.86, -0.53];

function trunk(b, s, h, rng, detail) {
  const phase = rng() * TAU;
  const radius = 0.144 + rng() * 0.012;
  const bark = surface(detail ? 36 : 18, detail ? 22 : 7, (u, v) => {
    const a = TAU * u + phase;
    const r = (radius - v * 0.054) * (1 + 0.026 * Math.cos(5 * a + v * 3) + 0.018 * Math.cos(7 * a - v * 6));
    return [Math.sin(a) * r, (h + 0.28) * v - 0.28, Math.cos(a) * r, u, v];
  });
  // The texture wraps once; share lighting across the two seam vertices.
  const normals = bark.attributes.normal, cols = detail ? 36 : 18;
  for (let i = 0; i < normals.count; i += cols + 1) {
    const j = i + cols;
    const x = normals.getX(i) + normals.getX(j);
    const y = normals.getY(i) + normals.getY(j);
    const z = normals.getZ(i) + normals.getZ(j);
    const length = Math.hypot(x, y, z);
    for (const k of [i, j]) normals.setXYZ(k, x / length, y / length, z / length);
  }
  b.add(s.cedar, 0x947c68, bark);
  b.cylinder(s.timber, 0x5b4532, [0, h - 0.012, 0], radius - 0.054, 0.028, undefined, cols);
  if (!detail) return;

  // Bolted climbing pegs alternate sides. The steel bands leave the old tar
  // and the species / line number tag visible from a child's height.
  for (let i = 0; i < 8; i++) {
    const sign = i % 2 ? -1 : 1, y = 2.22 + i * 0.49;
    b.cylinder(s.lead, iron, [sign * 0.18, y, 0], 0.012, 0.24, transverse, 7);
    b.cylinder(s.steel, zinc, [sign * 0.289, y, 0], 0.021, 0.016, transverse, 6);
  }
  for (const y of [1.36, 1.57, h - 3.1, h - 1.45, h - 0.47]) {
    const r = radius - (y + 0.28) / (h + 0.28) * 0.054;
    b.cylinder(s.steel, y < 2 ? 0x74675d : 0x655c54, [0, y, 0], r + 0.006, y < 2 ? 0.023 : 0.033, undefined, cols);
    if (y < 2) {
      // Folded steel strap ends and the rusting bolt on the road side.
      b.box(s.lead, iron, [-r - 0.016, y, 0], [0.034, 0.023, 0.014], 0.003);
      b.cylinder(s.steel, 0x816045, [-r - 0.022, y, 0], 0.009, 0.027, horizontal, 6);
    }
  }
  return radius;
}

// An uneven sheet wrapped around the timber. Its free bottom corners curl
// away from the shaft, so a child can see the paper lifting in profile.
function poster(b, s, radius) {
  b.at([0, 1.16, 0], [0, -1.03, 0], () => {
    const page = (u, v) => {
      const a = (u - 0.5) * 1.29 - 0.045 * v;
      const r = radius + 0.002 + 0.002 * Math.sin(u * 11 + v * 6) +
        0.047 * (1 - v) ** 5 * (0.36 + 0.64 * u ** 3);
      return [Math.sin(a) * r, (v - 0.5) * 0.259 + 0.011 * u + 0.002 * Math.sin(18 * u), Math.cos(a) * r];
    };
    b.add(s.label.exercise, 0xffffff, surface(18, 8, page));
    for (const u of [0.15, 0.87]) {
      const [x, y, z] = page(u, 0.96);
      b.cylinder(s.lead, 0x6a4832, [x, y, z], 0.004, 0.008, horizontal, 7);
    }
  });
}

function porcelain(b, s, x, y, z, scale, detail) {
  if (!detail) {
    b.cylinder(s.porcelain, 0xd1cbbb, [x, y + 0.073 * scale, z], 0.057 * scale, 0.15 * scale, undefined, 6, 0.045 * scale);
    return;
  }
  const profile = [
    [0.022, 0], [0.025, 0.046], [0.073, 0.052], [0.071, 0.067], [0.043, 0.079],
    [0.042, 0.092], [0.067, 0.102], [0.066, 0.115], [0.039, 0.132],
    [0.031, 0.155], [0.048, 0.165], [0.04, 0.18], [0.008, 0.185],
  ].map(([r, h]) => [r * scale, h * scale]);
  b.lathe(s.porcelain, 0xe0decf, [x, y, z], profile, undefined, 16);
}

function arm(b, s, h, detail) {
  // Uneven spacing leaves room for the shaft and the climbing side.
  b.box(s.timber, 0x726052, [0, h - 0.47, 0.136], [1.97, 0.112, 0.096], detail ? 0.012 : 0);
  b.box(s.timber, 0x746451, [-0.407, h - 1.31, 0.143], [1.235, 0.089, 0.083], detail ? 0.009 : 0);
  for (const x of main) porcelain(b, s, x, h - 0.414, 0.136, 1, detail);
  for (const x of lower) porcelain(b, s, x, h - 1.265, 0.143, 0.77, detail);
  for (const d of sides) {
    b.rod(s.lead, iron, [0, h - 1.045, 0.157], [d * 0.68, h - 0.453, 0.168], 0.021);
    if (detail) b.cylinder(s.steel, zinc, [d * 0.665, h - 0.47, 0.197], 0.024, 0.047, horizontal, 6);
  }
  b.box(s.steel, iron, [-0.17, h - 3.08, 0], [0.32, 0.065, 0.076]);
  b.cylinder(s.porcelain, 0xb9ad8c, [-0.254, h - 2.999, 0], 0.045, 0.098, undefined, 8);
  if (detail) {
    for (const x of [...main, ...lower]) {
      const y = main.includes(x) ? h - 0.265 : h - 1.149;
      b.ring(s.lead, wire, [x, y, 0.136], 0.046, 0.008, horizontal, 12, 4);
    }
    for (const y of [h - 0.47, h - 1.31]) {
      b.box(s.lead, iron, [0, y, 0.193], [0.12, 0.126, 0.014]);
      b.cylinder(s.steel, zinc, [0, y, 0.197], 0.028, 0.043, horizontal, 6);
    }
    b.pipe(s.rubber, wire, [[-0.254, h - 3, 0], [-0.29, h - 3.18, 0.22], [-0.18, h - 3.3, 0.22], [-0.136, h - 3.12, 0.02]], 0.011, 10, 5);
  }
}

function transformer(b, s, h) {
  const y = h - 2.23;
  for (const dy of [-0.24, 0.26]) {
    b.box(s.lead, zinc, [0.29, y + dy, 0], [0.52, 0.065, 0.12]);
    b.cylinder(s.steel, iron, [0, y + dy, 0], 0.124, 0.06, undefined, 15);
  }
  b.at([0.47, y, 0], [0, 0, 0], () => {
    b.cylinder(s.paint, 0x827f74, [0, 0, 0], 0.22, 0.654, undefined, 32);
    b.cylinder(s.steel, zinc, [0, 0.34, 0], 0.242, 0.044, undefined, 32);
    for (const dy of [-0.317, 0.25, 0.303]) {
      b.ring(s.lead, iron, [0, dy, 0], 0.221, 0.014, horizontal, 32);
    }
    for (let i = 0; i < 11; i++) {
      const a = (i / 11 - 0.5) * 3.4 + 1.41;
      b.box(s.lead, 0x68685e, [0.223 * Math.sin(a), -0.055, 0.223 * Math.cos(a)], [0.025, 0.4, 0.073], 0, [0, a, 0]);
    }
    for (const d of sides) porcelain(b, s, d * 0.121, 0.36, -0.035, 0.76, true);
    b.box(s.steel, 0x383f3a, [-0.03, 0.085, 0.217], [0.131, 0.089, 0.014]);
  });
  const leads = [
    [[0.79, h - 0.26, 0.136], [0.99, h - 0.65, 0.12], [0.82, y + 0.7, -0.24], [0.591, y + 0.49, -0.035]],
    [[-0.39, h - 0.26, 0.136], [-0.42, h - 0.69, -0.29], [0.2, y + 0.72, -0.37], [0.349, y + 0.49, -0.036]],
    [[0.29, y + 0.1, 0.143], [0.15, y + 0.01, 0.48], [-0.18, y + 0.28, 0.46], [-0.53, h - 1.14, 0.143]],
    [[0.27, y - 0.11, 0.118], [0.12, y - 0.68, 0.35], [-0.21, y - 0.91, 0.28], [-0.25, h - 3, 0]],
  ];
  for (const points of leads) b.pipe(s.rubber, wire, points, 0.014);
}

function streetLight(b, s, y) {
  b.at([0, y, 0], [0, 0, 0], () => {
    b.cylinder(s.steel, zinc, [0, 0, 0], 0.135, 0.092, undefined, 16);
    b.pipe(s.steel, zinc, [[-0.1, -0.02, 0], [-0.39, 0.12, 0], [-0.86, 0.255, 0], [-1.03, 0.23, 0], [-1.08, 0.1, 0]], 0.022);
    b.rod(s.lead, iron, [-0.08, -0.4, 0], [-0.72, 0.225, 0], 0.013);
    b.cylinder(s.enamel, 0x435750, [-1.08, 0.076, 0], 0.077, 0.079, undefined, 12, 0.05);
    b.lathe(s.paint, 0x3f6051, [-1.08, 0, 0], [[0.205, -0.047], [0.203, -0.033], [0.113, 0.036], [0.044, 0.055]], undefined, 20);
    b.lathe(s.porcelain, 0xfff0d2, [-1.08, 0, 0], [[0, -0.135], [0.043, -0.13], [0.066, -0.09], [0.054, -0.035], [0.201, -0.047]], undefined, 16);
    b.pipe(s.rubber, wire, [[-0.1, 0.93, 0.01], [-0.26, 0.61, 0.03], [-0.22, 0.01, 0.1], [-0.14, -0.01, 0]], 0.01);
  });
}

// A short lightly sagging span is well approximated by a parabola.
function span(lines, a, d, sag, radius) {
  const points = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    points.push(a.map((v, axis) => v * (1 - t) + d[axis] * t - (axis === 1 ? 4 * sag * t * (1 - t) : 0)));
  }
  lines.add(points, radius, 0x1c1917);
}

export function buildLines(ctx, s) {
  const rng = ctx.random(77231);
  const b = new Batch();
  const lines = new FineLines();
  let previous;
  const poleZ = [-84, -68, -48, -27, -6, 13.5, 35, 56, 77];
  for (const [id, z] of poleZ.entries()) {
    const x = ctx.pathX(z) + (z < 4 ? 2.35 : z === 13.5 ? 2.36 : 1.75);
    const y = ctx.ground(x, z), h = 8.48 + rng() * 0.42;
    const detail = z >= -27 && z <= 35;
    b.at([x, y, z], [0, 0, 0], () => {
      const radius = trunk(b, s, h, rng, detail);
      if (z === 13.5) poster(b, s, radius);
      arm(b, s, h, detail);
      if (z === -6) transformer(b, s, h);
      if (z === -6 || z === 35) streetLight(b, s, h - 3.78);
      // The bulb under the shade, for the dusk lamps (render/lamps.js).
      if (z === -6 || z === 35) (ctx.lampSpots ??= []).push({ kind: 'street', position: [x - 1.08, y + h - 3.78 - 0.085, z] });
      b.at([0, 1.466, 0], [0, -0.9 + rng() * 0.24, 0], () => {
        b.box(s.lead, 0x866e55, [0, 0, 0.151], [0.139, 0.169, 0.014]);
        b.panel(s.label.pole[id], [0, 0, 0.159], [0.136, 0.165]);
        for (const d of sides) b.cylinder(s.lead, iron, [0, d * 0.075, 0.16], 0.006, 0.005, horizontal, 6);
      });
    });
    ctx.block(x, z, 0.28, 0.28);
    const taps = [
      ...main.map(dx => [x + dx, y + h - 0.262, z + 0.136]),
      ...lower.map(dx => [x + dx, y + h - 1.15, z + 0.143]),
      [x - 0.254, y + h - 3, z], [x - 0.235, y + h - 3.055, z],
    ];
    if (previous) {
      const sag = [0.44, 0.46, 0.48, 0.59, 0.615, 0.83, 0.848];
      taps.forEach((tap, i) => span(lines, previous[i], tap, sag[i], i > 4 ? 0.014 : 0.0105));
    }
    if (z === -6) {
      span(lines, taps[3], [-4.86, 2.58, -8.35], 0.34, 0.012);
      span(lines, taps[4], [-4.86, 2.58, -8.35], 0.4, 0.009);
      span(lines, [x + 0.47, y + h - 2.37, z], [17.82, 4.48, -7.72], 0.54, 0.012);
    }
    previous = taps;
  }
  b.finish(ctx.scene, '水ノ瀬幹線');
  lines.finish(ctx.scene, '山あいの電線');
}
