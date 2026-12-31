import * as THREE from 'three';
import RAPIER from 'rapier';
import { RoadWorld } from './world.js';
import { VEHICLES, COLORS, buildVehicle, mergeVehicle } from './vehicles.js';
import { cloudTexture } from './textures.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const fmtTime = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

const save = JSON.parse(localStorage.getItem('yemenRoadsSave') || '{}');
save.best = save.best || {}; save.progress = save.progress || {};
const prefs = Object.assign({ road: 'hayjat', veh: 0, color: 0, cargo: true, time: 'day', weather: 'clear',
  quality: 'med', control: 'buttons', autoBrake: true, vol: 80, sens: 100, radio: -1 }, save.prefs || {});
const persist = () => { save.prefs = prefs; localStorage.setItem('yemenRoadsSave', JSON.stringify(save)); };

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.domElement.className = 'webgl';
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc7e8);
scene.fog = new THREE.Fog(0xa8c8e0, 220, 1600);
const camera = new THREE.PerspectiveCamera(62, 1, .1, 4200);
const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x8a7355, .95); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d8, 2.2); scene.add(sun); scene.add(sun.target);
const headlight = new THREE.SpotLight(0xffe9b0, 0, 90, .62, .45, 1.2); scene.add(headlight); scene.add(headlight.target);
const ringMat = new THREE.MeshBasicMaterial({ color: 0x7d8fa3, fog: true });
const ring = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), ringMat, 26);
{
  const dm = new THREE.Object3D();
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2, r = 2600 + (i % 5) * 260;
    dm.position.set(Math.cos(a) * r, 120, Math.sin(a) * r);
    dm.scale.set(700 + (i % 4) * 220, 620 + (i % 6) * 150, 700 + (i % 4) * 220);
    dm.rotation.set(0, a, 0); dm.updateMatrix();
    ring.setMatrixAt(i, dm.matrix);
  }
  ring.instanceMatrix.needsUpdate = true; ring.frustumCulled = false;
}
scene.add(ring);
const clouds = new THREE.Group();
{
  const ct = cloudTexture(THREE);
  for (let i = 0; i < 12; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, transparent: true, opacity: .75, depthWrite: false }));
    sp.position.set((Math.random() - .5) * 3200, 330 + Math.random() * 220, (Math.random() - .5) * 3200);
    sp.scale.set(520 + Math.random() * 480, 150 + Math.random() * 110, 1);
    clouds.add(sp);
  }
}
scene.add(clouds);
const RAIN_N = 1600, rainPos = new Float32Array(RAIN_N * 3);
for (let i = 0; i < RAIN_N; i++) { rainPos[i * 3] = (Math.random() - .5) * 90; rainPos[i * 3 + 1] = Math.random() * 45; rainPos[i * 3 + 2] = (Math.random() - .5) * 90; }
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({ color: 0xbdd6ea, size: .16, transparent: true, opacity: .75 }));
rain.visible = false; scene.add(rain);

function resize() {
  const w = innerWidth, h = innerHeight;
  const q = prefs.quality;
  const pr = q === 'high' ? Math.min(devicePixelRatio, 1.75) : q === 'low' ? 1 : Math.min(devicePixelRatio, 1.25);
  renderer.setPixelRatio(pr); renderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = q === 'high';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.castShadow = q === 'high';
  if (sun.castShadow) {
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 420 });
  }
}
addEventListener('resize', resize);

// ---------- audio (all procedural) ----------
const AudioSys = {
  ctx: null, master: null, engineOsc: null, engineGain: null, radioTimer: null,
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = C;
    this.master = C.createGain(); this.master.gain.value = prefs.vol / 100; this.master.connect(C.destination);
    this.engineOsc = C.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 55;
    const sub = C.createOscillator(); sub.type = 'square'; sub.frequency.value = 28;
    this.engineFilter = C.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 420;
    this.engineGain = C.createGain(); this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter); sub.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.engineOsc.start(); sub.start(); this.engineSub = sub;
    const buf = C.createBuffer(1, C.sampleRate * 2, C.sampleRate);
    const ch = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < ch.length; i++) { const w = Math.random() * 2 - 1; last = (last + .04 * w) / 1.04; ch[i] = last * 3; }
    const noise = C.createBufferSource(); noise.buffer = buf; noise.loop = true;
    this.windGain = C.createGain(); this.windGain.gain.value = 0;
    const wf = C.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 700;
    noise.connect(wf); wf.connect(this.windGain); this.windGain.connect(this.master); noise.start();
  },
  engine(rpm01, throttle, speed01, on) {
    if (!this.ctx) return;
    const f = 48 + rpm01 * 165;
    this.engineOsc.frequency.setTargetAtTime(f, this.ctx.currentTime, .05);
    this.engineSub.frequency.setTargetAtTime(f / 2, this.ctx.currentTime, .05);
    this.engineFilter.frequency.setTargetAtTime(320 + rpm01 * 1500 + throttle * 500, this.ctx.currentTime, .08);
    this.engineGain.gain.setTargetAtTime(on ? .05 + throttle * .075 : 0, this.ctx.currentTime, .1);
    this.windGain.gain.setTargetAtTime(on ? speed01 * .12 : 0, this.ctx.currentTime, .2);
  },
  horn(dur = .55) {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime;
    for (const f of [370, 466]) {
      const o = C.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const g = C.createGain(); g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(.09, t + .03); g.gain.setValueAtTime(.09, t + dur - .06);
      g.gain.linearRampToValueAtTime(0, t + dur);
      const fl = C.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 1800;
      o.connect(fl); fl.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + .05);
    }
  },
  thud(strength) {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime;
    const o = C.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(38, t + .22);
    const g = C.createGain(); g.gain.setValueAtTime(clamp(strength, 0, .5), t);
    g.gain.exponentialRampToValueAtTime(.001, t + .3);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + .32);
  },
  chime() {
    if (!this.ctx) return; const C = this.ctx;
    [660, 880, 1100].forEach((f, i) => {
      const o = C.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = C.createGain(); const t = C.currentTime + i * .13;
      g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .5);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + .55);
    });
  },
  radio(station) {
    clearInterval(this.radioTimer); this.radioTimer = null;
    if (station < 0 || !this.ctx) return;
    const scales = [[0, 2, 4, 5, 7, 9, 11], [0, 1, 4, 5, 7, 8, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 4, 6, 7, 9, 11]];
    const scale = scales[station % scales.length];
    const base = 196 * Math.pow(2, (station % 5) / 12);
    let idx = 3;
    const pluck = () => {
      if (!this.ctx) return;
      idx = clamp(idx + [0, 1, -1, 2, -2, 1, -1][Math.floor(Math.random() * 7)], 0, scale.length * 2 - 1);
      const semi = scale[idx % scale.length] + 12 * Math.floor(idx / scale.length);
      const f = base * Math.pow(2, semi / 12), C = this.ctx, t = C.currentTime;
      const o = C.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const o2 = C.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2;
      const g = C.createGain(); g.gain.setValueAtTime(.14, t);
      g.gain.exponentialRampToValueAtTime(.001, t + .85);
      const g2 = C.createGain(); g2.gain.value = .25;
      o.connect(g); o2.connect(g2); g2.connect(g); g.connect(this.master);
      o.start(t); o2.start(t); o.stop(t + .9); o2.stop(t + .9);
      if (Math.random() < .3) {
        const d = C.createOscillator(); d.type = 'sine'; d.frequency.setValueAtTime(150, t);
        d.frequency.exponentialRampToValueAtTime(70, t + .16);
        const dg = C.createGain(); dg.gain.setValueAtTime(.16, t);
        dg.gain.exponentialRampToValueAtTime(.001, t + .2);
        d.connect(dg); dg.connect(this.master); d.start(t); d.stop(t + .22);
      }
    };
    pluck(); this.radioTimer = setInterval(pluck, 430);
  },
};

