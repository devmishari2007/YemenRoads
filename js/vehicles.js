// Procedural vehicle models — original low-poly builds from primitives.
import { truckDecorTexture, plateTexture, signTexture } from './textures.js';

export const VEHICLES = [
  { id: 'pickup2', name: 'الغمارتين', desc: 'بيك أب غمارتين، متوازنة للجبال والمدينة', power: 62, top: 168, grip: 62, mass: 1750, kind: 'pickup', cab: 2 },
  { id: 'moto', name: 'المتر', desc: 'دراجة نارية براكب وحقيبة توصيل، خفيفة ورشيقة', power: 48, top: 132, grip: 44, mass: 210, kind: 'moto' },
  { id: 'family', name: 'العائلية', desc: 'صالون عائلية مريحة للخطوط الطويلة', power: 58, top: 182, grip: 66, mass: 1450, kind: 'sedan' },
  { id: 'suv', name: 'الدفع الرباعي', desc: 'ثبات عالٍ على المنعطفات والطرق الوعرة', power: 74, top: 176, grip: 78, mass: 2100, kind: 'suv' },
  { id: 'van', name: 'الرحّالة', desc: 'فان ركاب واسعة بسقف عالٍ', power: 55, top: 152, grip: 54, mass: 2200, kind: 'van' },
  { id: 'bus', name: 'باص الخط', desc: 'باص ركاب بلوحة وجهات وعفش على السقف', power: 60, top: 128, grip: 46, mass: 5200, kind: 'bus' },
  { id: 'truck', name: 'شاحنة النقل', desc: 'شاحنة مزخرفة على الطريقة اليمنية، قوية وبطيئة', power: 68, top: 112, grip: 42, mass: 6800, kind: 'truck' },
  { id: 'pickup26', name: 'غمارة ٢٠٢٦', desc: 'بيك أب حديثة بقوة وثبات أعلى', power: 86, top: 196, grip: 74, mass: 1900, kind: 'pickup', cab: 2, modern: true },
];
export const COLORS = [0xf2f2ee, 0xc0c6cc, 0x22262c, 0xb3232a, 0x1d4e89, 0x14663c, 0xe8b64c, 0x7a4a21, 0x5e2a6b, 0xd96c2c];

const matCache = new Map();
function M(THREE, color, rough = .55, metal = .25) {
  const k = color + '|' + rough + '|' + metal;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
  return matCache.get(k);
}
function box(THREE, parent, w, h, d, x, y, z, mat, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.rotation.y = ry; parent.add(m); return m;
}
function cyl(THREE, parent, r1, r2, h, x, y, z, mat, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
  m.position.set(x, y, z); parent.add(m); return m;
}

