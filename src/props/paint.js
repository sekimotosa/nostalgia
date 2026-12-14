import * as THREE from 'three';
import { sheen } from './sheen.js';

const red = '#b72c1d', blue = '#123951', cream = '#fff6cd', ink = '#212f2e';
const gothic = '"Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "IPA Gothic", sans-serif';
const mincho = '"Hiragino Mincho ProN", "Yu Mincho", "MS PMincho", serif';

function text(c, str, x, y, size, color, max, family = gothic, weight = 800) {
  c.font = weight + ' ' + size + 'px ' + family;
  c.fillStyle = color;
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillText(str, x, y, max);
}

function circle(c, x, y, radius, color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, radius, 0, 2 * Math.PI);
  c.fill();
}

function plate(c, w, h, color, line, thickness = 6) {
  c.fillStyle = color;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = line;
  c.lineWidth = thickness;
  c.beginPath();
  c.roundRect(thickness, thickness, w - 2 * thickness, h - 2 * thickness, thickness * 2);
  c.stroke();
}

function rust(c, rng, w, h, amount = 1) {
  c.save();
  c.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < w * h * 0.008 * amount; i++) {
    const color = rng() < 0.55 ? '#6d462d' : '#ffedca';
    c.fillStyle = color;
    c.globalAlpha = rng() * 0.32;
    c.fillRect(w * rng(), h * rng(), 1 + rng() * 2, 1 + rng() * 2);
  }
  for (let i = 0; i < (w + h) * 0.1 * amount; i++) {
    let x = w * rng(), y = h * rng();
    if (rng() < 0.5) x = (rng() < 0.5 ? 0 : w) + (rng() - 0.5) * 13;
    else y = (rng() < 0.5 ? 0 : h) + (rng() - 0.5) * 13;
    c.globalAlpha = 0.3;
    c.fillStyle = '#b96838';
    c.fillRect(x, y, rng() * 5 + 1, rng() * 18 + 3);
    for (let j = 0; j < 20; j++) {
      c.globalAlpha = 0.45 + rng() * 0.5;
      c.fillStyle = j < 4 ? '#402d1f' : '#935433';
      c.fillRect(x + 7 * rng() - 3, y + rng() * 6 - 2, 2 * rng() + 1, rng() * 3 + 1);
    }
  }
  c.restore();
}

function bus(c, w, h, rng) {
  circle(c, 192, 192, 192, '#662f1c');
  circle(c, 192, 192, 187, red);
  circle(c, 192, 192, 169, cream);
  c.save();
  c.beginPath();
  c.arc(192, 192, 171, 0, 2 * Math.PI);
  c.clip();
  c.fillStyle = '#b53a27';
  c.fillRect(0, 0, 384, 106);
  text(c, '里 川 バ ス', 192, 76, 34, '#fffce0', 213);
  text(c, '水ノ瀬橋', 192, 173, 78, ink, 298, mincho);
  text(c, 'み ず の せ ば し', 192, 235, 26, ink, 230);
  c.fillStyle = blue;
  c.fillRect(0, 268, 384, 116);
  text(c, 'のりば', 192, 300, 33, cream, 144);
  c.restore();
  for (let i = 0; i < 150; i++) {
    const a = rng() * 2 * Math.PI, r = 180 + rng() * 9;
    circle(c, 192 + Math.cos(a) * r, 192 + Math.sin(a) * r, rng() * 3.1, '#784021aa');
  }
  rust(c, rng, w, h, 0.87);
}

function timetable(c, w, h, rng) {
  plate(c, w, h, '#e9dfbd', '#7a6144', 3);
  text(c, '発 車 予 定 時 刻', 160, 33, 29, blue, 262);
  c.fillStyle = blue;
  c.fillRect(16, 57, 288, 38);
  text(c, '里川駅前 行', 87, 77, 22, cream, 138);
  text(c, '奥の湯 行', 235, 77, 22, cream, 138);
  const times = [
    ['6 : 28', '7 : 26'], ['7 : 45', '9 : 06'], ['9 : 10', '11 : 48'],
    ['12 : 35', '14 : 20'], ['15 : 42', '16 : 35'], ['17 : 24', '18 : 10'],
  ];
  c.fillStyle = '#6e705f';
  c.fillRect(159, 88, 2, 215);
  times.forEach(([a, b], i) => {
    const y = 112 + i * 34;
    text(c, a, 86, y, 24, ink, 120);
    text(c, b, 231, y, 24, ink, 120);
    c.fillStyle = '#7f816d';
    c.fillRect(16, y + 16, 288, 1.6);
  });
  text(c, 'お乗りの方は手をあげて下さい', 160, 325, 17, red, 294);
  text(c, '里川バス　水ノ瀬営業所', 160, 355, 18, ink, 280);
  rust(c, rng, w, h, 0.6);
}