// ---------- game state ----------
let DATA = null, world = null, phys = null;
let vehicleMesh = null, body = null, vehSpec = VEHICLES[prefs.veh];
let mode = 'menu'; // menu | drive
let playerD = 0, checkpointD = 0, damage = 0, raceTime = 0, finished = false;
let steer = 0, throttle = 0, brakeIn = 0, handbrake = false;
let camMode = 0; // 0 chase, 1 driver
let traffic = [];
let weatherNow = 'clear', weatherTimer = 0;
let fallTimer = 0, lastSpeed = 0, bumpCooldown = 0, saveTimer = 0;
const keys = {};
const camPos = new THREE.Vector3(0, 4, 12), camLook = new THREE.Vector3();

const TIMES = { dawn: 'الفجر', day: 'النهار', sunset: 'الغروب', night: 'الليل' };
const WEATHERS = { variable: 'متغير', clear: 'صافٍ', cloudy: 'غائم', fog: 'ضباب', rain: 'مطر' };
const RADIO = ['تعز', 'صنعاء', 'عدن', 'الحديدة', 'إب', 'حضرموت', 'ذمار', 'لحج'];

function applySky() {
  const t = prefs.time;
  const conf = {
    dawn:   { sky: 0xf2c49b, fog: 0xe8c9a8, sun: 0xffb37a, sunI: 1.5, hemi: .65, elev: .16, az: 1.2 },
    day:    { sky: 0x9fc7e8, fog: 0xa8c8e0, sun: 0xfff2d8, sunI: 2.1, hemi: 1.2, elev: .95, az: .6 },
    sunset: { sky: 0xf0a56b, fog: 0xe0a37c, sun: 0xff8f4d, sunI: 1.6, hemi: .6, elev: .13, az: -1.25 },
    night:  { sky: 0x0d1626, fog: 0x101c2e, sun: 0xaac4e8, sunI: .32, hemi: .3, elev: .7, az: 2.4 },
  }[t];
  let fogNear = 190, fogFar = 1150, cloudOp = .7, rainOn = false, sunI = conf.sunI, hemiI = conf.hemi;
  if (weatherNow === 'cloudy') { fogFar = 1100; cloudOp = .95; sunI *= .55; hemiI *= .85; }
  if (weatherNow === 'fog') { fogNear = 25; fogFar = 330; cloudOp = .9; sunI *= .4; }
  if (weatherNow === 'rain') { fogNear = 90; fogFar = 750; cloudOp = .97; sunI *= .45; hemiI *= .8; rainOn = true; }
  scene.background.set(conf.sky); scene.fog.color.set(conf.fog);
  scene.fog.near = fogNear; scene.fog.far = fogFar;
  sun.color.set(conf.sun); sun.intensity = sunI; hemi.intensity = hemiI;
  ringMat.color.set(conf.fog).multiplyScalar(.82);
  clouds.children.forEach(c => c.material.opacity = cloudOp * (t === 'night' ? .35 : 1));
  rain.visible = rainOn;
  headlight.intensity = (t === 'night' || weatherNow === 'rain' || weatherNow === 'fog') ? 260 : 0;
  if (world) world.matLampHead.emissiveIntensity = t === 'night' || t === 'dawn' || t === 'sunset' ? 1.6 : 0;
  return conf;
}
let skyConf = null;
function updateSun() {
  if (!skyConf || !vehicleMesh) return;
  const p = vehicleMesh.position;
  const d = 260;
  sun.position.set(p.x + Math.sin(skyConf.az) * Math.cos(skyConf.elev) * d,
    p.y + Math.sin(skyConf.elev) * d, p.z + Math.cos(skyConf.az) * Math.cos(skyConf.elev) * d);
  sun.target.position.copy(p);
  ring.position.set(p.x, p.y - 40, p.z);
  clouds.position.set(p.x, p.y, p.z);
  rain.position.set(p.x, p.y, p.z);
}

function setupPhysics() {
  if (phys) { phys.free(); }
  phys = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  phys.timestep = 1 / 60;
}

function loadRoad(roadId, startD = null) {
  const road = DATA.roads.find(r => r.id === roadId) || DATA.roads[0];
  prefs.road = road.id;
  if (world) world.dispose();
  body = null; // old body belonged to previous physics world
  setupPhysics();
  world = new RoadWorld(THREE, RAPIER, scene, phys, road, prefs.quality);
  checkpointD = 0; damage = 0; raceTime = 0; finished = false;
  playerD = startD ?? Math.min(save.progress[road.id] || 0, Math.max(0, world.length - 400));
  if (playerD > 60) checkpointD = [...world.checkpoints].filter(c => c <= playerD).pop() || 0;
  spawnVehicle(playerD);
  buildTraffic();
  world.update(playerD);
  skyConf = applySky();
  drawMinimapBase();
  updateRoadCards(); updateScores();
  $('hudRoad').textContent = road.nameAr.split('—')[0].trim();
  persist();
}

function spawnVehicle(d) {
  if (vehicleMesh) scene.remove(vehicleMesh);
  if (body) { phys.removeRigidBody(body); body = null; }
  vehSpec = VEHICLES[prefs.veh];
  vehicleMesh = buildVehicle(THREE, vehSpec, COLORS[prefs.color], prefs.cargo, true);
  scene.add(vehicleMesh);
  const dims = vehicleMesh.userData.dims;
  const start = world.pointAt(d, -world.width / 4);
  const rbDesc = RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(start.pos.x, start.pos.y + dims.wheelR + .55, start.pos.z)
    .setRotation({ x: 0, y: Math.sin((start.ang + Math.PI) / 2), z: 0, w: Math.cos((start.ang + Math.PI) / 2) })
    .setLinearDamping(.04).setAngularDamping(1.6)
    .setAdditionalMass(vehSpec.mass);
  body = phys.createRigidBody(rbDesc);
  const colDesc = RAPIER.ColliderDesc.cuboid(dims.w / 2 - .08, dims.h / 2 - .12, dims.l / 2 - .1)
    .setTranslation(0, dims.h / 2 - dims.wheelR - .18, 0)
    .setFriction(.4).setRestitution(.08).setDensity(1);
  phys.createCollider(colDesc, body);
  playerD = d; lastSpeed = 0; fallTimer = 0;
  syncMesh();
  const back = start.fwd.clone().multiplyScalar(-9.5);
  camPos.set(start.pos.x + back.x, start.pos.y + 3.1, start.pos.z + back.z);
}

