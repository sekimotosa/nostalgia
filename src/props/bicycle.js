import * as THREE from 'three';
import { Batch, PI, TAU, sides, surface } from './mesh.js';
import { FineLines } from './wires.js';

const japanned = 0x222727, rubber = 0x282521, leather = 0x6b3c26;
const bright = 0xc5c1b4, dull = 0x878070, rust = 0x825538;
const horizontal = [PI / 2, 0, 0], forward = [0, 0, PI / 2];
const axle = 0.334, halfBase = 0.54;

function wheel(b, threads, s, end) {
  const x = halfBase * end;
  b.ring(s.rubber, rubber, [x, axle, 0], 0.315, 0.021, undefined, 48, 8);
  b.ring(s.chrome, 0xafa998, [x, axle, 0], 0.294, 0.011, undefined, 46, 6);
  b.cylinder(s.steel, dull, [x, axle, 0], 0.022, 0.094, horizontal, 10);
  for (const d of sides) {
    b.cylinder(s.steel, bright, [x, axle, d * 0.033], 0.031, 0.01, horizontal, 12);
    b.cylinder(s.steel, dull, [x, axle, d * 0.055], 0.013, 0.029, horizontal, 6);
    b.ring(s.rubber, 0x7b6951, [x, axle, d * 0.019], 0.309, 0.0024, undefined, 42, 4);
  }
  // Alternating hub flanges and crossed spokes remain visible at a distance.
  for (let i = 0; i < 36; i++) {
    const angle = i * TAU / 36;
    const hub = angle + (i % 4 < 2 ? 1.05 : -1.05);
    threads.add([
      [x + 0.028 * Math.cos(hub), axle + 0.028 * Math.sin(hub), i % 2 ? 0.033 : -0.033],
      [x + 0.292 * Math.cos(angle), axle + 0.292 * Math.sin(angle), 0],
    ], 0.0011, i % 3 === 0 ? 0x625e51 : 0x938c7a);
  }
  const valve = end * 0.91;
  b.rod(s.steel, dull, [x + 0.252 * Math.cos(valve), axle + 0.252 * Math.sin(valve), 0],
    [x + 0.29 * Math.cos(valve), axle + 0.29 * Math.sin(valve), 0], 0.0037);

  // Rolled steel mudguards, longer over the back wheel.
  const start = end > 0 ? 0.72 : 0.26, stop = end > 0 ? 3.34 : 3.46;
  const at = (angle, r, z) => [x + r * Math.cos(angle), axle + r * Math.sin(angle), z];
  b.add(s.enamel, japanned, surface(32, 6, (p, q) => {
    const a = (q - 0.5) * 2.58;
    return at(start + (stop - start) * p, 0.325 + 0.035 * Math.cos(a), 0.035 * Math.sin(a));
  }));
  for (const d of sides) {
    const edge = Array.from({ length: 28 }, (_, i) => at(start + (stop - start) * i / 27, 0.337, d * 0.034));
    threads.add(edge, 0.0025, 0x463d33);
    for (const a of end > 0 ? [2.92] : [2.61, 3.23]) {
      b.rod(s.steel, dull, [x, axle, d * 0.042], at(a, 0.343, d * 0.034), 0.003, 5);
    }
  }
  if (end < 0) {
    const p = at(2.94, 0.368, 0);
    b.cylinder(s.steel, bright, p, 0.033, 0.021, forward, 14);
    b.cylinder(s.porcelain, 0xb62e17, [p[0] - 0.012, p[1], 0], 0.027, 0.012, forward, 14);
  }
}