function caution(c, w, h, rng) {
  plate(c, w, h, '#fbf3de', '#88634d', 2);
  c.fillStyle = red;
  c.fillRect(46, 30, 24, 74);
  c.beginPath();
  c.moveTo(15, 64); c.lineTo(58, 13); c.lineTo(101, 64); c.fill();
  text(c, '注', 58, 160, 93, '#291d18', 91);
  text(c, '意', 58, 260, 93, '#291d18', 91);
  text(c, '水ノ瀬村', 58, 323, 19, ink, 95);
  rust(c, rng, w, h, 0.9);
}

function collection(c, w, h, rng) {
  plate(c, w, h, '#f0e8d1', '#736e65', 3);
  text(c, '取 集 時 刻', 76, 25, 22, red, 124);
  text(c, '平 日', 44, 60, 18, ink, 54);
  text(c, '休 日', 108, 60, 18, ink, 54);
  c.strokeStyle = '#7e7155';
  c.lineWidth = 1.5;
  c.strokeRect(13, 43, 126, 93);
  c.fillStyle = '#7e7155';
  c.fillRect(76, 43, 1.5, 93);
  c.fillRect(13, 76, 126, 1.5);
  text(c, '9:00', 44, 92, 18, ink, 55);
  text(c, '14:30', 44, 118, 18, ink, 55);
  text(c, '10:15', 108, 92, 18, ink, 55);
  text(c, '里川郵便局', 76, 156, 17, ink, 137);
  rust(c, rng, w, h, 0.5);
}

function headlamp(c, w, h) {
  const silver = c.createLinearGradient(0, 0, 0, h);
  silver.addColorStop(0, '#433f34');
  silver.addColorStop(0.16, '#747880');
  silver.addColorStop(0.34, '#d3d6d7');
  silver.addColorStop(0.49, '#716f66');
  silver.addColorStop(0.52, '#fefce3');
  silver.addColorStop(0.83, '#b9b5a4');
  silver.addColorStop(1, '#e8edff');
  c.fillStyle = silver;
  c.fillRect(0, 0, w, h);
  const glint = c.createRadialGradient(95, 94, 6, 95, 94, 90);
  glint.addColorStop(0, '#fffdceca'); glint.addColorStop(0.63, '#cbdaf322');
  glint.addColorStop(0.95, '#2a261fa3'); glint.addColorStop(1, '#dfded688');
  c.fillStyle = glint;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i += 7) {
    c.fillStyle = '#ffffd960';
    c.fillRect(i, 0, 2, h);
    c.fillStyle = '#2e2b2340';
    c.fillRect(i + 5, 0, 1, h);
  }
  for (let i = 0; i < h; i += 17) {
    c.fillStyle = '#fceccc84';
    c.fillRect(0, i, w, 2);
  }
  text(c, '6V', 96, 158, 12, '#544530a8', 57);
}

function registration(c, w, h, rng) {
  plate(c, w, h, '#ebe8d4', '#c1bba4', 5);
  text(c, '里 ６ ね', w / 2, 51, 48, '#194134', 229);
  text(c, '28-16', w / 2, 137, 113, '#163d34', 343, 'Arial, sans-serif', 600);
  rust(c, rng, w, h, 0.24);
}