function syncMesh() {
  if (!body || !vehicleMesh) return;
  const t = body.translation(), r = body.rotation();
  const dims = vehicleMesh.userData.dims;
  vehicleMesh.position.set(t.x, t.y - dims.wheelR - .12, t.z);
  vehicleMesh.quaternion.set(r.x, r.y, r.z, r.w);
}

function buildTraffic() {
  for (const t of traffic) scene.remove(t.mesh);
  traffic = [];
  const density = { dhamar: 15, turbah: 12, taizcity: 13, hayjat: 7, thirah: 7, sabr: 8 }[world.road.id] || 9;
  const kinds = [0, 0, 2, 3, 4, 5, 6, 1, 7];
  for (let i = 0; i < density; i++) {
    const spec = VEHICLES[kinds[i % kinds.length]];
    const mesh = mergeVehicle(THREE, buildVehicle(THREE, spec, COLORS[Math.floor(Math.random() * COLORS.length)], Math.random() < .55, false), false);
    scene.add(mesh);
    traffic.push({
      mesh, spec, dir: i % 2 ? 1 : -1,
      d: playerD + (i % 2 ? 1 : -1) * (150 + i * 95 + Math.random() * 70),
      speed: 7 + Math.random() * 7, baseSpeed: 7 + Math.random() * 7,
      yieldOff: 0, yieldTimer: 0, honkCool: 0,
    });
  }
}
function placeTraffic(t, dt) {
  const lane = (t.dir > 0 ? -1 : 1) * world.width / 4 + t.yieldOff;
  const p = world.pointAt(clamp(t.d, 5, world.length - 5), lane);
  t.mesh.position.copy(p.pos);
  t.mesh.rotation.set(0, p.ang + (t.dir > 0 ? Math.PI : 0), 0);
  t.pos = p.pos;
}
function updateTraffic(dt) {
  const vPos = vehicleMesh.position;
  for (const t of traffic) {
    t.honkCool -= dt;
    let target = t.baseSpeed;
    // slow for sharp curves ahead
    const ahead = world.pointAt(clamp(t.d + t.dir * 55, 0, world.length));
    if (Math.abs(ahead.curve) > .008) target = Math.min(target, 5.5);
    else if (Math.abs(ahead.curve) > .004) target = Math.min(target, 8.5);
    // keep gap to vehicle ahead in same direction
    for (const o of traffic) {
      if (o === t || o.dir !== t.dir) continue;
      const gap = (o.d - t.d) * t.dir;
      if (gap > 0 && gap < 26) target = Math.min(target, o.speed * .92);
    }
    if (t.yieldTimer > 0) { t.yieldTimer -= dt; target = Math.min(target, 4.5); t.yieldOff = lerp(t.yieldOff, (t.dir > 0 ? -1 : 1) * world.width * .22, dt * 2); }
    else t.yieldOff = lerp(t.yieldOff, 0, dt * 1.2);
    t.speed = lerp(t.speed, target, dt * .8);
    t.d += t.dir * t.speed * dt;
    // recycle far traffic around player
    if (t.d < playerD - 650 || t.d > playerD + 950 || t.d < 10 || t.d > world.length - 10) {
      t.dir = Math.random() < .5 ? 1 : -1;
      t.d = clamp(playerD + t.dir * (420 + Math.random() * 420) * (Math.random() < .7 ? 1 : -1), 30, world.length - 30);
      t.baseSpeed = 7 + Math.random() * 7;
    }
    placeTraffic(t, dt);
    // spin wheels
    for (const w of t.mesh.userData.wheels) w.rotation.x -= t.speed * dt / t.mesh.userData.dims.wheelR * t.dir;
    // collision with player (sphere approx)
    if (mode === 'drive' && t.pos) {
      const rel = vPos.clone().sub(t.pos);
      const tFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(t.mesh.quaternion);
      const longitudinal = Math.abs(rel.dot(tFwd));
      const lateral = Math.abs(rel.x * tFwd.z - rel.z * tFwd.x);
      const hit = longitudinal < (t.mesh.userData.dims.l + vehicleMesh.userData.dims.l) / 2 - .3 &&
        lateral < (t.mesh.userData.dims.w + vehicleMesh.userData.dims.w) / 2 - .15;
      if (hit && Math.abs(t.pos.y - vPos.y) < 2.4) {
        const rel = Math.abs(lastSpeed) + t.speed;
        if (rel > 3 && t.honkCool <= 0) {
          damage = clamp(damage + rel * 1.1, 0, 100);
          AudioSys.thud(clamp(rel / 40, .08, .5));
          showMsg('صدمة! الضرر ' + Math.round(damage) + '٪');
          t.honkCool = 1.2;
          const push = vPos.clone().sub(t.pos).setY(0).normalize().multiplyScalar(vehSpec.mass * rel * .16);
          body.applyImpulse({ x: push.x, y: vehSpec.mass * .6, z: push.z }, true);
          t.speed *= .4;
        }
      }
    }
  }
}
function honk() {
  AudioSys.init(); AudioSys.horn();
  for (const t of traffic) {
    const gap = (t.d - playerD) * t.dir;
    if (t.dir > 0 && gap > 4 && gap < 55) { t.yieldTimer = 3.2; }
  }
}

