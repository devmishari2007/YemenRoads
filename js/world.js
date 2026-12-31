// Road world: builds terrain/road/props in streaming chunks from real route data.
import * as T from './textures.js';
import { buildVehicle, buildPerson, mergeVehicle, VEHICLES, COLORS } from './vehicles.js';

function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

const ROAD_STYLE = {
  hayjat: { width: 7.2, green: .75, rock: .35, town: .35, valley: 1, terraces: true, trees: .9 },
  thirah: { width: 7.6, green: .08, rock: 1, town: .06, valley: 1.25, terraces: false, trees: .22 },
  dhamar: { width: 11.5, green: .38, rock: .25, town: .8, valley: .28, terraces: false, trees: .5 },
  // Taiz region pack (deepest): city streets, Jabal Sabr, Taiz-Turbah corridor
  taizcity: { width: 10.5, green: .18, rock: .1, town: 1, valley: .12, terraces: false, trees: .35 },
  sabr: { width: 7.0, green: .85, rock: .3, town: .45, valley: 1.05, terraces: true, trees: 1 },
  turbah: { width: 9.5, green: .55, rock: .3, town: .6, valley: .45, terraces: true, trees: .7 },
  mansoura: { width: 8.6, green: .5, rock: .28, town: .85, valley: .4, terraces: true, trees: .65 },
  souqsabt: { width: 8.6, green: .55, rock: .3, town: .85, valley: .5, terraces: true, trees: .7 },
};
// Market hearts (metres along route): continuous shop rows + crowds build
// around these. Centres are the documented OSM market points projected on
// each route (التربة المركز at the line's end, الصافية/السمسرة/النشمة on
// the corridor, المنصورة/سوق السبت at their branch ends, تعز streets whole).
const MARKETS = {
  turbah: [{ d: 75400, r: 950, s: 1 }, { d: 52008, r: 620, s: .95 }, { d: 55856, r: 620, s: .95 },
           { d: 34644, r: 720, s: .8 }, { d: 300, r: 700, s: .7 }],
  taizcity: [{ d: 2000, r: 2700, s: 1 }],
  mansoura: [{ d: 12170, r: 850, s: 1 }, { d: 600, r: 500, s: .45 }],
  souqsabt: [{ d: 7920, r: 850, s: 1 }, { d: 600, r: 500, s: .45 }],
  dhamar: [{ d: 500, r: 950, s: .8 }, { d: 84500, r: 1300, s: .9 }, { d: 57907, r: 700, s: .7 }],
  sabr: [{ d: 500, r: 650, s: .55 }, { d: 17000, r: 750, s: .6 }],
  hayjat: [{ d: 350, r: 550, s: .45 }],
  thirah: [{ d: 350, r: 500, s: .35 }],
};

export class RoadWorld {
  constructor(THREE, RAPIER, scene, phys, road, quality = 'med') {
    this.THREE = THREE; this.RAPIER = RAPIER; this.scene = scene; this.phys = phys;
    this.road = road; this.style = ROAD_STYLE[road.id] || ROAD_STYLE.hayjat;
    this.width = this.style.width;
    this.group = new THREE.Group(); scene.add(this.group);
    this.chunks = new Map(); this.chunkLen = 320;
    this.quality = quality;
    this.buildSamples();
    // Data distM is measured on the raw OSRM geometry; the resampled
    // polyline is slightly shorter. Scale POI/building distances so a
    // documented centre never lands past the built end of the road.
    this.dScale = this.length / ((road.lengthKm || this.length / 1000) * 1000);
    this.pois = (road.pois || []).map(p => ({ ...p, distM: p.distM * this.dScale }));
    this.buildings = (road.buildings || []).map(b => ({ ...b, distM: b.distM * this.dScale }));
    this.makeMaterials();
    this.checkpoints = [];
    if (this.length > 14000) { // long corridors: fuel-station save points
      for (let d = 8500; d < this.length - 3000; d += 8500) this.checkpoints.push(d);
    }
    this.speedBumps = (road.id === 'dhamar' || road.id === 'taizcity')
      ? [260, 520, 900, 1500, 2300, 3200].filter(d => d < this.length - 200) : [];
    this.walkers = [];
  }

