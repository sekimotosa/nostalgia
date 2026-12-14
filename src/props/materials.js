import * as THREE from 'three';
import { labels } from './paint.js';
import { sheen, weather, glassy } from './sheen.js';

export function sheet(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d');
}

export function texture(canvas, srgb = false) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function standard(name, options) {
  return new THREE.MeshStandardMaterial({ name, vertexColors: true, ...options });
}

// Solid parts sample one texel per style. UV seams separate the constant
// roughness/metalness values without needing a new draw for every trim type.
function solids() {
  const settings = {
    rubber: [0.9, 0.0], enamel: [0.2, 0.0], steel: [0.5, 0.7],
    porcelain: [0.12, 0.0], chrome: [0.08, 1.0], cloth: [0.97, 0],
    lead: [0.74, 0.45], lens: [0.05, 0.0], timber: [0.86, 0],
  };
  const cells = Object.entries(settings);
  const bytes = new Uint8Array(cells.length * 4);
  cells.forEach(([, [rough, metal]], i) => bytes.set([255, 255 * rough, 255 * metal, 255], 4 * i));
  const lut = new THREE.DataTexture(bytes, cells.length, 1);
  lut.needsUpdate = true;
  const material = sheen(standard('fittings', {
    roughnessMap: lut, metalnessMap: lut, roughness: 1, metalness: 1,
  }));
  const out = {};
  cells.forEach(([name], i) => { out[name] = { material, texel: (i + 0.5) / cells.length }; });
  return out;
}

function grain(c, rng, w, h, alpha) {
  const noise = sheet(w, h);
  const pixels = noise.createImageData(w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = rng() * 255;
    pixels.data[i + 3] = 255;
  }
  noise.putImageData(pixels, 0, 0);
  c.globalAlpha = alpha;
  c.drawImage(noise.canvas, 0, 0, c.canvas.width, c.canvas.height);
  c.globalAlpha = 1;
}

function treatedCedar(rng) {
  const w = 384, h = 2048;
  const c = sheet(w, h);
  c.fillStyle = '#e4dbcf';
  c.fillRect(0, 0, w, h);
  grain(c, rng, 27, 12, 0.34);
  grain(c, rng, 185, 22, 0.35);
  grain(c, rng, w, 150, 0.21);
  grain(c, rng, w, h, 0.14);
  // Longitudinal checks widen, split, then disappear along the grain.
  for (let i = 0; i < 950; i++) {
    let x = rng() * w, y = rng() * h;
    const len = 18 + (rng() ** 2) * 430;
    const heavy = i < 56;
    c.strokeStyle = rng() < 0.78 ? '#2d221b' : '#ffe9be';
    c.globalAlpha = heavy ? 0.59 : 0.19;
    c.lineWidth = heavy ? 1.1 + rng() * 2.4 : 0.4 + rng();
    c.beginPath();
    c.moveTo(x, y);
    for (let j = 0; j < 13; j++) {
      x += rng() * 2.6 - 1.3;
      y += len / 13;
      c.lineTo(x, y);
    }
    c.stroke();
  }
  c.globalAlpha = 1;
  for (let i = 0; i < 18; i++) {
    const x = rng() * w, y = rng() * h, radius = 2 + rng() * 4.5;
    for (let j = 7; j >= 0; j--) {
      c.fillStyle = j === 0 ? '#41372b' : j % 2 ? '#ffe7b236' : '#35251a55';
      c.beginPath();
      c.ellipse(x, y, radius + j, radius * (1.2 + j * 0.52), 0.13, 0, 2 * Math.PI);
      c.fill();
    }
  }
  // Faded lower fibres, tar streaks and flecks of pale lichen.
  const base = c.createLinearGradient(0, h * 0.77, 0, h);
  base.addColorStop(0, '#47392f00');
  base.addColorStop(0.76, '#2a1f1590');
  base.addColorStop(1, '#474728c0');
  c.fillStyle = base;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 72; i++) {
    const x = rng() * w, y = (1 - rng() ** 3) * h;
    c.fillStyle = rng() < 0.36 ? '#44362175' : '#c9ca9288';
    for (let j = 0; j < 24; j++) {
      c.fillRect(x + rng() * 16, y + rng() * 10, rng() * 3, rng() * 2);
    }
  }
  const map = texture(c.canvas, true);
  return { material: sheen(standard('creosote and cedar', { map, bumpMap: map, bumpScale: 0.004, roughness: 0.9 })) };
}