// ---------- vehicle physics (Rapier body + raycast suspension) ----------
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
function stepVehicle(dt) {
  body.resetForces(false); body.resetTorques(false);
  const dims = vehicleMesh.userData.dims;
  const t = body.translation(), r = body.rotation();
  _q.set(r.x, r.y, r.z, r.w);
  const fwd = _v.set(0, 0, -1).applyQuaternion(_q); // model forward
  const right = _v2.set(1, 0, 0).applyQuaternion(_q);
  const vel = body.linvel();
  const velV = new THREE.Vector3(vel.x, vel.y, vel.z);
  const speedF = velV.dot(fwd);
  const speedKmh = Math.abs(speedF) * 3.6;
  lastSpeed = speedF;

  // inputs
  let steerIn = 0;
  if (keys.ArrowLeft || keys.KeyA || touch.left) steerIn += 1;
  if (keys.ArrowRight || keys.KeyD || touch.right) steerIn -= 1;
  if (prefs.control === 'wheel') steerIn = wheelSteer;
  if (prefs.control === 'tilt') steerIn = tiltSteer;
  steer = lerp(steer, clamp(steerIn, -1, 1) * prefs.sens / 100, dt * 7);
  throttle = (keys.ArrowUp || keys.KeyW || touch.gas) ? 1 : 0;
  brakeIn = (keys.ArrowDown || keys.KeyS || touch.brake) ? 1 : 0;
  handbrake = !!keys.Space;

  // auto-brake: curves + traffic ahead
  let autoBrakeAmt = 0;
  if (prefs.autoBrake && speedF > 4) {
    const look = clamp(speedF * 3.2, 45, 190);
    let maxCurve = 0;
    for (let dd = 25; dd < look; dd += 25) {
      maxCurve = Math.max(maxCurve, Math.abs(world.pointAt(clamp(playerD + dd, 0, world.length)).curve));
    }
    const safe = maxCurve > .012 ? 6 : maxCurve > .007 ? 9.5 : maxCurve > .004 ? 14 : maxCurve > .0022 ? 20 : 99;
    if (speedF > safe) autoBrakeAmt = clamp((speedF - safe) / 9, 0, 1);
    for (const tr of traffic) {
      const gap = (tr.d - playerD);
      if (tr.dir > 0 && gap > 6 && gap < 42 && speedF > tr.speed + 1) {
        autoBrakeAmt = Math.max(autoBrakeAmt, clamp(1 - gap / 42, .25, .9));
      }
    }
  }
  $('btnAuto').classList.toggle('on', prefs.autoBrake);
  $('btnAuto').style.color = autoBrakeAmt > .05 ? '#e05252' : '';

  const maxSteer = .62 / (1 + speedKmh / 55); // steering lightens with speed
  const steerAngle = steer * maxSteer;
  const wheelPos = dims.track === 0
    ? [[0, -dims.base], [0, dims.base]]
    : [[-dims.track, -dims.base], [dims.track, -dims.base], [-dims.track, dims.base], [dims.track, dims.base]];
  const suspLen = .52, suspK = vehSpec.mass * 34, suspDamp = vehSpec.mass * 3.4;
  let grounded = 0;
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(_q);
  wheelPos.forEach(([wx, wz], wi) => {
    const local = new THREE.Vector3(wx, -dims.wheelR, wz).applyQuaternion(_q);
    const origin = new THREE.Vector3(t.x + local.x, t.y + local.y + .28, t.z + local.z);
    const ray = new RAPIER.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: -up.x, y: -up.y, z: -up.z });
    const hit = phys.castRay(ray, suspLen + dims.wheelR, true, undefined, undefined, undefined, body);
    const wheelMesh = vehicleMesh.userData.wheels[wi];
    if (hit) {
      grounded++;
      const toi = hit.timeOfImpact;
      const compression = clamp(1 - toi / (suspLen + dims.wheelR), 0, 1);
      const av = body.angvel(), com = body.worldCom();
      const rel = new THREE.Vector3(origin.x - com.x, origin.y - com.y, origin.z - com.z);
      const pv = new THREE.Vector3(vel.x, vel.y, vel.z)
        .add(new THREE.Vector3(av.x, av.y, av.z).cross(rel));
      const upVel = pv.dot(up);
      let force = compression * suspK - upVel * suspDamp;
      force = Math.max(0, force);
      body.addForceAtPoint({ x: up.x * force, y: up.y * force, z: up.z * force },
        { x: origin.x, y: origin.y, z: origin.z }, true);
      if (wheelMesh) wheelMesh.position.y = dims.wheelR - compression * .22;
      // tyre forces at contact
      const contact = origin.clone().addScaledVector(up, -toi);
      const isFront = wz < 0;
      const wFwd = fwd.clone();
      if (isFront) wFwd.applyAxisAngle(up, steerAngle);
      const wRight = new THREE.Vector3().crossVectors(up, wFwd).negate();
      const latVel = pv.dot(wRight);
      const gripBase = vehSpec.grip / 100;
      const grip = (handbrake && !isFront ? gripBase * .22 : gripBase) * (weatherNow === 'rain' ? .78 : 1);
      const latForce = -latVel * vehSpec.mass * 2.6 * grip / wheelPos.length;
      body.addForceAtPoint({ x: wRight.x * latForce, y: 0, z: wRight.z * latForce },
        { x: contact.x, y: contact.y, z: contact.z }, true);
      // drive / brake
      const powerN = vehSpec.power * 175 * (vehSpec.kind === 'moto' ? .55 : 1);
      let drive = 0;
      const topMs = vehSpec.top / 3.6;
      if (throttle && speedF < topMs) drive = powerN * (1 - Math.max(0, speedF) / (topMs * 1.25));
      if (brakeIn) drive = speedF > .6 ? -vehSpec.mass * 7.5 : -powerN * .42;
      if (autoBrakeAmt > 0 && speedF > 2) drive -= vehSpec.mass * 5.2 * autoBrakeAmt;
      if (handbrake) drive -= speedF * vehSpec.mass * .55;
      const driven = vehSpec.kind === 'moto' ? wi === 1 : true;
      if (driven && drive !== 0) {
        const f = drive / wheelPos.length;
        body.addForceAtPoint({ x: wFwd.x * f, y: 0, z: wFwd.z * f },
          { x: contact.x, y: contact.y, z: contact.z }, true);
      }
    } else if (wheelMesh) wheelMesh.position.y = dims.wheelR - .1;
    if (wheelMesh) {
      wheelMesh.rotation.y = wz < 0 ? steerAngle : 0;
      wheelMesh.rotation.x -= speedF * dt / dims.wheelR;
    }
  });
  // rolling / aero drag + moto lean
  body.addForce({ x: -vel.x * vehSpec.mass * .028, y: 0, z: -vel.z * vehSpec.mass * .028 }, true);
  if (vehSpec.kind === 'moto' && grounded) {
    const lean = steer * clamp(speedKmh / 60, 0, 1) * vehSpec.mass * 2.2;
    body.addTorque({ x: fwd.x * lean, y: 0, z: fwd.z * lean }, true);
  }
  // upright assist when nearly stopped upside-down
  if (up.y < .25 && Math.abs(speedF) < 2.5) {
    body.addTorque({ x: right.x * vehSpec.mass * 3.2, y: 0, z: right.z * vehSpec.mass * 3.2 }, true);
  }
  phys.step();
  syncMesh();

  // progress tracking
  const near = world.nearest(vehicleMesh.position, playerD);
  if (Math.abs(near.d - playerD) < 260) playerD = near.d;
  raceTime += dt;
  // checkpoints
  for (const cp of world.checkpoints) {
    if (Math.abs(playerD - cp) < 26 && checkpointD < cp) {
      checkpointD = cp; damage = 0; AudioSys.chime();
      showMsg('نقطة حفظ — تم إصلاح السيارة');
      save.progress[world.road.id] = cp; persist();
    }
  }
  // speed bumps
  bumpCooldown -= dt;
  for (const b of world.speedBumps) {
    if (Math.abs(playerD - b) < 3 && Math.abs(speedF) > 6 && bumpCooldown <= 0 && near.lateral < world.width / 2) {
      bumpCooldown = 1.4; AudioSys.thud(.22);
      body.applyImpulse({ x: 0, y: vehSpec.mass * clamp(Math.abs(speedF) * .09, .4, 1.6), z: 0 }, true);
      if (Math.abs(speedF) > 13) { damage = clamp(damage + 3, 0, 100); showMsg('مطب! خفف السرعة'); }
    }
  }
  // fall / out of world
  const roadEle = world.pointAt(playerD).pos.y;
  if (vehicleMesh.position.y < roadEle - 26 || near.lateral > 240) {
    fallTimer += dt;
    if (fallTimer > .4 && fallTimer < .5) showMsg('سقوط!');
    if (fallTimer > 1.5) {
      damage = 100;
      const back = world.checkpoints.length ? checkpointD : 0;
      spawnVehicle(back); playerD = back;
      damage = world.checkpoints.length ? 0 : 0;
      showMsg(world.checkpoints.length ? 'رجعت لآخر محطة حفظ' : 'ابدأ النزلة من فوق');
      fallTimer = 0;
    }
  } else fallTimer = 0;
  if (damage >= 100 && fallTimer === 0) {
    const back = world.checkpoints.length ? checkpointD : Math.max(0, playerD - 120);
    spawnVehicle(back); playerD = back; damage = 0;
    showMsg('السيارة تصلّحت ورجعت للطريق');
  }
  // finish
  if (!finished && playerD > world.length - 45) {
    finished = true;
    const prev = save.best[world.road.id];
    if (!prev || raceTime < prev) save.best[world.road.id] = Math.round(raceTime);
    save.progress[world.road.id] = 0; persist(); AudioSys.chime();
    showMsg('وصلت! وقتك ' + fmtTime(raceTime) + (prev && raceTime >= prev ? ' · الأفضل ' + fmtTime(prev) : ' · رقم جديد!'), 6000);
    updateScores();
  }
  // periodic progress save
  saveTimer -= dt;
  if (saveTimer <= 0) { saveTimer = 6; save.progress[world.road.id] = Math.floor(checkpointD || playerD); persist(); }
  AudioSys.engine(clamp(Math.abs(speedF) / (vehSpec.top / 3.6) * .85 + throttle * .18, 0, 1), throttle, clamp(speedKmh / 160, 0, 1), true);
  return speedKmh;
}