function drivetrain(b, threads, s) {
  // The long pressed chain guard sits proud of the front sprocket and rear hub.
  const crank = [-0.09, 0.281, 0];
  b.cylinder(s.steel, 0x494337, crank, 0.043, 0.153, horizontal);
  const guard = new THREE.Shape();
  guard.absarc(-0.09, 0.281, 0.111, -PI / 2, PI / 2);
  guard.absarc(-0.54, 0.334, 0.056, PI / 2, PI * 1.5);
  guard.closePath();
  b.add(s.enamel, 0x272b28, new THREE.ExtrudeGeometry(guard, {
    depth: 0.026, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.004,
    bevelSegments: 1, curveSegments: 8,
  }), [0, 0, 0.051]);
  b.cylinder(s.steel, 0x514639, [-0.54, 0.334, 0.08], 0.022, 0.012, horizontal, 9);
  b.ring(s.steel, 0x988064, [-0.09, 0.281, 0.081], 0.088, 0.0028, undefined, 24, 4);
  threads.add([[-0.533, 0.378, 0.08], [-0.085, 0.379, 0.08]], 0.0019, 0xb99960);
  b.panel(s.label.script, [-0.318, 0.337, 0.0805], [0.155, 0.047]);
  b.cylinder(s.chrome, bright, [-0.09, 0.281, 0], 0.022, 0.213, horizontal);
  for (const d of sides) {
    const pedal = [-0.09 + d * 0.126, 0.281 - d * 0.113, d * 0.102];
    b.rod(s.chrome, bright, [-0.09, 0.281, d * 0.1], pedal, 0.012, 7, 0.009);
    b.cylinder(s.chrome, bright, [pedal[0], pedal[1], d * 0.15], 0.01, 0.114, horizontal);
    for (const f of sides) {
      const x = pedal[0] + f * 0.022;
      b.box(s.rubber, 0x302b24, [x, pedal[1], d * 0.15], [0.025, 0.028, 0.087], 0.005);
      b.box(s.porcelain, 0xc6801f, [x + f * 0.013, pedal[1], d * 0.15], [0.004, 0.013, 0.057]);
      b.box(s.steel, bright, [pedal[0], pedal[1], d * 0.15 + f * 0.047], [0.068, 0.02, 0.009]);
    }
  }
}

function saddle(b, threads, s) {
  b.rod(s.chrome, bright, [-0.209, 0.735, 0], [-0.241, 0.841, 0], 0.014);
  for (const d of sides) {
    b.rod(s.steel, dull, [-0.327, 0.816, d * 0.055], [-0.179, 0.859, d * 0.024], 0.006);
    const coil = [];
    for (let i = 0; i <= 36; i++) {
      const angle = i * TAU / 9;
      coil.push([-0.313 + 0.016 * Math.cos(angle), 0.813 + 0.0019 * i, d * 0.052 + 0.016 * Math.sin(angle)]);
    }
    threads.add(coil, 0.0035, 0x685e4c);
    for (let i = 0; i < 3; i++) {
      b.cylinder(s.steel, 0xb18e5c, [-0.306 + i * 0.026, 0.894, d * (0.093 - 0.006 * i)], 0.004, 0.007, horizontal, 7);
    }
  }
  const sections = [
    [-0.367, 0.004, 0.917], [-0.354, 0.067, 0.91], [-0.324, 0.094, 0.904],
    [-0.287, 0.098, 0.9], [-0.247, 0.081, 0.893], [-0.2, 0.048, 0.886],
    [-0.143, 0.035, 0.888], [-0.111, 0.026, 0.892], [-0.098, 0.002, 0.89],
  ];
  b.add(s.enamel, leather, surface(sections.length - 1, 12, (p, q, i) => {
    const [x, w, y] = sections[i];
    return [x, y + 0.028 * Math.cos(q * TAU), -w * Math.sin(q * TAU)];
  }));
}

function rack(b, threads, s) {
  for (const d of sides) {
    b.rod(s.steel, 0x534536, [-0.54, 0.334, d * 0.057], [-0.72, 0.734, d * 0.081], 0.006);
    b.rod(s.steel, 0x555149, [-0.54, 0.334, d * 0.057], [-0.472, 0.734, d * 0.081], 0.006);
    b.pipe(s.steel, 0x5d5447, [[-0.219, 0.732, d * 0.015], [-0.332, 0.736, d * 0.081],
      [-0.753, 0.737, d * 0.081], [-0.807, 0.737, d * 0.075], [-0.825, 0.737, 0]], 0.0075, 12);
    b.rod(s.chrome, dull, [-0.75, 0.738, d * 0.032], [-0.352, 0.738, d * 0.032], 0.005);
    b.pipe(s.steel, bright, [[-0.46, 0.742, d * 0.055], [-0.632, 0.754, d * 0.055],
      [-0.76, 0.762, d * 0.052], [-0.786, 0.784, 0]], 0.0048, 9, 5);
  }
  for (let i = 0; i < 5; i++) b.cylinder(s.steel, dull, [-0.403 - i * 0.089, 0.737, 0], 0.004, 0.157, horizontal, 6);
  // A doubled burgundy rubber strap crosses the sprung carrier.
  for (const d of sides) threads.add([[-0.488, 0.724, d * 0.08], [-0.496, 0.755, d * 0.059],
    [-0.656, 0.768, -d * 0.043], [-0.706, 0.724, -d * 0.081]], 0.005, 0x5b2822);
}