  buildSamples() {
    const pts = this.road.points;
    const lon0 = pts[0][0], lat0 = pts[0][1];
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    const raw = pts.map(p => ({ x: (p[0] - lon0) * kx, z: -(p[1] - lat0) * ky, e: p[2] }));
    // smooth elevation (DEM noise) with moving average, keep total descent
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < raw.length - 1; i++) raw[i].e = (raw[i - 1].e + raw[i].e * 2 + raw[i + 1].e) / 4;
    }
    // resample every 6 m along polyline with smoothed heading
    const samples = []; let dist = 0;
    for (let i = 0; i < raw.length - 1; i++) {
      const a = raw[i], b = raw[i + 1];
      const seg = Math.hypot(b.x - a.x, b.z - a.z); if (seg < .01) continue;
      const steps = Math.max(1, Math.round(seg / 6));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        samples.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), e: lerp(a.e, b.e, t), d: dist + seg * t });
      }
      dist += seg;
    }
    const last = raw[raw.length - 1];
    samples.push({ x: last.x, z: last.z, e: last.e, d: dist });
    this.length = dist;
    // headings + curvature, smoothed
    for (let i = 0; i < samples.length; i++) {
      const a = samples[Math.max(0, i - 3)], b = samples[Math.min(samples.length - 1, i + 3)];
      samples[i].ang = Math.atan2(b.x - a.x, b.z - a.z);
    }
    for (let i = 0; i < samples.length; i++) {
      const a = samples[Math.max(0, i - 8)], b = samples[Math.min(samples.length - 1, i + 8)];
      let da = b.ang - a.ang;
      while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      samples[i].curve = da / Math.max(20, b.d - a.d); // rad per metre, + = turning right(?)
    }
    // valley side: outside of the dominant curve, smoothed sign
    let vs = 1;
    for (let i = 0; i < samples.length; i++) {
      const target = samples[i].curve > .0012 ? -1 : samples[i].curve < -.0012 ? 1 : vs;
      vs = lerp(vs, target, .012);
      samples[i].valley = vs;
    }
    this.samples = samples;
    this.ele0 = samples[0].e;
  }

  makeMaterials() {
    const THREE = this.THREE;
    this.matAsphalt = new THREE.MeshLambertMaterial({ map: T.asphaltTexture(THREE, this.width > 9 ? 2 : 1), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.matShoulder = new THREE.MeshLambertMaterial({ map: T.dirtTexture(THREE), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.matTerrain = new THREE.MeshLambertMaterial({ map: T.dirtTexture(THREE), vertexColors: true, emissive: 0x191310 });
    this.matSidewalk = new THREE.MeshLambertMaterial({ map: T.concreteTexture(THREE), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.matConcrete = new THREE.MeshLambertMaterial({ color: 0xcac4b6 });
    this.matRock = new THREE.MeshLambertMaterial({ color: 0x8a7a68 });
    this.matTrunk = new THREE.MeshLambertMaterial({ color: 0x5b4230 });
    this.matCanopy = new THREE.MeshLambertMaterial({ color: 0xffffff }); // per-instance greens
    this.matPole = new THREE.MeshLambertMaterial({ color: 0x4a4f55 });
    const glowTex = T.facadeGlowTexture(THREE);
    this.facades = [0, 1, 2, 3, 4, 5].map(i => new THREE.MeshLambertMaterial({
      map: T.facadeTexture(THREE, i), emissive: 0xffffff, emissiveMap: glowTex, emissiveIntensity: 0 }));
    this.roofMat = new THREE.MeshLambertMaterial({ color: 0x9a8a74 });
    // shop signs/fronts: one atlas each, emissive so they read as lit signs
    const signTex = T.signAtlas(THREE), frontTex = T.frontAtlas(THREE);
    this.matSignAtlas = new THREE.MeshLambertMaterial({ map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: .38 });
    this.matFrontAtlas = new THREE.MeshLambertMaterial({ map: frontTex, emissive: 0xffffff, emissiveMap: frontTex, emissiveIntensity: .3 });
    this.matApron = new THREE.MeshLambertMaterial({ map: T.concreteTexture(THREE), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.matGlow = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, depthWrite: false });
    this.matWire = new THREE.LineBasicMaterial({ color: 0x14181e, transparent: true, opacity: .75 });
    this.matFuel = new THREE.MeshLambertMaterial({ map: T.fuelTexture(THREE) });
    this.matPharm = new THREE.MeshLambertMaterial({ map: T.pharmacyTexture(THREE) });
    this.matChevL = new THREE.MeshBasicMaterial({ map: T.chevronTexture(THREE, -1) });
    this.matChevR = new THREE.MeshBasicMaterial({ map: T.chevronTexture(THREE, 1) });
    this.destMats = {};
    const dest = this.road.destAr || {
      hayjat: ['هيجة العبد', 'تعز ← → لحج'], thirah: ['عقبة ثرة', 'أبين ← → البيضاء'],
      dhamar: ['حزيز – ذمار', 'صنعاء ← → ذمار'], sabr: ['جبل صبر', 'تعز ← → صبر'],
      taizcity: ['مدينة تعز', 'جمال · التحرير'], turbah: ['تعز – التربة', 'تعز ← → التربة'],
    }[this.road.id] || [this.road.nameAr || ''];
    this.matDest = new THREE.MeshBasicMaterial({ map: T.signTexture(THREE, dest) });
    this.matWhite = new THREE.MeshLambertMaterial({ color: 0xf2ead8 });
    this.matLampHead = new THREE.MeshLambertMaterial({ color: 0x333a42, emissive: 0x554411 });
  }

  idxAt(d) {
    const s = this.samples;
    let lo = 0, hi = s.length - 1;
    d = clamp(d, 0, this.length);
    while (lo < hi) { const mid = (lo + hi) >> 1; if (s[mid].d < d) lo = mid + 1; else hi = mid; }
    return Math.max(1, lo);
  }
  pointAt(d, offset = 0) {
    const s = this.samples;
    if (d < 0 || d > this.length) {
      const edge = d < 0 ? this.pointAt(0, offset) : this.pointAt(this.length, offset);
      const extra = d < 0 ? d : d - this.length;
      edge.pos.addScaledVector(edge.fwd, extra);
      edge.pos.y += extra * (d < 0 ? -0.02 : 0.02);
      return edge;
    }
    const i = this.idxAt(d);
    const a = s[i - 1], b = s[i];
    const t = clamp((d - a.d) / Math.max(.001, b.d - a.d), 0, 1);
    const x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t), e = lerp(a.e, b.e, t);
    const ang = lerp(a.ang, b.ang, t);
    // forward (direction of travel) and left normal in XZ
    const fx = Math.sin(ang), fz = Math.cos(ang);
    const nx = fz, nz = -fx; // left side when facing forward with y-up? consistent use only
    return {
      pos: new this.THREE.Vector3(x + nx * offset, e - this.ele0, z + nz * offset),
      fwd: new this.THREE.Vector3(fx, 0, fz), normal: new this.THREE.Vector3(nx, 0, nz),
      ang, ele: e - this.ele0, curve: lerp(a.curve, b.curve, t), valley: lerp(a.valley, b.valley, t),
    };
  }
  nearest(pos, hintD) {
    // local search around hint distance
    let best = hintD, bd = 1e12;
    const i0 = this.idxAt(hintD);
    for (let i = Math.max(0, i0 - 90); i < Math.min(this.samples.length, i0 + 90); i++) {
      const s = this.samples[i];
      const dd = (s.x - pos.x) ** 2 + (s.z - pos.z) ** 2;
      if (dd < bd) { bd = dd; best = s.d; }
    }
    // interpolate along segment for smooth progress
    const i = this.idxAt(best), a = this.samples[i - 1], b = this.samples[i];
    const abx = b.x - a.x, abz = b.z - a.z, len2 = abx * abx + abz * abz || 1;
    const tt = Math.max(0, Math.min(1, ((pos.x - a.x) * abx + (pos.z - a.z) * abz) / len2));
    return { d: a.d + (b.d - a.d) * tt, lateral: Math.sqrt(bd) };
  }
  terrainH(d, offset, valley) {
    const st = this.style, ad = Math.abs(offset);
    const edge = this.width / 2 + 2.6; // shoulder outer edge
    if (ad <= edge) return -0.22; // always below asphalt (+0.06) and shoulder (-0.02)
    const side = Math.sign(offset) || 1;
    const isValley = side === Math.sign(valley);
    const ramp = ad - edge;
    const blend = Math.min(1, ramp / 26); // noise/undulation fade in away from road
    const n = (Math.sin(d * .013 + offset * .05) * .5 + Math.sin(d * .0047 - offset * .021) * .5) * blend;
    let h;
    if (isValley) h = -Math.min(44, Math.pow(ramp, 1.12) * .24 * st.valley) + n * Math.min(ad, 90) * .04;
    else h = Math.min(34, Math.pow(ramp, 1.08) * .18 * (0.35 + st.valley * .65)) + n * Math.min(ad, 90) * .045;
    if (this.road.id === 'dhamar' || this.road.id === 'taizcity') {
      h = h * .4 + Math.sin(d * .002 + offset * .01) * 1.8 * blend;
      // city ground stays near road level so buildings sit on it
      if (this.road.id === 'taizcity') h = Math.max(-2.2, Math.min(3.2, h));
    }
    return h - .22;
  }
  marketFactor(d) {
    const dd = d / (this.dScale || 1); // MARKETS are in data metres
    let m = 0;
    for (const mk of (MARKETS[this.road.id] || [])) {
      const z = (dd - mk.d) / mk.r;
      m = Math.max(m, mk.s * Math.exp(-z * z));
    }
    return m;
  }
  townFactor(d) {
    const mk = this.marketFactor(d);
    if (mk > .3) return Math.max(mk, this.townBase(d));
    return this.townBase(d);
  }
  townBase(d) {
    const st = this.style;
    if (this.road.id === 'taizcity') return 1;
    if (this.road.id === 'dhamar' || this.road.id === 'turbah') {
      const ends = Math.exp(-d / 2600) + Math.exp(-(this.length - d) / 3200);
      const towns = Math.max(0, Math.sin(d / 5200) - .55) * 1.6;
      return clamp(st.town * (0.25 + ends + towns), 0, 1);
    }
    const ends = Math.exp(-d / 700) + Math.exp(-(this.length - d) / 700);
    return clamp(st.town * (0.15 + ends * 1.2), 0, 1);
  }

  update(playerD) {
    const ahead = this.quality === 'high' ? 800 : this.quality === 'low' ? 400 : 440;
    const c0 = Math.floor((playerD - 150) / this.chunkLen), c1 = Math.floor((playerD + ahead) / this.chunkLen);
    for (let c = c0; c <= c1; c++) {
      if (c < -1 || c * this.chunkLen > this.length) continue; // never build past the end (empty trimesh crashes Rapier)
      if (!this.chunks.has(c)) this.buildChunk(c);
    }
    for (const [c, ch] of this.chunks) {
      if (c < c0 - 1 || c > c1 + 1) { this.disposeChunk(ch); this.chunks.delete(c); }
    }
  }
  disposeChunk(ch) {
    this.group.remove(ch.group);
    ch.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    for (const col of ch.colliders) this.phys.removeCollider(col, false);
    this.walkers = this.walkers.filter(w => w.chunk !== ch.index);
  }
  dispose() {
    for (const ch of this.chunks.values()) this.disposeChunk(ch);
    this.chunks.clear(); this.scene.remove(this.group);
  }

  buildChunk(ci) {
    const THREE = this.THREE, R = rng(1234 + ci * 7919 + this.road.id.length * 131);
    const d0 = ci * this.chunkLen, d1 = Math.min(this.length, d0 + this.chunkLen);
    const group = new THREE.Group(); this.group.add(group);
    const colliders = [];
    const step = 6;
    const rows = [];
    for (let d = d0; d <= d1 + .1; d += step) rows.push(this.pointAt(Math.min(d, this.length)));
    const W = this.width;

    // --- road ribbon + shoulders (one geometry, two materials via groups is complex; separate meshes) ---
    const ribbon = (offA, offB, yOff, uvScale) => {
      const pos = [], uv = [], idx = [];
      rows.forEach((r, i) => {
        for (const off of [offA, offB]) {
          pos.push(r.pos.x + r.normal.x * off, r.pos.y + yOff, r.pos.z + r.normal.z * off);
          uv.push(off === offA ? 0 : 1, (d0 + i * step) / uvScale);
        }
        if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx); geo.computeVertexNormals();
      return geo;
    };
    const roadMesh = new THREE.Mesh(ribbon(-W / 2, W / 2, .06, 12), this.matAsphalt);
    roadMesh.receiveShadow = true; group.add(roadMesh);
    for (const sd of [-1, 1]) {
      const lo = sd < 0 ? -(W / 2 + 2.6) : W / 2, hi = sd < 0 ? -W / 2 : W / 2 + 2.6;
      const sh = new THREE.Mesh(ribbon(lo, hi, -.02, 8),
        (this.road.id === 'taizcity' || this.road.id === 'dhamar') ? this.matSidewalk : this.matShoulder);
      group.add(sh);
    }
    // paved market forecourt where shop rows stand
    const marketMid = this.marketFactor((d0 + d1) / 2);
    if (marketMid > .22 || this.road.id === 'taizcity') {
      for (const sd of [-1, 1]) {
        const lo = sd < 0 ? -(W / 2 + 5.4) : W / 2, hi = sd < 0 ? -W / 2 : W / 2 + 5.4;
        const ap = new THREE.Mesh(ribbon(lo, hi, -.005, 7), this.matApron);
        ap.receiveShadow = true; group.add(ap);
      }
    }
    // physics trimesh: road + shoulders + near banks
    {
      const offs = [-W / 2 - 9, -W / 2 - 2.6, -W / 2, W / 2, W / 2 + 2.6, W / 2 + 9];
      const pos = [], idx = [];
      rows.forEach((r, i) => {
        const d = d0 + i * step;
        for (const off of offs) {
          const y = Math.abs(off) <= W / 2 ? .06 : Math.abs(off) <= W / 2 + 2.6 ? -.02 : this.terrainH(d, off, r.valley);
          pos.push(r.pos.x + r.normal.x * off, r.pos.y + y, r.pos.z + r.normal.z * off);
        }
        if (i > 0) for (let k = 0; k < offs.length - 1; k++) {
          const a = (i - 1) * offs.length + k;
          idx.push(a, a + offs.length, a + 1, a + 1, a + offs.length, a + offs.length + 1);
        }
      });
      const desc = this.RAPIER.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx))
        .setFriction(.95).setRestitution(0);
      colliders.push(this.phys.createCollider(desc));
    }

    // --- terrain: two strips that never cross the road corridor ---
    {
      const near = W / 2 + 2.6;
      const far = this.style.valley > .9 ? 96 : 132;
      const strips = [
        [-far, -far * .72, -52, -38, -27, -20, -near - 4, -near],
        [near, near + 4, 20, 27, 38, 52, far * .72, far],
      ];
      const cRock = new THREE.Color(0x8d7a63), cRock2 = new THREE.Color(0xab9168),
        cDry = new THREE.Color(0xa8895c), cDirt = new THREE.Color(0x8f734e),
        cGreen = new THREE.Color(0x4c7a30), cGreen2 = new THREE.Color(0x6d9a3e),
        cField = new THREE.Color(0x86a848), cField2 = new THREE.Color(0xb5a04e),
        cSand = new THREE.Color(0xbaa071), tmp = new THREE.Color(), tmp2 = new THREE.Color();
      const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
      for (const offs of strips) {
        const pos = [], col = [], uv = [], idx = [];
        rows.forEach((r, i) => {
          const d = d0 + i * step;
          for (const off of offs) {
            uv.push(d / 17, off / 17);
            const h = this.terrainH(d, off, r.valley);
            pos.push(r.pos.x + r.normal.x * off, r.pos.y + h, r.pos.z + r.normal.z * off);
            const ad = Math.abs(off);
            const n = .5 + .5 * Math.sin(d * .021 + off * .13) * Math.sin(d * .007 - off * .05);
            const patch = hash(Math.floor(d / 41), Math.floor(off / 27));
            // base: dirt/dry gradient with patchiness
            tmp.copy(cDirt).lerp(cDry, n).lerp(cSand, patch * .35);
            if (this.road.id === 'taizcity') {
              tmp.lerp(new THREE.Color(0x8f8a80), .86); // paved urban ground
              if (ad < 30) tmp.lerp(new THREE.Color(0x8a8478), .55);
            }
            // rock takes over with height/drop and steepness proxy
            const steep = clamp(Math.abs(h) / 42, 0, 1);
            tmp2.copy(cRock).lerp(cRock2, n);
            tmp.lerp(tmp2, clamp(steep * (.35 + this.style.rock * .75) + patch * this.style.rock * .25, 0, 1));
            // vegetation: green near road & in hollows, terraced bands on green roads
            let greenAmt = this.style.green * clamp(1 - ad / 200, 0, 1) * (.3 + n * .7);
            if (this.style.terraces && ad > 10 && ad < 95) {
              const band = .5 + .5 * Math.sin(ad * .85 + Math.sin(d * .01) * 1.4);
              greenAmt = Math.max(greenAmt, this.style.green * (.35 + band * .55) * clamp(1 - ad / 130, 0, 1));
            }
            if ((this.road.id === 'dhamar' || this.road.id === 'turbah') && ad > 16 && ad < 120) {
              // cultivated field patches
              tmp.lerp(patch > .5 ? cField : cField2, .55 * clamp(1 - ad / 150, 0, 1));
            }
            tmp.lerp(patch > .45 ? cGreen : cGreen2, clamp(greenAmt, 0, .88));
            if (ad < 16 && this.road.id !== 'taizcity') tmp.lerp(cSand, .3); // dusty verge
            const shade = 1.5 + n * .34 + patch * .12; // dirt map darkens; compensate
            col.push(Math.min(1.6, tmp.r * shade), Math.min(1.6, tmp.g * shade), Math.min(1.6, tmp.b * shade));
          }
          if (i > 0) for (let k = 0; k < offs.length - 1; k++) {
            const a = (i - 1) * offs.length + k;
            idx.push(a, a + offs.length, a + 1, a + 1, a + offs.length, a + offs.length + 1);
          }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx); geo.computeVertexNormals();
        const tm = new THREE.Mesh(geo, this.matTerrain);
        tm.receiveShadow = true; group.add(tm);
      }
    }

    // --- instanced prop collectors ---
    const inst = { barrier: [], rock: [], trunk: [], branch: [], canopy: [], pole: [], lampArm: [],
      chevL: [], chevR: [], cactus: [], parapet: [], tank: [], awning: [], crate: [], terrace: [],
      robe: [], vest: [], head: [], turban: [], signPost: [], barrel: [], tableTop: [], tableLeg: [],
      fridge: [], tire: [], sack: [], chair: [], ac: [], dish: [], cornice: [], glow: [], parasol: [] };
    inst.building = this.facades.map(() => []);
    // merged atlas quads (all shop signs = 1 draw call, all fronts = 1)
    const signQuads = [], frontQuads = [];
    const pushQuad = (list, cx, cy, cz, fx, fz, w, h, uv) =>
      list.push({ cx, cy, cz, fx, fz, w, h, uv });
    const dummy = new THREE.Object3D();
    const pushInst = (list, p, ry, s = 1, sy = null, o = {}) =>
      list.push({ p, ry, sx: o.sx ?? s, sy: o.sy ?? sy ?? s, sz: o.sz ?? s, rx: o.rx || 0, rz: o.rz || 0, color: o.color });

    const town = this.townFactor((d0 + d1) / 2);
    // barriers on valley edge + chevrons on curves; lamps/poles; trees/rocks
    for (let d = d0; d < d1; d += 6) {
      const r = this.pointAt(d);
      const vSide = Math.sign(r.valley) || 1;
      const sharp = Math.abs(r.curve) > .0026;
      if ((this.road.id !== 'dhamar' && this.road.id !== 'taizcity' && this.road.id !== 'turbah') || sharp) {
        if (R() < .98) {
          const off = vSide * (W / 2 + 1.15);
          pushInst(inst.barrier, new THREE.Vector3(r.pos.x + r.normal.x * off, r.pos.y + .42, r.pos.z + r.normal.z * off), r.ang, 1);
        }
      }
      if (sharp && Math.round(d) % 30 < 6) {
        const off = -Math.sign(r.curve) * (W / 2 + 2.7);
        const p = new THREE.Vector3(r.pos.x + r.normal.x * off, r.pos.y + 1.15, r.pos.z + r.normal.z * off);
        pushInst(r.curve > 0 ? inst.chevR : inst.chevL, p, r.ang + Math.PI, 1);
        pushInst(inst.signPost, p.clone().add(new THREE.Vector3(0, -.75, 0)), r.ang, 1);
      }
      if ((this.road.id === 'dhamar' || this.road.id === 'taizcity' || this.road.id === 'turbah') && Math.round(d) % 48 < 6) {
        for (const s of [-1, 1]) {
          const off = s * (W / 2 + 1.6);
          const base = new THREE.Vector3(r.pos.x + r.normal.x * off, r.pos.y, r.pos.z + r.normal.z * off);
          pushInst(inst.pole, base.clone().add(new THREE.Vector3(0, 3.4, 0)), r.ang, 1, 1);
          pushInst(inst.lampArm, base.clone().add(new THREE.Vector3(-r.normal.x * s * 1.1, 6.9, -r.normal.z * s * 1.1)), r.ang, 1);
          pushInst(inst.glow, base.clone().add(new THREE.Vector3(-r.normal.x * s * 1.1, 6.82, -r.normal.z * s * 1.1)), 0, 1);
        }
      } else if (Math.round(d) % 60 < 6 && R() < .8) {
        const s = R() < .5 ? -1 : 1, off = s * (W / 2 + 5.5);
        const base = new THREE.Vector3(r.pos.x + r.normal.x * off, r.pos.y + this.terrainH(d, off, r.valley), r.pos.z + r.normal.z * off);
        pushInst(inst.pole, base.add(new THREE.Vector3(0, 3.1, 0)), r.ang, .92);
      }
    }
    // overhead power/telecom wires sagging between poles (built-up areas)
    if (town > .3 || marketMid > .25) {
      const wirePos = [];
      for (const sd of [-1, 1]) {
        let prev = null;
        for (let d = d0; d <= d1; d += 36) {
          const r = this.pointAt(Math.min(d, this.length));
          const off = sd * (W / 2 + 1.5);
          const top = new THREE.Vector3(r.pos.x + r.normal.x * off, r.pos.y + 7.4, r.pos.z + r.normal.z * off);
          pushInst(inst.pole, new THREE.Vector3(top.x, r.pos.y + 3.7, top.z), r.ang, 1.09);
          if (prev) {
            for (const dy of [0, -.55]) {
              let last = null;
              for (let k = 0; k <= 6; k++) {
                const t = k / 6;
                const sag = Math.sin(t * Math.PI) * .85;
                const pt = prev.clone().lerp(top, t); pt.y += dy - sag;
                if (last) wirePos.push(last.x, last.y, last.z, pt.x, pt.y, pt.z);
                last = pt;
              }
            }
          }
          prev = top;
        }
      }
      if (wirePos.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
        group.add(new THREE.LineSegments(wg, this.matWire));
      }
    }
    // nature scatter — acacia: slender trunk, branches, flat umbrella canopy
    const scatter = this.quality === 'low' ? 28 : 44;
    const canopyCols = [0x3f7031, 0x4c7a30, 0x5d8438, 0x35632c, 0x6d8a3e];
    for (let i = 0; i < scatter; i++) {
      const d = d0 + R() * (d1 - d0);
      const r = this.pointAt(d);
      const side = R() < .5 ? -1 : 1;
      const off = side * (W / 2 + 6.5 + Math.pow(R(), 1.5) * 80);
      const y = r.pos.y + this.terrainH(d, off, r.valley);
      const p = new THREE.Vector3(r.pos.x + r.normal.x * off, y, r.pos.z + r.normal.z * off);
      const roll = R();
      if (roll < this.style.trees * .6) {
        const sc = (this.road.id === 'taizcity' ? .62 : .85) + R() * .55; // ~3.5-5.5 m tall
        pushInst(inst.trunk, p.clone().add(new THREE.Vector3(0, 1.5 * sc, 0)), R() * 6.28, sc);
        for (let b = 0; b < 3; b++) {
          const ba = R() * 6.28;
          pushInst(inst.branch, p.clone().add(new THREE.Vector3(Math.cos(ba) * .55 * sc, 3.0 * sc, Math.sin(ba) * .55 * sc)),
            ba, sc, null, { rz: .75 });
        }
        const cc = canopyCols[Math.floor(R() * canopyCols.length)];
        pushInst(inst.canopy, p.clone().add(new THREE.Vector3(0, 3.55 * sc, 0)), R() * 6.28, 1,
          .78 * sc, { sx: (1.02 + R() * .42) * sc, sz: (1.02 + R() * .42) * sc, color: cc });
        pushInst(inst.canopy, p.clone().add(new THREE.Vector3((R() - .5) * 1.6 * sc, 3.95 * sc, (R() - .5) * 1.6 * sc)), R() * 6.28, 1,
          .66 * sc, { sx: (.72 + R() * .34) * sc, sz: (.72 + R() * .34) * sc, color: cc });
      } else if (roll < .86) {
        pushInst(inst.rock, p.clone().add(new THREE.Vector3(0, .25, 0)), R() * 6.28, .45 + Math.pow(R(), 2) * (this.style.rock > .8 ? 3.2 : 2.0));
      } else if (this.road.id !== 'hayjat' && this.road.id !== 'sabr') {
        pushInst(inst.cactus, p.clone().add(new THREE.Vector3(0, .8, 0)), R() * 6.28, .7 + R() * .8);
      }
    }
    // terraces (green mountain roads): instanced retaining steps, both slopes
    if (this.style.terraces) {
      const terrCols = [0x5d8438, 0x6d9a3e, 0x7d9b45, 0x4c7a30, 0x86a848];
      for (let d = d0 + 8; d < d1; d += 26) {
        const r = this.pointAt(d);
        for (const sd of [-1, 1]) {
          if (R() > (sd === -Math.sign(r.valley) ? .92 : .18)) continue;
          for (let lvl = 0; lvl < 3; lvl++) {
            const off = sd * (W / 2 + 9.5 + lvl * 5.5);
            const th = this.terrainH(d, off, r.valley);
            if (th < -7) continue;
            const y = r.pos.y + th;
            pushInst(inst.terrace,
              new THREE.Vector3(r.pos.x + r.normal.x * off, y + .35, r.pos.z + r.normal.z * off),
              r.ang, 1, 1, { sx: 5.5, sy: .75, sz: 15, color: terrCols[Math.floor(R() * terrCols.length)] });
          }
        }
      }
    }

    // --- buildings & shops: market rows of designed shop units first,
    // real footprints behind/around them, templates only where data is thin.
    // v1.1 scattered plain boxes; v1.2 shopfronts are typed units (sign,
    // glass interior, awning, trade props, people) shoulder to shoulder.
    const osmBuildings = this.buildings.filter(b => b.distM >= d0 && b.distM < d1);
    const osmPois = this.pois.filter(p => p.distM >= d0 && p.distM < d1);
    const placed = [];
    const crateCols = [0xc96a2c, 0x7d9b45, 0xa33327, 0xe8b64c, 0x2e6b8a, 0xd96c2c];
    const addPersonInst = (x, y, z) => {
      const ry = R() * 6.28;
      const robeC = [0xf2ead8, 0xe6dcc4, 0xd8cfb8, 0xcfc4ae, 0xece2cc, 0xd8c8a8][Math.floor(R() * 6)];
      const sc = .94 + R() * .12;
      pushInst(inst.robe, new THREE.Vector3(x, y + .55 * sc, z), ry, sc, sc, { color: robeC });
      pushInst(inst.vest, new THREE.Vector3(x, y + 1.22 * sc, z), ry, sc, sc,
        { color: [0x4a3421, 0x2e3a4a, 0x5b2d1d, 0x33402e, 0x6b4a1f][Math.floor(R() * 5)] });
      pushInst(inst.head, new THREE.Vector3(x, y + 1.66 * sc, z), ry, sc);
      pushInst(inst.turban, new THREE.Vector3(x, y + 1.76 * sc, z), ry, sc, sc,
        { rx: Math.PI / 2, color: R() < .3 ? 0xd94f3d : 0xf6f1e2 });
    };
    const TYPE_W = [3, 1, 2, 1.2, 1, 1.5, 2, 2, 1.2, 1.2, 1, .8, .8, .8, .7, .5];
    const pickType = () => {
      let tot = 0; for (const w of TYPE_W) tot += w;
      let x = R() * tot;
      for (let i = 0; i < TYPE_W.length; i++) { x -= TYPE_W[i]; if (x <= 0) return i; }
      return 0;
    };
    // point beside the road: dist d, side, lateral off, along-road shift a
    const beside = (d, side, off, a = 0) => {
      const r = this.pointAt(d);
      return { r, x: r.pos.x + r.normal.x * side * off + r.fwd.x * a,
               z: r.pos.z + r.normal.z * side * off + r.fwd.z * a };
    };
    const addProps = (d, side, faceOff, w, kind, y) => {
      const at = (a, off, dy) => { const b = beside(d, side, off, a); return new THREE.Vector3(b.x, y + dy, b.z); };
      const front = faceOff - 1.15;
      const crate = (a, dy = .3, col) => pushInst(inst.crate, at(a, front + (R() - .5) * .5, dy),
        R() * 6.28, .8, .62, { color: col ?? crateCols[Math.floor(R() * crateCols.length)] });
      if (kind === 'crates') {
        for (let i = 0; i < 5; i++) crate(-w / 2 + 1 + i * 1.05, .3 + (i % 2) * .58);
        if (R() < .6) pushInst(inst.fridge, at(w / 2 - 1.1, front, .85), R() * .4, 1);
        pushInst(inst.barrel, at(w / 2 - 2.2, front, .45), 0, 1, 1, { color: 0x2e6b8a });
      } else if (kind === 'fridge') {
        pushInst(inst.fridge, at(-w / 2 + 1.2, front, .85), 0, 1);
        pushInst(inst.fridge, at(-w / 2 + 2.3, front, .85), .15, .92);
        crate(w / 2 - 1.4); crate(w / 2 - 2.5, .3); crate(w / 2 - 1.9, .9);
      } else if (kind === 'tables') {
        for (const a of [-w / 4, w / 4]) {
          pushInst(inst.tableTop, at(a, front - .4, .78), 0, 1);
          pushInst(inst.tableLeg, at(a, front - .4, .39), 0, 1);
          pushInst(inst.chair, at(a - 1.05, front - .4, .28), R() * 6.28, 1);
          pushInst(inst.chair, at(a + 1.05, front - .4, .28), R() * 6.28, 1);
          if (R() < .55) pushInst(inst.parasol, at(a, front - .4, 2.15), 0, 1, 1,
            { color: [0xa33327, 0xe8b64c, 0x14663c][Math.floor(R() * 3)] });
        }
        crate(w / 2 - 1.2);
      } else if (kind === 'tires') {
        for (let i = 0; i < 3; i++)
          pushInst(inst.tire, at(-w / 2 + 1.3, front, .34 + i * .52), 0, 1, 1, { rx: Math.PI / 2 });
        for (let i = 0; i < 2; i++)
          pushInst(inst.tire, at(-w / 2 + 2.9, front, .34 + i * .52), 0, .9, .9, { rx: Math.PI / 2 });
        pushInst(inst.barrel, at(w / 2 - 1.3, front, .45), 0, 1, 1, { color: 0x8a5a17 });
        pushInst(inst.barrel, at(w / 2 - 2.3, front, .45), 0, 1, 1, { color: 0x3d405b });
        crate(w / 2 - 3.4);
      } else if (kind === 'veg') {
        for (let i = 0; i < 6; i++) crate(-w / 2 + 1 + i * (w - 2) / 5.4, .34,
          [0x7d9b45, 0xd96c2c, 0xa33327, 0xe8b64c][i % 4]);
        for (let i = 0; i < 3; i++) crate(-w / 2 + 1.6 + i * (w - 3) / 2.6, .95, 0x7d9b45);
      } else if (kind === 'sacks') {
        for (let i = 0; i < 5; i++)
          pushInst(inst.sack, at(-w / 2 + 1.1 + i * 1.05, front, .3), R() * 6.28, .74, .66,
            { color: [0xc9a86a, 0xe6dcc4, 0x7d9b45][i % 3] });
        crate(w / 2 - 1.3); crate(w / 2 - 2.4);
      } else if (kind === 'hanging') {
        crate(-w / 2 + 1.2); crate(w / 2 - 1.2);
        pushInst(inst.chair, at(0, front - .3, .28), R() * 6.28, 1);
        pushInst(inst.sack, at(w / 4, front, .3), 0, .74, .66, { color: 0xc9a86a });
      } else { // chairs
        for (const a of [-w / 4, 0, w / 4]) pushInst(inst.chair, at(a, front - .3, .28), R() * 6.28, 1);
        crate(w / 2 - 1.2);
      }
    };
    const addShop = (d, side, opts = {}) => {
      const r = this.pointAt(d);
      const w = opts.w || 9 + R() * 3.5, dep = 7.6;
      const faceOff = W / 2 + 2.35, off = faceOff + dep / 2;
      const floors = opts.floors || (2 + Math.floor(R() * 3.2));
      const h = floors * 3.05;
      const y = r.pos.y + clamp(this.terrainH(d, side * off, r.valley), -1.2, 1.2);
      const c = beside(d, side, off);
      const ry = r.ang + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
      const fi = Math.floor(R() * this.facades.length);
      // local x runs along the road, local z is lateral depth
      pushInst(inst.building[fi], new THREE.Vector3(c.x, y + h / 2 - .4, c.z), ry, 1, 1,
        { sx: w, sy: h + .8, sz: dep });
      pushInst(inst.parapet, new THREE.Vector3(c.x, y + h + .2, c.z), ry, 1, 1,
        { sx: w + .4, sy: .45, sz: dep + .4 });
      const fx = -side * r.normal.x, fz = -side * r.normal.z;
      const face = beside(d, side, faceOff - .07);
      const ti = opts.typeIdx ?? pickType();
      const type = T.SHOP_TYPES[ti];
      pushQuad(frontQuads, face.x, y + 1.72, face.z, fx, fz, w * .97, 3.44, T.frontUV(ti));
      if (opts.customName) {
        const tex = T.shopSignTexture(THREE, 0, opts.customName);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(w * .98, 1.62),
          new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .45 }));
        const sp = beside(d, side, faceOff - .16);
        sign.position.set(sp.x, y + 4.32, sp.z);
        sign.rotation.y = Math.atan2(fx, fz); group.add(sign);
      } else {
        const sp = beside(d, side, faceOff - .16);
        pushQuad(signQuads, sp.x, y + 4.32, sp.z, fx, fz, w * .98, 1.62, T.signUV(ti, Math.floor(R() * 2)));
      }
      const aw = beside(d, side, faceOff - 1.05);
      pushInst(inst.awning, new THREE.Vector3(aw.x, y + 3.62, aw.z), Math.atan2(fx, fz), 1, 1,
        { sx: w * .95, sy: .13, sz: 2.3, rx: .17, color: type.awn });
      const cor = beside(d, side, faceOff + .02);
      pushInst(inst.cornice, new THREE.Vector3(cor.x, y + h - .12, cor.z), ry, 1, 1,
        { sx: w + .3, sy: .38, sz: .55 });
      if (R() < .7) {
        const ac = beside(d, side, faceOff - .3, (R() - .5) * w * .55);
        pushInst(inst.ac, new THREE.Vector3(ac.x, y + 5.6 + R() * 2.4, ac.z), Math.atan2(fx, fz), 1);
      }
      if (R() < .6) pushInst(inst.tank,
        new THREE.Vector3(c.x + (R() - .5) * 3, y + h + 1.0, c.z + (R() - .5) * 3), 0, .9 + R() * .4);
      if (R() < .55) pushInst(inst.dish,
        new THREE.Vector3(c.x + (R() - .5) * 4, y + h + .75, c.z + (R() - .5) * 4), R() * 6.28, 1, 1, { rx: -.7 });
      const gl = beside(d, side, faceOff - 1.25);
      pushInst(inst.glow, new THREE.Vector3(gl.x, y + 3.3, gl.z), 0, .62);
      addProps(d, side, faceOff, w, type.props, y);
      const nPeople = opts.people ?? (1 + Math.floor(R() * 1.8));
      for (let i = 0; i < nPeople; i++) {
        const pp = beside(d, side, faceOff - 1.7 - R() * .9, (R() - .5) * w * .85);
        addPersonInst(pp.x, y, pp.z);
      }
      placed.push({ d, side });
    };
    const addHouse = (d, side, off, opts = {}) => {
      const r = this.pointAt(d);
      const w = opts.w || 8 + R() * 7, dep = opts.dep || 7 + R() * 5;
      off = Math.max(off, W / 2 + dep / 2 + 2.6);
      const floors = opts.floors || (1 + Math.floor(R() * (town > .5 ? 4.4 : 2.6)));
      const h = floors * 3.05;
      const y = r.pos.y + (off > 35 ? clamp(this.terrainH(d, side * off, r.valley), -20, 8)
        : clamp(this.terrainH(d, side * off, r.valley), -2.4, 2.4));
      const c = beside(d, side, off);
      const ry = r.ang + (side > 0 ? Math.PI / 2 : -Math.PI / 2) + (R() - .5) * .05;
      const fi = Math.floor(R() * this.facades.length);
      pushInst(inst.building[fi], new THREE.Vector3(c.x, y + h / 2 - 1.3, c.z), ry, 1, 1,
        { sx: w, sy: h + 2.6, sz: dep });
      pushInst(inst.parapet, new THREE.Vector3(c.x, y + h + .2, c.z), ry, 1, 1,
        { sx: w + .4, sy: .45, sz: dep + .4 });
      if (R() < .6) pushInst(inst.tank,
        new THREE.Vector3(c.x + (R() - .5) * 3, y + h + 1.0, c.z + (R() - .5) * 3), 0, .85 + R() * .45);
      if (R() < .5) pushInst(inst.dish,
        new THREE.Vector3(c.x + (R() - .5) * 4, y + h + .75, c.z + (R() - .5) * 4), R() * 6.28, 1, 1, { rx: -.7 });
      if (floors >= 2 && R() < .65) { // balcony slab on the road face
        const bal = beside(d, side, off - dep / 2 - .45);
        pushInst(inst.cornice, new THREE.Vector3(bal.x, y + 3.35, bal.z), ry, 1, 1,
          { sx: w * .55, sy: .22, sz: 1.0 });
      }
      placed.push({ d, side });
    };
    // documented POIs first: they claim their frontage slot in the row
    const poiSlots = [];
    for (const p of osmPois.slice(0, 14)) {
      const side = -(p.side || 1);
      const type = (p.type || '').toLowerCase();
      if (type.includes('fuel')) { this.addFuelStation(group, colliders, p.distM, side, p.name); poiSlots.push({ d: p.distM, side }); continue; }
      if (!p.name) continue;
      const typeId = T.SHOP_TYPE_BY_POI[type] || 'baqala';
      const ti = T.SHOP_TYPES.findIndex(t => t.id === typeId);
      addShop(p.distM, side, { typeIdx: Math.max(0, ti), customName: p.name, w: 10.5, people: 2 });
      poiSlots.push({ d: p.distM, side });
    }
    // continuous market rows, both sides, shoulder to shoulder
    if (marketMid > .18 || this.road.id === 'taizcity') {
      for (const side of [-1, 1]) {
        let d = d0 + 3 + R() * 5;
        while (d < d1 - 5) {
          const w = 8.5 + R() * 4;
          const mf = this.marketFactor(d + w / 2);
          const blocked = poiSlots.some(p => p.side === side && Math.abs(p.d - (d + w / 2)) < w / 2 + 4.5);
          if (mf > .3 && !blocked && R() < .3 + mf * .68) {
            addShop(d + w / 2, side, { w });
            if (mf > .5 && R() < .6) // second row behind the frontage
              addHouse(d + w / 2 + (R() - .5) * 6, side, W / 2 + 17 + R() * 9, { floors: 3 + Math.floor(R() * 3) });
          }
          d += w + .3 + R() * 1.6;
        }
      }
    }
    // real footprints: background density where rows don't already stand
    const cap = this.quality === 'low' ? 30 : this.quality === 'high' ? 70 : 46;
    const nearBuildings = osmBuildings
      .filter(b => (b._offM ?? 999) <= 84 &&
        !(this.marketFactor(b.distM) > .35 && (b._offM ?? 999) < 30))
      .sort((a, b) => (a._offM ?? 999) - (b._offM ?? 999))
      .slice(0, cap);
    for (const b of nearBuildings) {
      const off = clamp(b._offM ?? (W / 2 + 13), W / 2 + 8, 84);
      if (b.name) addShop(b.distM, -(b.side || 1), { customName: b.name, floors: b.levels || undefined });
      else addHouse(b.distM, -(b.side || 1), off, { floors: b.levels || undefined });
    }
    // template fill only where real footprints are thin but town is present
    const templateCount = Math.max(0, Math.round(town * (this.quality === 'low' ? 7 : 11)) - nearBuildings.length * .2);
    for (let i = 0; i < templateCount; i++) {
      const d = d0 + 8 + R() * (d1 - d0 - 16);
      const side = R() < .5 ? -1 : 1;
      if (this.marketFactor(d) > .3) continue;
      if (placed.some(p => Math.abs(p.d - d) < 13 && p.side === side)) continue;
      if (town > .35 && R() < .55) addShop(d, side, {});
      else addHouse(d, side, W / 2 + 8.5 + R() * 10);
      if (R() < .35) addHouse(d + 14 + R() * 8, side, W / 2 + 16 + R() * 12);
    }
    // skyline: taller stone blocks behind the street wall in built-up areas
    if (town > .42 || marketMid > .3) {
      for (let d = d0 + 10; d < d1; d += 27) {
        for (const side of [-1, 1]) {
          if (R() > .72) continue;
          addHouse(d + (R() - .5) * 12, side, 42 + R() * 46,
            { w: 14 + R() * 11, dep: 12 + R() * 6, floors: 4 + Math.floor(R() * 5) });
        }
      }
    }
    // mosque occasionally in towns
    if (town > .45 && R() < .5) {
      const d = d0 + 40 + R() * (d1 - d0 - 80), side = R() < .5 ? -1 : 1;
      const r = this.pointAt(d), off = W / 2 + 15;
      const px = r.pos.x + r.normal.x * side * off, pz = r.pos.z + r.normal.z * side * off;
      const y = r.pos.y + Math.max(-1, this.terrainH(d, side * off, r.valley));
      const hall = new THREE.Mesh(new THREE.BoxGeometry(13, 5.5, 11), this.matWhite);
      hall.position.set(px, y + 2.75, pz); hall.rotation.y = r.ang; group.add(hall);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(3.4, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: 0x2e7d6b }));
      dome.position.set(px, y + 5.5, pz); group.add(dome);
      const minaret = new THREE.Mesh(new THREE.CylinderGeometry(.8, 1.05, 15, 10), this.matWhite);
      minaret.position.set(px + 7.5, y + 7.5, pz + 5); group.add(minaret);
      const mtop = new THREE.Mesh(new THREE.ConeGeometry(1.25, 2.6, 10),
        new THREE.MeshLambertMaterial({ color: 0x2e7d6b }));
      mtop.position.set(px + 7.5, y + 16.3, pz + 5); group.add(mtop);
    }
    // fuel checkpoint stations (dhamar) + start/finish gantries
    for (const cp of this.checkpoints) {
      if (cp >= d0 && cp < d1) this.addFuelStation(group, colliders, cp, 1, null, true);
    }
    if (ci === 0) this.addGantry(group, 24, this.road.nameAr || 'البداية');
    if (d1 >= this.length - 1) this.addGantry(group, this.length - 30, 'النهاية');
    // destination signs + km posts
    if (Math.floor(d0 / 2000) !== Math.floor(d1 / 2000) && d0 > 100) {
      const d = Math.ceil(d0 / 2000) * 2000, r = this.pointAt(d);
      const off = -(W / 2 + 2.6);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.3), this.matDest);
      sign.position.set(r.pos.x + r.normal.x * off, r.pos.y + 2.6, r.pos.z + r.normal.z * off);
      sign.rotation.y = r.ang + Math.PI; group.add(sign);
      for (const s of [-1.6, 1.6]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, 2.6, 8), this.matPole);
        post.position.set(sign.position.x + Math.cos(r.ang) * s, r.pos.y + 1.3, sign.position.z - Math.sin(r.ang) * s);
        group.add(post);
      }
    }
    // speed bumps in city stretch
    for (const b of this.speedBumps) {
      if (b < d0 || b >= d1) continue;
      const r = this.pointAt(b);
      const bump = new THREE.Mesh(new THREE.BoxGeometry(W - 1, .16, .85),
        new THREE.MeshLambertMaterial({ color: 0xe8b64c }));
      bump.position.set(r.pos.x, r.pos.y + .08, r.pos.z); bump.rotation.y = r.ang; group.add(bump);
    }
    // parked vehicles + people near town; markets get a real crowd
    if (town > .25 || marketMid > .25) {
      const n = Math.round(town * 3 + marketMid * 5);
      for (let i = 0; i < n; i++) {
        const d = d0 + R() * (d1 - d0), side = R() < .5 ? -1 : 1, r = this.pointAt(d);
        const off = side * (W / 2 + 3.4);
        const spec = VEHICLES[Math.floor(R() * 6)];
        const v = mergeVehicle(THREE, buildVehicle(THREE, spec, COLORS[Math.floor(R() * COLORS.length)], R() < .4, false), false);
        v.position.set(r.pos.x + r.normal.x * off, r.pos.y - .02, r.pos.z + r.normal.z * off);
        v.rotation.y = r.ang + Math.PI + (side > 0 ? Math.PI : 0) + (R() - .5) * .08;
        group.add(v);
      }
      for (let i = 0; i < Math.round(town * 6 + marketMid * 10); i++) {
        const d = d0 + R() * (d1 - d0), side = R() < .5 ? -1 : 1, r = this.pointAt(d);
        const off = side * (W / 2 + (marketMid > .3 ? 1.6 + R() * 2.6 : 2.9 + R() * 3));
        if (i < 3) this.addPerson(group, ci, r.pos.x + r.normal.x * off, r.pos.y, r.pos.z + r.normal.z * off, R, d, side);
        else addPersonInst(r.pos.x + r.normal.x * off, r.pos.y, r.pos.z + r.normal.z * off);
      }
    }

    // --- create instanced meshes ---
    const mkInst = (list, geo, mat, shadow = false) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      const col = new THREE.Color();
      list.forEach((it, i) => {
        dummy.position.copy(it.p); dummy.rotation.set(it.rx || 0, it.ry, it.rz || 0);
        dummy.scale.set(it.sx, it.sy, it.sz); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        if (it.color !== undefined) im.setColorAt(i, col.set(it.color));
      });
      im.castShadow = shadow; im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      if (im.computeBoundingSphere) im.computeBoundingSphere();
      group.add(im);
    };
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    mkInst(inst.barrier, new THREE.BoxGeometry(.55, .85, 5.8), this.matConcrete);
    mkInst(inst.rock, new THREE.DodecahedronGeometry(1, 0), this.matRock);
    mkInst(inst.trunk, new THREE.CylinderGeometry(.11, .2, 3.0, 7), this.matTrunk);
    mkInst(inst.branch, new THREE.CylinderGeometry(.045, .08, 1.7, 6), this.matTrunk);
    mkInst(inst.canopy, new THREE.SphereGeometry(1.55, 7, 4), this.matCanopy);
    mkInst(inst.pole, new THREE.CylinderGeometry(.09, .12, 6.8, 8), this.matPole);
    mkInst(inst.lampArm, new THREE.BoxGeometry(.5, .14, 1.1), this.matLampHead);
    mkInst(inst.chevL, new THREE.PlaneGeometry(2.2, 1.1), this.matChevL);
    mkInst(inst.chevR, new THREE.PlaneGeometry(2.2, 1.1), this.matChevR);
    mkInst(inst.signPost, new THREE.CylinderGeometry(.06, .06, 1.6, 7), this.matPole);
    mkInst(inst.cactus, new THREE.CylinderGeometry(.22, .3, 1.7, 8),
      new THREE.MeshLambertMaterial({ color: 0x4a7a3a }));
    inst.building.forEach((list, i) => mkInst(list, unitBox, this.facades[i], true));
    mkInst(inst.parapet, unitBox, this.roofMat);
    mkInst(inst.tank, new THREE.CylinderGeometry(.8, .8, 1.2, 9),
      new THREE.MeshLambertMaterial({ color: 0x22262c }));
    const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
    mkInst(inst.barrel, new THREE.CylinderGeometry(.32, .32, .92, 9), white);
    mkInst(inst.tableTop, new THREE.CylinderGeometry(.62, .62, .07, 10),
      new THREE.MeshLambertMaterial({ color: 0x8a5a2b }));
    mkInst(inst.tableLeg, new THREE.CylinderGeometry(.05, .07, .78, 8), this.matPole);
    mkInst(inst.fridge, new THREE.BoxGeometry(.85, 1.7, .7),
      new THREE.MeshLambertMaterial({ color: 0xe8ecee, emissive: 0x9fb6c4, emissiveIntensity: .18 }));
    mkInst(inst.tire, new THREE.TorusGeometry(.34, .17, 7, 13),
      new THREE.MeshLambertMaterial({ color: 0x1a1d21 }));
    mkInst(inst.sack, new THREE.SphereGeometry(.46, 8, 6), white);
    mkInst(inst.chair, new THREE.BoxGeometry(.46, .56, .46),
      new THREE.MeshLambertMaterial({ color: 0x7a4a21 }));
    mkInst(inst.ac, new THREE.BoxGeometry(.95, .68, .34),
      new THREE.MeshLambertMaterial({ color: 0xcfd4d8 }));
    mkInst(inst.dish, new THREE.ConeGeometry(.62, .34, 10, 1, true),
      new THREE.MeshLambertMaterial({ color: 0xd8dde2, side: THREE.DoubleSide }));
    mkInst(inst.cornice, unitBox, this.matWhite);
    mkInst(inst.parasol, new THREE.ConeGeometry(1.35, .5, 9), white);
    mkInst(inst.glow, new THREE.SphereGeometry(.5, 8, 6), this.matGlow);
    // merged sign/front quads from the atlases (2 draw calls per chunk)
    const mkQuads = (quads, mat) => {
      if (!quads.length) return;
      const pos = [], uv = [], idx = [];
      quads.forEach((q, i) => {
        const rx = q.fz, rz = -q.fx; // plane local +x after facing rotation
        const hw = q.w / 2, hh = q.h / 2;
        pos.push(
          q.cx - rx * hw, q.cy - hh, q.cz - rz * hw,
          q.cx + rx * hw, q.cy - hh, q.cz + rz * hw,
          q.cx + rx * hw, q.cy + hh, q.cz + rz * hw,
          q.cx - rx * hw, q.cy + hh, q.cz - rz * hw);
        uv.push(q.uv[0], q.uv[1], q.uv[2], q.uv[1], q.uv[2], q.uv[3], q.uv[0], q.uv[3]);
        const a = i * 4; idx.push(a, a + 1, a + 2, a, a + 2, a + 3);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx); geo.computeVertexNormals();
      group.add(new THREE.Mesh(geo, mat));
    };
    mkQuads(signQuads, this.matSignAtlas);
    mkQuads(frontQuads, this.matFrontAtlas);
    mkInst(inst.awning, unitBox, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    mkInst(inst.crate, unitBox, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    mkInst(inst.terrace, unitBox, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    mkInst(inst.robe, new THREE.CylinderGeometry(.17, .27, 1.05, 6),
      new THREE.MeshLambertMaterial({ color: 0xffffff }));
    mkInst(inst.vest, new THREE.BoxGeometry(.42, .5, .3),
      new THREE.MeshLambertMaterial({ color: 0xffffff }));
    mkInst(inst.head, new THREE.SphereGeometry(.145, 7, 5),
      new THREE.MeshLambertMaterial({ color: 0xa9744a }));
    mkInst(inst.turban, new THREE.TorusGeometry(.145, .06, 4, 8),
      new THREE.MeshLambertMaterial({ color: 0xffffff }));

    // barrier colliders (sparse: every ~24 m on valley side)
    if (this.style.valley > .8) {
      for (let d = d0; d < d1; d += 24) {
        const r = this.pointAt(d), vSide = Math.sign(r.valley) || 1;
        const off = vSide * (W / 2 + 1.15);
        const desc = this.RAPIER.ColliderDesc.cuboid(.3, .5, 12)
          .setTranslation(r.pos.x + r.normal.x * off, r.pos.y + .5, r.pos.z + r.normal.z * off)
          .setRotation({ x: 0, y: Math.sin(r.ang / 2), z: 0, w: Math.cos(r.ang / 2) })
          .setFriction(.6).setRestitution(.05);
        colliders.push(this.phys.createCollider(desc));
      }
    }
    this.chunks.set(ci, { group, colliders, index: ci });
  }

  addPerson(group, ci, x, y, z, R, walkD = null, side = 1) {
    const p = buildPerson(this.THREE, Math.floor(R() * 5));
    p.position.set(x, y, z); p.rotation.y = R() * 6.28;
    group.add(p);
    if (walkD !== null && R() < .6) {
      this.walkers.push({ mesh: p, chunk: ci, d: walkD, side, speed: .7 + R() * .7, phase: R() * 6.28 });
    }
  }

  addFuelStation(group, colliders, d, side, name, checkpoint = false) {
    const THREE = this.THREE, r = this.pointAt(d), W = this.width;
    const off = side * (W / 2 + 11);
    const px = r.pos.x + r.normal.x * off, pz = r.pos.z + r.normal.z * off, y = r.pos.y;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(17, .18, 15), this.matConcrete);
    slab.position.set(px, y + .02, pz); slab.rotation.y = r.ang; group.add(slab);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(13, .45, 9),
      new THREE.MeshLambertMaterial({ color: 0xb3232a }));
    const cx = px - r.normal.x * side * 1.5, cz = pz - r.normal.z * side * 1.5;
    canopy.position.set(cx, y + 5.2, cz); canopy.rotation.y = r.ang; canopy.castShadow = true; group.add(canopy);
    for (const [dx, dz] of [[-5.6, -3.6], [5.6, -3.6], [-5.6, 3.6], [5.6, 3.6]]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(.22, .22, 5.2, 10), this.matWhite);
      const c = Math.cos(r.ang), s = Math.sin(r.ang);
      col.position.set(cx + dx * c + dz * s, y + 2.6, cz - dx * s + dz * c); group.add(col);
    }
    for (let i = -1; i <= 1; i++) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(.8, 1.45, .55),
        new THREE.MeshLambertMaterial({ color: 0xd8dde2 }));
      const c = Math.cos(r.ang), s = Math.sin(r.ang);
      pump.position.set(cx + i * 3.4 * c, y + .75, cz - i * 3.4 * s); pump.rotation.y = r.ang; group.add(pump);
      const face = new THREE.Mesh(new THREE.BoxGeometry(.6, .5, .06),
        new THREE.MeshLambertMaterial({ color: 0x18242e, emissive: 0x1d4e6b }));
      face.position.set(pump.position.x - r.normal.x * side * .3, y + 1.1, pump.position.z - r.normal.z * side * .3);
      face.rotation.y = r.ang; group.add(face);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 2.8), this.matFuel);
    const sx = px + r.normal.x * side * 6.5, sz = pz + r.normal.z * side * 6.5;
    sign.position.set(sx, y + 6.4, sz);
    sign.rotation.y = Math.atan2(-r.normal.x * side, -r.normal.z * side); group.add(sign);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, 6.4, 10), this.matPole);
    pole.position.set(sx, y + 3.2, sz); group.add(pole);
    // shop building behind
    const shop = new THREE.Mesh(new THREE.BoxGeometry(11, 4.2, 7),
      [this.facades[1], this.facades[1], this.roofMat, this.roofMat, this.facades[1], this.facades[1]]);
    shop.position.set(px + r.normal.x * side * 9, y + 2.1, pz + r.normal.z * side * 9);
    shop.rotation.y = r.ang; group.add(shop);
    if (checkpoint) {
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5),
        new THREE.MeshBasicMaterial({ map: T.signTexture(THREE, ['نقطة حفظ'], '#14663c'), transparent: false }));
      tag.position.set(cx, y + 4.35, cz);
      tag.rotation.y = Math.atan2(-r.normal.x * side, -r.normal.z * side); group.add(tag);
    }
  }

  addGantry(group, d, label) {
    const THREE = this.THREE, r = this.pointAt(d), W = this.width;
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(.18, .22, 6.4, 10), this.matPole);
      post.position.set(r.pos.x + r.normal.x * s * (W / 2 + .8), r.pos.y + 3.2, r.pos.z + r.normal.z * s * (W / 2 + .8));
      group.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(W + 2.4, .5, .5), this.matPole);
    beam.position.set(r.pos.x, r.pos.y + 6.2, r.pos.z); beam.rotation.y = r.ang + Math.PI / 2; group.add(beam);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(W + 1, 9), 1.9),
      new THREE.MeshBasicMaterial({ map: T.signTexture(THREE, [label], '#14663c'), side: THREE.DoubleSide }));
    sign.position.set(r.pos.x, r.pos.y + 5.1, r.pos.z); sign.rotation.y = r.ang + Math.PI; group.add(sign);
  }

  updateWalkers(dt, t) {
    for (const w of this.walkers) {
      w.d += w.speed * dt;
      const r = this.pointAt(w.d, w.side * (this.width / 2 + 2.8));
      w.mesh.position.set(r.pos.x, r.pos.y + Math.abs(Math.sin(t * 6 + w.phase)) * .05, r.pos.z);
      w.mesh.rotation.y = r.ang;
      w.mesh.rotation.z = Math.sin(t * 6 + w.phase) * .05;
    }
  }
}