function chippedPaint(rng, ctx) {
  const w = 512, h = 512;
  const c = sheet(w, h), rough = sheet(w, h);
  c.fillStyle = '#fffef7';
  c.fillRect(0, 0, w, h);
  grain(c, rng, 17, 17, 0.085);
  grain(c, rng, 92, 49, 0.05);
  grain(c, rng, w, h, 0.08);
  rough.fillStyle = '#3c3c3c';
  rough.fillRect(0, 0, w, h);
  grain(rough, rng, 12, 10, 0.35);
  grain(rough, rng, 165, 92, 0.26);
  const dirt = c.createLinearGradient(0, h * 0.66, 0, h);
  dirt.addColorStop(0, '#72593800');
  dirt.addColorStop(1, '#9a795d58');
  c.fillStyle = dirt;
  c.fillRect(0, h * 0.66, w, h * 0.34);
  for (let i = 0; i < 174; i++) {
    const x = rng() * w, y = (1 - rng() ** 3) * h;
    const radius = 1 + (rng() ** 4) * 6;
    c.fillStyle = '#c177432c';
    c.fillRect(x, y, radius * 0.8, radius * (1 + rng() * 4));
    for (let j = 0; j < 11; j++) {
      const dx = x + radius * (rng() - 0.5) * 2, dy = y + radius * (rng() - 0.5);
      c.fillStyle = j < 5 ? '#a3542aaf' : '#5b3d28cc';
      c.fillRect(dx, dy, 0.6 + rng() * 1.4, 0.5 + rng() * 1.5);
      rough.fillStyle = '#efefef';
      rough.fillRect(dx, dy, 2, 2);
    }
  }
  for (let i = 0; i < 105; i++) {
    const x = rng() * w, y = rng() * h;
    c.strokeStyle = rng() < 0.72 ? '#725a443f' : '#ffffff9e';
    c.lineWidth = 0.3 + rng() * 0.7;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + rng() * 39, y - 3 + rng() * 6);
    c.stroke();
  }
  const map = texture(c.canvas), roughnessMap = texture(rough.canvas);
  const lacquer = (name, grime) => ({ material: weather(sheen(standard(name, {
    map, roughness: 0.97, roughnessMap, metalness: 0.02, side: THREE.DoubleSide,
  })), ctx, grime) });
  // The farm truck lives on a dirt yard: dust up to the sills, a splash
  // line behind the wheels. Street furniture only gets rain splash.
  return [
    lacquer('weathered lacquer', { splash: .18, streaks: .3, dust: .12, rust: .7 }),
    lacquer('dusty lacquer', { splash: .3, streaks: .25, dust: 1.3, rust: .7 }),
  ];
}

function contactShadow() {
  const c = sheet(128, 128);
  const shadow = c.createRadialGradient(64, 64, 7, 64, 64, 64);
  shadow.addColorStop(0, '#ffffffdf');
  shadow.addColorStop(0.57, '#ffffff96');
  shadow.addColorStop(1, '#ffffff00');
  c.fillStyle = shadow;
  c.fillRect(0, 0, 128, 128);
  return { material: new THREE.MeshBasicMaterial({
    name: 'contact shade', vertexColors: true, transparent: true, map: texture(c.canvas),
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  }) };
}

export function makeSurfaces(rng, ctx) {
  const glass = { material: glassy(standard('old float glass', {
    transparent: true, opacity: 0.3, roughness: 0.03, metalness: 0,
    depthWrite: false, side: THREE.DoubleSide,
  })) };
  const [paint, dusty] = chippedPaint(rng, ctx);
  return {
    ...solids(), glass, paint, dusty, cedar: treatedCedar(rng),
    shadow: contactShadow(), label: labels(rng),
  };
}