function basket(b, threads, s) {
  const meshColor = 0x514d43, top = 1.011, bottom = 0.768;
  const outline = (x, z, h) => [0.601 + x * (0.109 + h * 0.043), bottom + h * (top - bottom), z * (0.126 + h * 0.057)];
  for (const h of [0, 1]) {
    for (const d of sides) {
      b.rod(s.steel, dull, outline(-1, d, h), outline(1, d, h), h ? 0.005 : 0.0037);
      b.rod(s.steel, dull, outline(d, -1, h), outline(d, 1, h), h ? 0.005 : 0.0037);
    }
  }
  for (const d of sides) {
    for (let i = 0; i <= 14; i++) {
      const t = i / 7 - 1;
      threads.add([outline(d, t, 0), outline(d, t, 1)], 0.00165, meshColor);
      threads.add([outline(t, d, 0), outline(t, d, 1)], 0.00165, meshColor);
    }
    for (let i = 1; i < 9; i++) {
      const h = i / 9;
      threads.add([outline(d, -1, h), outline(d, 1, h)], 0.0015, meshColor);
      threads.add([outline(-1, d, h), outline(1, d, h)], 0.0015, meshColor);
    }
    b.rod(s.steel, dull, [0.54, axle, d * 0.045], outline(0.6, d * 0.81, 0), 0.0054);
    b.rod(s.steel, dull, [0.361, 0.888, d * 0.016], outline(-1, d * 0.38, 0.56), 0.006);
    b.box(s.steel, 0x71624e, [0.602, bottom, d * 0.103], [0.227, 0.008, 0.02]);
  }
  for (let i = 1; i < 12; i++) {
    const t = i / 6 - 1;
    threads.add([outline(-1, t, 0), outline(1, t, 0)], 0.002, meshColor);
    threads.add([outline(t, -1, 0), outline(t, 1, 0)], 0.002, meshColor);
  }
}

function frontSet(b, threads, s) {
  const steeringA = [0.418, 0.693, 0], steeringB = [0.346, 0.913, 0];
  b.rod(s.enamel, japanned, steeringA, steeringB, 0.023);
  b.rod(s.chrome, bright, [0.348, 0.906, 0], [0.319, 1.014, 0], 0.014);
  b.rod(s.chrome, bright, [0.319, 1.009, 0], [0.389, 1.039, 0], 0.015);
  b.cylinder(s.steel, bright, [0.39, 1.044, 0], 0.019, 0.049, horizontal);
  for (const d of sides) {
    const fork = [0.54, axle, d * 0.049];
    b.pipe(s.enamel, japanned, [[0.415, 0.711, 0], [0.436, 0.655, d * 0.048],
      [0.486, 0.42, d * 0.05], fork], 0.011, 12, 8);
    b.rod(s.chrome, bright, [0.421, 0.684, d * 0.026], [0.436, 0.65, d * 0.047], 0.013);
    b.pipe(s.chrome, bright, [[0.389, 1.044, 0], [0.382, 1.049, d * 0.101],
      [0.296, 1.076, d * 0.212], [0.177, 1.07, d * 0.243]], 0.011, 10, 7);
    b.rod(s.rubber, 0x55301e, [0.237, 1.07, d * 0.229], [0.116, 1.067, d * 0.267], 0.0167, 9);
    b.rod(s.chrome, bright, [0.256, 1.069, d * 0.22], [0.152, 1.019, d * 0.263], 0.006);
    // Curved brake housings clear the basket before running to the fork.
    const cable = new THREE.CatmullRomCurve3([[0.239, 1.063, d * 0.223], [0.325, 0.97, d * 0.177],
      [0.428, 0.944, d * 0.098], [0.448, 0.821, d * 0.042], [0.424, 0.698, 0]].map(p => new THREE.Vector3(...p)));
    threads.add(cable.getPoints(14).map(v => v.toArray()), 0.0031, rubber);
  }
  b.cylinder(s.chrome, bright, [0.232, 1.086, 0.222], 0.027, 0.02, undefined, 14);
  b.cylinder(s.chrome, 0xc9ad71, [0.232, 1.101, 0.222], 0.026, 0.014, undefined, 14, 0.014);

  // Dynamo and bullet-shaped headlamp on the road side of the fork.
  b.cylinder(s.lead, dull, [0.497, 0.546, 0.074], 0.024, 0.068);
  b.rod(s.steel, rust, [0.462, 0.601, 0.049], [0.55, 0.628, 0.086], 0.011);
  b.lathe(s.chrome, bright, [0.556, 0.634, 0.09], [
    [0, -0.078], [0.029, -0.057], [0.042, -0.016], [0.041, 0.034], [0.037, 0.041],
  ], [0, 0, -PI / 2], 16);
  b.add(s.label.headlamp, 0xede7c6, new THREE.CircleGeometry(0.035, 18), [0.598, 0.634, 0.09], [0, PI / 2, 0]);
  basket(b, threads, s);
}