function exercise(c, w, h, rng) {
  c.fillStyle = '#eddfba';
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(46, 43);
  c.strokeStyle = '#ca4d2f';
  c.lineWidth = 2.7;
  for (let i = 0; i < 13; i++) {
    c.rotate(Math.PI * 2 / 13);
    c.beginPath();
    c.moveTo(21, 0);
    c.lineTo(26 + 6 * rng(), -1);
    c.stroke();
  }
  circle(c, 0, 0, 17, '#dd5937');
  circle(c, -6, -2, 2, ink);
  circle(c, 6, -2, 2, ink);
  c.strokeStyle = ink;
  c.lineWidth = 1.8;
  c.beginPath();
  c.arc(0, 0, 9, 0.51, 2.61);
  c.stroke();
  c.restore();
  text(c, '夏休み', 121, 42, 28, blue, 87, mincho);
  text(c, 'ラジオ体操', 90, 94, 33, red, 166);
  c.fillStyle = '#425367';
  c.fillRect(15, 115, 150, 2);
  text(c, '朝 ６時３０分', 90, 133, 19, blue, 159);
  text(c, '水ノ瀬分校 校庭', 90, 158, 16, blue, 162);
  text(c, '水ノ瀬子供会', 90, 188, 13, ink, 140);
  rust(c, rng, w, h, 0.29);
}

export function labels(rng) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({
    name: 'painted lettering', vertexColors: true, map, alphaTest: 0.025,
    transparent: true, depthWrite: false, roughness: 0.3, metalness: 0, polygonOffset: true, polygonOffsetUnits: -2,
  });
  sheen(material);

  function draw(x, y, w, h, fn) {
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    fn(c, w, h, rng);
    c.restore();
    return { material, uvRect: [x / 1024, 1 - (y + h) / 1024, w / 1024, h / 1024] };
  }

  const pole = [];
  for (let i = 0; i < 9; i++) {
    pole.push(draw(215 + i % 5 * 153, 618 + Math.floor(i / 5) * 191, 145, 182, (c, w, h) => {
      plate(c, w, h, i % 3 ? '#dde0ce' : '#e5e0b8', blue, 3);
      text(c, '水ノ瀬', 72, 37, 32, blue, 124);
      text(c, '幹' + (17 - i), 72, 92, 53, blue, 115);
      text(c, '杉 12  39', 72, 147, 23, '#36506a', 128);
      rust(c, rng, w, h, 1.3);
    }));
  }

  return {
    pole,
    bus: draw(4, 4, 384, 384, bus),
    times: draw(400, 4, 320, 384, timetable),
    caution: draw(730, 4, 116, 348, caution),
    collection: draw(860, 4, 152, 182, collection),
    post: draw(860, 195, 152, 179, c => {
      c.fillStyle = '#fff5da';
      c.fillRect(28, 10, 96, 14);
      c.fillRect(28, 37, 96, 14);
      c.fillRect(67, 49, 17, 58);
      text(c, 'POST', 76, 139, 42, '#ffefc8', 143, 'Georgia, serif');
    }),
    license: draw(4, 400, 368, 200, registration),
    door: draw(388, 400, 454, 119, c => {
      text(c, '川 瀬 農 園', 227, 41, 82, '#193e47', 435, mincho);
      text(c, '電話　水ノ瀬（２）３８', 227, 101, 30, '#183f45', 368);
    }),
    produce: draw(388, 530, 240, 70, c => text(c, '川瀬農園', 120, 38, 57, '#452012', 226, mincho)),
    weight: draw(640, 530, 203, 71, c => {
      text(c, '最大積載量', 101, 19, 25, ink, 185);
      text(c, '350 kg', 102, 49, 32, ink, 180);
    }),
    headlamp: draw(4, 612, 192, 192, headlamp),
    dial: draw(4, 812, 192, 192, c => {
      circle(c, 96, 96, 96, '#221f1b');
      for (let i = 0; i <= 10; i++) {
        const a = i * 0.42 - 2.1;
        const dx = Math.sin(a), dy = -Math.cos(a);
        text(c, String(i * 10), 96 + dx * 64, 96 + dy * 64, 14, cream, 30);
        circle(c, 96 + dx * 82, 96 + dy * 82, 3, cream);
      }
      c.fillStyle = '#f85b33';
      c.translate(96, 96);
      c.rotate(-2.1);
      c.fillRect(-2, -69, 4, 75);
    }),
    badge: draw(861, 399, 151, 59, c => {
      text(c, '360', 76, 29, 53, '#f4edd4', 146, 'Georgia, serif');
    }),
    exercise: draw(830, 809, 180, 207, exercise),
    script: draw(858, 472, 153, 48, c => {
      c.transform(1, 0, -0.2, 1, 5, 0);
      text(c, 'Yamabiko', 74, 23, 32, '#d0ae77', 144, 'Georgia, serif');
    }),
  };
}
