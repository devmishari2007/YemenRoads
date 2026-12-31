// Procedural canvas textures — all artwork is original, drawn in code.
function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(THREE, c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; return t;
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function asphaltTexture(THREE, lanes) {
  const [c, g] = cnv(512, 512);
  g.fillStyle = '#26292e'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 14000; i++) {
    const v = 26 + rnd() * 44;
    g.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    g.fillRect(rnd() * 512, rnd() * 512, 3, 3);
  }
  // patched cracks / tar seams
  g.strokeStyle = 'rgba(10,11,13,.6)'; g.lineWidth = 5;
  for (let i = 0; i < 5; i++) { g.beginPath(); let x = rnd() * 512, y = 0; g.moveTo(x, y); while (y < 512) { y += 52; x += (rnd() - .5) * 60; g.lineTo(x, y); } g.stroke(); }
  // wheel-polish darkening
  const grad = g.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(.28, 'rgba(0,0,0,.28)');
  grad.addColorStop(.5, 'rgba(0,0,0,0)'); grad.addColorStop(.72, 'rgba(0,0,0,.28)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
  // solid edge lines (u = across road)
  g.fillStyle = 'rgba(245,242,232,.96)';
  g.fillRect(14, 0, 13, 512); g.fillRect(485, 0, 13, 512);
  if (lanes > 1) {
    // lane dashes either side of a double yellow centre
    g.fillStyle = 'rgba(245,242,232,.9)';
    g.fillRect(124, 30, 11, 190); g.fillRect(377, 30, 11, 190);
    g.fillStyle = 'rgba(245,196,64,.97)';
    g.fillRect(238, 0, 12, 512); g.fillRect(262, 0, 12, 512);
  } else {
    g.fillStyle = 'rgba(245,242,232,.94)';
    g.fillRect(248, 26, 16, 205);
  }
  const t = tex(THREE, c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

export function dirtTexture(THREE) {
  const [c, g] = cnv(256, 256);
  g.fillStyle = '#8a7355'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7000; i++) {
    const p = ['#7a6247', '#9a8262', '#6d563d', '#a8916e', '#5f4c36'][i % 5];
    g.fillStyle = p; g.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 3, 2);
  }
  const t = tex(THREE, c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// Yemeni stone/brick facade with qamariya (arched stained-glass) windows.
export function facadeTexture(THREE, variant) {
  const palettes = [
    { wall: '#c8a878', stone: '#b3925e', trim: '#f2ead8', win: '#3d5a6b' },
    { wall: '#b98d5f', stone: '#a3794d', trim: '#efe3cb', win: '#42566b' },
    { wall: '#d6c39c', stone: '#c2ab7f', trim: '#ffffff', win: '#39505e' },
    { wall: '#a97e57', stone: '#8f6843', trim: '#e9dcc0', win: '#33485c' },
    { wall: '#cfb489', stone: '#b99c6e', trim: '#f6efe0', win: '#46606e' },
  ];
  const P = palettes[variant % palettes.length];
  const [c, g] = cnv(256, 256);
  g.fillStyle = P.wall; g.fillRect(0, 0, 256, 256);
  // stone courses
  for (let y = 0; y < 256; y += 18) {
    g.fillStyle = 'rgba(0,0,0,.13)'; g.fillRect(0, y, 256, 2);
    for (let x = ((y / 18) % 2) * 26; x < 256; x += 52) { g.fillRect(x, y, 2, 18); }
  }
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${60 + rnd() * 60},${44 + rnd() * 40},20,${rnd() * .16})`; g.fillRect(rnd() * 256, rnd() * 256, 3, 2); }
  // white gypsum band
  g.fillStyle = P.trim; g.fillRect(0, 6, 256, 7); g.fillRect(0, 126, 256, 5);
  // diamond frieze
  g.fillStyle = P.trim;
  for (let x = 12; x < 256; x += 32) {
    g.save(); g.translate(x, 24); g.rotate(Math.PI / 4); g.fillRect(-6, -6, 12, 12); g.restore();
  }
  const win = (x, y, w, h) => {
    // qamariya arch above rectangular window
    g.fillStyle = P.trim;
    g.beginPath(); g.arc(x + w / 2, y, w / 2 + 4, Math.PI, 0); g.fill();
    g.fillRect(x - 4, y, w + 8, h + 6);
    const cols = ['#d94f3d', '#e8b64c', '#2e7fb8', '#2e9e6b', '#e8e3d0'];
    g.save();
    g.beginPath(); g.arc(x + w / 2, y, w / 2, Math.PI, 0); g.closePath(); g.clip();
    for (let i = 0; i < 5; i++) { g.fillStyle = cols[i]; g.beginPath(); g.moveTo(x + w / 2, y); g.arc(x + w / 2, y, w / 2, Math.PI + i * Math.PI / 5, Math.PI + (i + 1) * Math.PI / 5); g.fill(); }
    g.restore();
    g.fillStyle = P.win; g.fillRect(x, y + 3, w, h);
    g.strokeStyle = 'rgba(240,235,220,.85)'; g.lineWidth = 2;
    g.strokeRect(x, y + 3, w, h);
    g.beginPath(); g.moveTo(x + w / 2, y + 3); g.lineTo(x + w / 2, y + h + 3); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 3, y + 6, w / 3, h - 8);
  };
  win(28, 52, 44, 58); win(106, 52, 44, 58); win(184, 52, 44, 58);
  win(28, 168, 44, 58); win(184, 168, 44, 58);
  // door
  g.fillStyle = P.trim; g.fillRect(104, 160, 48, 96);
  g.fillStyle = '#4a3421'; g.fillRect(109, 166, 38, 90);
  g.fillStyle = '#5d4329'; for (let i = 0; i < 4; i++) g.fillRect(112 + i * 9, 166, 3, 90);
  g.fillStyle = '#c9a227'; g.beginPath(); g.arc(140, 214, 3.4, 0, 7); g.fill();
  return tex(THREE, c);
}

const SHOP_NAMES = [
  ['بقالة النور', '#14663c'], ['مطعم السعيدة', '#a33327'], ['ورشة الأمل', '#274b73'],
  ['مخبز الشام', '#8a5a17'], ['حلاقة الشباب', '#333f50'], ['مقهى الجبل', '#5b3a1e'],
  ['مواد بناء السلام', '#6b4e12'], ['اتصالات اليمن', '#0f5e6b'], ['خضار وفواكه الوادي', '#2e7d32'],
  ['ملابس العاصمة', '#5e2a6b'], ['قطع غيار النصر', '#7a2d1d'], ['مكتبة الثقافة', '#24506b'],
  ['عصائر طبيعية', '#b85c14'], ['فندق واستراحة المسافر', '#31572c'], ['محلات الذهب والمجوهرات', '#8a6d1a'],
  ['إلكترونيات الحداثة', '#1d3557'], ['بنشر وإصلاح إطارات', '#3d405b'], ['مطعم ومندي حضرموت', '#7f4f24'],
];
export function shopSignTexture(THREE, i, customName) {
  const [name, bg] = customName ? [customName, '#274b73'] : SHOP_NAMES[i % SHOP_NAMES.length];
  const [c, g] = cnv(512, 128);
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 5; g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 58; g.font = `900 ${size}px Tahoma, Arial`;
  while (g.measureText(name).width > 470 && size > 22) { size -= 4; g.font = `900 ${size}px Tahoma, Arial`; }
  g.fillText(name, 256, 66);
  return tex(THREE, c);
}
export const SHOP_COUNT = SHOP_NAMES.length;

export function signTexture(THREE, lines, bg = '#14663c', fg = '#fff') {
  const [c, g] = cnv(512, 256);
  g.fillStyle = bg; g.fillRect(0, 0, 512, 256);
  g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(12, 12, 488, 232);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  const n = lines.length;
  lines.forEach((ln, i) => {
    let size = n > 2 ? 52 : 66; g.font = `900 ${size}px Tahoma, Arial`;
    while (g.measureText(ln).width > 460 && size > 20) { size -= 4; g.font = `900 ${size}px Tahoma, Arial`; }
    g.fillText(ln, 256, 128 + (i - (n - 1) / 2) * 74);
  });
  return tex(THREE, c);
}

export function chevronTexture(THREE, dir) {
  const [c, g] = cnv(256, 128);
  g.fillStyle = '#f5c400'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#141414'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 118);
  g.fillStyle = '#141414';
  for (let i = 0; i < 3; i++) {
    const x = 44 + i * 72;
    g.beginPath();
    if (dir > 0) { g.moveTo(x, 24); g.lineTo(x + 44, 64); g.lineTo(x, 104); g.lineTo(x + 20, 64); }
    else { g.moveTo(x + 44, 24); g.lineTo(x, 64); g.lineTo(x + 44, 104); g.lineTo(x + 24, 64); }
    g.closePath(); g.fill();
  }
  return tex(THREE, c);
}

export function fuelTexture(THREE) {
  const [c, g] = cnv(512, 192);
  g.fillStyle = '#b3232a'; g.fillRect(0, 0, 512, 192);
  g.fillStyle = '#fff'; g.fillRect(0, 138, 512, 54);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 84px Tahoma, Arial'; g.fillText('محطة وقود', 256, 72);
  g.fillStyle = '#b3232a'; g.font = '900 40px Tahoma, Arial'; g.fillText('بنزين · ديزل · نقطة حفظ', 256, 166);
  return tex(THREE, c);
}

export function pharmacyTexture(THREE) {
  const [c, g] = cnv(512, 160);
  g.fillStyle = '#0d7a4a'; g.fillRect(0, 0, 512, 160);
  g.fillStyle = '#fff';
  g.fillRect(52, 34, 34, 92); g.fillRect(23, 63, 92, 34);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 76px Tahoma, Arial';
  g.fillText('صيدلية', 316, 84);
  return tex(THREE, c);
}

export function truckDecorTexture(THREE) {
  const [c, g] = cnv(512, 256);
  g.fillStyle = '#7a4a21'; g.fillRect(0, 0, 512, 256);
  const cols = ['#d94f3d', '#e8b64c', '#2e7fb8', '#2e9e6b', '#f2ead8'];
  for (let i = 0; i < 8; i++) {
    g.fillStyle = cols[i % cols.length];
    g.beginPath(); g.arc(36 + i * 64, 52, 24, Math.PI, 0); g.fill();
    g.beginPath(); g.arc(36 + i * 64, 204, 24, 0, Math.PI); g.fill();
  }
  g.fillStyle = '#f2ead8'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 64px Tahoma, Arial'; g.fillText('ما شاء الله', 256, 118);
  g.font = '700 34px Tahoma, Arial'; g.fillStyle = '#e8b64c'; g.fillText('نقل بضائع · كل المحافظات', 256, 168);
  g.strokeStyle = '#e8b64c'; g.lineWidth = 6; g.strokeRect(10, 10, 492, 236);
  return tex(THREE, c);
}

export function cloudTexture(THREE) {
  const [c, g] = cnv(256, 128);
  for (let i = 0; i < 26; i++) {
    const x = 40 + rnd() * 176, y = 44 + rnd() * 44, r = 18 + rnd() * 30;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  return tex(THREE, c);
}

export function plateTexture(THREE) {
  const [c, g] = cnv(128, 64);
  g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#14663c'; g.fillRect(0, 0, 128, 16);
  g.fillStyle = '#222'; g.textAlign = 'center'; g.font = '900 30px Arial';
  g.fillText('12345', 64, 46);
  return tex(THREE, c);
}

export function concreteTexture(THREE) {
  const [c, g] = cnv(256, 256);
  g.fillStyle = '#a9a499'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = 140 + rnd() * 50;
    g.fillStyle = `rgb(${v},${v - 4},${v - 14})`;
    g.fillRect(rnd() * 256, rnd() * 256, 3, 3);
  }
  g.strokeStyle = 'rgba(70,66,58,.65)'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(0, 2); g.lineTo(256, 2); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
  const t = tex(THREE, c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