// ---------- HUD ----------
let msgTimer = null;
function showMsg(text, ms = 2600) {
  const m = $('msg'); m.textContent = text; m.style.opacity = 1;
  clearTimeout(msgTimer); msgTimer = setTimeout(() => m.style.opacity = 0, ms);
}
let minimapBase = null;
function drawMinimapBase() {
  minimapBase = document.createElement('canvas'); minimapBase.width = minimapBase.height = 236;
  const g = minimapBase.getContext('2d');
  const s = world.samples;
  let minX = 1e12, maxX = -1e12, minZ = 1e12, maxZ = -1e12;
  for (const p of s) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const sc = 216 / Math.max(maxX - minX, maxZ - minZ, 1);
  world._map = { minX, minZ, sc, ox: 10 + (216 - (maxX - minX) * sc) / 2, oz: 10 + (216 - (maxZ - minZ) * sc) / 2 };
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 7; g.lineJoin = 'round';
  g.beginPath();
  s.forEach((p, i) => { const x = world._map.ox + (p.x - minX) * sc, y = world._map.oz + (p.z - minZ) * sc; i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.stroke();
  g.strokeStyle = '#e8b64c'; g.lineWidth = 3.4; g.stroke();
  for (const cp of world.checkpoints) {
    const p = world.pointAt(cp).pos;
    g.fillStyle = '#2e9e6b'; g.beginPath();
    g.arc(world._map.ox + (p.x - minX) * sc, world._map.oz + (p.z - minZ) * sc, 4.5, 0, 7); g.fill();
  }
}
function drawMinimap() {
  const c = $('minimap'), g = c.getContext('2d');
  g.clearRect(0, 0, 236, 236);
  if (minimapBase) g.drawImage(minimapBase, 0, 0);
  if (!vehicleMesh || !world._map) return;
  const m = world._map, p = vehicleMesh.position;
  const x = m.ox + (p.x - m.minX) * m.sc, y = m.oz + (p.z - m.minZ) * m.sc;
  g.fillStyle = '#fff'; g.strokeStyle = '#b3232a'; g.lineWidth = 3;
  g.beginPath(); g.arc(x, y, 6.5, 0, 7); g.fill(); g.stroke();
}
let hudTick = 0;
function updateHUD(speedKmh) {
  const sp = Math.round(speedKmh);
  if ($('speed').textContent != sp) $('speed').textContent = sp;
  if (++hudTick % 7) return;
  $('dmgFill').style.width = damage + '%';
  $('dmgTxt').textContent = 'الضرر ' + Math.round(damage) + '٪';
  const remain = Math.max(0, world.length - playerD);
  $('hudProg').textContent = (playerD / 1000).toFixed(2) + ' / ' + (world.length / 1000).toFixed(2) + ' كم · باقي ' + (remain / 1000).toFixed(2) + ' كم';
  $('hudTime').textContent = 'الوقت ' + fmtTime(raceTime) + (save.best[world.road.id] ? ' · الأفضل ' + fmtTime(save.best[world.road.id]) : '');
  const aheadCurve = world.pointAt(clamp(playerD + 70, 0, world.length)).curve;
  const arrow = $('turnArrow');
  if (Math.abs(aheadCurve) < .0022) { arrow.textContent = '↑'; arrow.style.color = '#b9c2cf'; }
  else if (aheadCurve > 0) { arrow.textContent = Math.abs(aheadCurve) > .007 ? '↰' : '↖'; arrow.style.color = '#e8b64c'; }
  else { arrow.textContent = Math.abs(aheadCurve) > .007 ? '↱' : '↗'; arrow.style.color = '#e8b64c'; }
  const nextCp = world.checkpoints.find(c => c > playerD + 20);
  $('checkpointTag').textContent = nextCp ? 'محطة الحفظ بعد ' + ((nextCp - playerD) / 1000).toFixed(1) + ' كم' : '';
  drawMinimap();
}

// ---------- UI ----------
const REGION_NAMES = { taiz: 'حزمة تعز', dhamar: 'حزمة ذمار', 'sanaa-dhamar': 'حزمة صنعاء – ذمار', abyan: 'حزمة أبين – البيضاء', 'abyan-albayda': 'حزمة أبين – البيضاء', yemen: 'طرق اليمن' };
function updateRoadCards() {
  const wrap = $('roadCards'); wrap.innerHTML = '';
  const regions = [...new Set(DATA.roads.map(r => r.region || 'yemen'))];
  for (const region of regions) {
    const head = document.createElement('div');
    head.style.cssText = 'grid-column:1/-1;font-weight:900;color:var(--gold);font-size:16px;margin-top:4px';
    head.textContent = REGION_NAMES[region] || region;
    wrap.appendChild(head);
    for (const r of DATA.roads.filter(x => (x.region || 'yemen') === region)) {
      const b = document.createElement('button');
      b.className = 'card' + (r.id === prefs.road ? ' sel' : '');
      const km = (r.lengthKm || 0).toFixed(r.lengthKm < 20 ? 2 : 1);
      b.innerHTML = `<h3>${r.nameAr}</h3><div class="big">${km} كم</div>
        <p>${r.descAr || ''}<br>${r.hairpinsCounted ? r.hairpinsCounted + ' لفة حادة · ' : ''}${r.eleStartM !== undefined ? (r.eleEndM < r.eleStartM ? 'هبوط ' + Math.round(r.eleStartM - r.eleEndM) + ' م' : 'صعود ' + Math.round(r.eleEndM - r.eleStartM) + ' م') : ''}</p>
        <p>${save.best[r.id] ? 'أفضل وقت: ' + fmtTime(save.best[r.id]) : 'ما كمّلت الطريق بعد'}${save.progress[r.id] > 100 ? ' · تقدم محفوظ ' + (save.progress[r.id] / 1000).toFixed(1) + ' كم' : ''}</p>`;
      b.onclick = () => { AudioSys.init(); loadRoad(r.id); };
      wrap.appendChild(b);
    }
  }
}
function updateScores() {
  const rows = DATA.roads.map(r =>
    `<tr><td>${r.nameAr}</td><td>${(r.lengthKm || 0).toFixed(1)} كم</td><td>${save.best[r.id] ? fmtTime(save.best[r.id]) : '—'}</td></tr>`).join('');
  $('scoresTbl').innerHTML = `<table><tr><th>الطريق</th><th>الطول</th><th>أفضل وقت</th></tr>${rows}</table>`;
}
function updateGarage() {
  const spec = VEHICLES[prefs.veh];
  $('vehName').textContent = spec.name;
  $('vehDesc').textContent = spec.desc;
  const stat = (label, v) => `<div class="stat"><small>${label} ${v}</small><div class="bar"><i style="width:${v}%"></i></div></div>`;
  $('vehStats').innerHTML = stat('القوة', spec.power) + stat('السرعة القصوى', Math.round(spec.top / 2.1)) + stat('الثبات', spec.grip);
  const sw = $('swatches'); sw.innerHTML = '';
  COLORS.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'swatch' + (i === prefs.color ? ' on' : '');
    b.style.background = '#' + c.toString(16).padStart(6, '0');
    b.onclick = () => { prefs.color = i; persist(); updateGarage(); spawnVehicle(playerD); };
    sw.appendChild(b);
  });
  $('cargoChip').classList.toggle('on', prefs.cargo);
}
function chipRow(el, options, current, onPick) {
  el.innerHTML = '';
  for (const [val, label] of options) {
    const b = document.createElement('button');
    b.className = 'chip' + (val === current ? ' on' : '');
    b.textContent = label;
    b.onclick = () => onPick(val);
    el.appendChild(b);
  }
}
function refreshPanels() {
  chipRow($('timeChips'), Object.entries(TIMES), prefs.time, v => { prefs.time = v; persist(); skyConf = applySky(); refreshPanels(); });
  chipRow($('weatherChips'), Object.entries(WEATHERS), prefs.weather, v => {
    prefs.weather = v; persist();
    weatherNow = v === 'variable' ? 'clear' : v; weatherTimer = 30;
    skyConf = applySky(); refreshPanels();
  });
  chipRow($('qualityChips'), [['low', 'منخفضة'], ['med', 'متوسطة'], ['high', 'عالية']], prefs.quality, v => {
    prefs.quality = v; persist(); resize(); loadRoad(prefs.road, playerD); refreshPanels();
  });
  chipRow($('controlChips'), [['buttons', 'أسهم'], ['wheel', 'دركسون'], ['tilt', 'إمالة الهاتف']], prefs.control, v => {
    prefs.control = v; persist(); refreshPanels(); applyControlVisibility();
    if (v === 'tilt' && window.DeviceOrientationEvent?.requestPermission) {
      DeviceOrientationEvent.requestPermission().catch(() => {});
    }
  });
  $('autoBrakeChip').textContent = prefs.autoBrake ? 'مفعّل' : 'موقف';
  $('autoBrakeChip').classList.toggle('on', prefs.autoBrake);
  const rc = $('radioChips'); rc.innerHTML = '';
  const off = document.createElement('button');
  off.className = 'chip' + (prefs.radio < 0 ? ' on' : ''); off.textContent = 'إيقاف';
  off.onclick = () => { prefs.radio = -1; persist(); AudioSys.init(); AudioSys.radio(-1); refreshPanels(); };
  rc.appendChild(off);
  RADIO.forEach((name, i) => {
    const b = document.createElement('button');
    b.className = 'chip' + (prefs.radio === i ? ' on' : '');
    b.textContent = 'راديو ' + name;
    b.onclick = () => { prefs.radio = i; persist(); AudioSys.init(); AudioSys.radio(i); refreshPanels(); showMsg('راديو ' + name); };
    rc.appendChild(b);
  });
}
function applyControlVisibility() {
  $('touchSteer').classList.toggle('hidden', prefs.control !== 'buttons');
  $('wheel').classList.toggle('hidden', prefs.control !== 'wheel');
}
document.querySelectorAll('.navbtn').forEach(btn => {
  btn.onclick = () => {
    AudioSys.init();
    const id = btn.dataset.panel;
    const was = !$(id).classList.contains('hidden');
    document.querySelectorAll('.panel').forEach(p => p.classList.add('hidden'));
    document.querySelectorAll('.navbtn').forEach(b => b.classList.remove('on'));
    if (!was) { $(id).classList.remove('hidden'); btn.classList.add('on'); }
    if (id === 'panelGarage') updateGarage();
    if (id === 'panelScores') updateScores();
    if (id === 'panelRoad') updateRoadCards();
    if (id === 'panelRegions') renderRegions($('regionSearch').value.trim());
  };
});
$('vehPrev').onclick = () => { prefs.veh = (prefs.veh + VEHICLES.length - 1) % VEHICLES.length; persist(); updateGarage(); spawnVehicle(playerD); };
$('vehNext').onclick = () => { prefs.veh = (prefs.veh + 1) % VEHICLES.length; persist(); updateGarage(); spawnVehicle(playerD); };
$('cargoChip').onclick = () => { prefs.cargo = !prefs.cargo; persist(); updateGarage(); spawnVehicle(playerD); };
$('autoBrakeChip').onclick = () => { prefs.autoBrake = !prefs.autoBrake; persist(); refreshPanels(); };
$('volRange').value = prefs.vol;
$('volRange').oninput = e => { prefs.vol = +e.target.value; persist(); if (AudioSys.master) AudioSys.master.gain.value = prefs.vol / 100; };
$('sensRange').value = prefs.sens;
$('sensRange').oninput = e => { prefs.sens = +e.target.value; persist(); };