let decorTex = null, plateTex = null, busTex = null;
export function buildVehicle(THREE, spec, color, cargo = false, detail = true) {
  if (!decorTex) { decorTex = truckDecorTexture(THREE); plateTex = plateTexture(THREE); busTex = signTexture(THREE, ['صنعاء – ذمار – تعز'], '#f2ead8', '#8a2d1d'); }
  const g = new THREE.Group();
  const body = M(THREE, color, .38, .45), dark = M(THREE, 0x1a1d21, .8, .1),
    glass = M(THREE, 0x18242e, .12, .8), chrome = M(THREE, 0xd8dde2, .25, .9),
    tyre = M(THREE, 0x14161a, .95, 0), lightM = new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffdf8a, emissiveIntensity: .55 }),
    tailM = new THREE.MeshStandardMaterial({ color: 0x8f1d22, emissive: 0xd92b32, emissiveIntensity: .5 });
  const wheels = [];
  const wheel = (x, z, r, w) => {
    const wg = new THREE.Group(); wg.position.set(x, r, z);
    const t = cyl(THREE, wg, r, r, w, 0, 0, 0, tyre, 18); t.rotation.z = Math.PI / 2;
    const hub = cyl(THREE, wg, r * .52, r * .52, w + .02, 0, 0, 0, chrome, 10); hub.rotation.z = Math.PI / 2;
    g.add(wg); wheels.push(wg); return wg;
  };
  const dims = { l: 4.6, w: 1.85, h: 1.7, wheelR: .36, track: .82, base: 1.45 };
  const lights = (z, w, y) => {
    box(THREE, g, .34, .16, .05, -w / 2 + .24, y, z, lightM); box(THREE, g, .34, .16, .05, w / 2 - .24, y, z, lightM);
  };
  const tails = (z, w, y) => {
    box(THREE, g, .3, .15, .05, -w / 2 + .22, y, z, tailM); box(THREE, g, .3, .15, .05, w / 2 - .22, y, z, tailM);
  };
  const plate = (z, y) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(.52, .26), new THREE.MeshBasicMaterial({ map: plateTex }));
    p.position.set(0, y, z); if (z < 0) p.rotation.y = Math.PI; g.add(p);
  };
  const cargoPile = (x, y, z, w, d) => {
    const cols = [0x8a5a2b, 0x2e6b8a, 0xa33327, 0x3f7a3a, 0xc9a86a, 0x5e2a6b];
    for (let i = 0; i < 6; i++) {
      box(THREE, g, w * (.4 + (i % 3) * .16), .3, d * .34, x + ((i % 2) - .5) * w * .4, y + Math.floor(i / 2) * .3, z + ((i % 3) - 1) * d * .26, M(THREE, cols[i], .9, 0), i * .22);
    }
    // tarpaulin roll + rope
    const roll = cyl(THREE, g, .17, .17, w * .9, x, y + .95, z, M(THREE, 0x31572c, .9, 0), 10); roll.rotation.z = Math.PI / 2;
  };

  if (spec.kind === 'moto') {
    dims.l = 2.05; dims.w = .62; dims.h = 1.55; dims.wheelR = .31; dims.track = 0; dims.base = .68;
    wheel(0, -.68, .31, .11); wheel(0, .68, .31, .13);
    const frame = box(THREE, g, .2, .3, 1.05, 0, .62, .05, body); frame.rotation.x = .1;
    box(THREE, g, .34, .16, .62, 0, .86, .32, dark); // seat
    const tank = box(THREE, g, .36, .3, .55, 0, .82, -.28, body); tank.rotation.x = -.18;
    const fork = cyl(THREE, g, .035, .035, .95, 0, .78, -.62, chrome, 8); fork.rotation.x = .42;
    const bar = cyl(THREE, g, .03, .03, .62, 0, 1.12, -.5, dark, 8); bar.rotation.z = Math.PI / 2;
    cyl(THREE, g, .11, .13, .12, 0, 1.0, -.72, lightM, 12).rotation.x = Math.PI / 2;
    box(THREE, g, .5, .44, .5, 0, 1.02, .78, M(THREE, 0xe8b64c, .7, 0)); // delivery box
    // rider in Yemeni dress
    const rider = new THREE.Group(); rider.position.set(0, .92, .18); g.add(rider);
    const thobe = cyl(THREE, rider, .17, .26, .62, 0, .28, 0, M(THREE, 0xf2ead8, .9, 0), 10); thobe.rotation.x = .28;
    const vest = box(THREE, rider, .4, .42, .26, 0, .52, -.06, M(THREE, 0x4a3421, .9, 0)); vest.rotation.x = .28;
    const head = new THREE.Mesh(new THREE.SphereGeometry(.145, 14, 12), M(THREE, 0xb07a4f, .8, 0));
    head.position.set(0, .92, -.18); rider.add(head);
    const turban = new THREE.Mesh(new THREE.TorusGeometry(.145, .055, 8, 16), M(THREE, 0xf6f1e2, .9, 0));
    turban.position.set(0, 1.0, -.18); turban.rotation.x = Math.PI / 2 - .25; rider.add(turban);
    for (const s of [-1, 1]) {
      const arm = cyl(THREE, rider, .055, .05, .58, s * .24, .5, -.34, M(THREE, 0xf2ead8, .9, 0), 8);
      arm.rotation.x = 1.05; arm.rotation.z = s * .35;
      const leg = cyl(THREE, rider, .07, .06, .6, s * .2, -.05, -.12, M(THREE, 0xe6dcc4, .9, 0), 8);
      leg.rotation.x = .7;
    }
    g.userData.rider = rider;
  } else if (spec.kind === 'pickup') {
    dims.l = 5.15; dims.w = 1.9; dims.h = 1.78; dims.base = 1.62; dims.track = .84;
    box(THREE, g, 1.9, .62, 5.15, 0, .72, 0, body);
    box(THREE, g, 1.86, .5, 1.15, 0, 1.18, -1.98, body); // bonnet slope block
    const cab = box(THREE, g, 1.78, .82, 1.85, 0, 1.42, -.62, body);
    box(THREE, g, 1.82, .52, 1.7, 0, 1.5, -.62, glass);
    box(THREE, g, 1.84, .09, 1.9, 0, 1.87, -.62, body);
    // bed walls + interior
    box(THREE, g, 1.78, .1, 2.1, 0, 1.0, 1.5, dark);
    box(THREE, g, .08, .52, 2.1, -.87, 1.24, 1.5, body); box(THREE, g, .08, .52, 2.1, .87, 1.24, 1.5, body);
    box(THREE, g, 1.82, .52, .08, 0, 1.24, 2.54, body);
    if (spec.modern) { box(THREE, g, 1.7, .3, .1, 0, .95, -2.56, dark); box(THREE, g, 1.5, .07, .06, 0, 1.16, -2.58, lightM); }
    else box(THREE, g, 1.5, .34, .08, 0, .92, -2.56, chrome);
    box(THREE, g, 1.94, .3, .22, 0, .42, -2.52, dark); box(THREE, g, 1.94, .3, .22, 0, .42, 2.52, dark);
    if (detail) for (const s of [-1, 1]) { box(THREE, g, .06, .2, .34, s * 1.0, 1.42, -1.42, dark); box(THREE, g, .04, .12, 1.7, s * .96, .98, -.6, chrome); }
    lights(-2.6, 1.9, 1.02); tails(2.6, 1.9, 1.05); plate(-2.64, .62); plate(2.64, .66);
    wheel(-.84, -1.62, .37, .27); wheel(.84, -1.62, .37, .27); wheel(-.84, 1.62, .37, .27); wheel(.84, 1.62, .37, .27);
    if (cargo) cargoPile(0, 1.2, 1.55, 1.5, 1.9);
  } else if (spec.kind === 'sedan') {
    dims.l = 4.75; dims.w = 1.82; dims.h = 1.48; dims.base = 1.42; dims.track = .8; dims.wheelR = .34;
    box(THREE, g, 1.82, .58, 4.75, 0, .66, 0, body);
    const cabin = box(THREE, g, 1.66, .56, 2.35, 0, 1.18, .12, glass);
    box(THREE, g, 1.7, .08, 2.0, 0, 1.5, .16, body);
    box(THREE, g, 1.6, .2, .5, 0, .98, -2.1, body);
    box(THREE, g, 1.86, .26, .2, 0, .4, -2.36, dark); box(THREE, g, 1.86, .26, .2, 0, .4, 2.36, dark);
    lights(-2.4, 1.82, .82); tails(2.4, 1.82, .86); plate(-2.48, .56); plate(2.48, .6);
    wheel(-.8, -1.42, .34, .24); wheel(.8, -1.42, .34, .24); wheel(-.8, 1.42, .34, .24); wheel(.8, 1.42, .34, .24);
    if (cargo) cargoPile(0, 1.62, .16, 1.3, 1.5);
  } else if (spec.kind === 'suv') {
    dims.l = 4.85; dims.w = 1.95; dims.h = 1.92; dims.base = 1.5; dims.track = .86; dims.wheelR = .4;
    box(THREE, g, 1.95, .78, 4.85, 0, .82, 0, body);
    box(THREE, g, 1.84, .68, 2.9, 0, 1.52, .42, glass);
    box(THREE, g, 1.9, .1, 3.1, 0, 1.9, .42, body);
    box(THREE, g, 1.7, .36, .1, 0, 1.0, -2.42, dark);
    box(THREE, g, 2.0, .34, .24, 0, .46, -2.4, dark); box(THREE, g, 2.0, .34, .24, 0, .46, 2.4, dark);
    if (detail) { const spare = cyl(THREE, g, .42, .42, .24, 0, 1.15, 2.52, tyre, 18); spare.rotation.x = Math.PI / 2; }
    lights(-2.46, 1.95, 1.08); tails(2.46, 1.95, 1.12); plate(-2.54, .66);
    wheel(-.86, -1.5, .4, .3); wheel(.86, -1.5, .4, .3); wheel(-.86, 1.5, .4, .3); wheel(.86, 1.5, .4, .3);
    if (cargo) cargoPile(0, 2.02, .42, 1.5, 2.2);
  } else if (spec.kind === 'van') {
    dims.l = 5.0; dims.w = 1.95; dims.h = 2.15; dims.base = 1.55; dims.track = .84; dims.wheelR = .36;
    box(THREE, g, 1.95, 1.5, 5.0, 0, 1.28, 0, body);
    box(THREE, g, 1.86, .72, .14, 0, 1.62, -2.48, glass);
    for (const s of [-1, 1]) box(THREE, g, .05, .62, 3.6, s * .99, 1.62, .3, glass);
    box(THREE, g, 1.9, .5, .7, 0, .72, -2.3, body);
    box(THREE, g, 2.0, .3, .22, 0, .42, -2.5, dark); box(THREE, g, 2.0, .3, .22, 0, .42, 2.5, dark);
    const stripe = box(THREE, g, 1.97, .22, 5.02, 0, 1.05, 0, M(THREE, 0xe8b64c, .5, .2));
    lights(-2.56, 1.95, .86); tails(2.56, 1.95, .95); plate(-2.63, .58); plate(2.63, .62);
    wheel(-.84, -1.55, .36, .26); wheel(.84, -1.55, .36, .26); wheel(-.84, 1.55, .36, .26); wheel(.84, 1.55, .36, .26);
    if (cargo) cargoPile(0, 2.12, .3, 1.6, 3.2);
  } else if (spec.kind === 'bus') {
    dims.l = 8.6; dims.w = 2.5; dims.h = 3.05; dims.base = 2.75; dims.track = 1.02; dims.wheelR = .48;
    box(THREE, g, 2.5, 2.2, 8.6, 0, 1.85, 0, body);
    box(THREE, g, 2.34, .95, .14, 0, 2.35, -4.3, glass);
    for (const s of [-1, 1]) {
      box(THREE, g, .05, .85, 7.4, s * 1.26, 2.35, .25, glass);
      box(THREE, g, .05, .3, 8.62, s * 1.26, 1.42, 0, M(THREE, 0xe8b64c, .5, .2));
    }
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.0, .5), new THREE.MeshBasicMaterial({ map: busTex }));
    board.position.set(0, 3.12, -4.32); board.rotation.y = Math.PI; g.add(board);
    box(THREE, g, 2.54, .4, .24, 0, .62, -4.3, dark); box(THREE, g, 2.54, .4, .24, 0, .62, 4.3, dark);
    lights(-4.36, 2.5, 1.15); tails(4.36, 2.5, 1.2); plate(-4.44, .78); plate(4.44, .82);
    wheel(-1.02, -2.75, .48, .34); wheel(1.02, -2.75, .48, .34); wheel(-1.02, 2.75, .48, .34); wheel(1.02, 2.75, .48, .34);
    cargoPile(0, 3.05, .6, 2.0, 4.6);
  } else if (spec.kind === 'truck') {
    dims.l = 7.6; dims.w = 2.45; dims.h = 3.1; dims.base = 2.5; dims.track = 1.0; dims.wheelR = .5;
    box(THREE, g, 2.35, 1.7, 1.9, 0, 1.55, -2.75, body); // cab
    box(THREE, g, 2.2, .8, .14, 0, 2.05, -3.68, glass);
    box(THREE, g, 2.4, .55, .5, 0, .78, -3.6, dark);
    const decor = new THREE.MeshStandardMaterial({ map: decorTex, roughness: .8 });
    const bedMats = [decor, decor, M(THREE, 0x6b4a26, .9, 0), dark, decor, decor];
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.65, 4.9), bedMats);
    bed.position.set(0, 1.95, .95); g.add(bed);
    box(THREE, g, 2.3, .18, 5.2, 0, 1.02, .95, dark);
    lights(-3.88, 2.35, 1.05); tails(3.44, 2.45, 1.1); plate(-3.92, .66);
    wheel(-1.0, -2.5, .5, .36); wheel(1.0, -2.5, .5, .36); wheel(-1.0, 2.1, .5, .36); wheel(1.0, 2.1, .5, .36); wheel(-1.0, 3.05, .5, .36); wheel(1.0, 3.05, .5, .36);
    if (cargo) cargoPile(0, 2.85, .95, 2.0, 4.2);
  }
  // blob shadow
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(dims.w * 1.25, dims.l * 1.05),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .3, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = .03; g.add(sh);
  g.userData.wheels = wheels; g.userData.dims = dims; g.userData.spec = spec;
  return g;
}