// The mouth of the insect net follows the angle of the bamboo handle.
// Each line then sags down and forward, converging on the loose tip.
function insectNet(b, threads, s) {
  const start = new THREE.Vector3(-1.88, -0.012, 0.065);
  const center = new THREE.Vector3(-1.567, 1.208, -0.218);
  const up = center.clone().sub(start).normalize();
  const right = new THREE.Vector3(up.y, -up.x, 0).normalize();
  const stick = t => start.clone().addScaledVector(up, t).toArray();
  const mouth = (angle, t) => {
    const p = center.clone();
    const r = 0.164 * (1 - t) ** 0.71 * (1 + Math.sin(t * PI) * Math.cos(angle * 5 + t * 5) * 0.126);
    p.addScaledVector(right, r * Math.cos(angle));
    p.addScaledVector(up, r * Math.sin(angle));
    p.x += 0.022 * t;
    p.y -= t * 0.445;
    p.z += (0.103 + 0.063 * Math.sin(angle)) * Math.sin(t * PI) + 0.082 * t;
    return p.toArray();
  };
  b.rod(s.timber, 0xb48d46, start.toArray(), mouth(-PI / 2, 0), 0.013, 9, 0.008);
  for (const t of [0.17, 0.404, 0.668, 0.933]) {
    b.rod(s.timber, 0x7a552e, stick(t), stick(t + 0.008), 0.014 - 0.0045 * t, 9);
  }
  b.rod(s.cloth, 0xac442a, stick(1.04), stick(1.13), 0.0138, 9);
  const loop = t => Array.from({length: 31}, (_, i) => mouth(i * TAU / 30, t));
  b.pipe(s.cloth, 0xba5135, loop(0).slice(0, -1), 0.006, 34, 5, true);
  for (let j = 1; j < 22; j++) threads.add(loop(j / 22), 0.00145, 0xc9bf9d);
  for (let i = 0; i < 32; i++) {
    const strand = Array.from({length: 15}, (_, j) => mouth(i * TAU / 32 + 0.017 * j, j / 14));
    threads.add(strand, 0.00145, 0xd3cdb0);
  }
}

export function buildBicycle(ctx, s) {
  const b = new Batch();
  const threads = new FineLines();
  for (const d of sides) {
    wheel(b, threads, s, d);
    b.rod(s.enamel, japanned, [-0.54, axle, d * 0.044], [-0.09, 0.281, d * 0.044], 0.011);
    b.rod(s.enamel, japanned, [-0.54, axle, d * 0.044], [-0.212, 0.748, d * 0.011], 0.009);
  }
  b.rod(s.enamel, japanned, [-0.09, 0.281, 0], [-0.223, 0.764, 0], 0.017);
  b.cylinder(s.lead, dull, [-0.216, 0.749, 0], 0.021, 0.042, [0, 0, 0.26]);
  b.pipe(s.enamel, japanned, [[-0.09, 0.281, 0], [0.091, 0.381, 0], [0.291, 0.594, 0], [0.396, 0.756, 0]], 0.018);
  b.pipe(s.enamel, 0x232728, [[-0.154, 0.517, 0], [0.069, 0.557, 0], [0.264, 0.732, 0], [0.361, 0.86, 0]], 0.014);
  drivetrain(b, threads, s);
  saddle(b, threads, s);
  rack(b, threads, s);
  frontSet(b, threads, s);
  insectNet(b, threads, s);

  const bicycle = new THREE.Group();
  const x = -9.84, z = -2.375;
  const rear = ctx.ground(x - halfBase, z), front = ctx.ground(x + halfBase, z);
  bicycle.position.set(x, (front + rear) * 0.5, z);
  bicycle.rotation.set(-0.083, 0, Math.atan2(front - rear, 2 * halfBase));
  bicycle.name = '川瀬家の自転車';
  b.finish(bicycle, bicycle.name);
  threads.finish(bicycle, 'スポークと前籠', false);
  ctx.scene.add(bicycle);
  ctx.block(x, z - 0.066, 1.69, 0.343);
  ctx.block(x - 1.76, z + 0.012, 0.284, 0.101);
}