function setMode(m) {
  mode = m;
  $('topbar').classList.toggle('hidden', m !== 'menu');
  $('hud').classList.toggle('hidden', m !== 'drive');
  if (m === 'menu') {
    document.querySelectorAll('.panel').forEach(p => p.classList.add('hidden'));
    AudioSys.engine(0, 0, 0, false);
  } else {
    document.querySelectorAll('.panel').forEach(p => p.classList.add('hidden'));
    applyControlVisibility();
    showMsg(world.road.nameAr + ' — يلا نسوق');
  }
}
$('startBtn').onclick = () => { AudioSys.init(); if (prefs.radio >= 0) AudioSys.radio(prefs.radio); setMode('drive'); };
$('btnPause').onclick = () => setMode('menu');
$('btnHorn').addEventListener('pointerdown', e => { e.preventDefault(); honk(); });
$('btnCam').onclick = () => { camMode = (camMode + 1) % 2; showMsg(camMode ? 'كاميرا السائق' : 'كاميرا خلفية'); };
$('btnAuto').onclick = () => { prefs.autoBrake = !prefs.autoBrake; persist(); refreshPanels(); showMsg('البريك التلقائي ' + (prefs.autoBrake ? 'مفعّل' : 'موقف')); };


// ---------- regions / fast travel ----------
const TAIZ_DISTRICTS = ['القاهرة', 'المظفر', 'صالة', 'التعزية', 'صبر الموادم', 'مشرعة وحدنان', 'المسراخ',
  'الشمايتين', 'المواسط', 'المعافر', 'جبل حبشي', 'مقبنة', 'شرعب السلام', 'شرعب الرونة', 'ماوية',
  'دمنة خدير', 'الصلو', 'حيفان', 'سامع', 'الوازعية', 'موزع', 'المخا', 'ذباب'];