export function buildPerson(THREE, variant = 0) {
  const g = new THREE.Group();
  const robeCols = [0xf2ead8, 0xe6dcc4, 0xd8cfb8, 0xcfc4ae, 0xece2cc];
  const vestCols = [0x4a3421, 0x2e3a4a, 0x5b2d1d, 0x33402e];
  const robe = new THREE.Mesh(new THREE.CylinderGeometry(.17, .27, 1.05, 10),
    new THREE.MeshStandardMaterial({ color: robeCols[variant % robeCols.length], roughness: .95 }));
  robe.position.y = .55; g.add(robe);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(.42, .5, .3),
    new THREE.MeshStandardMaterial({ color: vestCols[variant % vestCols.length], roughness: .9 }));
  vest.position.y = 1.22; g.add(vest);
  // jambiya belt
  const belt = new THREE.Mesh(new THREE.TorusGeometry(.21, .035, 6, 14),
    new THREE.MeshStandardMaterial({ color: 0x6b4a1f, roughness: .7 }));
  belt.position.y = 1.02; belt.rotation.x = Math.PI / 2; g.add(belt);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.145, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xa9744a, roughness: .8 }));
  head.position.y = 1.66; g.add(head);
  const turban = new THREE.Mesh(new THREE.TorusGeometry(.145, .06, 8, 16),
    new THREE.MeshStandardMaterial({ color: variant % 3 ? 0xf6f1e2 : 0xd94f3d, roughness: .9 }));
  turban.position.y = 1.76; turban.rotation.x = Math.PI / 2; g.add(turban);
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(.05, .045, .62, 8), robe.material);
    arm.position.set(s * .27, 1.16, 0); arm.rotation.z = s * .18; g.add(arm);
  }
  return g;
}

