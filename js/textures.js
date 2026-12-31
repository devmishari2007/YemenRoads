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
// 512px, two upper floors; ground floor is covered by the shopfront plane
// in markets, so the door row only shows on plain houses.
export const FACADE_WIN = [[40, 62], [152, 62], [264, 62], [376, 62], [40, 202], [152, 202], [264, 202], [376, 202], [40, 342], [152, 342], [376, 342]];
export function facadeTexture(THREE, variant) {
  const palettes = [
    { wall: '#c8a878', stone: '#a9854f', trim: '#f2ead8', win: '#2e4250' },
    { wall: '#b98d5f', stone: '#966f42', trim: '#efe3cb', win: '#31485c' },
    { wall: '#d6c39c', stone: '#b39a6e', trim: '#ffffff', win: '#2c404e' },
    { wall: '#a97e57', stone: '#7d5a38', trim: '#e9dcc0', win: '#283c4c' },
    { wall: '#cfb489', stone: '#a98a5c', trim: '#f6efe0', win: '#354e5e' },
    { wall: '#c2b49a', stone: '#9c8a68', trim: '#f8f4e8', win: '#2e4250' },
  ];
  const P = palettes[variant % palettes.length];
  const [c, g] = cnv(512, 512);
  g.fillStyle = P.wall; g.fillRect(0, 0, 512, 512);
  // varied stone courses with per-block tint
  for (let y = 0; y < 512; y += 26) {
    const off = ((y / 26) % 2) * 38;
    for (let x = -38; x < 512; x += 76) {
      const v = (rnd() - .5) * 26;
      g.fillStyle = `rgba(${120 + v},${92 + v * .8},${54 + v * .5},.20)`;
      g.fillRect(x + off, y, 74, 24);
    }
    g.fillStyle = 'rgba(40,26,12,.34)'; g.fillRect(0, y, 512, 2.4);
    for (let x = off; x < 512; x += 76) g.fillRect(x, y, 2.4, 26);
  }
  for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${50 + rnd() * 70},${38 + rnd() * 44},18,${rnd() * .17})`; g.fillRect(rnd() * 512, rnd() * 512, 3.4, 2.2); }
  // weather stains under bands
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 512; const gr = g.createLinearGradient(0, 30, 0, 190);
    gr.addColorStop(0, 'rgba(60,44,24,.20)'); gr.addColorStop(1, 'rgba(60,44,24,0)');
    g.fillStyle = gr; g.fillRect(x, 30, 7 + rnd() * 15, 160);
  }
  // white gypsum bands + diamond frieze + crenellated parapet line
  g.fillStyle = P.trim; g.fillRect(0, 10, 512, 12); g.fillRect(0, 182, 512, 8); g.fillRect(0, 322, 512, 8); g.fillRect(0, 462, 512, 8);
  for (let x = 16; x < 512; x += 44) {
    g.save(); g.translate(x, 42); g.rotate(Math.PI / 4); g.fillRect(-8.5, -8.5, 17, 17); g.restore();
    g.fillRect(x - 9, 0, 18, 10);
  }
  const win = (x, y, w = 76, h = 92) => {
    g.fillStyle = 'rgba(30,20,10,.35)'; g.fillRect(x - 3, y + 6, w + 14, h + 26); // shadow reveal
    g.fillStyle = P.trim;
    g.beginPath(); g.arc(x + w / 2, y, w / 2 + 8, Math.PI, 0); g.fill();
    g.fillRect(x - 8, y, w + 16, h + 12);
    const cols = ['#d94f3d', '#e8b64c', '#2e7fb8', '#2e9e6b', '#e8e3d0', '#b85c14'];
    g.save();
    g.beginPath(); g.arc(x + w / 2, y, w / 2, Math.PI, 0); g.closePath(); g.clip();
    for (let i = 0; i < 6; i++) { g.fillStyle = cols[i]; g.beginPath(); g.moveTo(x + w / 2, y); g.arc(x + w / 2, y, w / 2, Math.PI + i * Math.PI / 6, Math.PI + (i + 1) * Math.PI / 6); g.fill(); }
    g.strokeStyle = 'rgba(250,246,232,.9)'; g.lineWidth = 3;
    for (let i = 0; i <= 6; i++) { const a = Math.PI + i * Math.PI / 6; g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2 + Math.cos(a) * w / 2, y + Math.sin(a) * w / 2); g.stroke(); }
    g.restore();
    // glass with sky reflection + frame + shutters
    const gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, '#7fa6bd'); gr.addColorStop(.45, P.win); gr.addColorStop(1, '#1c2c38');
    g.fillStyle = gr; g.fillRect(x, y + 5, w, h);
    g.fillStyle = 'rgba(255,255,255,.20)';
    g.beginPath(); g.moveTo(x + 8, y + h); g.lineTo(x + w * .45, y + 5); g.lineTo(x + w * .68, y + 5); g.lineTo(x + w * .3, y + h); g.fill();
    g.strokeStyle = '#3a2c1c'; g.lineWidth = 5; g.strokeRect(x, y + 5, w, h);
    g.lineWidth = 3; g.beginPath();
    g.moveTo(x + w / 2, y + 5); g.lineTo(x + w / 2, y + h + 5);
    g.moveTo(x, y + h * .52); g.lineTo(x + w, y + h * .52); g.stroke();
    g.fillStyle = '#5d4329'; g.fillRect(x - 20, y + 5, 15, h); g.fillRect(x + w + 5, y + 5, 15, h);
    g.fillStyle = 'rgba(0,0,0,.25)';
    for (let yy = y + 14; yy < y + h; yy += 13) { g.fillRect(x - 20, yy, 15, 3); g.fillRect(x + w + 5, yy, 15, 3); }
    // sill + flower/AC hint
    g.fillStyle = P.trim; g.fillRect(x - 10, y + h + 8, w + 20, 8);
  };
  for (const [x, y] of FACADE_WIN) win(x, y);
  // door (houses) with studs
  g.fillStyle = P.trim; g.fillRect(232, 336, 72, 176);
  g.fillStyle = '#4a3421'; g.fillRect(238, 342, 60, 170);
  g.fillStyle = '#5d4329'; for (let i = 0; i < 4; i++) g.fillRect(244 + i * 14, 342, 3.4, 170);
  g.fillStyle = '#c9a227';
  for (let yy = 362; yy < 500; yy += 30) for (let xx = 250; xx < 292; xx += 16) { g.beginPath(); g.arc(xx, yy, 2.6, 0, 7); g.fill(); }
  g.beginPath(); g.arc(290, 428, 5, 0, 7); g.fill();
  // AC unit + cables
  g.fillStyle = '#cfd4d8'; g.fillRect(404, 404, 62, 44);
  g.strokeStyle = 'rgba(40,44,48,.7)'; g.lineWidth = 2;
  for (let yy = 412; yy < 444; yy += 7) { g.beginPath(); g.moveTo(408, yy); g.lineTo(462, yy); g.stroke(); }
  g.strokeStyle = 'rgba(20,16,10,.55)'; g.lineWidth = 2.4;
  g.beginPath(); g.moveTo(0, 196); g.quadraticCurveTo(256, 232, 512, 188); g.stroke();
  g.beginPath(); g.moveTo(0, 214); g.quadraticCurveTo(256, 248, 512, 206); g.stroke();
  return tex(THREE, c);
}
// Emissive companion: only the qamariya glass glows at night.
export function facadeGlowTexture(THREE) {
  const [c, g] = cnv(512, 512);
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
  const cols = ['#d94f3d', '#e8b64c', '#2e7fb8', '#2e9e6b', '#e8e3d0', '#b85c14'];
  for (const [x, y] of FACADE_WIN) {
    const w = 76;
    g.save();
    g.beginPath(); g.arc(x + w / 2, y, w / 2, Math.PI, 0); g.closePath(); g.clip();
    for (let i = 0; i < 6; i++) { g.fillStyle = cols[i]; g.beginPath(); g.moveTo(x + w / 2, y); g.arc(x + w / 2, y, w / 2, Math.PI + i * Math.PI / 6, Math.PI + (i + 1) * Math.PI / 6); g.fill(); }
    g.restore();
    g.fillStyle = 'rgba(255,196,110,.55)'; g.fillRect(x + 5, y + 10, w - 10, 82);
  }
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

// ---------- shop types: distinct sign, storefront interior, props ----------
// Names are our own Yemeni templates; documented OSM names override them.
export const SHOP_TYPES = [
  { id: 'baqala', label: 'بقالة', names: ['بقالة النور', 'بقالة البركة'], bg: '#14663c', awn: 0x14663c, props: 'crates' },
  { id: 'pharmacy', label: 'صيدلية', names: ['صيدلية الشفاء', 'صيدلية النور'], bg: '#0d7a4a', awn: 0xf2ead8, props: 'fridge' },
  { id: 'restaurant', label: 'مطعم', names: ['مطعم السعيدة', 'مطعم ومندي حضرموت'], bg: '#a33327', awn: 0xa33327, props: 'tables' },
  { id: 'workshop', label: 'ورشة', names: ['ورشة الأمل', 'ورشة النصر لصيانة السيارات'], bg: '#274b73', awn: 0x3d405b, props: 'tires' },
  { id: 'bancher', label: 'بنشر', names: ['بنشر وإصلاح إطارات', 'بنشر السلام'], bg: '#3d405b', awn: 0xe8b64c, props: 'tires' },
  { id: 'cafe', label: 'مقهى', names: ['مقهى الجبل', 'مقهى الشاي العدني'], bg: '#5b3a1e', awn: 0x7a4a21, props: 'tables' },
  { id: 'veg', label: 'خضار', names: ['خضار وفواكه الوادي', 'خضار الطازج'], bg: '#2e7d32', awn: 0x2e9e6b, props: 'veg' },
  { id: 'qat', label: 'قات', names: ['قات بلدي فاخر', 'سوق القات'], bg: '#1d5c33', awn: 0x14663c, props: 'sacks' },
  { id: 'bakery', label: 'مخبز', names: ['مخبز الشام', 'مخبز الرغيف الذهبي'], bg: '#8a5a17', awn: 0xe8b64c, props: 'crates' },
  { id: 'clothes', label: 'ملابس', names: ['ملابس العاصمة', 'أزياء اليمن'], bg: '#5e2a6b', awn: 0x7a2d5e, props: 'hanging' },
  { id: 'electronics', label: 'إلكترونيات', names: ['إلكترونيات الحداثة', 'اتصالات اليمن'], bg: '#1d3557', awn: 0x274b73, props: 'fridge' },
  { id: 'building', label: 'مواد بناء', names: ['مواد بناء السلام', 'حديد وأسمنت النصر'], bg: '#6b4e12', awn: 0x8a5a17, props: 'sacks' },
  { id: 'barber', label: 'حلاقة', names: ['حلاقة الشباب', 'صالون الأناقة'], bg: '#333f50', awn: 0xf2ead8, props: 'chairs' },
  { id: 'sweets', label: 'حلويات', names: ['حلويات الشرق', 'عصائر طبيعية'], bg: '#b85c14', awn: 0xd96c2c, props: 'fridge' },
  { id: 'butcher', label: 'ملحمة', names: ['ملحمة البلدي', 'لحوم طازجة يوميًا'], bg: '#7a1f1f', awn: 0xa33327, props: 'hanging' },
  { id: 'hotel', label: 'فندق', names: ['فندق واستراحة المسافر', 'فندق الجبل'], bg: '#31572c', awn: 0xe8b64c, props: 'chairs' },
];
export const SHOP_TYPE_BY_POI = {
  pharmacy: 'pharmacy', clinic: 'pharmacy', hospital: 'pharmacy', doctors: 'pharmacy',
  restaurant: 'restaurant', fast_food: 'restaurant', cafe: 'cafe', bakery: 'bakery',
  convenience: 'baqala', supermarket: 'baqala', kiosk: 'baqala', fuel: 'bancher',
  car: 'workshop', car_repair: 'workshop', tyres: 'bancher', clothes: 'clothes',
  mobile_phone: 'electronics', electronics: 'electronics', bank: 'electronics',
  bureau_de_change: 'electronics', hotel: 'hotel', guest_house: 'hotel',
  hairdresser: 'barber', beauty: 'barber', butcher: 'butcher', greengrocer: 'veg',
  hardware: 'building', doityourself: 'building', school: 'hotel', police: 'electronics',
  government: 'hotel', townhall: 'hotel', department_store: 'clothes',
};

// Sign atlas: 16 types x 2 name variants, 512x128 cells in a 4x8 grid.
export function signAtlas(THREE) {
  const [c, g] = cnv(2048, 1024);
  SHOP_TYPES.forEach((t, ti) => {
    t.names.forEach((name, vi) => {
      const x = (ti % 4) * 512, y = (Math.floor(ti / 4) * 2 + vi) * 128;
      const gr = g.createLinearGradient(x, y, x, y + 128);
      gr.addColorStop(0, t.bg); gr.addColorStop(1, '#10151d');
      g.fillStyle = t.bg; g.fillRect(x, y, 512, 128);
      g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(x, y, 512, 34);
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 5; g.strokeRect(x + 9, y + 9, 494, 110);
      g.strokeStyle = 'rgba(232,182,76,.9)'; g.lineWidth = 2; g.strokeRect(x + 17, y + 17, 478, 94);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 6; g.shadowOffsetY = 3;
      let size = 62; g.font = `900 ${size}px Tahoma, Arial`;
      while (g.measureText(name).width > 452 && size > 24) { size -= 4; g.font = `900 ${size}px Tahoma, Arial`; }
      g.fillText(name, x + 256, y + 56);
      g.shadowBlur = 0; g.shadowOffsetY = 0;
      g.fillStyle = 'rgba(255,255,255,.82)'; g.font = '700 25px Tahoma, Arial';
      g.fillText(t.label + ' · مفتوح', x + 256, y + 102);
    });
  });
  const t = tex(THREE, c); t.anisotropy = 8; return t;
}
export const signUV = (ti, vi) => {
  const x = (ti % 4) * 512, y = (Math.floor(ti / 4) * 2 + vi) * 128;
  return [x / 2048, 1 - (y + 128) / 1024, (x + 512) / 2048, 1 - y / 1024];
};

// Storefront atlas: one 256x256 interior per type in a 4x4 grid — glass,
// shelves with goods, counter and an open door, drawn per trade.
export function frontAtlas(THREE) {
  const [c, g] = cnv(1024, 1024);
  const goods = ['#d94f3d', '#e8b64c', '#2e7fb8', '#2e9e6b', '#e8e3d0', '#b85c14', '#7a2d5e'];
  SHOP_TYPES.forEach((t, ti) => {
    const ox = (ti % 4) * 256, oy = Math.floor(ti / 4) * 256;
    g.save(); g.translate(ox, oy);
    // interior depth: warm back wall, floor, ceiling light strip
    const wall = g.createLinearGradient(0, 0, 0, 256);
    wall.addColorStop(0, '#4a3a28'); wall.addColorStop(.72, '#6b543a'); wall.addColorStop(1, '#3a2e20');
    g.fillStyle = wall; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#fff3cf'; g.fillRect(14, 8, 228, 9);
    g.fillStyle = 'rgba(255,220,150,.30)'; g.fillRect(0, 17, 256, 46);
    const shelf = (y, n, h = 26) => {
      g.fillStyle = '#2e2114'; g.fillRect(12, y + h, 150, 6);
      for (let i = 0; i < n; i++) {
        g.fillStyle = goods[(i + ti) % goods.length];
        const w = 11 + ((i * 7 + ti * 3) % 9);
        g.fillRect(16 + i * (146 / n), y + h - 15 - ((i * 5) % 9), w, 15 + ((i * 5) % 9));
      }
    };
    if (t.id === 'pharmacy') {
      g.fillStyle = '#e9f4ee'; g.fillRect(12, 30, 150, 150);
      for (let y = 44; y < 168; y += 34) shelf(y, 7, 22);
      g.fillStyle = '#0d7a4a'; g.fillRect(70, 36, 16, 48); g.fillRect(54, 52, 48, 16);
    } else if (t.id === 'restaurant' || t.id === 'cafe') {
      g.fillStyle = '#7a2d1d'; g.fillRect(12, 34, 150, 54);
      g.fillStyle = '#f2ead8'; g.font = '900 27px Tahoma'; g.textAlign = 'center';
      g.fillText(t.id === 'cafe' ? 'شاي · قهوة' : 'مندي · فحسة', 87, 70);
      for (const tx of [42, 112]) {
        g.fillStyle = '#8a5a2b'; g.beginPath(); g.ellipse(tx, 168, 30, 10, 0, 0, 7); g.fill();
        g.fillRect(tx - 3, 168, 6, 52);
        g.fillStyle = '#5d4329'; g.fillRect(tx - 42, 150, 13, 42); g.fillRect(tx + 29, 150, 13, 42);
      }
      shelf(96, 6, 20);
    } else if (t.id === 'workshop' || t.id === 'bancher') {
      g.fillStyle = '#22262c'; g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#39424c'; g.fillRect(0, 196, 256, 60);
      for (let i = 0; i < 3; i++) {
        g.strokeStyle = '#14161a'; g.lineWidth = 17;
        g.beginPath(); g.arc(52, 196 - i * 42, 25, 0, 7); g.stroke();
        g.strokeStyle = '#8f979e'; g.lineWidth = 4;
        g.beginPath(); g.arc(52, 196 - i * 42, 13, 0, 7); g.stroke();
      }
      g.fillStyle = '#a33327'; g.fillRect(104, 92, 58, 104);
      g.fillStyle = '#d8dde2'; for (let y = 106; y < 188; y += 22) g.fillRect(110, y, 46, 5);
      g.fillStyle = '#e8b64c'; g.font = '900 25px Tahoma'; g.textAlign = 'center';
      g.fillText('صيانة', 133, 66);
    } else if (t.id === 'veg' || t.id === 'qat') {
      for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) {
        const x = 26 + i * 24, y = 92 + r * 48;
        g.fillStyle = '#8a5a2b'; g.fillRect(x - 11, y + 12, 22, 17);
        g.fillStyle = t.id === 'qat' ? ['#2e7d32', '#3f9a44', '#256b2a'][i % 3] : goods[(i + r) % goods.length];
        for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(x - 8 + k * 4, y + 8 - (k % 2) * 5, 6.5, 0, 7); g.fill(); }
      }
      g.fillStyle = '#f2ead8'; g.font = '900 26px Tahoma'; g.textAlign = 'center';
      g.fillText(t.id === 'qat' ? 'قات بلدي' : 'طازج اليوم', 87, 56);
    } else if (t.id === 'clothes' || t.id === 'butcher') {
      g.strokeStyle = '#c9a227'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(14, 52); g.lineTo(162, 52); g.stroke();
      for (let i = 0; i < 6; i++) {
        const x = 26 + i * 24;
        g.fillStyle = t.id === 'butcher' ? ['#a33327', '#c24a3a', '#8f2a20'][i % 3] : goods[(i + 2) % goods.length];
        g.beginPath(); g.moveTo(x, 54); g.lineTo(x + 10, 74); g.lineTo(x + 8, 138); g.lineTo(x - 8, 138); g.lineTo(x - 10, 74); g.closePath(); g.fill();
      }
      shelf(158, 6, 22);
    } else if (t.id === 'barber') {
      g.fillStyle = '#dfe6ea'; g.fillRect(22, 36, 62, 96); g.fillRect(96, 36, 62, 96);
      g.fillStyle = 'rgba(127,166,189,.55)';
      g.beginPath(); g.moveTo(28, 132); g.lineTo(58, 36); g.lineTo(76, 36); g.lineTo(46, 132); g.fill();
      for (const x of [53, 127]) {
        g.fillStyle = '#7a1f1f'; g.fillRect(x - 17, 150, 34, 40);
        g.fillStyle = '#22262c'; g.fillRect(x - 4, 190, 8, 34);
      }
    } else {
      shelf(42, 8); shelf(92, 8); shelf(142, 7);
      if (t.id === 'bakery') {
        g.fillStyle = '#d9a45c';
        for (let i = 0; i < 8; i++) { g.beginPath(); g.ellipse(26 + i * 18, 196, 9, 5.5, 0, 0, 7); g.fill(); }
      }
      if (t.id === 'electronics') {
        g.fillStyle = '#101c2e'; g.fillRect(38, 178, 100, 52);
        g.fillStyle = '#2e7fb8'; g.fillRect(44, 184, 88, 34);
        g.fillStyle = '#fff'; g.font = '900 19px Tahoma'; g.textAlign = 'center'; g.fillText('شاشات', 88, 208);
      }
    }
    // counter + open doorway on the right third
    g.fillStyle = '#3a2a18'; g.fillRect(8, 206, 158, 50);
    g.fillStyle = '#6b4a26'; g.fillRect(8, 206, 158, 8);
    g.fillStyle = '#17110a'; g.fillRect(176, 26, 68, 230);
    g.fillStyle = 'rgba(255,214,140,.5)'; g.fillRect(176, 26, 68, 60);
    g.fillStyle = '#4a3421'; g.fillRect(238, 26, 9, 230);
    g.fillStyle = '#c9a227'; g.beginPath(); g.arc(232, 142, 4.5, 0, 7); g.fill();
    // glass reflection diagonal over the window part
    g.fillStyle = 'rgba(190,220,240,.13)';
    g.beginPath(); g.moveTo(6, 256); g.lineTo(92, 0); g.lineTo(142, 0); g.lineTo(56, 256); g.fill();
    g.strokeStyle = '#241a10'; g.lineWidth = 7; g.strokeRect(3, 3, 250, 250);
    g.restore();
  });
  const t = tex(THREE, c); t.anisotropy = 8; return t;
}
export const frontUV = ti => {
  const x = (ti % 4) * 256, y = Math.floor(ti / 4) * 256;
  return [x / 1024, 1 - (y + 256) / 1024, (x + 256) / 1024, 1 - y / 1024];
};