const SHAMAYATAYN = ['التربة المركز', 'المنصورة', 'السمسرة', 'الصافية', 'سوق السبت', 'شرجب', 'ذبحان',
  'العزاعز', 'بني عمر', 'المقارمة', 'دبع الداخل', 'دبع الخارج', 'الزكيرة', 'القريشة', 'الكويرة',
  'الأصابح', 'البذيجة', 'الحضارم', 'أديم', 'بني شيبة شرق', 'بني شيبة غرب', 'جبل صبران', 'راسن', 'المساحين', 'المذاحج'];
const TAIZ_HOODS = ['التحرير', 'جمال عبد الناصر', 'وادي القاضي', 'عصيفرة', 'الروضة', 'المسبح',
  'حوض الأشراف', 'الجمهوري', 'باب موسى والمدينة القديمة', 'الشنيني', 'بير باشا', 'الحصب', 'صينة',
  'البعرارة', 'الجحملية', 'ثعبات', 'كلابة', 'الحوبان', 'قلعة القاهرة', 'جبل صبر والعروس'];
const KIND_AR = { district: 'مديرية', market: 'سوق', neighborhood: 'حي', town: 'بلدة', landmark: 'معلم', village: 'قرية' };

function allSpawnPoints() {
  const pts = [];
  for (const r of DATA.roads) {
    pts.push({ nameAr: 'بداية ' + r.nameAr, kind: 'town', roadId: r.id, distM: 0, roadName: r.nameAr, ready: true });
    for (const sp of (r.spawnPoints || [])) {
      pts.push({ ...sp, roadId: r.id, roadName: r.nameAr, ready: (sp.offM ?? 0) <= 500 });
    }
  }
  for (const reg of (DATA.regions || [])) {
    if (reg.roadId && reg.distM !== undefined) {
      const r = DATA.roads.find(x => x.id === reg.roadId);
      pts.push({ nameAr: reg.nameAr, kind: 'district', roadId: reg.roadId, distM: reg.distM,
        roadName: r?.nameAr || '', ready: reg.status === 'ready' });
    }
  }
  return pts;
}
function fastTravel(roadId, distM, name) {
  AudioSys.init();
  loadRoad(roadId, clamp(distM, 0, 1e9));
  raceTime = 0; damage = 0;
  setMode('drive');
  showMsg('وصلت ' + name + ' — سوق من هنا');
}
function renderRegions(filter = '') {
  const wrap = $('regionList'); wrap.innerHTML = '';
  const pts = allSpawnPoints();
  const norm = s => (s || '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه');
  const match = name => !filter || norm(name).includes(norm(filter));
  const section = (title, items) => {
    const shown = items.filter(it => match(it.name));
    if (!shown.length) return;
    const h = document.createElement('div');
    h.style.cssText = 'font-weight:900;color:var(--gold);margin:14px 0 8px;font-size:16px';
    h.textContent = title; wrap.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'cards'; wrap.appendChild(grid);
    for (const it of shown) {
      const b = document.createElement('button');
      b.className = 'card';
      if (it.ready && it.roadId) {
        b.innerHTML = `<h3>${it.name}</h3><p>${it.sub || ''}</p><p style="color:var(--acc);font-weight:800">جاهزة — روح مباشرة ←</p>`;
        b.onclick = () => fastTravel(it.roadId, it.distM || 0, it.name);
      } else {
        b.innerHTML = `<h3>${it.name}</h3><p>${it.sub || ''}</p><p style="color:var(--mut)">قيد البناء في حزمة لاحقة</p>`;
        b.style.opacity = '.62';
        b.onclick = () => showMsg(it.name + ' قيد البناء — اختر نقطة جاهزة');
      }
      grid.appendChild(b);
    }
  };
  const byName = new Map();
  for (const p of pts) if (!byName.has(p.nameAr) || p.ready) byName.set(p.nameAr, p);
  const findPt = name => {
    for (const p of pts) if (norm(p.nameAr).includes(norm(name)) || norm(name).includes(norm(p.nameAr))) return p;
    return null;
  };
  section('نقاط جاهزة للقيادة الآن', pts.filter(p => p.ready).map(p => ({
    name: p.nameAr, ready: true, roadId: p.roadId, distM: p.distM,
    sub: (KIND_AR[p.kind] || '') + ' · على ' + p.roadName + (p.distM ? ' · كم ' + (p.distM / 1000).toFixed(1) : ''),
  })));
  section('أسواق ومناطق الشمايتين', SHAMAYATAYN.map(name => {
    const p = findPt(name.replace(' المركز', ''));
    return { name, ready: !!p?.ready, roadId: p?.roadId, distM: p?.distM,
      sub: name.includes('سوق') || ['التربة المركز', 'المنصورة', 'السمسرة', 'الصافية'].includes(name) ? 'سوق تجاري' : 'منطقة بالشمايتين' };
  }));
  section('أحياء ومعالم مدينة تعز', TAIZ_HOODS.map(name => {
    const p = findPt(name.split(' و')[0]);
    return { name, ready: !!p?.ready, roadId: p?.roadId, distM: p?.distM, sub: 'مدينة تعز' };
  }));
  section('مديريات محافظة تعز (23)', TAIZ_DISTRICTS.map(name => {
    const p = findPt(name);
    const reg = (DATA.regions || []).find(r => norm(r.nameAr) === norm(name));
    return { name, ready: !!p?.ready, roadId: p?.roadId, distM: p?.distM,
      sub: reg?.lon ? 'مركز موثق في OSM' : 'مديرية بمحافظة تعز' };
  }));
  if (!wrap.children.length) wrap.innerHTML = '<p class="note">ما لقينا منطقة بهذا الاسم.</p>';
}
$('regionSearch').addEventListener('input', e => renderRegions(e.target.value.trim()));