// Merge a procedural vehicle into 1 body mesh (+1 per wheel if keepWheels)
// with vertex colours — traffic/parked cars then cost a handful of draw calls.
const _mergeMat = new Map();
export function mergeVehicle(THREE, group, keepWheels = true) {
  group.updateMatrixWorld(true);
  const wheels = group.userData.wheels || [];
  const wheelSet = new Set();
  if (keepWheels) for (const w of wheels) w.traverse(o => wheelSet.add(o));
  const collect = (root, skip) => {
    const parts = [];
    root.traverse(o => {
      if (!o.isMesh || (skip && skip.has(o))) return;
      if (o.material && o.material.transparent) return; // blob shadow handled separately
      let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(o.matrixWorld);
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      const c = o.material && o.material.color ? o.material.color : { r: 1, g: 1, b: 1 };
      const e = o.material && o.material.emissive ? o.material.emissive : { r: 0, g: 0, b: 0 };
      const ei = o.material && o.material.emissiveIntensity !== undefined ? o.material.emissiveIntensity : 1;
      for (let i = 0; i < n; i++) {
        col[i * 3] = Math.min(1, c.r + e.r * ei);
        col[i * 3 + 1] = Math.min(1, c.g + e.g * ei);
        col[i * 3 + 2] = Math.min(1, c.b + e.b * ei);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      for (const k of Object.keys(geo.attributes)) {
        if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k);
      }
      parts.push(geo);
    });
    if (!parts.length) return null;
    let total = 0; for (const g of parts) total += g.attributes.position.count;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
    let off = 0;
    for (const g of parts) {
      pos.set(g.attributes.position.array, off * 3);
      nor.set(g.attributes.normal.array, off * 3);
      col.set(g.attributes.color.array, off * 3);
      off += g.attributes.position.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  };
  if (!_mergeMat.has(THREE)) _mergeMat.set(THREE, new THREE.MeshLambertMaterial({ vertexColors: true }));
  const out = new THREE.Group();
  const bodyGeo = collect(group, keepWheels ? wheelSet : null);
  if (bodyGeo) out.add(new THREE.Mesh(bodyGeo, _mergeMat.get(THREE)));
  const newWheels = [];
  if (keepWheels) {
    for (const w of wheels) {
      const wg = new THREE.Group();
      wg.position.copy(w.position);
      const g2 = collect(w, null);
      if (g2) {
        // geometry was baked in group space; shift back to wheel-local
        g2.translate(-w.position.x, -w.position.y, -w.position.z);
        wg.add(new THREE.Mesh(g2, _mergeMat.get(THREE)));
      }
      out.add(wg); newWheels.push(wg);
    }
  }
  const dims = group.userData.dims;
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(dims.w * 1.25, dims.l * 1.05),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .3, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = .03; out.add(sh);
  out.userData = { ...group.userData, wheels: newWheels };
  return out;
}