// ---------- input ----------
const touch = { left: false, right: false, gas: false, brake: false };
function bindTouch(id, key) {
  const el = $(id);
  const on = e => { e.preventDefault(); touch[key] = true; el.classList.add('held'); AudioSys.init(); };
  const off = e => { e.preventDefault(); touch[key] = false; el.classList.remove('held'); };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('contextmenu', e => e.preventDefault());
}
bindTouch('btnLeft', 'left'); bindTouch('btnRight', 'right');
bindTouch('btnGas', 'gas'); bindTouch('btnBrake', 'brake');
let wheelSteer = 0, tiltSteer = 0;
{
  const wheel = $('wheel'); let dragging = false, startA = 0;
  const angleOf = e => { const r = wheel.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
  wheel.addEventListener('pointerdown', e => { dragging = true; startA = angleOf(e); wheel.setPointerCapture(e.pointerId); });
  wheel.addEventListener('pointermove', e => {
    if (!dragging) return;
    let da = angleOf(e) - startA;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    wheelSteer = clamp(-da / 1.5, -1, 1);
    wheel.style.transform = `rotate(${-wheelSteer * 85}deg)`;
  });
  const end = () => { dragging = false; wheelSteer = 0; wheel.style.transform = ''; };
  wheel.addEventListener('pointerup', end); wheel.addEventListener('pointercancel', end);
}
addEventListener('deviceorientation', e => {
  if (prefs.control !== 'tilt' || e.gamma === null) return;
  const landscape = innerWidth > innerHeight;
  tiltSteer = clamp((landscape ? e.beta : e.gamma) / 32, -1, 1) * (landscape ? 1 : 1);
});
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyH' && mode === 'drive') honk();
  if (e.code === 'KeyC' && mode === 'drive') $('btnCam').onclick();
  if (e.code === 'KeyB') $('btnAuto').onclick();
  if (e.code === 'KeyR' && mode === 'drive') { spawnVehicle(Math.max(0, playerD - 30)); showMsg('رجعت للطريق'); }
  if (e.code === 'Escape') setMode(mode === 'drive' ? 'menu' : 'drive');
  if (e.code === 'Enter' && mode === 'menu') $('startBtn').onclick();
});
addEventListener('keyup', e => keys[e.code] = false);

// ---------- camera ----------
function updateCamera(dt, t) {
  if (!vehicleMesh) return;
  const p = vehicleMesh.position;
  if (mode === 'menu') {
    const a = t * .14;
    const target = new THREE.Vector3(p.x + Math.sin(a) * 8.6, p.y + 2.6, p.z + Math.cos(a) * 8.6);
    camera.position.lerp(target, clamp(dt * 2.2, 0, 1));
    camera.lookAt(p.x, p.y + 1.1, p.z);
    return;
  }
  const q = vehicleMesh.quaternion;
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const dims = vehicleMesh.userData.dims;
  if (camMode === 1) {
    const eye = new THREE.Vector3(-dims.w * .22, dims.h * .82, -dims.l * .08).applyQuaternion(q).add(p);
    camera.position.copy(eye);
    const look = eye.clone().addScaledVector(fwd, 30); look.y -= 1.2;
    camera.lookAt(look);
    camera.fov = lerp(camera.fov, 68, dt * 4);
  } else {
    const dist = 6.4 + dims.l * .58 + Math.abs(lastSpeed) * .075;
    const desired = p.clone().addScaledVector(fwd, -dist); desired.y = p.y + 2.35 + dims.h * .38;
    camPos.lerp(desired, clamp(dt * 4.2, 0, 1));
    // keep camera above road surface roughly
    const roadY = world.pointAt(playerD).pos.y;
    camPos.y = Math.max(camPos.y, roadY + 1.6);
    camera.position.copy(camPos);
    camLook.lerp(p.clone().addScaledVector(fwd, 7.5).add(new THREE.Vector3(0, 1.05, 0)), clamp(dt * 7, 0, 1));
    camera.lookAt(camLook);
    camera.fov = lerp(camera.fov, 62 + clamp(Math.abs(lastSpeed) * .32, 0, 13), dt * 3);
  }
  camera.updateProjectionMatrix();
  // headlight follows vehicle
  headlight.position.copy(p).addScaledVector(fwd, dims.l / 2).add(new THREE.Vector3(0, 1, 0));
  headlight.target.position.copy(p).addScaledVector(fwd, 42);
}

// ---------- main loop ----------
let lastT = performance.now(), fpsAcc = 0, fpsN = 0, fpsTimer = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const rawDt = (now - lastT) / 1000; const dt = clamp(rawDt, .001, .08); lastT = now;
  const t = now / 1000;
  fpsAcc += rawDt; fpsN++; fpsTimer += rawDt;
  if (fpsTimer > 1) { $('fps').textContent = Math.round(fpsN / fpsAcc) + ' FPS'; fpsAcc = 0; fpsN = 0; fpsTimer = 0; }
  if (!world) { renderer.render(scene, camera); return; }
  // variable weather
  if (prefs.weather === 'variable') {
    weatherTimer -= dt;
    if (weatherTimer <= 0) {
      weatherTimer = 45 + Math.random() * 50;
      const opts = ['clear', 'clear', 'cloudy', 'fog', 'rain'];
      weatherNow = opts[Math.floor(Math.random() * opts.length)];
      skyConf = applySky();
      if (mode === 'drive') showMsg('الطقس: ' + WEATHERS[weatherNow]);
    }
  }
  if (rain.visible) {
    const arr = rainGeo.attributes.position.array;
    for (let i = 0; i < RAIN_N; i++) {
      arr[i * 3 + 1] -= dt * 34; arr[i * 3] += dt * 4;
      if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = 45;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  world.update(playerD);
  world.updateWalkers(dt, t);
  let speedKmh = 0;
  if (mode === 'drive') {
    // fixed-ish substeps for stable physics
    const steps = dt > .04 ? 3 : dt > .025 ? 2 : 1;
    phys.timestep = clamp(dt / steps, 1 / 240, 1 / 30);
    for (let i = 0; i < steps; i++) speedKmh = stepVehicle(dt / steps);
    updateHUD(speedKmh);
  } else {
    // idle: settle vehicle, slow traffic ambience
    phys.step(); syncMesh();
  }
  updateTraffic(dt);
  updateCamera(dt, t);
  updateSun();
  renderer.render(scene, camera);
}

// ---------- boot ----------
async function boot() {
  try {
    await RAPIER.init();
    if (window.__ROUTES__) DATA = window.__ROUTES__;
    else {
      const res = await fetch('./data/routes.json');
      if (!res.ok) throw new Error('routes.json ' + res.status);
      DATA = await res.json();
    }
    if (!DATA.roads?.length) throw new Error('لا توجد طرق في البيانات');
    weatherNow = prefs.weather === 'variable' ? 'clear' : prefs.weather;
    resize();
    loadRoad(DATA.roads.some(r => r.id === prefs.road) ? prefs.road : DATA.roads[0].id);
    updateGarage(); refreshPanels();
    const src = (DATA.meta?.sources || []).join(' · ');
    $('creditsNote').textContent = 'مصادر البيانات: ' + src + ' — التفاصيل والتراخيص في ملف التقرير المرافق.';
    $('loading').classList.add('hidden');
    $('topbar').classList.remove('hidden');
    setMode('menu');
    requestAnimationFrame(loop);
  } catch (err) {
    $('loadTxt').innerHTML = 'تعذر تحميل اللعبة: ' + err.message +
      '<br>إذا فتحت الملف مباشرة، جرّب نسخة الملف الواحد أو شغّل خادمًا محليًا كما في التعليمات.';
    console.error(err);
  }
}
window.__yemenRoads = { get world() { return world; }, get playerD() { return playerD; },
  get damage() { return damage; }, get mode() { return mode; }, loadRoad, setMode,
  spawnVehicle, honk, prefs, get traffic() { return traffic; }, get renderInfo() { return renderer.info.render; } };
boot();
