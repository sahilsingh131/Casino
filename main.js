import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ============================ TUNABLES ============================
const WIN_CHANCE = 0.25;      // 25% win / 75% lose
const WIN_MULT   = 3;         // a win pays 3x your bet as profit (fair at 25%)
const START_CASH = 10000;
const MILESTONE  = 5000;      // crowd goes wild every +$5,000 profit
const BETS = [100, 500, 1000, 2500, 5000, 'ALL'];
const SYMS = ['🍒', '🍋', '🔔', '⭐', '💎', '7'];
const MAX_SPECTATORS = 26;

// ============================ HELPERS ============================
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const mod = (n, m) => ((n % m) + m) % m;
function angLerp(a, b, t) { let d = mod(b - a + Math.PI, Math.PI * 2) - Math.PI; return a + d * t; }

// ============================ RENDERER ============================
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070512);
scene.fog = new THREE.Fog(0x070512, 30, 90);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.05, 200);
camera.rotation.order = 'YXZ';
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ============================ AUDIO ============================
let ac = null;
function A() { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; }
function tone(f, d, type = 'sine', vol = 0.12, delay = 0, f2 = null) {
  const c = A(), t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + 0.05);
}
function noise(d, freq, vol, type = 'lowpass', delay = 0, q = 1, attack = 0.005) {
  const c = A(), t = c.currentTime + delay, n = Math.floor(c.sampleRate * d);
  const buf = c.createBuffer(1, n, c.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(); s.buffer = buf;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  s.connect(f).connect(g).connect(c.destination); s.start(t);
}
const sfx = {
  tick() { tone(900 + Math.random() * 200, 0.04, 'square', 0.04); },
  stop() { tone(300, 0.12, 'triangle', 0.15, 0, 120); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.25, 'triangle', 0.14, i * 0.09)); },
  lose() { tone(220, 0.35, 'sawtooth', 0.09, 0, 90); },
  cheer(long = 3) {
    for (let i = 0; i < 6; i++) noise(long, 1100 + i * 280, 0.09, 'bandpass', i * 0.12, 2.5, 0.4);
    for (let i = 0; i < 10; i++) tone(rand(300, 700), 0.5, 'sawtooth', 0.025, rand(0, 1.5), rand(500, 900));
  },
  shot() { noise(0.6, 1800, 0.9, 'lowpass', 0, 0.7); noise(0.15, 6000, 0.6, 'highpass', 0); tone(90, 0.4, 'sine', 0.5, 0, 35); },
  gasp() { noise(0.8, 700, 0.12, 'bandpass', 0, 3, 0.3); },
  click() { tone(600, 0.05, 'square', 0.05); },
  shotgun() {
    noise(0.9, 1300, 1.0, 'lowpass', 0, 0.7); noise(0.25, 5500, 0.7, 'highpass', 0); tone(70, 0.7, 'sine', 0.8, 0, 26);
    noise(1.4, 500, 0.35, 'lowpass', 0.12, 0.7, 0.05);
  },
  pumpBack() { noise(0.09, 3500, 0.45, 'highpass'); tone(190, 0.09, 'square', 0.14, 0, 90); },
  pumpFwd() { noise(0.1, 3000, 0.5, 'highpass'); tone(130, 0.12, 'square', 0.18, 0, 60); tone(900, 0.04, 'square', 0.08, 0.06); },
  shellIn() { tone(1500, 0.04, 'square', 0.09); noise(0.06, 4200, 0.25, 'highpass'); tone(260, 0.08, 'triangle', 0.1, 0.03); },
  thud() { tone(120, 0.16, 'sine', 0.4, 0, 45); noise(0.1, 350, 0.3, 'lowpass'); },
};

// ============================ UI ============================
let subTimer = 0;
function say(text, ms = 3600, who = game.speaker || 'Larry') {
  const el = $('sub'); el.innerHTML = `<b>${who}:</b> ${text}`; el.style.display = 'block';
  clearTimeout(subTimer); subTimer = setTimeout(() => el.style.display = 'none', ms);
}
function setPrompt(t) { const p = $('prompt'); if (t) { p.textContent = t; p.style.display = 'block'; } else p.style.display = 'none'; }
function banner(t, ms = 3500) {
  const b = $('banner'); b.textContent = t; b.classList.add('show');
  setTimeout(() => b.classList.remove('show'), ms);
}
function buildBetUI() {
  const box = $('bets'); box.innerHTML = '';
  BETS.forEach((b, i) => {
    const d = document.createElement('div'); d.className = 'chip'; d.dataset.i = i;
    d.innerHTML = (b === 'ALL' ? 'ALL IN' : money(b)) + `<small>[${i + 1}]</small>`;
    d.onclick = () => { game.betIdx = i; sfx.click(); updateHUD(); };
    box.appendChild(d);
  });
  const h = document.createElement('div'); h.id = 'spinhint'; h.textContent = 'SPACE = SPIN'; box.appendChild(h);
  box.style.pointerEvents = 'auto';
}
function curBet() {
  const b = BETS[game.betIdx];
  return b === 'ALL' ? game.balance : Math.min(b, game.balance);
}
function updateHUD() {
  $('bal').textContent = money(game.balance);
  const p = game.balance - START_CASH;
  const pe = $('prof'); pe.textContent = 'Profit: ' + (p >= 0 ? '+' : '-') + money(Math.abs(p)); pe.className = p >= 0 ? 'up' : 'down';
  [...$('bets').querySelectorAll('.chip')].forEach(c => c.classList.toggle('sel', +c.dataset.i === game.betIdx));
}

// ============================ GAME STATE ============================
const game = {
  state: 'loading',   // loading | outside | greeting | leading | arrived | seated | dying | dead
  balance: START_CASH, betIdx: 2, wins: 0, spins: 0, milestones: 0,
  started: false, spinning: false,
};
const player = { pos: V(0, 1.7, 26), yaw: 0, pitch: 0, seated: false, seatT: 0, from: V(), lookYawOff: 0 };
const keys = {};
let tpl = {};            // loaded templates
let machines = [];       // {group, screen, mx, mz, zs, lever}
let seat = null;         // current station (machine stool or table spot)
let idleTexG = null;
const stations = [];
let larry = null;
let spectators = [];
let ambient = [];
const solids = [];       // {x,z,r}

// ============================ BUILD WORLD ============================
function carpetTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#4a0a18'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#c99a2e'; g.lineWidth = 3;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const cx = 64 + i * 128, cy = 64 + j * 128;
    g.beginPath(); g.moveTo(cx, cy - 46); g.lineTo(cx + 46, cy); g.lineTo(cx, cy + 46); g.lineTo(cx - 46, cy); g.closePath(); g.stroke();
    g.fillStyle = '#7a1428'; g.beginPath(); g.arc(cx, cy, 14, 0, 7); g.fill();
    g.fillStyle = '#c99a2e'; g.beginPath(); g.arc(cx, cy, 4, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8; return t;
}
function signTexture(text, color = '#ffd34d', glow = '#ff8a00', w = 1024, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = '#12060c'; g.fillRect(0, 0, w, h);
  g.strokeStyle = glow; g.lineWidth = 10; g.strokeRect(14, 14, w - 28, h - 28);
  g.font = 'bold 120px "Avenir Next", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = glow; g.shadowBlur = 40; g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 6); g.fillText(text, w / 2, h / 2 + 6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function addBox(w, h, d, x, y, z, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.8, metalness: opts.metal ?? 0, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.ei ?? 1 }));
  m.position.set(x, y, z); scene.add(m); return m;
}

function buildWorld() {
  // lights
  scene.add(new THREE.HemisphereLight(0xffe2c0, 0x2a0f20, 1.15));
  const dl = new THREE.DirectionalLight(0xfff0dd, 0.7); dl.position.set(5, 12, 8); scene.add(dl);
  [[-9, -2], [9, -2], [-9, -16], [9, -16], [0, 4], [0, -24]].forEach(([x, z]) => {
    const l = new THREE.PointLight(0xffc67a, 90, 26, 2); l.position.set(x, 6.8, z); scene.add(l);
  });

  // interior floor (z from -30 to 10, x ±24)
  const ct = carpetTexture(); ct.repeat.set(12, 10);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(48, 40), new THREE.MeshStandardMaterial({ map: ct, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -10); scene.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(48, 40), new THREE.MeshStandardMaterial({ color: 0x1a0a14, roughness: 1 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 8, -10); scene.add(ceil);

  // walls
  const wc = 0x2b0f1c;
  addBox(0.4, 8, 40, -24.2, 4, -10, wc); addBox(0.4, 8, 40, 24.2, 4, -10, wc);
  addBox(48.8, 8, 0.4, 0, 4, -30.2, wc);
  addBox(22.1, 8, 0.4, -12.95, 4, 10, wc); addBox(22.1, 8, 0.4, 12.95, 4, 10, wc);   // front wall w/ 3.8m door gap
  addBox(3.8, 3.8, 0.4, 0, 6.1, 10, wc);                                                // lintel
  addBox(48, 0.25, 0.1, 0, 3.0, -29.95, 0xc99a2e, { metal: 0.9, rough: 0.3, emissive: 0x442200 });   // gold trim
  addBox(0.1, 0.25, 40, -23.95, 3.0, -10, 0xc99a2e, { metal: 0.9, rough: 0.3, emissive: 0x442200 });
  addBox(0.1, 0.25, 40, 23.95, 3.0, -10, 0xc99a2e, { metal: 0.9, rough: 0.3, emissive: 0x442200 });
  // back wall neon
  const big = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), new THREE.MeshBasicMaterial({ map: signTexture('LUCKY STRIKE') }));
  big.position.set(0, 5.2, -29.9); scene.add(big);

  // door frame + sign outside
  addBox(0.3, 4.2, 0.6, -1.95, 2.1, 10, 0xc99a2e, { metal: 0.9, rough: 0.3, emissive: 0x553300 });
  addBox(0.3, 4.2, 0.6, 1.95, 2.1, 10, 0xc99a2e, { metal: 0.9, rough: 0.3, emissive: 0x553300 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), new THREE.MeshBasicMaterial({ map: signTexture('LUCKY STRIKE CASINO', '#ff9ab0', '#ff2d55') }));
  sign.position.set(0, 6.4, 10.25); scene.add(sign);
  const sign2 = sign.clone(); sign2.position.z = 9.75; sign2.rotation.y = Math.PI; scene.add(sign2);
  // building facade lights
  for (let i = -5; i <= 5; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.12), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffd34d : 0xff4d6d })); b.position.set(i, 7.9, 10.35); scene.add(b); }

  // outside: street + red carpet
  const street = new THREE.Mesh(new THREE.PlaneGeometry(200, 100), new THREE.MeshStandardMaterial({ color: 0x14121a, roughness: 1 }));
  street.rotation.x = -Math.PI / 2; street.position.set(0, -0.01, 60); scene.add(street);
  const rc = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 20), new THREE.MeshStandardMaterial({ color: 0x9d1030, roughness: 0.9 }));
  rc.rotation.x = -Math.PI / 2; rc.position.set(0, 0.01, 20); scene.add(rc);
  // facade outside walls to extend building look
  addBox(60, 12, 0.5, -34, 6, 10.05, 0x1d0c18); addBox(60, 12, 0.5, 34, 6, 10.05, 0x1d0c18);
  addBox(3.8, 4, 0.5, 0, 10, 10.05, 0x1d0c18);
  for (const sx of [-6, 6, -14, 14]) {            // street lamps
    addBox(0.12, 4.5, 0.12, sx, 2.25, 18, 0x222222);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28), new THREE.MeshBasicMaterial({ color: 0xffe9b0 }));
    lamp.position.set(sx, 4.6, 18); scene.add(lamp);
    const pl = new THREE.PointLight(0xffe0a0, 30, 14, 2); pl.position.set(sx, 4.4, 18); scene.add(pl);
  }
  // stars
  const sp = []; for (let i = 0; i < 400; i++) sp.push(rand(-120, 120), rand(20, 90), rand(-20, 120));
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.4, sizeAttenuation: true })));

  buildCasinoDetails();

  // slot machines: 3 rows x 8, front faces +z
  idleTexG = idleScreenTexture(); const idleTex = idleTexG;
  const rows = [-8, -16, -24];
  const xs = [-14, -10, -6, -2, 2, 6, 10, 14];
  rows.forEach(mz => xs.forEach(mx => {
    const g = tpl.slot.clone(true);
    g.position.set(mx, 0, mz);
    let screen = null, lever = null;
    g.traverse(o => {
      if (o.isMesh && o.material.name === 'ScreenMat') { screen = o; o.material = new THREE.MeshBasicMaterial({ map: idleTex }); }
      if (o.name === 'Lever') lever = o;
    });
    scene.add(g);
    const stool = tpl.stool.clone(true); stool.position.set(mx, 0, mz + 1.0); stool.rotation.y = rand(-0.3, 0.3); scene.add(stool);
    solids.push({ x: mx, z: mz, r: 0.75 }, { x: mx, z: mz + 1.0, r: 0.25 });
    const st = { group: g, screen, lever, mx, mz, zs: mz + 1.0, aisleZ: mz + 2.6, kind: 'slots', label: 'this slot machine', eye: V(mx, 1.4, mz + 1.2), pitch: 0.16, standing: false };
    machines.push(st); stations.push(st);
  }));
}

// ============================ MERGING (perf) ============================
// Collapses the hundreds of tiny Blender meshes into one mesh per material, except for named animated parts.
function mergeStatic(root, keep = []) {
  const keepSet = new Set(keep);
  root.updateMatrixWorld(true);
  const process = (node) => {
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    const groups = new Map(), dead = [];
    const walk = (n) => {
      for (const c of [...n.children]) {
        if (keepSet.has(c.name)) { process(c); continue; }
        walk(c);
        if (c.isMesh) {
          const g = c.geometry.clone();
          g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld));
          for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
          const key = c.material.uuid;
          if (!groups.has(key)) groups.set(key, { mat: c.material, list: [] });
          groups.get(key).list.push(g); dead.push(c);
        }
      }
    };
    walk(node);
    dead.forEach(m => m.parent.remove(m));
    for (const { mat, list } of groups.values()) { const geo = mergeGeometries(list); if (geo) node.add(new THREE.Mesh(geo, mat)); }
  };
  process(root);
  return root;
}

// ============================ PAINTED TEXTURES ============================
function canvasTex(w, h, draw, flip = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.flipY = flip; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const RED_NUMS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const CREAM = '#f3e7c0';
function drawRoulette(g, w, h) {
  g.fillStyle = '#0c6a30'; g.fillRect(0, 0, w, h);
  g.strokeStyle = CREAM; g.lineWidth = 4; g.textAlign = 'center'; g.textBaseline = 'middle';
  const x0 = 90, colW = (w - 90 - 120) / 12, top = 20, rowH = 110;
  g.fillStyle = '#0a7d36'; g.fillRect(10, top, 80, rowH * 3); g.strokeRect(10, top, 80, rowH * 3);
  g.fillStyle = '#fff'; g.font = 'bold 64px sans-serif'; g.fillText('0', 50, top + rowH * 1.5);
  for (let c = 0; c < 12; c++) for (let r = 0; r < 3; r++) {
    const n = c * 3 + (3 - r), x = x0 + c * colW, y = top + r * rowH;
    g.fillStyle = RED_NUMS.has(n) ? '#c1121f' : '#0d0d10'; g.beginPath(); g.moveTo(x + colW / 2, y + 6); g.lineTo(x + colW - 8, y + rowH / 2); g.lineTo(x + colW / 2, y + rowH - 6); g.lineTo(x + 8, y + rowH / 2); g.closePath(); g.fill();
    g.strokeRect(x, y, colW, rowH); g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.fillText(String(n), x + colW / 2, y + rowH / 2 + 2);
  }
  for (let r = 0; r < 3; r++) { const x = x0 + 12 * colW, y = top + r * rowH; g.strokeRect(x, y, 120, rowH); g.fillStyle = CREAM; g.font = 'bold 36px sans-serif'; g.fillText('2 : 1', x + 60, y + rowH / 2); }
  const dw = colW * 4;
  ['1st 12', '2nd 12', '3rd 12'].forEach((t, i) => { const x = x0 + i * dw, y = top + 3 * rowH; g.strokeRect(x, y, dw, 70); g.fillStyle = CREAM; g.font = 'bold 40px sans-serif'; g.fillText(t, x + dw / 2, y + 36); });
  const ow = colW * 2, y2 = top + 3 * rowH + 70;
  ['1-18', 'EVEN', 'R', 'B', 'ODD', '19-36'].forEach((t, i) => {
    const x = x0 + i * ow; g.strokeRect(x, y2, ow, 70);
    if (t === 'R' || t === 'B') { g.fillStyle = t === 'R' ? '#c1121f' : '#0d0d10'; g.beginPath(); g.moveTo(x + ow / 2, y2 + 8); g.lineTo(x + ow / 2 + 40, y2 + 35); g.lineTo(x + ow / 2, y2 + 62); g.lineTo(x + ow / 2 - 40, y2 + 35); g.closePath(); g.fill(); }
    else { g.fillStyle = CREAM; g.font = 'bold 40px sans-serif'; g.fillText(t, x + ow / 2, y2 + 36); }
  });
}
function drawCraps(g, w, h) {
  g.fillStyle = '#0c6a30'; g.fillRect(0, 0, w, h);
  g.strokeStyle = CREAM; g.lineWidth = 4; g.textAlign = 'center'; g.textBaseline = 'middle';
  const box = (x, y, bw, bh, txt, fs = 34) => { g.strokeRect(x, y, bw, bh); g.fillStyle = CREAM; g.font = `bold ${fs}px sans-serif`; g.fillText(txt, x + bw / 2, y + bh / 2 + 2); };
  [[20, 650], [830, 1460]].forEach(([x0, x1]) => {
    const bw = (x1 - x0) / 6;
    ['4', '5', 'SIX', '8', 'NINE', '10'].forEach((t, i) => box(x0 + i * bw, 20, bw, 120, t, t.length > 2 ? 34 : 60));
    box(x0, 150, x1 - x0, 110, 'COME', 70);
    box(x0, 270, x1 - x0, 100, 'FIELD   2 3 4 9 10 11 12', 38);
    box(x0, 380, x1 - x0, 60, "DON'T PASS BAR", 30);
    g.lineWidth = 10; g.strokeRect(x0 - 8, 450, x1 - x0 + 16, 62); g.lineWidth = 4; g.fillStyle = CREAM; g.font = 'bold 40px sans-serif'; g.fillText('PASS LINE', (x0 + x1) / 2, 482);
  });
  ['ANY 7', 'HARD 6', 'HARD 8', 'ANY CRAPS'].forEach((t, i) => box(660, 20 + i * 105, 160, 100, t, 30));
}
function arcText(g, text, cx, cy, r, step) {
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const phi = (i - (n - 1) / 2) * step;
    g.save(); g.translate(cx + r * Math.sin(phi), cy + r * Math.cos(phi)); g.rotate(-phi); g.fillText(text[i], 0, 0); g.restore();
  }
}
function drawBlackjack(g, w, h) {
  g.clearRect(0, 0, w, h);
  const X = x => (x + 1.45) / 2.9 * w, Y = y => (0.3 - y) / 1.7 * h, S = w / 2.9;
  g.strokeStyle = CREAM; g.lineWidth = 5; g.fillStyle = CREAM; g.textAlign = 'center'; g.textBaseline = 'middle';
  [1.32, 0.92].forEach(R => { g.beginPath(); for (let i = 0; i <= 50; i++) { const a = Math.PI + Math.PI * i / 50; const px = X(R * Math.cos(a)), py = Y(R * Math.sin(a)); i ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke(); });
  for (let i = 0; i < 7; i++) {
    const a = Math.PI + Math.PI * (i + 0.5) / 7, x = 1.12 * Math.cos(a), y = 1.12 * Math.sin(a);
    g.beginPath(); g.arc(X(x), Y(y), 0.1 * S, 0, 7); g.stroke();
  }
  g.font = `bold ${0.075 * S}px sans-serif`; arcText(g, 'BLACKJACK PAYS 3 TO 2', X(0), Y(0.05), 0.66 * S, 0.095);
  g.font = `bold ${0.05 * S}px sans-serif`; arcText(g, 'INSURANCE PAYS 2 TO 1', X(0), Y(0.05), 0.47 * S, 0.085);
  g.font = `bold ${0.05 * S}px sans-serif`; g.fillText('DEALER MUST DRAW TO 16 AND STAND ON ALL 17s', X(0), Y(0.22));
}
const WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
function drawWheel(g, w) {
  const c = w / 2, n = 37; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#4a210e'; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
  g.fillStyle = '#d9a42a'; g.beginPath(); g.arc(c, c, c * 0.95, 0, 7); g.fill();
  g.fillStyle = '#2a1208'; g.beginPath(); g.arc(c, c, c * 0.93, 0, 7); g.fill();
  for (let i = 0; i < n; i++) {
    const a0 = i / n * Math.PI * 2 - Math.PI / 2 - Math.PI / n, a1 = a0 + Math.PI * 2 / n, num = WHEEL_ORDER[i];
    g.fillStyle = num === 0 ? '#0a8a3a' : RED_NUMS.has(num) ? '#c1121f' : '#0d0d10';
    g.beginPath(); g.arc(c, c, c * 0.78, a0, a1); g.arc(c, c, c * 0.56, a1, a0, true); g.closePath(); g.fill();
    g.strokeStyle = '#d9a42a'; g.lineWidth = 3; g.stroke();
    const am = (a0 + a1) / 2; g.save(); g.translate(c + c * 0.86 * Math.cos(am), c + c * 0.86 * Math.sin(am)); g.rotate(am + Math.PI / 2);
    g.fillStyle = '#fff'; g.font = `bold ${c * 0.075}px sans-serif`; g.fillText(String(num), 0, 0); g.restore();
  }
  const gr = g.createRadialGradient(c, c, 0, c, c, c * 0.55); gr.addColorStop(0, '#fff2b0'); gr.addColorStop(0.35, '#d9a42a'); gr.addColorStop(1, '#6b4a10');
  g.fillStyle = gr; g.beginPath(); g.arc(c, c, c * 0.55, 0, 7); g.fill();
  g.strokeStyle = '#3a2408'; g.lineWidth = 6; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.beginPath(); g.moveTo(c, c); g.lineTo(c + c * 0.55 * Math.cos(a), c + c * 0.55 * Math.sin(a)); g.stroke(); }
}
function drawPainting(g, w, h, sym, color) {
  g.fillStyle = '#10050a'; g.fillRect(0, 0, w, h);
  const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.6); gr.addColorStop(0, '#3a0d1c'); gr.addColorStop(1, '#10050a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#d9a42a'; g.lineWidth = 6; g.strokeRect(24, 24, w - 48, h - 48);
  g.fillStyle = color; g.font = `${h * 0.62}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = color; g.shadowBlur = 30; g.fillText(sym, w / 2, h / 2 + 10);
}
function drawMarble(g, w, h) {
  g.fillStyle = '#ece6da'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(${90 + Math.random() * 60},${90 + Math.random() * 60},${100 + Math.random() * 60},${0.08 + Math.random() * 0.18})`; g.lineWidth = 1 + Math.random() * 3;
    g.beginPath(); let x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y);
    for (let k = 0; k < 4; k++) { x += (Math.random() - 0.4) * 160; y += (Math.random() - 0.5) * 160; g.quadraticCurveTo(x + rand(-60, 60), y + rand(-60, 60), x, y); } g.stroke();
  }
  g.strokeStyle = 'rgba(80,70,60,.35)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
}

// ============================ CASINO DECOR + TABLES ============================
const decor = { wheels: [], dice: [] };
let tableNpcs = [];
function applyPaints() {
  const maps = { LayoutRoulette: canvasTex(1250, 500, drawRoulette), LayoutCraps: canvasTex(1480, 520, drawCraps), LayoutBlackjack: canvasTex(1000, 586, drawBlackjack) };
  const wheelMap = canvasTex(1024, 1024, drawWheel);
  for (const key of ['roulette', 'craps', 'blackjack']) tpl[key].traverse(o => {
    if (!o.isMesh) return;
    if (maps[o.name]) o.material = new THREE.MeshStandardMaterial({ map: maps[o.name], roughness: 0.85, transparent: o.name === 'LayoutBlackjack', polygonOffset: true, polygonOffsetFactor: -2 });
    if (o.material.name === 'WheelMat') o.material = new THREE.MeshStandardMaterial({ map: wheelMap, roughness: 0.35, metalness: 0.15 });
  });
}
function dealerOpts() { return { suit: 0x0a0a0c, tie: 0x8a0a1a, vest: 0x111111, shirt: 0xffffff }; }
function placeTable(key, x, z, rotY, cfg) {
  const grp = new THREE.Group(), t = tpl[key].clone(true); grp.add(t); grp.position.set(x, 0, z); grp.rotation.y = rotY; scene.add(grp);
  const c = Math.cos(rotY), s = Math.sin(rotY), L2W = (lx, lz) => V(x + lx * c + lz * s, 0, z - lx * s + lz * c);
  const wheel = t.getObjectByName('Wheel'), ball = t.getObjectByName('Ball');
  if (wheel) decor.wheels.push({ wheel, ball, sp: rand(0.5, 0.9) });
  const d1 = t.getObjectByName('Die1'), d2 = t.getObjectByName('Die2');
  if (d1) decor.dice.push({ d: [d1, d2], base: [d1.position.clone(), d2.position.clone()], t: rand(1, 6), roll: 0 });
  (cfg.solids || []).forEach(([lx, lz, r]) => { const p = L2W(lx, lz); solids.push({ x: p.x, z: p.z, r }); });
  (cfg.dealers || []).forEach(([lx, lz]) => {
    const n = makeNpc(dealerOpts()); const p = L2W(lx, lz); n.g.position.copy(p); n.face = L2W(lx, lz + 4); n.cheerT = rand(8, 25); tableNpcs.push(n);
  });
  (cfg.players || []).forEach(([lx, lz]) => {
    const n = makeNpc(); const p = L2W(lx, lz); n.g.position.copy(p); n.face = L2W(lx * 0.4, lz - 4); n.cheerT = rand(5, 20); tableNpcs.push(n);
  });
  if (cfg.free) {
    const p = L2W(cfg.free[0], cfg.free[1]);
    stations.push({ kind: key, label: { roulette: 'roulette', craps: 'craps', blackjack: 'blackjack' }[key], mx: p.x, mz: z, zs: p.z, aisleZ: p.z + 1.6, eye: V(p.x, 1.55, p.z), pitch: key === 'blackjack' ? -0.62 : -0.5, standing: true,
      wheel: wheel ? decor.wheels[decor.wheels.length - 1] : null, dice: d1 ? decor.dice[decor.dice.length - 1] : null });
  }
  return grp;
}
function buildCasinoDetails() {
  // marble runner down the middle aisle
  const mt = canvasTex(512, 512, drawMarble, true); mt.wrapS = mt.wrapT = THREE.RepeatWrapping; mt.repeat.set(1, 11);
  const run = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 40), new THREE.MeshStandardMaterial({ map: mt, roughness: 0.25, metalness: 0.1 }));
  run.rotation.x = -Math.PI / 2; run.position.set(0, 0.012, -10); scene.add(run);
  [-1.85, 1.85].forEach(x => addBox(0.1, 0.02, 40, x, 0.02, -10, 0xd9a42a, { metal: 0.9, rough: 0.25, emissive: 0x442200 }));

  // pillars + chandeliers
  [-22, 22].forEach(x => [6, -4, -14, -24].forEach(z => { const p = tpl.pillar.clone(true); p.position.set(x, 0, z); scene.add(p); solids.push({ x, z, r: 0.55 }); }));
  [[-9, -2], [9, -2], [-9, -16], [9, -16], [0, 4], [0, -24], [-12, 3], [12, 3], [0, -10]].forEach(([x, z]) => {
    const c = tpl.chandelier.clone(true); c.position.set(x, 6.55, z); c.scale.setScalar(1.35); scene.add(c);
  });

  // coffered ceiling + downlights + wainscot
  const wood = 0x2a1008;
  for (let x = -24; x <= 24; x += 8) { addBox(0.5, 0.35, 40, x, 7.82, -10, wood, { rough: 0.4 }); addBox(0.55, 0.04, 40, x, 7.63, -10, 0xd9a42a, { metal: 0.9, rough: 0.3, emissive: 0x332200 }); }
  for (let z = -30; z <= 10; z += 8) { addBox(48, 0.35, 0.5, 0, 7.82, z, wood, { rough: 0.4 }); addBox(48, 0.04, 0.55, 0, 7.63, z, 0xd9a42a, { metal: 0.9, rough: 0.3, emissive: 0x332200 }); }
  const dl = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16), new THREE.MeshBasicMaterial({ color: 0xfff2c8 }), 30);
  let di = 0; const mtx = new THREE.Matrix4();
  [-20, -12, -4, 4, 12, 20].forEach(x => [6, -2, -10, -18, -26].forEach(z => { mtx.makeTranslation(x, 7.95, z); dl.setMatrixAt(di++, mtx); })); scene.add(dl);
  addBox(0.15, 3, 40, -24.05, 1.5, -10, 0x3a160a, { rough: 0.35 }); addBox(0.15, 3, 40, 24.05, 1.5, -10, 0x3a160a, { rough: 0.35 }); addBox(48, 3, 0.15, 0, 1.5, -30.05, 0x3a160a, { rough: 0.35 });

  // paintings + sconces
  const suits = [['♠', '#f3e7c0'], ['♥', '#ff4d6d'], ['♦', '#ff4d6d'], ['♣', '#f3e7c0']];
  let si = 0;
  [[-1, 1], [-1, -9], [-1, -19], [1, 1], [1, -9], [1, -19]].forEach(([side, z]) => {
    const [sym, col] = suits[si++ % 4], tex = canvasTex(256, 320, (g, w, h) => drawPainting(g, w, h, sym, col), true);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.5), new THREE.MeshBasicMaterial({ map: tex })); p.position.set(side * 23.9, 4.6, z); p.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2; scene.add(p);
    addBox(0.08, 2.7, 2.2, side * 23.93, 4.6, z, 0xd9a42a, { metal: 0.9, rough: 0.3, emissive: 0x442200 });
  });
  [-10.5, 10.5].forEach((x, i) => {
    const [sym, col] = suits[i + 1], tex = canvasTex(256, 320, (g, w, h) => drawPainting(g, w, h, sym, col), true);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.0), new THREE.MeshBasicMaterial({ map: tex })); p.position.set(x, 4.8, -29.9); scene.add(p);
    addBox(2.6, 3.2, 0.08, x, 4.8, -29.95, 0xd9a42a, { metal: 0.9, rough: 0.3, emissive: 0x442200 });
  });
  for (const side of [-1, 1]) [6, -4, -14, -24].forEach(z => {
    addBox(0.2, 0.5, 0.25, side * 23.85, 3.6, z, 0xd9a42a, { metal: 0.9, rough: 0.25, emissive: 0x663300 });
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd98a })); b.position.set(side * 23.7, 3.95, z); scene.add(b);
  });

  // gaming tables with dealers and players
  const arc = [210, 240, 270, 300, 330].map(d => [1.95 * Math.cos(d * Math.PI / 180), -1.95 * Math.sin(d * Math.PI / 180)]);
  const longSolids = [-1.7, -0.85, 0, 0.85, 1.7].map(x => [x, 0, 1.0]);
  placeTable('craps', -16, 3, 0, { solids: longSolids, dealers: [[-0.9, -1.15], [0.9, -1.15]], players: [[-1.4, 1.15], [-0.45, 1.15], [1.6, 1.15]], free: [0.6, 1.15] });
  placeTable('roulette', -8, 3, 0, { solids: longSolids, dealers: [[-0.9, -0.95]], players: [[0.9, 1.0], [1.7, 1.0]], free: [-0.2, 1.0] });
  placeTable('blackjack', 8, 3, 0, { solids: [[0, 0, 1.55], [0, -0.5, 1.2]], dealers: [[0, -0.65]], players: arc.filter((_, i) => i !== 2), free: [0, 1.95] });
  placeTable('roulette', 16, 3, 0, { solids: longSolids, dealers: [[-0.9, -0.95]], players: [[0.2, 1.0], [1.9, 1.0]], free: [1.05, 1.0] });
  placeTable('craps', 17, -27.4, 0, { solids: longSolids, dealers: [[-0.9, -1.15], [0.9, -1.15]], players: [[-1.5, 1.15], [-0.5, 1.15], [1.5, 1.15]], free: [0.6, 1.15] });

  // bar with bartender
  const bar = tpl.bar.clone(true); bar.position.set(-16, 0, -27); scene.add(bar);
  [-2.8, -2.0, -1.2, -0.4, 0.4, 1.2, 2.0, 2.8].forEach(lx => solids.push({ x: -16 + lx, z: -27, r: 0.85 }));
  [-2.2, -0.9, 0.6, 1.9].forEach(lx => { const st = tpl.stool.clone(true); st.position.set(-16 + lx, 0, -27 + 1.0); scene.add(st); });
  const bt = makeNpc(dealerOpts()); bt.g.position.set(-14.4, 0, -27 - 0.9); bt.face = V(-14.4, 0, -20); bt.cheerT = 12; tableNpcs.push(bt);
  [[-17.4, 1.5], [-15.2, 1.5]].forEach(([x, dz]) => { const n = makeNpc(); n.g.position.set(x, 0, -27 + dz); n.face = V(x, 0, -27); n.cheerT = rand(6, 20); tableNpcs.push(n); });

  // plants + velvet rope entrance
  [[-3.4, 8.6], [3.4, 8.6], [-21, 8.5], [21, 8.5], [-21.5, -28.8], [21.5, -28.8]].forEach(([x, z]) => { const p = tpl.plant.clone(true); p.position.set(x, 0, z); p.scale.setScalar(1.3); scene.add(p); solids.push({ x, z, r: 0.45 }); });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x9d1030, roughness: 0.6 });
  [-2.1, 2.1].forEach(x => {
    const zs = [12, 15, 18, 21, 24, 27];
    zs.forEach((z, i) => {
      const s = tpl.stanchion.clone(true); s.position.set(x, 0, z); scene.add(s);
      if (i < zs.length - 1) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 3, 6), ropeMat); r.rotation.x = Math.PI / 2; r.position.set(x, 0.88, z + 1.5); scene.add(r); }
    });
  });
}
function animateDecor(dt, time) {
  decor.wheels.forEach(w => { if (w.manual) return; w.wheel.rotation.y += dt * w.sp; if (w.ball) w.ball.rotation.y -= dt * 2.4; });
  decor.dice.forEach(d => {
    d.t -= dt;
    if (d.t < 0) { d.t = rand(5, 10); d.roll = 1; }
    if (d.roll > 0) {
      d.roll = Math.max(0, d.roll - dt * 1.4);
      const k = d.roll, h = Math.sin(k * Math.PI) * 0.35;
      d.d.forEach((die, i) => { die.position.y = d.base[i].y + h; die.rotation.set(k * 9 + i, k * 7, k * 5 + i * 2); });
    }
  });
  const quiet = game.state === 'dying' || game.state === 'dead';
  tableNpcs.concat(ambient).forEach(n => {
    n.cheerT = (n.cheerT ?? rand(5, 20)) - dt;
    if (n.cheerT < 0) { n.cheerT = rand(10, 30); if (!quiet && n.cheer <= 0) n.cheer = rand(1.0, 1.8); }
  });
}

// ============================ SLOT SCREEN ============================
function drawReels(ctx, w, h, p, msg, msgColor) {
  ctx.fillStyle = '#0b0618'; ctx.fillRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, 46); g.addColorStop(0, '#ff3b5c'); g.addColorStop(1, '#a00f2a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#ffe27a'; ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('★ LUCKY STRIKE 777 ★', w / 2, 24);
  const rw = 138, gap = 14, top = 58, rh = 190, x0 = (w - (rw * 3 + gap * 2)) / 2;
  for (let r = 0; r < 3; r++) {
    const x = x0 + r * (rw + gap);
    ctx.save(); ctx.beginPath(); ctx.rect(x, top, rw, rh); ctx.clip();
    ctx.fillStyle = '#fdf6e3'; ctx.fillRect(x, top, rw, rh);
    const cell = 72, cy = top + rh / 2;
    ctx.font = '60px "Apple Color Emoji","Segoe UI Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const pr = p[r];
    for (let i = Math.floor(pr) - 2; i <= Math.ceil(pr) + 2; i++) {
      const s = SYMS[mod(i, SYMS.length)], y = cy + (pr - i) * cell;
      if (s === '7') { ctx.fillStyle = '#d4162a'; ctx.font = 'bold 72px Georgia,serif'; ctx.fillText('7', x + rw / 2, y + 4); ctx.font = '60px "Apple Color Emoji",sans-serif'; }
      else ctx.fillText(s, x + rw / 2, y + 4);
    }
    const sh = ctx.createLinearGradient(0, top, 0, top + rh);
    sh.addColorStop(0, 'rgba(0,0,0,.55)'); sh.addColorStop(.3, 'rgba(0,0,0,0)'); sh.addColorStop(.7, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = sh; ctx.fillRect(x, top, rw, rh);
    ctx.restore();
    ctx.strokeStyle = '#c99a2e'; ctx.lineWidth = 4; ctx.strokeRect(x, top, rw, rh);
  }
  ctx.strokeStyle = 'rgba(255,40,70,.85)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x0 - 6, top + rh / 2); ctx.lineTo(w - x0 + 6, top + rh / 2); ctx.stroke();
  ctx.fillStyle = msgColor || '#ffe27a'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(msg || '', w / 2, top + rh + 34);
}
function idleScreenTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  drawReels(c.getContext('2d'), 512, 320, [0, 1, 2].map(i => 5 + i * 0.0), 'INSERT COIN', '#ffe27a');
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const reels = {
  canvas: null, ctx: null, tex: null, p: [0, 0, 0], target: [0, 0, 0], stopAt: [1.1, 1.7, 2.3], t: 0, stopped: [true, true, true],
  spinning: false, msg: 'PLACE YOUR BET', color: '#ffe27a', onDone: null, tickAcc: 0,
  init() {
    this.canvas = document.createElement('canvas'); this.canvas.width = 512; this.canvas.height = 320; this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.flipY = false; this.tex.colorSpace = THREE.SRGBColorSpace; this.draw();
  },
  draw() { drawReels(this.ctx, 512, 320, this.p, this.msg, this.color); this.tex.needsUpdate = true; },
  spin(result, cb) { this.target = result; this.t = 0; this.stopped = [false, false, false]; this.spinning = true; this.onDone = cb; this.msg = 'SPINNING...'; this.color = '#fff'; this.tgt = [null, null, null]; },
  update(dt) {
    if (!this.spinning) return;
    this.t += dt; this.tickAcc += dt;
    for (let i = 0; i < 3; i++) {
      if (this.stopped[i]) continue;
      if (this.t < this.stopAt[i]) this.p[i] += dt * 16;
      else {
        if (this.tgt[i] === null) { let b = Math.ceil(this.p[i]) + 1; while (mod(b, SYMS.length) !== this.target[i]) b++; this.tgt[i] = b; }
        this.p[i] += (this.tgt[i] - this.p[i]) * Math.min(1, dt * 9);
        if (Math.abs(this.tgt[i] - this.p[i]) < 0.02) { this.p[i] = this.tgt[i]; this.stopped[i] = true; sfx.stop(); }
      }
    }
    if (this.tickAcc > 0.07) { this.tickAcc = 0; sfx.tick(); }
    this.draw();
    if (this.stopped.every(Boolean)) { this.spinning = false; this.p = this.p.map(v => mod(v, SYMS.length)); this.onDone && this.onDone(); }
  },
};

// ============================ PEOPLE ============================
const SUITS = [0x1c3d7a, 0x7a1c3d, 0x2f6b3a, 0x6b4a1c, 0x5b2d82, 0x1c6b6b, 0xaa3b2b, 0x333333, 0xd9a441];
const SKINS = [0xf0c8a0, 0xd9a073, 0xb87a52, 0x8a5a3a, 0x5c3a24];
const HAIRS = [0x0a0604, 0x3b2314, 0x7a4a1c, 0xc9a050, 0x777777, 0x8a1c1c];
function makePerson(o = {}, key = 'person') {
  const wrap = new THREE.Group();
  const p = tpl[key].clone(true); wrap.add(p);
  const mats = {};
  p.traverse(m => { if (m.isMesh) { const n = m.material.name; if (!mats[n]) mats[n] = m.material.clone(); m.material = mats[n]; } });
  const parts = {}; p.traverse(m => parts[m.name] = m);
  if (mats.Suit) mats.Suit.color.set(o.suit ?? 0x08080a);
  if (mats.Tie) mats.Tie.color.set(o.tie ?? 0xb30d14);
  if (mats.Shirt) mats.Shirt.color.set(o.shirt ?? 0xf2f2f5);
  if (mats.Skin) mats.Skin.color.set(o.skin ?? 0xd9a073);
  if (mats.Hair) mats.Hair.color.set(o.hair ?? 0x0a0604);
  if (mats.Vest) mats.Vest.color.set(o.vest ?? 0x5a0a1a);
  wrap.scale.setScalar(o.scale ?? 1);
  const gunParts = ['Shotgun'].map(k => parts[k]).filter(Boolean);
  gunParts.forEach(gp => gp.visible = false);
  const n = {
    g: wrap, parts, gunParts, path: [], speed: o.speed ?? 2.2, face: null, cheer: 0, aim: false, phase: Math.random() * 6.28,
    onArrive: null, hold: false, moving: false, watch: null, walkT: 0,
  };
  return n;
}
function makeNpc(over = {}) {
  const n = makePerson({
    suit: pick(SUITS), tie: pick(SUITS), vest: pick(SUITS), shirt: pick([0xffffff, 0xffd1dc, 0xcfe8ff, 0xfff2a8]),
    skin: pick(SKINS), hair: pick(HAIRS), scale: rand(0.92, 1.07), speed: rand(2.0, 2.8), ...over,
  });
  scene.add(n.g); return n;
}
function updatePerson(n, dt, time) {
  const g = n.g; let moving = false;
  if (n.path.length && !n.hold) {
    const t = n.path[0], dx = t.x - g.position.x, dz = t.z - g.position.z, d = Math.hypot(dx, dz);
    if (d < 0.12) { n.path.shift(); if (!n.path.length && n.onArrive) { const cb = n.onArrive; n.onArrive = null; cb(); } }
    else {
      const s = Math.min(d, n.speed * dt);
      g.position.x += dx / d * s; g.position.z += dz / d * s;
      g.rotation.y = angLerp(g.rotation.y, Math.atan2(dx, dz), Math.min(1, dt * 8)); moving = true;
    }
  }
  if (!moving && n.face) {
    const dx = n.face.x - g.position.x, dz = n.face.z - g.position.z;
    g.rotation.y = angLerp(g.rotation.y, Math.atan2(dx, dz), Math.min(1, dt * 6));
  }
  if (n.poseOn) { if (n.tgt) stepPose(n, dt); return; }
  const P = n.parts, lerpX = (o, v, k = 12) => o.rotation.x += (v - o.rotation.x) * Math.min(1, dt * k);
  if (n.cheer > 0) {
    n.cheer -= dt; const w = time * 11 + n.phase;
    g.position.y = Math.abs(Math.sin(w)) * 0.22 * (g.scale.y);
    if (!n.armsLocked) { lerpX(P.ArmL, -Math.PI + Math.sin(w * 1.3) * 0.35); lerpX(P.ArmR, -Math.PI + Math.cos(w * 1.3) * 0.35); }
    lerpX(P.LegL, 0); lerpX(P.LegR, 0);
  } else if (moving) {
    n.walkT += dt * 9; const s = Math.sin(n.walkT) * 0.6;
    if (n.limp) { g.position.y = Math.abs(Math.sin(n.walkT)) * 0.05; lerpX(P.LegL, -s * 0.9); lerpX(P.LegR, s * 0.2); } else { g.position.y = 0; lerpX(P.LegL, s); lerpX(P.LegR, -s); }
    if (!n.armsLocked) { lerpX(P.ArmL, -s * 0.7); lerpX(P.ArmR, s * 0.7); }
  } else {
    g.position.y = 0; lerpX(P.LegL, 0); lerpX(P.LegR, 0);
    if (!n.armsLocked) { lerpX(P.ArmL, Math.sin(time * 1.5 + n.phase) * 0.05); lerpX(P.ArmR, Math.sin(time * 1.5 + n.phase) * 0.05); }
  }
}

// ============================ CROWD ============================
function ringSlot(i) {
  const ring = Math.floor(i / 7), k = i % 7;
  const a = (k - 3) / 3 * 1.1 + (ring % 2 ? 0.12 : 0), r = 1.95 + ring * 0.85;
  return V(seat.mx + r * Math.sin(a), 0, seat.zs + 0.2 + r * Math.cos(a));
}
function spawnSpectator() {
  if (spectators.length >= MAX_SPECTATORS || !seat) return;
  const n = makeNpc();
  n.g.position.set(rand(-1, 1), 0, 13 + rand(0, 2)); n.g.rotation.y = Math.PI;
  const slot = ringSlot(spectators.length);
  n.path = [V(0, 0, 8), V(0, 0, seat.aisleZ), V(slot.x, 0, seat.aisleZ), slot];
  n.face = V(seat.mx, 0, seat.mz); n.phase = Math.random() * 6;
  spectators.push(n);
}
function everyoneCheer(sec) {
  spectators.forEach(n => n.cheer = sec + rand(0, 0.8));
  ambient.concat(tableNpcs).forEach(n => n.cheer = Math.max(n.cheer, sec * 0.6));
  if (larry && !larry.aim) larry.cheer = 0;
}

// confetti
let confetti = null;
function burstConfetti() {
  if (confetti) scene.remove(confetti.pts);
  const N = 500, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), vel = [];
  const cols = [0xff3b5c, 0xffd34d, 0x4dd2ff, 0x7dff6b, 0xd36bff].map(c => new THREE.Color(c));
  for (let i = 0; i < N; i++) {
    pos.set([seat.mx + rand(-2.5, 2.5), 4.5 + rand(0, 2), seat.zs + rand(-1, 4)], i * 3);
    const c = pick(cols); col.set([c.r, c.g, c.b], i * 3); vel.push(V(rand(-0.6, 0.6), -rand(0.8, 2.2), rand(-0.6, 0.6)));
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.12, vertexColors: true }));
  scene.add(pts); confetti = { pts, vel, life: 7 };
}
function updateConfetti(dt) {
  if (!confetti) return; confetti.life -= dt;
  const a = confetti.pts.geometry.attributes.position;
  for (let i = 0; i < confetti.vel.length; i++) {
    const v = confetti.vel[i]; a.array[i * 3] += v.x * dt; a.array[i * 3 + 1] += v.y * dt; a.array[i * 3 + 2] += v.z * dt;
    if (a.array[i * 3 + 1] < 0.05) a.array[i * 3 + 1] = 0.05;
  }
  a.needsUpdate = true;
  if (confetti.life <= 0) { scene.remove(confetti.pts); confetti = null; }
}

// ============================ GAME FLOW ============================
function startGame() {
  game.started = true; game.state = 'outside';
  $('start').style.display = 'none';
  A(); buildBetUI(); $('odds').style.display = 'block';
  $('payout').textContent = `Win pays ${WIN_MULT}x your bet`;
  setPrompt('Walk into the casino  [W]');
  lockPointer();
}

function pickMachine() {
  seat = pick(machines);
  // ambient gamblers at a few other machines
  const others = machines.filter(m => m !== seat && Math.abs(m.mx - seat.mx) > 4.5 || (m !== seat && m.mz !== seat.mz));
  for (let i = 0; i < 7; i++) {
    const m = others.splice(Math.floor(Math.random() * others.length), 1)[0]; if (!m) break;
    const n = makeNpc(); n.g.position.set(m.mx + rand(-0.1, 0.1), 0, m.zs + 0.5); n.face = V(m.mx, 0, m.mz); n.phase = Math.random() * 6; ambient.push(n);
  }
}

function larryLeads() {
  if (game.state !== 'greeting') return;
  game.state = 'leading';
  pickMachine();
  const standX = seat.mx + 1.35, standZ = seat.zs + 0.2;
  larry.face = null;
  larry.path = [V(0, 0, seat.aisleZ), V(standX, 0, seat.aisleZ), V(standX, 0, standZ)];
  larry.onArrive = () => {
    game.state = 'arrived'; larry.face = V(seat.mx, 0, seat.zs);
    say('This is your machine. Sit and make me some money <i>(press E)</i>. Or try the tables — walk up and press E.', 7000);
  };
  setPrompt('');
}

function trySit() {
  if (!['arrived', 'leading', 'greeting'].includes(game.state)) return;
  const st = nearestStation();
  if (!st) { say('Walk up to a stool at a machine, or an open spot at a table.', 3000); return; }
  if (game.state !== 'arrived') {   // you ignored Larry and picked your own seat
    game.state = 'arrived'; larry.path = []; larry.onArrive = null; larry.hold = false; if (!seat) pickMachine();
  }
  if (st !== seat) { clearCrowd(); seat = st; larryGoTo(st); }
  else if (Math.hypot(larry.g.position.x - (st.mx + 1.35), larry.g.position.z - st.zs) > 4) larryGoTo(st);
  game.state = 'seated'; player.seated = true; player.seatT = 0; player.from.copy(player.pos);
  player.yaw = 0; player.pitch = seat.pitch;
  if (seat.kind === 'slots') { seat.screen.material.map = reels.tex; seat.screen.material.needsUpdate = true; reels.msg = 'PLACE YOUR BET'; reels.draw(); }
  $('stats').style.display = 'block'; $('bets').style.display = 'flex'; updateHUD(); setPrompt('');
  larry.face = V(seat.mx, 0, seat.zs);
  enterGame(seat.kind);
  const tip = { slots: 'Press <b>SPACE</b> to spin. Win chance is 25%... <i>good luck.</i>', roulette: 'Pick a bet with <b>A/D</b>, press <b>SPACE</b> to spin.', blackjack: 'Press <b>SPACE</b> to deal. Hit, stand or double.', craps: 'Pick Pass, Don\'t Pass or Field, then <b>SPACE</b> to roll.' }[seat.kind];
  say(game.hasSat ? tip : `You've got ${money(START_CASH)}. ${tip}`, 5000); game.hasSat = true;
}
function standUp() {
  if (game.state !== 'seated') return;
  if (!canStand()) { say('Finish your bet first, friend.', 2200); return; }
  game.state = 'arrived'; player.seated = false;
  if (seat.kind === 'slots') { player.pos.set(seat.mx - 0.9, 1.7, seat.zs + 0.7); seat.screen.material.map = idleTexG; }
  else player.pos.set(seat.mx, 1.7, seat.zs + 0.95);
  player.pitch = 0; player.yaw = 0;
  $('bets').style.display = 'none'; showPanel(''); $('odds').innerHTML = ODDS.slots; setPrompt('');
}

function spin() {
  if (game.state !== 'seated' || seat.kind !== 'slots' || game.spinning || game.balance <= 0) return;
  game.spinning = true; game.bet = curBet(); game.spins++;
  const win = Math.random() < WIN_CHANCE;
  let res;
  if (win) { const s = Math.floor(Math.random() * SYMS.length); res = [s, s, s]; }
  else do { res = [0, 0, 0].map(() => Math.floor(Math.random() * SYMS.length)); } while (res[0] === res[1] && res[1] === res[2]);
  game.pendingWin = win;
  seat.lever && (seat.lever.userData.pull = 1);
  reels.spin(res, onSpinDone);
}
function onSpinDone() {
  game.spinning = false;
  if (game.pendingWin) {
    const gain = game.bet * WIN_MULT; game.balance += gain; game.wins++;
    reels.msg = 'WIN +' + money(gain); reels.color = '#6bff8a'; reels.draw(); sfx.win();
    settle(gain, game.bet);
  } else {
    game.balance -= game.bet;
    reels.msg = 'LOSE -' + money(game.bet); reels.color = '#ff6b6b'; reels.draw(); sfx.lose();
    settle(-game.bet, game.bet);
  }
}

// ============================ TABLE GAMES (roulette / blackjack / craps) ============================
const HINTS = { slots: 'SPACE = SPIN', roulette: 'SPACE = SPIN WHEEL', blackjack: 'SPACE = DEAL', craps: 'SPACE = ROLL' };
const ODDS = {
  slots: `WIN CHANCE 25%<br>LOSE CHANCE 75%<br>Win pays ${WIN_MULT}x your bet`,
  roulette: 'EUROPEAN ROULETTE<br>0 beats every outside bet<br>Single number pays 35:1',
  blackjack: 'BLACKJACK pays 3:2<br>Dealer stands on 17<br>Double down allowed',
  craps: 'PASS / DON\'T PASS pay 1:1<br>FIELD pays 1:1<br>(2 pays 2:1, 12 pays 3:1)',
};
function showPanel(html) { const p = $('gpanel'); p.innerHTML = html; p.style.display = html ? 'block' : 'none'; }
function nearestStation(maxD = 2.3) {
  let best = null, bd = maxD;
  for (const s of stations) { const d = Math.hypot(player.pos.x - s.mx, player.pos.z - s.zs); if (d < bd) { bd = d; best = s; } }
  return best;
}
function clampBet() { if (game.betIdx < 5 && BETS[game.betIdx] > game.balance) { game.betIdx = BETS.findIndex(b => b !== 'ALL' && b <= game.balance); if (game.betIdx < 0) game.betIdx = 0; } }
function clearCrowd() { spectators.forEach(n => scene.remove(n.g)); spectators.length = 0; }
function larryGoTo(st) {
  if (larry.poseOn) return;
  const tx = st.mx + 1.35, tz = st.zs + (st.standing ? 0.45 : 0.2), L = larry.g.position;
  larry.hold = false; larry.onArrive = null; larry.path = [V(0, 0, L.z), V(0, 0, tz), V(tx, 0, tz)];
}
function enterGame(kind) {
  $('odds').innerHTML = ODDS[kind]; $('spinhint').textContent = HINTS[kind];
  if (kind === 'roulette') renderRoulette(); else if (kind === 'blackjack') renderBJ(); else if (kind === 'craps') renderCraps(); else showPanel('');
}
function pendingStake() { return roul.busy || bj.phase === 'play' || bj.phase === 'dealer' || crap.bet > 0 || game.spinning; }
const WIN_LINES = ['Lady Luck likes you.', 'Beginner\'s luck... enjoy it.', 'Ha! Do that again.', 'Look at that. People are watching.', 'Keep going. The house is nervous.'];
const LOSE_LINES = ['Ooh. Unlucky.', 'The house always wins, friend.', 'Careful now...', 'Don\'t look at me. I just work here.', 'Try again. It\'ll turn around.'];
function winEffects(bet) {
  const add = 1 + (bet >= 2500 ? 1 : 0) + (bet >= 5000 ? 1 : 0);
  for (let i = 0; i < add; i++) setTimeout(spawnSpectator, i * 700);
  everyoneCheer(1.2); if (spectators.length) sfx.cheer(1.2);
  if (Math.random() < 0.6) say(pick(WIN_LINES), 2800);
  const profit = game.balance - START_CASH;
  while (profit >= (game.milestones + 1) * MILESTONE) {
    game.milestones++;
    const total = game.milestones * MILESTONE;
    for (let i = 0; i < 4; i++) spawnSpectator();
    setTimeout(() => { everyoneCheer(7); sfx.cheer(5); burstConfetti(); banner(`+${money(total)} PROFIT!`, 4500); say('THE CROWD GOES WILD!', 4000, 'Crowd'); }, 700);
  }
}
function loseEffects() { if (Math.random() < 0.5) say(game.balance < 1500 ? 'Running low... don\'t disappoint me.' : pick(LOSE_LINES), 2800); }
// delta = net profit (negative = loss). Stake was already taken from / returned to the balance by the caller.
function settle(delta, stake) {
  if (delta > 0) winEffects(stake); else if (delta < 0 && game.balance > 0) loseEffects();
  clampBet(); updateHUD();
  if (game.balance <= 0 && !pendingStake()) { game.balance = 0; updateHUD(); setTimeout(die, 1200); }
}
sfx.dice = () => { for (let i = 0; i < 7; i++) { tone(280 + Math.random() * 300, 0.03, 'square', 0.05, i * 0.08); noise(0.05, 2500, 0.12, 'bandpass', i * 0.08); } };
sfx.ball = () => tone(1800, 0.03, 'sine', 0.05);
function canStand() { return !pendingStake(); }

// ---------- ROULETTE ----------
const roul = { type: 0, num: 17, busy: false, last: null, anim: null };
const ROUL_TYPES = [['RED', 1], ['BLACK', 1], ['ODD', 1], ['EVEN', 1], ['1-18', 1], ['19-36', 1], ['1ST 12', 2], ['2ND 12', 2], ['3RD 12', 2], ['NUMBER', 35]];
const numCls = n => n === 0 ? 'green' : RED_NUMS.has(n) ? 'red' : 'black';
function roulWins(type, n) {
  if (type === 9) return n === roul.num;
  if (n === 0) return false;
  return [RED_NUMS.has(n), !RED_NUMS.has(n), n % 2 === 1, n % 2 === 0, n <= 18, n >= 19, n <= 12, n > 12 && n <= 24, n > 24][type];
}
function renderRoulette() {
  const btns = ROUL_TYPES.map((r, i) => `<button class="gb ${i === roul.type ? 'sel' : ''}" data-act="rtype" data-val="${i}">${r[0]}${i === 9 ? ' ' + roul.num : ''}</button>`).join('');
  const last = roul.last === null ? '' : `<div class="res ${numCls(roul.last)}">${roul.last}</div>`;
  showPanel(`<div class="gt">ROULETTE<small>[A/D] bet type · [W/S] pick number · [SPACE] spin</small></div><div class="gbtns">${btns}</div>${roul.busy ? '<div class="msg">No more bets...</div>' : last}`);
}
function rouletteSpin() {
  if (roul.busy || game.balance <= 0) return;
  const bet = curBet(); if (bet <= 0) return;
  roul.busy = true; game.balance -= bet; game.bet = bet; game.spins++; updateHUD();
  const result = Math.floor(Math.random() * 37), w = seat.wheel;
  if (w) {
    const am = WHEEL_ORDER.indexOf(result) / 37 * Math.PI * 2 - Math.PI / 2;   // pocket angle on the wheel texture
    const ws = w.wheel.rotation.y, bs = w.ball.rotation.y, bf = bs - Math.PI * 2 * (6 + Math.floor(Math.random() * 2));
    let wf = am + bf; wf += Math.ceil((ws + Math.PI * 4 - wf) / (Math.PI * 2)) * Math.PI * 2;   // ball ends exactly over the winning pocket
    w.manual = true; roul.anim = { t: 0, T: 5, ws, wf, bs, bf, w, result, bet, tk: 0 };
  } else roul.anim = { t: 0, T: 2, result, bet, w: null, tk: 0 };
  renderRoulette();
}
function updateRoulette(dt) {
  const a = roul.anim; if (!a) return;
  a.t += dt; const x = Math.min(1, a.t / a.T), e = 1 - Math.pow(1 - x, 3);
  if (a.w) { a.w.wheel.rotation.y = a.ws + (a.wf - a.ws) * e; a.w.ball.rotation.y = a.bs + (a.bf - a.bs) * e; }
  a.tk -= dt; if (x < 0.92 && a.tk <= 0) { sfx.ball(); a.tk = 0.04 + x * 0.3; }
  if (x >= 1) { roul.anim = null; const w = a.w; setTimeout(() => { if (w) w.manual = false; }, 3000); finishRoulette(a.result, a.bet); }
}
function finishRoulette(n, bet) {
  roul.busy = false; roul.last = n;
  const mult = ROUL_TYPES[roul.type][1];
  if (roulWins(roul.type, n)) { game.balance += bet * (1 + mult); game.wins++; sfx.win(); renderRoulette(); settle(bet * mult, bet); }
  else { sfx.lose(); renderRoulette(); settle(-bet, bet); }
}

// ---------- BLACKJACK ----------
const bj = { phase: 'bet', deck: [], p: [], d: [], bet: 0, msg: '', hide: true };
const SUITSYM = ['♠', '♥', '♦', '♣'], RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
function newDeck() { const d = []; for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) d.push({ r, s }); for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; }
const cardVal = c => c.r === 0 ? 11 : Math.min(10, c.r + 1);
function handVal(h) { let t = 0, a = 0; h.forEach(c => { t += cardVal(c); if (c.r === 0) a++; }); while (t > 21 && a > 0) { t -= 10; a--; } return t; }
const isBJ = h => h.length === 2 && handVal(h) === 21;
const cardHTML = (c, hidden) => hidden ? '<span class="card back"></span>' : `<span class="card ${c.s === 1 || c.s === 2 ? 'red' : ''}">${RANKS[c.r]}<b>${SUITSYM[c.s]}</b></span>`;
function renderBJ() {
  const play = bj.phase === 'play';
  const dh = bj.d.map((c, i) => cardHTML(c, bj.hide && i === 1)).join(''), ph = bj.p.map(c => cardHTML(c)).join('');
  const dv = bj.d.length ? (bj.hide ? cardVal(bj.d[0]) : handVal(bj.d)) : '', pv = bj.p.length ? handVal(bj.p) : '';
  const btns = play
    ? `<button class="gb" data-act="hit">HIT [H]</button><button class="gb" data-act="stand">STAND [S]</button><button class="gb" data-act="double" ${bj.p.length === 2 && game.balance >= bj.bet ? '' : 'disabled'}>DOUBLE [D]</button>`
    : `<button class="gb sel" data-act="deal" ${bj.phase === 'dealer' ? 'disabled' : ''}>DEAL [SPACE]</button>`;
  showPanel(`<div class="gt">BLACKJACK<small>[H] hit · [S] stand · [D] double · [SPACE] deal</small></div>
    ${bj.d.length ? `<div class="hand">DEALER ${dv}<br>${dh}</div><div class="hand">YOU ${pv}${bj.bet ? ' · bet ' + money(bj.bet) : ''}<br>${ph}</div>` : '<div class="hand">Pick a bet and deal.</div>'}
    <div class="msg">${bj.msg}</div><div class="gbtns">${btns}</div>`);
}
function bjDeal() {
  if (bj.phase === 'play' || bj.phase === 'dealer' || game.balance <= 0) return;
  const bet = curBet(); if (bet <= 0) return;
  game.balance -= bet; game.bet = bet; bj.bet = bet; game.spins++; updateHUD();
  bj.deck = newDeck(); bj.p = [bj.deck.pop(), bj.deck.pop()]; bj.d = [bj.deck.pop(), bj.deck.pop()]; bj.phase = 'play'; bj.msg = ''; bj.hide = true; sfx.click();
  if (isBJ(bj.p) || isBJ(bj.d)) bjFinish(); else renderBJ();
}
function bjHit() { if (bj.phase !== 'play') return; bj.p.push(bj.deck.pop()); sfx.click(); if (handVal(bj.p) >= 21) bjStand(); else renderBJ(); }
function bjDouble() { if (bj.phase !== 'play' || bj.p.length !== 2 || game.balance < bj.bet) return; game.balance -= bj.bet; bj.bet *= 2; updateHUD(); bj.p.push(bj.deck.pop()); bjStand(); }
function bjStand() {
  if (bj.phase !== 'play') return;
  bj.phase = 'dealer'; bj.hide = false; renderBJ();
  const step = () => { if (handVal(bj.p) <= 21 && handVal(bj.d) < 17) { bj.d.push(bj.deck.pop()); sfx.click(); renderBJ(); setTimeout(step, 650); } else bjFinish(); };
  setTimeout(step, 650);
}
function bjFinish() {
  bj.phase = 'done'; bj.hide = false;
  const pv = handVal(bj.p), dv = handVal(bj.d), bet = bj.bet; let delta, msg;
  if (isBJ(bj.p) && !isBJ(bj.d)) { game.balance += bet * 2.5; delta = bet * 1.5; msg = 'BLACKJACK! +' + money(delta); }
  else if (isBJ(bj.d) && !isBJ(bj.p)) { delta = -bet; msg = 'Dealer has blackjack'; }
  else if (pv > 21) { delta = -bet; msg = 'BUST -' + money(bet); }
  else if (dv > 21 || pv > dv) { game.balance += bet * 2; delta = bet; msg = 'YOU WIN +' + money(bet); }
  else if (pv === dv) { game.balance += bet; delta = 0; msg = 'PUSH'; }
  else { delta = -bet; msg = 'Dealer wins -' + money(bet); }
  bj.msg = msg; if (delta > 0) { game.wins++; sfx.win(); } else if (delta < 0) sfx.lose();
  renderBJ(); settle(delta, bet);
}

// ---------- CRAPS ----------
const crap = { type: 0, point: null, bet: 0, btype: 0, busy: false, dice: [0, 0], msg: '' };
const CRAP_TYPES = ['PASS LINE', 'DON\'T PASS', 'FIELD'];
function renderCraps() {
  const locked = crap.bet > 0 || crap.busy;
  const btns = CRAP_TYPES.map((t, i) => `<button class="gb ${i === (crap.bet > 0 ? crap.btype : crap.type) ? 'sel' : ''}" data-act="ctype" data-val="${i}" ${locked ? 'disabled' : ''}>${t}</button>`).join('');
  const dice = crap.dice[0] ? `<div><span class="die">${crap.dice[0]}</span><span class="die">${crap.dice[1]}</span></div>` : '';
  showPanel(`<div class="gt">CRAPS<small>[A/D] bet type · [SPACE] roll the dice</small></div><div class="gbtns">${btns}</div>${dice}
    <div class="hand">${crap.point ? 'POINT IS <b>' + crap.point + '</b> · ' + money(crap.bet) + ' on the ' + CRAP_TYPES[crap.btype] : (crap.bet ? '' : 'Come-out roll')}</div><div class="msg">${crap.msg}</div>`);
}
function crapsRoll() {
  if (crap.busy) return;
  if (crap.bet === 0) {
    if (game.balance <= 0) return; const bet = curBet(); if (bet <= 0) return;
    game.balance -= bet; crap.bet = bet; crap.btype = crap.type; game.bet = bet; game.spins++; updateHUD();
  }
  crap.busy = true; crap.msg = 'Rolling...';
  const d1 = 1 + Math.floor(Math.random() * 6), d2 = 1 + Math.floor(Math.random() * 6); crap.dice = [0, 0];
  if (seat.dice) { seat.dice.roll = 1; seat.dice.t = rand(6, 10); }
  sfx.dice(); renderCraps();
  setTimeout(() => { crap.dice = [d1, d2]; resolveCraps(d1 + d2); }, 1000);
}
function resolveCraps(s) {
  crap.busy = false; const t = crap.btype, bet = crap.bet; let out = null;   // out: number = win multiplier, 'lose', 'push'
  if (t === 2) out = [3, 4, 9, 10, 11].includes(s) ? 1 : s === 2 ? 2 : s === 12 ? 3 : 'lose';
  else if (t === 0) {
    if (crap.point === null) { if (s === 7 || s === 11) out = 1; else if ([2, 3, 12].includes(s)) out = 'lose'; else crap.point = s; }
    else if (s === crap.point) out = 1; else if (s === 7) out = 'lose';
  } else {
    if (crap.point === null) { if (s === 2 || s === 3) out = 1; else if (s === 12) out = 'push'; else if (s === 7 || s === 11) out = 'lose'; else crap.point = s; }
    else if (s === 7) out = 1; else if (s === crap.point) out = 'lose';
  }
  if (out === null) { crap.msg = `Rolled ${s}. Keep rolling!`; sfx.click(); renderCraps(); return; }
  crap.bet = 0; crap.point = null;
  if (out === 'lose') { crap.msg = `Rolled ${s}. LOSE -${money(bet)}`; sfx.lose(); renderCraps(); settle(-bet, bet); }
  else if (out === 'push') { game.balance += bet; crap.msg = `Rolled ${s}. PUSH`; renderCraps(); settle(0, bet); }
  else { game.balance += bet * (1 + out); game.wins++; crap.msg = `Rolled ${s}. WIN +${money(bet * out)}`; sfx.win(); renderCraps(); settle(bet * out, bet); }
}

// ---------- dispatch ----------
function primaryAction() {
  if (game.state !== 'seated') return;
  ({ slots: spin, roulette: rouletteSpin, blackjack: bjDeal, craps: crapsRoll })[seat.kind]?.();
}
function gameKey(code) {
  const k = seat.kind;
  if (k === 'roulette' && !roul.busy) {
    if (code === 'KeyA') { roul.type = mod(roul.type - 1, 10); renderRoulette(); }
    if (code === 'KeyD') { roul.type = mod(roul.type + 1, 10); renderRoulette(); }
    if (code === 'KeyW' && roul.type === 9) { roul.num = (roul.num + 1) % 37; renderRoulette(); }
    if (code === 'KeyS' && roul.type === 9) { roul.num = mod(roul.num - 1, 37); renderRoulette(); }
  } else if (k === 'blackjack') {
    if (code === 'KeyH') bjHit(); if (code === 'KeyS') bjStand(); if (code === 'KeyD') bjDouble();
  } else if (k === 'craps' && crap.bet === 0 && !crap.busy) {
    if (code === 'KeyA') { crap.type = mod(crap.type - 1, 3); renderCraps(); }
    if (code === 'KeyD') { crap.type = mod(crap.type + 1, 3); renderCraps(); }
  }
}
$('gpanel').onclick = e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; const v = +b.dataset.val;
  ({ rtype: () => { if (!roul.busy) { roul.type = v; renderRoulette(); } }, hit: bjHit, stand: bjStand, double: bjDouble, deal: bjDeal, ctype: () => { crap.type = v; renderCraps(); } })[b.dataset.act]?.();
};

// ============================ DEATH SEQUENCE (3rd person, shotgun, gore) ============================
const death = { baseY: -0.3, on: false, t: 0, ev: [], i: 0, avatar: null, head: null, stump: null, shake: 0, fall: -1, tp: null, dir: V(-1, 0, 0), flash: null };
let blood = null, shell = null;
const POSE = { low: { pos: V(-0.05, 1.0, 0.3), pitch: 0.3 }, reload: { pos: V(-0.05, 1.2, 0.4), pitch: -0.75 }, aim: { pos: V(-0.1, 1.24, 0.34), pitch: -0.05 } };

function bloodTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.translate(128, 128);
  for (let i = 0; i < 9; i++) {
    const a = rand(0, 6.28), d = rand(20, 85), r = rand(8, 30);
    g.fillStyle = `rgba(${rand(110, 150) | 0},0,0,${rand(0.75, 0.95)})`; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, 7); g.fill();
    g.lineWidth = r * 0.5; g.strokeStyle = 'rgba(120,0,0,.85)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * d, Math.sin(a) * d); g.stroke();
  }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 60); gr.addColorStop(0, 'rgba(110,0,0,1)'); gr.addColorStop(0.8, 'rgba(130,0,0,.9)'); gr.addColorStop(1, 'rgba(130,0,0,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 60, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function initBlood() {
  if (blood) return;
  const N = 420, pos = new Float32Array(N * 3).fill(-100), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xb00505, size: 0.08, sizeAttenuation: true })); pts.frustumCulled = false; scene.add(pts);
  const tex = bloodTexture(), MAXD = 260;
  const dec = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), MAXD);
  dec.count = 0; dec.frustumCulled = false; scene.add(dec);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  pool.rotation.x = -Math.PI / 2; pool.visible = false; scene.add(pool);
  blood = { N, pts, vel: Array.from({ length: N }, () => V(0, 0, 0)), alive: new Array(N).fill(false), next: 0, dec, MAXD, di: 0, pool, poolS: 0, poolMax: 1.7, emit: 0, emitPos: V(), emitDir: V() };
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s3 = new THREE.Vector3(), _p3 = new THREE.Vector3();
function addDecal(x, z, s) {
  _e.set(-Math.PI / 2, 0, Math.random() * 6.28); _q.setFromEuler(_e); _s3.set(s, s * rand(0.7, 1.3), 1); _p3.set(x, 0.035 + Math.random() * 0.003, z);
  _m4.compose(_p3, _q, _s3); blood.dec.setMatrixAt(blood.di % blood.MAXD, _m4);
  blood.di++; blood.dec.count = Math.min(blood.di, blood.MAXD); blood.dec.instanceMatrix.needsUpdate = true;
}
function spawnBlood(pos, dir, spread, speed) {
  const b = blood, i = b.next; b.next = (b.next + 1) % b.N; b.alive[i] = true;
  b.pts.geometry.attributes.position.setXYZ(i, pos.x, pos.y, pos.z);
  b.vel[i].set(dir.x * speed + rand(-spread, spread), rand(1.2, 4.4), dir.z * speed + rand(-spread, spread));
}
function updateBlood(dt) {
  if (!blood) return;
  const b = blood, p = b.pts.geometry.attributes.position;
  if (b.emit > 0) { b.emit -= dt; const n = Math.ceil(300 * dt * Math.min(1, b.emit / 0.8 + 0.15)); for (let k = 0; k < n; k++) spawnBlood(b.emitPos, b.emitDir, 0.9, rand(0.4, 2.6)); }
  for (let i = 0; i < b.N; i++) if (b.alive[i]) {
    const v = b.vel[i]; v.y -= 9.8 * dt;
    const x = p.getX(i) + v.x * dt, y = p.getY(i) + v.y * dt, z = p.getZ(i) + v.z * dt;
    if (y < 0.03) { b.alive[i] = false; p.setXYZ(i, 0, -100, 0); if (Math.random() < 0.6) addDecal(x, z, rand(0.07, 0.3)); }
    else p.setXYZ(i, x, y, z);
  }
  p.needsUpdate = true;
  if (b.pool.visible && b.poolS < b.poolMax) { b.poolS = Math.min(b.poolMax, b.poolS + dt * 0.3); b.pool.scale.set(b.poolS, b.poolS * 0.85, 1); }
}
function screenBlood() {
  const c = $('bloodfx'); c.width = innerWidth; c.height = innerHeight; const g = c.getContext('2d');
  for (let i = 0; i < 18; i++) {
    const x = rand(0, c.width), y = rand(0, c.height * 0.8), r = rand(30, 130), gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(120,0,0,.92)'); gr.addColorStop(0.7, 'rgba(140,0,0,.75)'); gr.addColorStop(1, 'rgba(140,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.strokeStyle = 'rgba(130,0,0,.8)'; g.lineWidth = rand(4, 9); g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rand(-6, 6), y + rand(60, 260)); g.stroke();
  }
  c.style.opacity = 1; setTimeout(() => c.style.opacity = 0.75, 500);
}

function setupLarryRig() {
  const P = larry.parts;
  P.HeadGroup.rotation.set(0.06, -0.14, 0.14);   // dopey head tilt
  larry.rig = { on: false, pos: POSE.low.pos.clone(), tPos: POSE.low.pos.clone(), pitch: POSE.low.pitch, tPitch: POSE.low.pitch, dip: 0, tDip: 0, pump: 0, tPump: 0, pump0: P.Pump.position.z, pumpY: P.Pump.position.y };
  shell = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.07, 8), new THREE.MeshStandardMaterial({ color: 0xcc1111, roughness: 0.4 }));
  shell.rotation.x = Math.PI / 2; shell.visible = false; larry.g.children[0].add(shell);
}
const _aimV = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);
function aimArm(arm, target) {
  _aimV.copy(target).sub(arm.position); const d = _aimV.length();
  arm.quaternion.setFromUnitVectors(_down, _aimV.divideScalar(d)); arm.scale.set(1, THREE.MathUtils.clamp(d / 0.65, 0.5, 1.7), 1);
}
function updateRig(dt) {
  const r = larry && larry.rig; if (!r || !r.on) return;
  const P = larry.parts, k = Math.min(1, dt * 6);
  r.pos.lerp(r.tPos, k); r.pitch += (r.tPitch - r.pitch) * k;
  r.dip += (r.tDip - r.dip) * Math.min(1, dt * 12); r.pump += (r.tPump - r.pump) * Math.min(1, dt * 18);
  const G = P.Shotgun; G.position.copy(r.pos); G.rotation.set(r.pitch, 0, 0); G.updateMatrix();
  P.Pump.position.z = r.pump0 - r.pump;
  const tr = V(0, -0.11 * r.dip, 0.1 * r.dip).applyMatrix4(G.matrix);          // right hand: grip -> loading port
  const tl = V(0, r.pumpY - 0.045, r.pump0 - r.pump).applyMatrix4(G.matrix);   // left hand follows the pump
  aimArm(P.ArmR, tr); aimArm(P.ArmL, tl);
  shell.visible = r.dip > 0.35; shell.position.copy(tr).add(_p3.set(0, 0.045, 0.03));
}

// ============================ DEATH DIRECTOR ============================
// ---------- pose system (drives any person via named poses) ----------
const POSE0 = { aLx: 0, aLz: 0, aRx: 0, aRz: 0, lLx: 0, lLz: 0, lRx: 0, lRz: 0, lean: 0, twist: 0, side: 0, y: 0 };
const PZ = {
  stand: {}, sit: { lLx: -1.45, lRx: -1.45, aLx: -1.0, aRx: -1.0 }, standTable: { aLx: -0.7, aRx: -0.7 },
  limp: { aLx: 0.12, aRx: 0.12, aLz: -0.1, aRz: 0.1, lean: 0.1, lLx: 0.08, lRx: -0.08 },
  dead: { side: -1.45, aLx: 0.5, aRx: -0.2, lLx: 0.1, lRx: -0.1 },
  guard: { aLx: -1.25, aLz: -0.3, aRx: -1.15, aRz: 0.3, lLx: 0.3, lRx: -0.35, lean: 0.1 },
  windR: { aLx: -1.1, aLz: -0.3, aRx: 0.6, aRz: 0.4, lLx: 0.35, lRx: -0.4, lean: -0.15, twist: 0.5 },
  punchR: { aLx: -1.0, aLz: -0.4, aRx: -1.57, aRz: 0, lLx: -0.4, lRx: 0.45, lean: 0.45, twist: -0.5 },
  windK: { aLx: -0.9, aLz: -0.7, aRx: -0.9, aRz: 0.7, lLx: 0.5, lRx: 0.9, lean: -0.3 },
  kick: { aLx: -0.5, aLz: -1.0, aRx: -0.5, aRz: 1.0, lLx: 0.1, lRx: -1.55, lean: -0.35 },
  crouch: { aLx: -1.0, aRx: -1.0, aLz: -0.3, aRz: 0.3, lean: 0.6, y: -0.18, lLx: -0.5, lRx: -0.5 },
  upper: { aRx: -2.9, aRz: 0.1, aLx: -0.6, lean: 0.25, y: 0.12, lLx: 0.4, lRx: -0.3 },
  hurt: { aLx: 0.8, aLz: -0.8, aRx: 0.8, aRz: 0.8, lean: -0.55, lLx: 0.35, lRx: -0.3 },
  flail: { aLx: -2.7, aLz: -0.6, aRx: -2.4, aRz: 0.6, lean: -0.9, lLx: -0.7, lRx: 0.5 },
  ko: { lean: -1.5, aLx: 0.3, aLz: -0.9, aRx: 0.3, aRz: 0.9, lLx: 0.2, lRx: -0.2, y: 0.14 },
  grab: { aLx: -1.45, aLz: 0.15, aRx: -1.45, aRz: -0.15, lean: 0.35, lLx: 0.3, lRx: -0.3 },
  lift: { aLx: -2.9, aLz: 0.1, aRx: -2.9, aRz: -0.1, lean: -0.1, lLx: 0.2, lRx: -0.2 },
  slam: { aLx: -0.3, aRx: -0.3, lean: 0.7, lLx: 0.3, lRx: -0.3 },
  knee: { aLx: -1.0, aRx: -1.4, aLz: -0.3, aRz: 0.2, lLx: 0.1, lRx: -1.6, lean: 0.2 },
  stomp: { aLx: -0.6, aRx: -0.6, aLz: -0.7, aRz: 0.7, lRx: -1.2, lLx: 0.3, lean: 0.25 },
  victory: { aLx: -2.9, aRx: -2.9, aLz: -0.3, aRz: 0.3, y: 0.08 },
  tie: { aRx: -2.0, aRz: -0.4, lean: 0.05 },
  hang: { aLx: 0.15, aRx: 0.15, aLz: -0.15, aRz: 0.15, lean: 0.12, lLx: 0.1, lRx: -0.05 },
};
function setPose(n, pose, k = 12) {
  n.tgt = Object.assign({}, POSE0, typeof pose === 'string' ? PZ[pose] : pose); n.k = k;
  if (!n.cur) n.cur = Object.assign({}, n.tgt);
}
function stepPose(n, dt) {
  const c = n.cur, t = n.tgt, f = Math.min(1, dt * n.k);
  for (const key in t) c[key] += (t[key] - c[key]) * f;
  const P = n.parts, p = n.g.children[0];
  if (!(n.reach && n.reach.L) && !n.noArmL) { P.ArmL.rotation.set(c.aLx, 0, c.aLz); P.ArmL.scale.set(1, 1, 1); }
  if (!(n.reach && n.reach.R) && !n.noArmR) { P.ArmR.rotation.set(c.aRx, 0, c.aRz); P.ArmR.scale.set(1, 1, 1); }
  P.LegL.rotation.set(c.lLx, 0, c.lLz); P.LegR.rotation.set(c.lRx, 0, c.lRz);
  p.rotation.set(c.lean, c.twist, c.side); n.g.position.y = (n.baseY || 0) + c.y + (n.extraY || 0);
}
const _rt = new THREE.Vector3();
function setReach(n, L, R) { n.reach = { L, R }; }
function clearReach(n) { n.reach = null; n.parts.ArmL.scale.set(1, 1, 1); n.parts.ArmR.scale.set(1, 1, 1); }
function applyReach(n) {
  if (!n.reach) return; n.g.updateMatrixWorld(true);
  for (const s of ['L', 'R']) { const t = n.reach[s]; if (t) aimArm(n.parts['Arm' + s], n.g.worldToLocal(_rt.copy(t))); }
}
function resetPerson(n) {   // hand a person back to normal ambient animation
  clearReach(n); n.poseOn = false; n.armsLocked = false; n.cur = null; n.tgt = null; n.extraY = 0; n.g.position.y = 0;
  n.g.children[0].rotation.set(0, 0, 0); n.g.rotation.x = 0; n.g.rotation.z = 0;
}
const avP = (x, y, z) => death.avatar.g.children[0].localToWorld(V(x, y, z));
const lP = (x, y, z) => larry.g.children[0].localToWorld(V(x, y, z));
function moveTo(n, x, z, dur, arc = 0) { death.tweens = death.tweens.filter(t => t.n !== n); death.tweens.push({ n, x0: n.g.position.x, z0: n.g.position.z, x1: x, z1: z, t: 0, dur, arc }); }
const dAt = (t, f) => death.ev.push([death.t + t, f]);
function setCam(pos, look, k = 3) { death.cam = { pos, look, k }; }
function setCine(on) { $('cine').classList.toggle('on', on); $('vig').classList.toggle('on', on); renderer.domElement.style.filter = on ? 'contrast(1.08) saturate(1.18)' : ''; }

// ---------- slow motion ----------
const sl = { t: 0, scale: 1 };
function slowmo(scale, dur) { sl.scale = scale; sl.t = dur; }

// ---------- impact effects: sparks, shock rings, flashes, shaking machines ----------
const fx = { sp: null, V: [], life: [], N: 500, next: 0, rings: [], flashes: [], shakes: [] };
function initFX() {
  if (fx.sp) return;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fx.N * 3).fill(-100), 3));
  fx.sp = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffd36a, size: 0.075, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  fx.sp.frustumCulled = false; scene.add(fx.sp);
  for (let i = 0; i < fx.N; i++) { fx.V.push(V(0, 0, 0)); fx.life.push(0); }
}
function sparkBurst(pos, n = 40, speed = 5) {
  const p = fx.sp.geometry.attributes.position;
  for (let k = 0; k < n; k++) { const i = fx.next; fx.next = (i + 1) % fx.N; p.setXYZ(i, pos.x, pos.y, pos.z); fx.V[i].set(rand(-1, 1), rand(-0.2, 1.2), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.4, 1)); fx.life[i] = rand(0.3, 0.9); }
}
function ring(pos, size = 1, color = 0xffe0a0) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.position.copy(pos); m.lookAt(camera.position); scene.add(m); fx.rings.push({ m, t: 0, size });
}
function flashAt(pos, size = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.position.copy(pos); scene.add(m); fx.flashes.push({ m, t: 0, size });
}
function impact(pos, power = 1, big = false) {
  sparkBurst(pos, 25 * power, 3 + power * 3); ring(pos, power); flashAt(pos, power);
  death.shake = Math.max(death.shake, 0.3 * power); big ? sfx.slam() : sfx.punch();
}
function spurt(pos, n = 40, dir = V(0, 0, 0)) { initBlood(); for (let i = 0; i < n; i++) spawnBlood(pos, dir, 1.3, rand(0.5, 3)); }
function updateFX(dt) {
  if (!fx.sp) return;
  const p = fx.sp.geometry.attributes.position;
  for (let i = 0; i < fx.N; i++) if (fx.life[i] > 0) {
    fx.life[i] -= dt; const v = fx.V[i]; v.y -= 9.8 * dt;
    p.setXYZ(i, p.getX(i) + v.x * dt, Math.max(0.03, p.getY(i) + v.y * dt), p.getZ(i) + v.z * dt);
    if (fx.life[i] <= 0) p.setXYZ(i, 0, -100, 0);
  }
  p.needsUpdate = true;
  fx.rings = fx.rings.filter(r => { r.t += dt; const u = r.t / 0.5; r.m.scale.setScalar(0.3 + u * 2.4 * r.size); r.m.material.opacity = 0.8 * (1 - u); if (u >= 1) { scene.remove(r.m); return false; } return true; });
  fx.flashes = fx.flashes.filter(f => { f.t += dt; const u = f.t / 0.18; f.m.scale.setScalar(f.size * (0.5 + u * 1.5)); f.m.material.opacity = 0.95 * (1 - u); if (u >= 1) { scene.remove(f.m); return false; } return true; });
  fx.shakes = fx.shakes.filter(s => { s.t -= dt; const k = Math.max(0, s.t) / s.dur; s.m.group.position.x = s.x + rand(-1, 1) * 0.04 * k; s.m.group.position.z = s.z + rand(-1, 1) * 0.04 * k; if (s.t <= 0) { s.m.group.position.x = s.x; s.m.group.position.z = s.z; return false; } return true; });
}
let crackTex = null;
function crackMachineNear(pos) {
  let best = null, bd = 3.2; for (const m of machines) { const d = Math.hypot(m.mx - pos.x, m.mz - pos.z); if (d < bd) { bd = d; best = m; } }
  if (!best) return;
  if (!crackTex) crackTex = canvasTex(512, 320, (g, w, h) => {
    g.fillStyle = '#05050a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#d8e4ff'; g.lineWidth = 3;
    for (let i = 0; i < 26; i++) { g.beginPath(); g.moveTo(w * 0.5, h * 0.5); let x = w * 0.5, y = h * 0.5; for (let k = 0; k < 5; k++) { x += rand(-90, 90); y += rand(-60, 60); g.lineTo(x, y); } g.stroke(); }
    g.fillStyle = '#ff3b3b'; g.font = 'bold 44px monospace'; g.textAlign = 'center'; g.fillText('ERROR', w / 2, h / 2);
  });
  best.screen.material.map = crackTex; best.screen.material.needsUpdate = true;
  fx.shakes.push({ m: best, t: 0.9, dur: 0.9, x: best.group.position.x, z: best.group.position.z }); sparkBurst(V(best.mx, 1.7, best.mz + 0.4), 70, 5);
}
// extra sounds
sfx.swoosh = () => noise(0.18, 2600, 0.25, 'bandpass', 0, 1.5, 0.08);
sfx.slam = () => { noise(0.55, 320, 0.9, 'lowpass'); tone(60, 0.55, 'sine', 0.8, 0, 24); };
sfx.punch = () => { noise(0.12, 950, 0.8, 'lowpass'); tone(115, 0.16, 'sine', 0.6, 0, 45); };
sfx.crack = () => { noise(0.06, 5200, 0.6, 'highpass'); tone(2200, 0.05, 'square', 0.1, 0, 800); };
sfx.rip = () => { noise(0.8, 1100, 0.5, 'bandpass', 0, 0.8, 0.15); tone(140, 0.7, 'sawtooth', 0.12, 0, 55); noise(0.4, 400, 0.4, 'lowpass', 0.3); };
sfx.wet = () => { noise(0.22, 650, 0.45, 'lowpass'); tone(95, 0.16, 'sine', 0.3, 0, 50); };
sfx.creak = () => { tone(220, 0.7, 'sawtooth', 0.06, 0, 150); tone(224, 0.7, 'sawtooth', 0.05, 0, 148); };
sfx.whip = () => { noise(0.14, 6200, 0.5, 'highpass'); tone(1900, 0.12, 'sawtooth', 0.1, 0, 300); };

// ---------- shared pieces ----------
function setDeathCamInit() { death.lookCur = camera.position.clone().add(camera.getWorldDirection(V(0, 0, 0)).multiplyScalar(3)); }
const FACTS = [
  'Every casino game is built with a house edge — the longer you play, the more the math pulls you toward losing.',
  'Near-misses, flashing lights and celebratory sounds are designed to keep you playing, not to tell you the truth about your odds.',
  'Chasing losses (betting more to win it back) is how small losses turn into huge ones.',
  'Past results never change the next one — there is no such thing as being "due" for a win.',
  'Money you lose gambling is money gone — rent, savings and trust are far harder to win back than chips.',
  'Never bet money you can\'t afford to lose. Set a hard limit before you start, and treat anything you spend as the price of entertainment.',
  'Gambling can feel like a rush, but the stress, secrecy and debt that follow hurt relationships, sleep and mental health.',
  'Alcohol lowers inhibitions and makes risky bets feel smarter than they are — casinos know this, which is why drinks are so easy to get.',
  'Asking for help early is a strength — a helpline or someone you trust can make it much easier to stop.',
];
function showDead(msg) {
  try { music.stop(2); } catch (e) {}
  if (death.mode === 'kill') { endKill(); return; }
  game.state = 'dead'; setCine(false);
  $('deadStats').textContent = `You played ${game.spins} spins, won ${game.wins}. ${msg}`;
  { const f = FACTS.slice().sort(() => Math.random() - 0.5).slice(0, 4); $('fine').innerHTML = '<b>WHY YOU SHOULDN\'T GAMBLE</b><br>' + f.map(x => '• ' + x).join('<br>') + '<br><i>If gambling is hurting you or someone you know, free confidential help is available (US: 1-800-GAMBLER).</i>'; }
  $('dead').style.display = 'flex'; document.exitPointerLock?.();
}
function bloodPoolAt(x, z) { initBlood(); blood.pool.position.set(x, 0.03, z); blood.pool.visible = true; blood.poolS = 0.05; }
function avFall(k = 7) { const av = death.avatar; setPose(av, Object.assign({}, PZ.dead, { y: 0.14 - (av.baseY || 0) }), k); }
function ripHead() {   // pulls the head off the avatar; returns the holder group (world space)
  const av = death.avatar, hg = av.parts.HeadGroup, s = av.g.scale.x; av.g.updateMatrixWorld(true);
  const centerW = hg.localToWorld(V(0, 0.16, 0));
  const holder = new THREE.Group(); holder.position.copy(centerW); scene.add(holder); holder.add(hg);
  hg.position.set(0, -0.16 * s, 0); hg.rotation.set(0, 0, 0); hg.scale.setScalar(s); holder.rotation.y = av.g.rotation.y;
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.045, 12), new THREE.MeshStandardMaterial({ color: 0x8a0000, roughness: 0.35, emissive: 0x330000 }));
  stump.position.set(0, 1.585, 0); av.g.children[0].add(stump); death.stump = stump;
  initBlood(); stump.getWorldPosition(blood.emitPos); blood.emitDir.set(0, 0, 0); blood.emit = 3.4;
  bloodPoolAt(av.g.position.x - 0.6, av.g.position.z); sfx.rip(); death.shake = Math.max(death.shake, 0.5);
  return holder;
}
function gotoBehind() {
  const mx = seat.mx, zs = seat.zs; larry.poseOn = true; larry.baseY = 0; larry.path = []; clearReach(larry); setPose(larry, { lean: 0.12 }, 8);
  if (larry.rig) larry.rig.on = false; if (larry.parts.Shotgun) larry.parts.Shotgun.visible = false; larry.face = V(mx, 0, zs); moveTo(larry, mx, zs + 1.2, 0.9);
}
// Larry grabs the head with both hands and hauls it off. cb(holder) fires at the moment it separates.
function ripSequence(cb, t0 = death.t, dir = V(0, 0, 1)) {
  const mx = seat.mx, zs = seat.zs, av = death.avatar; let sep = false, holder = null, holdPos = V(0, 0, 0);
  death.tick = () => {
    const s = death.t - t0;
    if (!sep) {
      const u = THREE.MathUtils.clamp((s - 1.2) / 1.7, 0, 1), hp = avP(0, 1.74, 0).add(V(0, 0.3 * u, 0).addScaledVector(dir, 0.14 * u));
      holdPos.copy(hp); setReach(larry, V(hp.x - 0.17, hp.y, hp.z), V(hp.x + 0.17, hp.y, hp.z));
      if (u > 0.2) setPose(av, Object.assign({}, av.tgt, { y: 0.05 * u, lean: -0.1 * u }), 9);
      if (s > 2.9) { sep = true; holder = ripHead(); cb(holder, holdPos); }
    } else if (death.hold) death.hold(s, holdPos, holder);
    if (holder && death.held === holder) { holder.position.copy(holdPos); const lp = larry.g.position; holder.rotation.y = Math.atan2(lp.x - holdPos.x, lp.z - holdPos.z); }
  };
  return () => holder;
}
function lateralReach(hp) { setReach(larry, V(hp.x - 0.14, hp.y, hp.z), V(hp.x + 0.14, hp.y, hp.z)); }

// ---------- SCENE: head rip ----------
function sceneHeadRip() {
  const mx = seat.mx, zs = seat.zs, av = death.avatar;
  gotoBehind(); setCam(V(mx - 2.7, 1.5, zs + 0.8), V(mx, 1.45, zs + 0.7), 2.2);
  say('Hold still... this won\'t hurt a bit.', 2600);
  const t0 = death.t; let toss = false;
  ripSequence((holder, hp) => {
    avFall(5); say('Huh. Lighter than I thought.', 2400);
    death.hold = (s, hold) => {
      const lh = lP(0, 1.75, 0), fwd = V(0, 0, -0.5);
      const k = THREE.MathUtils.clamp((s - 3.0) / 0.9, 0, 1); hold.lerp(lh.clone().add(fwd), 0.12 * k + 0.0);
      lateralReach(hold);
      if (s > 4.9 && !toss) { toss = true; clearReach(larry); setPose(larry, { aRx: -2.2, lean: 0.3 }, 14); say('Catch!', 1500); sfx.swoosh(); dAt(0.15, () => {
        const h = death.held; death.head = { o: h, vel: V(-2.6, 3.4, -0.6), axis: V(rand(-1, 1), 0.2, rand(-1, 1)).normalize(), smear: 0 }; death.hold = null; death.held = null; setPose(larry, { lean: 0.1 }, 6); }); }
    };
    death.held = holder;
  }, t0);
  dAt(7.4, () => say('...Oops. Wrong team.', 2200));
  dAt(8.6, () => showDead('Larry took your head. Literally.'));
}

// ---------- SCENE: spine rip + whip ----------
function makeSpine() {
  const N = 18, L = 0.062;
  const geo = mergeGeometries([new THREE.BoxGeometry(0.05, 0.045, 0.045), new THREE.BoxGeometry(0.115, 0.014, 0.022), new THREE.BoxGeometry(0.014, 0.03, 0.05).translate(0, 0, -0.045)]);
  const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xe9ddc0, roughness: 0.5, emissive: 0x2a0500 }), N); inst.frustumCulled = false; scene.add(inst);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.004, 0.34, 6), new THREE.MeshStandardMaterial({ color: 0xaa2222, roughness: 0.4, emissive: 0x330000 })); scene.add(tail);
  return { N, L, p: [], q: [], inst, tail };
}
const _Y = new THREE.Vector3(0, 1, 0), _dq = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
function spineStep(sp, dt, top, bottom) {
  const h = dt / 2, N = sp.N;
  for (let s = 0; s < 2; s++) {
    for (let i = 0; i < N; i++) {
      if ((i === 0 && top) || (i === N - 1 && bottom)) continue;
      const p = sp.p[i], q = sp.q[i], vx = (p.x - q.x) * 0.992, vy = (p.y - q.y) * 0.992, vz = (p.z - q.z) * 0.992;
      q.copy(p); p.x += vx; p.y += vy - 9.8 * 0.8 * h * h; p.z += vz;
    }
    if (top) sp.p[0].copy(top); if (bottom) sp.p[N - 1].copy(bottom);
    for (let it = 0; it < 6; it++) {
      for (let i = 0; i < N - 1; i++) {
        const a = sp.p[i], b = sp.p[i + 1]; _dq.copy(b).sub(a); const dist = _dq.length(); if (dist < 1e-5) continue;
        const diff = (dist - sp.L) / dist, pa = i === 0 && top, pb = i + 1 === N - 1 && bottom;
        const wa = pa ? 0 : (pb ? 1 : 0.5), wb = pb ? 0 : (pa ? 1 : 0.5);
        a.addScaledVector(_dq, diff * wa); b.addScaledVector(_dq, -diff * wb);
      }
      if (top) sp.p[0].copy(top); if (bottom) sp.p[N - 1].copy(bottom);
    }
    for (const p of sp.p) if (p.y < 0.04) p.y = 0.04;
  }
  for (let i = 0; i < N; i++) {
    const a = sp.p[i], b = sp.p[Math.min(N - 1, i + 1)], c = i === N - 1 ? sp.p[i - 1] : a;
    _dq.copy(i === N - 1 ? a : b).sub(i === N - 1 ? c : a); if (_dq.lengthSq() < 1e-8) _dq.set(0, 1, 0); _dq.normalize(); if (i === N - 1) _dq.negate();
    _q.setFromUnitVectors(_Y, _dq.clone().negate()); _p3.copy(a); _m4.compose(_p3, _q, _one); sp.inst.setMatrixAt(i, _m4);
  }
  sp.inst.instanceMatrix.needsUpdate = true;
  const last = sp.p[N - 1]; sp.tail.position.set(last.x, last.y - 0.15, last.z);
}
function sceneSpine() {
  const mx = seat.mx, zs = seat.zs, av = death.avatar; gotoBehind(); setCam(V(mx - 2.9, 1.5, zs + 0.9), V(mx, 1.4, zs + 0.8), 2.2);
  say('Let\'s get to the backbone of this issue.', 2600);
  const t0 = death.t; let sp = null, sepT = 0, topPin = V(0, 0, 0), released = false, whipIdx = 0, hitDone = [false, false, false];
  const WHIPS = [1.4, 2.7, 4.0];
  ripSequence((holder, hp) => {
    sepT = death.t; death.held = holder; avFall(4);
    sp = makeSpine(); const n0 = avP(0, 1.55, -0.05), n1 = avP(0, 0.95, -0.1);
    for (let i = 0; i < sp.N; i++) { const u = Math.min(1, i / 10); const q = n0.clone().lerp(n1, u); sp.p.push(q.clone()); sp.q.push(q.clone()); }
    say('Ooh, that\'s a long one!', 2200); death.spine = sp;
    death.hold = (s, hold) => {
      const ss = death.t - sepT, L = larry.g.position;
      let target;
      const neutral = V(L.x + 0.2, 1.25, L.z - 0.35);
      // whip choreography
      target = neutral;
      for (let w = 0; w < 3; w++) {
        const lt = ss - WHIPS[w];
        if (lt >= 0 && lt < 1.2) {
          const wind = V(L.x + 0.3, 2.15, L.z + 0.5), strike = V(L.x - 0.1, 1.0, L.z - 0.95);
          if (lt < 0.5) { const k = lt / 0.5; target = neutral.clone().lerp(wind, k * k * (3 - 2 * k)); setPose(larry, { lean: -0.25 * k, twist: 0.3 }, 14); }
          else if (lt < 0.72) { const k = (lt - 0.5) / 0.22; target = wind.clone().lerp(strike, k); setPose(larry, { lean: 0.5, twist: -0.3 }, 30); if (!hitDone[w] && k > 0.6) { hitDone[w] = true; whipHit(w); } }
          else { const k = (lt - 0.72) / 0.48; target = strike.clone().lerp(neutral, k); setPose(larry, { lean: 0.12 }, 8); }
        }
      }
      hold.lerp(target, 0.35);
      setReach(larry, null, hold.clone());
    };
  }, t0);
  death.spineTick = (dt) => {
    if (!sp) return; const ss = death.t - sepT;
    const top = death.held ? death.held.position.clone().add(V(0, -0.12, 0)) : null;
    const bottom = ss < 0.9 ? avP(0, 0.95, -0.1) : null;
    if (ss >= 0.9 && !released) { released = true; sfx.rip(); spurt(avP(0, 0.95, -0.1), 80, V(0, 0, 0.4)); death.shake = 0.6; }
    spineStep(sp, dt, top, bottom);
  };
  function whipHit(w) {
    const tp = avP(0, 1.2, 0); sfx.whip(); dAt(0.06, () => sfx.crack());
    impact(tp, 0.9); spurt(tp, 70, V(-0.6, 0, 0)); death.shake = 0.5;
    setPose(av, { lean: -0.35, side: 0.25, y: 0.05, aLx: 0.7, aRx: 0.7, aLz: -0.8, aRz: 0.8 }, 25); dAt(0.25, () => setPose(av, w === 2 ? Object.assign({}, PZ.dead, { y: 0.14 - av.baseY }) : { lean: 0.08, aLx: 0.4, aRx: 0.4 }, 8));
    if (w === 2) { slowmo(0.3, 0.6); say('Spine-tingling!', 2400); dAt(0.2, () => bloodPoolAt(av.g.position.x - 0.8, av.g.position.z)); }
  }
  dAt(8.3, () => showDead('Larry whipped you with your own spine.'));
}

// ---------- SCENE: nerves -> braid -> hang ----------
const rope = { meshes: [], mat: null, on: false };
function initRope(n = 4) {
  rope.mat = new THREE.MeshStandardMaterial({ color: 0xf0e4b8, roughness: 0.45, emissive: 0x3a0600 });
  for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.BufferGeometry(), rope.mat); m.frustumCulled = false; scene.add(m); rope.meshes.push(m); }
  rope.on = true;
}
function updateRope(A, E, o) {
  const d = E.clone().sub(A), len = d.length(); if (len < 0.02) return; d.normalize();
  const b1 = V(0, 1, 0).cross(d); if (b1.lengthSq() < 1e-4) b1.set(1, 0, 0); b1.normalize(); const b2 = d.clone().cross(b1), n = rope.meshes.length, S = 34;
  rope.meshes.forEach((m, k) => {
    const pts = [];
    for (let i = 0; i <= S; i++) {
      const u = i / S, rad = o.rad * (0.5 + 0.5 * Math.min(1, u * 5)), ang = k * Math.PI * 2 / n + o.turns * Math.PI * 2 * u + o.time * o.spin;
      const wob = o.wob * Math.sin(o.time * 6 + u * 11 + k * 2) * u;
      pts.push(A.clone().addScaledVector(d, len * u).add(V(0, -o.sag * 4 * u * (1 - u), 0)).addScaledVector(b1, Math.cos(ang) * rad + wob).addScaledVector(b2, Math.sin(ang) * rad));
    }
    m.geometry.dispose(); m.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), S, 0.013, 5, false);
  });
}
function sceneNerves() {
  const mx = seat.mx, zs = seat.zs, av = death.avatar, t0 = death.t; gotoBehind(); setCam(V(mx - 3.0, 1.7, zs + 1.0), V(mx, 1.4, zs + 0.9), 2.0);
  initRope(4); say('Is that... spaghetti?', 2400);
  let noose = null, C = V(mx, 7.55, zs), ceilingAttached = 0;
  const bracket = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 8, 14), new THREE.MeshStandardMaterial({ color: 0x333338, metalness: 0.9, roughness: 0.3 })); bracket.position.copy(C).add(V(0, 0.1, 0)); bracket.visible = false; scene.add(bracket);
  const hang = { y: 0 };
  death.tick = () => {
    const s = death.t - t0, time = death.t, L = larry.g.position;
    const back = avP(0, 1.25, -0.2);
    if (s < 1.3) { setReach(larry, avP(-0.1, 1.1, -0.2), back); return; }
    if (s < 3.1) {                                      // dig in + pull the nerves out
      const u = THREE.MathUtils.clamp((s - 1.3) / 1.6, 0, 1), E = back.clone().add(V(0.15 * u, 0.15 * u, 0.9 * u));
      setReach(larry, null, E.clone()); rope.meshes.forEach(m => m.visible = u > 0.05);
      updateRope(back, E, { rad: 0.09, turns: 0.6, sag: 0.35 * u, wob: 0.05, time, spin: 0.4 });
      if (!death.nervePulled) { death.nervePulled = true; sfx.rip(); spurt(back, 60, V(0, 0, 0.6)); initBlood(); blood.emitPos.copy(back); blood.emitDir.set(0, 0, 0.3); blood.emit = 2.0; setPose(av, { lean: -0.15, aLx: 0.6, aRx: 0.6 }, 10); say('Ew. Ew ew ew. Squishy.', 2400); }
      if (Math.random() < 0.15) sfx.wet();
      return;
    }
    if (s < 6.2) {                                      // braid
      const u = THREE.MathUtils.clamp((s - 3.1) / 3.0, 0, 1), E = back.clone().add(V(0.15, 0.15, 0.9));
      const wob = 0.05 * Math.sin(time * 7); const handL = E.clone().add(V(-0.05, wob, 0)), handR = E.clone().add(V(0.05, -wob, 0));
      setReach(larry, handL, handR);
      updateRope(back, E, { rad: THREE.MathUtils.lerp(0.09, 0.017, u), turns: THREE.MathUtils.lerp(0.6, 15, u), sag: 0.35 * (1 - u * 0.6), wob: 0.05 * (1 - u), time, spin: 0.4 * (1 - u) });
      if (!death.braidSaid) { death.braidSaid = true; say('Arts and crafts time!', 2600); }
      if (Math.random() < 0.1) sfx.wet();
      return;
    }
    // rope to the ceiling, noose on the neck, haul
    if (!death.roped) { death.roped = true; bracket.visible = true; say('Now just... up and over!', 2200); sfx.swoosh(); noose = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 6, 14), rope.mat); scene.add(noose); setPose(larry, { lean: 0.2, aRx: -2.2 }, 12); clearReach(larry); }
    const neck = avP(0, 1.55, 0);
    ceilingAttached = THREE.MathUtils.clamp((s - 6.2) / 0.6, 0, 1);
    const E = neck.clone().lerp(C, 1).lerp(V(neck.x, neck.y + 0.6, neck.z + 0.4), 1 - ceilingAttached);
    const haul = THREE.MathUtils.clamp((s - 7.0) / 2.6, 0, 1);
    hang.y = 1.45 * (haul * haul * (3 - 2 * haul));
    setPose(av, Object.assign({}, PZ.hang, { y: hang.y - (av.baseY || 0) }), 3.5);
    av.g.position.x = mx + (haul > 0 ? 0.22 * Math.sin(time * 1.7) * Math.min(1, haul * 2) : 0);
    if (haul > 0) { av.tgt.lLx = Math.sin(time * 2.2) * 0.25; av.tgt.lRx = Math.sin(time * 2.2 + 1.5) * 0.25; av.tgt.side = 0.08 * Math.sin(time * 1.7); }
    updateRope(neck, E, { rad: 0.017, turns: 15, sag: 0.0, wob: 0, time, spin: 0 });
    noose.position.copy(neck).add(V(0, -0.02, 0)); noose.rotation.x = Math.PI / 2;
    if (s > 6.8 && haul < 1) { const k = Math.sin((s - 6.8) * 3.4); setReach(larry, V(L.x - 0.08, 1.35 + 0.5 * k, L.z - 0.6), V(L.x + 0.08, 1.35 - 0.5 * k, L.z - 0.6)); if (Math.random() < 0.03) sfx.creak(); }
    else if (haul >= 1) { clearReach(larry); setPose(larry, 'tie', 8); if (!death.hung) { death.hung = true; sfx.creak(); say('That\'s a wrap. Literally.', 2800); death.shake = 0.4; } }
    if (haul > 0 && Math.random() < 0.25) { spawnBlood(avP(rand(-0.1, 0.1), 0.05, 0.05), V(0, 0, 0), 0.2, 0.1); }
    if (haul > 0.3 && !death.poolSet) { death.poolSet = true; bloodPoolAt(mx, zs); }
  };
  death.cleanup = () => { rope.meshes.forEach(m => scene.remove(m)); };
  dAt(2.2, () => {});
  dAt(12.2, () => showDead('Larry braided your nerves into a rope.'));
  dAt(7.2, () => setCam(V(mx - 3.4, 2.2, zs + 1.6), V(mx, 3.0, zs), 1.6));
}

// ---------- SCENE: shotgun (original) ----------
function chopHead() {
  const av = death.avatar, hg = av.parts.HeadGroup, s = av.g.scale.x; av.g.updateMatrixWorld(true);
  const centerW = hg.localToWorld(V(0, 0.16, 0)), holder = new THREE.Group(); holder.position.copy(centerW); holder.rotation.y = av.g.rotation.y; scene.add(holder);
  holder.add(hg); hg.position.set(0, -0.16 * s, 0); hg.rotation.set(0, 0, 0); hg.scale.setScalar(s);
  const d = death.dir;
  death.head = { o: holder, vel: V(d.x * 1.5 + rand(-0.3, 0.3), 3.2, d.z * 1.5 + rand(-0.3, 0.3)), axis: V(rand(-1, 1), rand(-0.3, 0.3), rand(-1, 1)).normalize(), smear: 0 };
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.045, 12), new THREE.MeshStandardMaterial({ color: 0x8a0000, roughness: 0.35, emissive: 0x330000 }));
  stump.position.set(0, 1.585, 0); av.g.children[0].add(stump); death.stump = stump;
  initBlood(); stump.getWorldPosition(blood.emitPos); blood.emitDir.set(d.x * 0.8, 0, d.z * 0.8); blood.emit = 2.0;
  bloodPoolAt(seat.mx - 1.4, seat.zs + 0.1);
}
function fire() {
  const av = death.avatar, lp = larry.g.position, ap = av.g.position, r = larry.rig;
  death.dir = V(ap.x - lp.x, 0, ap.z - lp.z).normalize(); sfx.shotgun(); death.shake = 0.7;
  const f = $('flash'); f.style.transition = 'none'; f.style.opacity = 0.85; setTimeout(() => { f.style.transition = 'opacity 1.2s'; f.style.opacity = 0; }, 40);
  larry.g.updateMatrixWorld(true);
  const muzzle = larry.parts.Shotgun.localToWorld(V(0, 0.1, 0.9)), light = new THREE.PointLight(0xffa040, 90, 10, 2); light.position.copy(muzzle); scene.add(light);
  const fl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffc060 })); fl.position.copy(muzzle); fl.scale.set(1, 1, 2.2); fl.rotation.y = larry.g.rotation.y; scene.add(fl);
  setTimeout(() => { scene.remove(light); scene.remove(fl); }, 110);
  r.tPitch = -0.5; setTimeout(() => { r.tPitch = POSE.aim.pitch; }, 180);
  larry.g.position.addScaledVector(death.dir, -0.12); chopHead(); screenBlood(); avFall(6);
}
function sceneShotgun() {
  const mx = seat.mx, zs = seat.zs, r = larry.rig, at = dAt, R0 = 0.4;
  resetPerson(larry); larry.armsLocked = true; larry.path = [V(mx + 1.95, 0, zs + 0.05)]; larry.face = V(mx, 0, zs);
  setCam(V(mx - 2.9, 1.9, zs + 2.3), V(mx - 0.5, 1.0, zs), 2.2);
  at(0, () => { larry.parts.Shotgun.visible = true; r.on = true; larry.aim = true; r.pos.copy(POSE.low.pos); r.pitch = POSE.low.pitch; say('Uh... hold on. Gotta load this thing.', 3000); sfx.click(); });
  at(R0, () => { r.tPos.copy(POSE.reload.pos); r.tPitch = POSE.reload.pitch; sfx.click(); });
  [0.9, 1.7, 2.5].forEach(o => { at(R0 + o, () => { r.tDip = 1; }); at(R0 + o + 0.28, () => sfx.shellIn()); at(R0 + o + 0.5, () => { r.tDip = 0; }); });
  at(R0 + 1.2, () => say('Which end do the shells go in...', 2200));
  at(R0 + 3.4, () => { r.tPump = 0.14; sfx.pumpBack(); }); at(R0 + 3.7, () => { r.tPump = 0; sfx.pumpFwd(); });
  at(R0 + 4.0, () => say('Okay! Nothing personal. House rules.', 2200));
  at(R0 + 4.4, () => { r.tPos.copy(POSE.aim.pos); r.tPitch = POSE.aim.pitch; });
  at(R0 + 5.6, fire); at(R0 + 7.0, () => say('Huh. Wasn\'t aiming for the head.', 2800));
  at(R0 + 8.6, () => showDead('A crowd watched you lose your head.'));
}

// ---------- FIGHT ----------
const fight = { on: false, round: 0, wins: 0, losses: 0, open: false, want: null, keys: ['KeyA', 'KeyS', 'KeyD', 'KeyW'] };
const KEYNAME = { KeyA: 'A', KeyS: 'S', KeyD: 'D', KeyW: 'W' };
function showQTE(html, secs) { const p = $('fightprompt'); p.innerHTML = html; p.style.display = 'block'; p.style.setProperty('--dur', secs + 's'); p.classList.remove('run'); void p.offsetWidth; p.classList.add('run'); }
function hideQTE() { $('fightprompt').style.display = 'none'; }
function fightKey(code) {
  if (death.fightOpen && code === 'KeyF') { startFight(); return; }
  if (fight.open && fight.keys.includes(code)) resolveRound(code === fight.want);
}
function arena() { const mx = seat.mx, az = seat.zs + 1.3; return { mx, az, ax: mx - 1.1, lx: mx + 1.1 }; }
function resetStance(dur = 0.6) { const a = arena(); moveTo(death.avatar, a.ax, a.az, dur); moveTo(larry, a.lx, a.az, dur); setPose(death.avatar, 'guard', 8); setPose(larry, 'guard', 8); }
function fCam(kind) {
  const a = arena(); const A = death.avatar.g.position, Lp = larry.g.position;
  if (kind === 'wide') setCam(V(a.mx, 1.5, a.az + 5.2), V(a.mx, 1.2, a.az), 4);
  else if (kind === 'low') setCam(V(a.mx - 0.4, 0.45, a.az + 2.8), V(a.mx + 0.2, 1.3, a.az), 6);
  else if (kind === 'close') setCam(V((A.x + Lp.x) / 2, 1.5, a.az + 2.4), V((A.x + Lp.x) / 2, 1.3, a.az), 6);
  else if (kind === 'up') setCam(V(a.mx, 1.0, a.az + 3.4), V(a.mx + 0.6, 2.2, a.az), 5);
  else setCam(V(a.mx + 3, 1.4, a.az + 3), V(a.mx, 1.2, a.az), 4);
}
function chestOf(n) { return V(n.g.position.x, 1.25, n.g.position.z); }
function knock(n, dir, dist, dur, arc = 0) { moveTo(n, n.g.position.x + dir * dist, n.g.position.z, dur, arc); }
function hitOn(victim, power = 1, big = false) { impact(chestOf(victim), power, big); if (power > 1.3) slowmo(0.3, 0.55); }
function startFight() {
  death.fighting = true; death.fightOpen = false; hideQTE(); death.ev = death.ev.filter(e => !e.isScene);
  const a = arena(), A = death.avatar, Lr = larry; death.tweens = [];
  resetPerson(Lr); Lr.poseOn = true; Lr.baseY = 0; Lr.path = []; Lr.armsLocked = true; Lr.rig.on = false; Lr.parts.Shotgun.visible = false;
  A.baseY = 0; A.poseOn = true; clearReach(A); A.visible = true; A.g.visible = true;
  setPose(A, 'standTable', 20); setPose(Lr, 'guard', 10);
  moveTo(A, a.ax, a.az, 0.9); moveTo(Lr, a.lx, a.az, 0.9); A.face = Lr.g.position; Lr.face = A.g.position;
  slowmo(0.35, 0.7); setCam(V(a.mx, 1.5, a.az + 5.2), V(a.mx, 1.2, a.az), 3); setCine(true);
  banner('FIGHT!', 1800); sfx.slam(); say('You... wanna fight? Okay! Okay!', 2400);
  Object.assign(fight, { on: true, round: 0, wins: 0, losses: 0, open: false });
  dAt(2.2, () => { setPose(A, 'guard', 8); nextRound(); });
}
function nextRound() {
  if (!fight.on) return;
  if (fight.wins >= 3) return fightWin();
  if (fight.losses >= 3 || fight.round >= 5) return fight.wins > fight.losses ? fightWin() : fightLose();
  fight.want = pick(fight.keys); fight.open = true; fCam('wide');
  showQTE(`<div class="qt">HIT IT!</div><div class="qk">${KEYNAME[fight.want]}</div><div class="bar"></div>`, 1.25);
  dAt(1.25, () => { if (fight.open) resolveRound(false); });
}
function resolveRound(ok) {
  if (!fight.open) return; fight.open = false; hideQTE(); const r = fight.round++;
  if (ok) { fight.wins++; playerMove(r); } else { fight.losses++; larryMove(r); }
  dAt(2.5, nextRound);
}
function playerMove(r) {
  const A = death.avatar, Lr = larry, dir = 1;
  const k = r % 4;
  if (k === 0) {            // jab-cross
    fCam('close'); setPose(A, 'windR', 22);
    dAt(0.2, () => { setPose(A, 'punchR', 34); moveTo(A, A.g.position.x + 0.5, A.g.position.z, 0.12); sfx.swoosh(); });
    dAt(0.34, () => { hitOn(Lr, 1); setPose(Lr, 'hurt', 24); knock(Lr, dir, 0.8, 0.35); spurt(V(Lr.g.position.x, 1.6, Lr.g.position.z), 14); say('Ow! My nose!', 1400); });
  } else if (k === 1) {     // roundhouse kick
    fCam('low'); setPose(A, 'windK', 22);
    dAt(0.22, () => { setPose(A, 'kick', 34); moveTo(A, A.g.position.x + 0.6, A.g.position.z, 0.12); sfx.swoosh(); });
    dAt(0.36, () => { hitOn(Lr, 1.3, true); setPose(Lr, 'flail', 20); knock(Lr, dir, 1.7, 0.5, 0.5); });
  } else if (k === 2) {     // uppercut launcher
    fCam('up'); setPose(A, 'crouch', 14);
    dAt(0.3, () => { setPose(A, 'upper', 36); moveTo(A, A.g.position.x + 0.5, A.g.position.z, 0.12); sfx.swoosh(); });
    dAt(0.42, () => { hitOn(Lr, 1.8, true); setPose(Lr, 'flail', 20); knock(Lr, dir, 0.7, 1.0, 2.0); spurt(V(Lr.g.position.x, 1.7, Lr.g.position.z), 30); });
    dAt(1.45, () => { impact(V(Lr.g.position.x, 0.1, Lr.g.position.z), 1.2, true); setPose(Lr, 'ko', 12); });
  } else {                  // duck, then spin kick
    fCam('close'); setPose(Lr, 'windR', 20); setPose(A, 'crouch', 18);
    dAt(0.25, () => { setPose(Lr, 'punchR', 32); moveTo(Lr, Lr.g.position.x - 0.7, Lr.g.position.z, 0.12); sfx.swoosh(); });
    dAt(0.55, () => { setPose(A, { twist: 6.28, lRx: -1.55, aLz: -1, aRz: 1, aLx: -0.5, aRx: -0.5, lean: -0.3 }, 18); sfx.swoosh(); });
    dAt(0.78, () => { A.cur.twist = 0; hitOn(Lr, 1.6, true); setPose(Lr, 'flail', 20); knock(Lr, dir, 2.2, 0.6, 0.8); });
  }
  dAt(1.7, () => { resetStance(0.6); });
}
function larryMove(r) {
  const A = death.avatar, Lr = larry, dir = -1, k = r % 4;
  if (k === 0) {            // haymaker
    fCam('close'); setPose(Lr, 'windR', 20);
    dAt(0.3, () => { setPose(Lr, 'punchR', 34); moveTo(Lr, Lr.g.position.x - 0.9, Lr.g.position.z, 0.14); sfx.swoosh(); });
    dAt(0.46, () => { hitOn(A, 1.3, true); setPose(A, 'flail', 22); knock(A, dir, 1.5, 0.45, 0.5); spurt(V(A.g.position.x, 1.65, A.g.position.z), 25, V(-0.6, 0, 0)); say('Haha! Gotcha!', 1400); });
  } else if (k === 1) {     // grab + slam
    fCam('wide'); moveTo(Lr, A.g.position.x + 0.8, A.g.position.z, 0.3);
    dAt(0.3, () => { setPose(Lr, 'grab', 20); setPose(A, 'limp', 14); });
    dAt(0.55, () => { setPose(Lr, 'lift', 14); setPose(A, Object.assign({}, PZ.limp, { y: 1.2 }), 6); fCam('low'); });
    dAt(1.25, () => { setPose(Lr, 'slam', 30); setPose(A, Object.assign({}, PZ.ko, { y: 0.14 }), 30); moveTo(A, A.g.position.x - 0.5, A.g.position.z, 0.15); });
    dAt(1.4, () => { impact(V(A.g.position.x, 0.1, A.g.position.z), 2.0, true); slowmo(0.3, 0.5); spurt(V(A.g.position.x, 0.3, A.g.position.z), 30); });
  } else if (k === 2) {     // flying knee
    fCam('close'); setPose(Lr, 'guard', 20);
    dAt(0.25, () => { setPose(Lr, 'knee', 34); moveTo(Lr, Lr.g.position.x - 0.9, Lr.g.position.z, 0.14); sfx.swoosh(); });
    dAt(0.4, () => { hitOn(A, 1.4, true); setPose(A, 'hurt', 22); knock(A, dir, 1.1, 0.4); });
  } else {                  // sweep, then stomp
    fCam('low'); setPose(A, 'hurt', 18);
    dAt(0.25, () => { setPose(A, 'ko', 20); knock(A, dir, 0.4, 0.3); sfx.swoosh(); impact(V(A.g.position.x, 0.2, A.g.position.z), 1, false); });
    dAt(0.8, () => { setPose(Lr, 'stomp', 30); moveTo(Lr, A.g.position.x + 0.5, A.g.position.z, 0.2); });
    dAt(1.0, () => { impact(V(A.g.position.x, 0.2, A.g.position.z), 1.8, true); spurt(V(A.g.position.x, 0.4, A.g.position.z), 40); slowmo(0.3, 0.5); say('Stomp stomp stomp!', 1500); });
  }
  dAt(1.8, () => { resetStance(0.6); });
}
function fightWin() {
  fight.on = false; hideQTE(); const A = death.avatar, Lr = larry, a = arena();
  setPose(Lr, 'hurt', 8); say('No... no no no!', 1800); setCam(V(a.mx + 1.0, 1.6, a.az + 2.6), V(Lr.g.position.x, 1.3, a.az), 4);
  dAt(1.0, () => { setPose(A, Object.assign({}, PZ.kick, { y: 0.45, lean: 0.2 }), 14); moveTo(A, Lr.g.position.x - 0.55, a.az, 0.35, 0.25); slowmo(0.2, 0.9); sfx.swoosh(); });
  dAt(1.4, () => {
    impact(chestOf(Lr), 2.6, true); sparkBurst(chestOf(Lr), 100, 9); slowmo(0.2, 0.7); spurt(V(Lr.g.position.x, 1.6, Lr.g.position.z), 60);
    setPose(Lr, 'flail', 20); moveTo(Lr, Lr.g.position.x + 4.6, a.az - 0.6, 1.1, 2.4); setPose(A, 'guard', 6);
    setCam(V(a.mx + 2.0, 1.4, a.az + 4.2), V(a.mx + 2.6, 1.8, a.az), 3);
  });
  dAt(2.7, () => {
    const lp = V(Lr.g.position.x, 0.1, Lr.g.position.z); impact(lp, 2.4, true); crackMachineNear(lp); setPose(Lr, 'ko', 10); banner('K.O.!', 2400);
    setPose(A, 'victory', 8);
  });
  dAt(3.6, () => { burstConfetti(); game.balance += 10000; updateHUD(); say('You took Larry\'s wallet! <b>+$10,000</b>', 3200, 'Narrator'); sfx.win(); sfx.cheer(3); });
  dAt(6.4, () => { setPose(Lr, 'stand', 4); });
  dAt(7.4, endSurvive);
}
function endSurvive() {
  const A = death.avatar; death.on = false; death.fighting = false; death.cleanup?.(); hideQTE(); setCine(false);
  player.pos.set(A.g.position.x, 1.7, A.g.position.z); player.yaw = -Math.PI / 2; player.pitch = 0; player.seated = false;
  scene.remove(A.g); death.avatar = null; resetPerson(larry); larry.hold = false; larry.face = null; larry.path = [];
  larry.parts.Shotgun.visible = false; larry.g.rotation.y = Math.PI / 2;
  game.state = 'arrived'; clampBet(); updateHUD(); $('stats').style.display = 'block'; $('odds').innerHTML = ODDS.slots;
  say('...Okay. You win this one. Don\'t tell my boss.', 4500);
}
function fightLose() {
  fight.on = false; hideQTE(); const A = death.avatar, Lr = larry, mx = seat.mx, zs = seat.zs;
  setPose(A, 'ko', 8); say('Nice try. Really. Cute.', 2200); setCam(V(mx - 0.4, 1.4, zs + 3.2), V(mx, 1.0, zs + 1.3), 3);
  const kind = pick(GORE_NOSHOT);
  dAt(1.2, () => { moveTo(Lr, A.g.position.x + 0.9, A.g.position.z, 0.5); });
  dAt(1.9, () => { setReach(Lr, null, V(A.g.position.x, 0.3, A.g.position.z)); setPose(Lr, 'grab', 14); });
  dAt(2.4, () => { setPose(A, Object.assign({}, PZ.limp, { y: 0.35 }), 5); setReach(Lr, null, V(A.g.position.x, 1.55, A.g.position.z)); say('Up you get.', 1500); });
  dAt(3.6, () => { clearReach(Lr); setPose(A, 'limp', 5); death.avPoseName = 'limp'; moveTo(A, mx, zs, 0.9); death.avatar.face = V(mx, 0, zs - 4); moveTo(Lr, mx, zs + 1.2, 0.9); });
  dAt(4.8, () => { startScene(kind); });
}

// ---------- more gore scenes: eating, throat rip, slit + finger ----------
sfx.chew = () => { noise(0.09, 700, 0.45, 'lowpass'); tone(150, 0.08, 'sine', 0.25, 0, 70); noise(0.08, 1800, 0.2, 'bandpass', 0.14); tone(130, 0.08, 'sine', 0.2, 0.14, 60); };
sfx.burp = () => { tone(95, 0.7, 'sawtooth', 0.18, 0, 55); noise(0.6, 300, 0.2, 'lowpass'); };
sfx.gurgle = () => { for (let i = 0; i < 4; i++) { noise(0.12, 500 + Math.random() * 300, 0.25, 'bandpass', i * 0.1, 3); tone(110 + Math.random() * 40, 0.1, 'sawtooth', 0.07, i * 0.1, 70); } };
sfx.cough = () => { noise(0.18, 900, 0.5, 'bandpass', 0, 2); tone(160, 0.15, 'sawtooth', 0.12, 0, 90); };
sfx.slice = () => { noise(0.25, 4200, 0.35, 'highpass', 0, 1, 0.02); noise(0.3, 800, 0.3, 'lowpass', 0.05); };
sfx.saw = () => { for (let i = 0; i < 5; i++) noise(0.06, 2500, 0.25, 'bandpass', i * 0.09, 2); };

const bp = () => death.avPoseName === 'limp' ? PZ.limp : (death.avPoseName === 'sit' ? PZ.sit : PZ.standTable);
const redMat = () => new THREE.MeshStandardMaterial({ color: 0x8a0000, roughness: 0.3, emissive: 0x2a0000 });
function mouthBlood() {
  const hg = larry.parts.HeadGroup; if (hg.userData.bloody) return hg.userData.bloody;
  const g = new THREE.Group(), m = redMat();
  const a = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.035, 0.03), m); a.position.set(0, 0.03, 0.135);
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.02), m); b.position.set(0.02, -0.02, 0.133);
  g.add(a, b); g.visible = false; hg.add(g); hg.userData.bloody = g; return g;
}
function addWound(av, pos, size) { const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), redMat()); m.position.set(pos[0], pos[1], pos[2]); av.g.children[0].add(m); return m; }
const wristOf = (n, w) => n.parts['Arm' + w].localToWorld(V(0, -0.65, 0));
const avFwd = () => avP(0, 0, 1).sub(avP(0, 0, 0)).normalize();
const avLat = () => avP(1, 0, 0).sub(avP(0, 0, 0)).normalize();
function detachArm(av, which) {
  const arm = av.parts['Arm' + which]; av.g.updateMatrixWorld(true);
  const holder = new THREE.Group(); holder.position.copy(arm.getWorldPosition(V(0, 0, 0))); holder.scale.setScalar(av.g.scale.x); scene.add(holder);
  holder.add(arm); arm.position.set(0, 0, 0); arm.rotation.set(0, 0, Math.PI / 2); arm.scale.set(1, 1, 1); av['noArm' + which] = true;
  return holder;
}
function lookAlong(obj, dir, axis = V(1, 0, 0)) { obj.quaternion.setFromUnitVectors(axis, dir.clone().normalize()); }

// ---------- SCENE: Larry eats you ----------
function sceneEat() {
  const mx = seat.mx, zs = seat.zs, av = death.avatar, t0 = death.t;
  gotoBehind(); setCam(V(mx - 2.7, 1.5, zs + 0.9), V(mx, 1.3, zs + 0.7), 2.2);
  say('Is that... lunch?', 2400);
  const mouth = mouthBlood(); let arm = null, chew = 0, bites = 0, eaten = false, neckBites = 0;
  const bite = (pos, n) => { chew = 0.7; sfx.chew(); sfx.wet(); mouth.visible = true; spurt(pos, n, V(0, 0, 0)); death.shake = Math.max(death.shake, 0.18); };
  death.tick = (dt, time) => {
    const s = death.t - t0, hg = larry.parts.HeadGroup;
    if (chew > 0) { chew -= dt; hg.rotation.x = 0.06 + 0.13 * Math.sin(time * 18); } else hg.rotation.x = 0.06;
    const mouthP = lP(0, 1.63, 0.17);
    if (!arm) {
      setReach(larry, null, wristOf(av, 'R'));
      if (s > 1.4 && s < 2.3) setPose(av, Object.assign({}, bp(), { lean: -0.12 * Math.sin((s - 1.4) * 9), side: 0.06 }), 14);
      if (s >= 2.3) {
        arm = detachArm(av, 'R'); sfx.rip(); death.shake = 0.5; setPose(av, bp(), 6);
        const st = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), redMat()); st.position.set(0.33, 1.45, 0); av.g.children[0].add(st);
        initBlood(); blood.emitPos.copy(avP(0.33, 1.45, 0)); blood.emitDir.set(0.3, 0, 0); blood.emit = 3.0; death.armHeld = arm; say('Mmm. Fresh.', 2200);
      }
      return;
    }
    if (!eaten) {
      const hold = lP(0.1, 1.45, 0.5), dir = mouthP.clone().sub(hold); arm.position.copy(hold); lookAlong(arm, dir);
      setReach(larry, null, hold.clone());
      const bt = [3.3, 4.3, 5.3];
      if (bites < 3 && s > bt[bites]) { bites++; arm.children[0].scale.y = Math.max(0.12, 1 - bites * 0.3); bite(mouthP, 14); if (bites === 3) dAt(0.8, () => { eaten = true; }); }
    } else if (!death.tossed) {
      death.tossed = true; clearReach(larry); setPose(larry, { aRx: -2.0, lean: 0.2 }, 14); sfx.swoosh();
      death.head = { o: arm, vel: V(-2.2, 2.6, -0.4), axis: V(rand(-1, 1), 0.2, rand(-1, 1)).normalize(), smear: 0 }; death.armHeld = null;
      dAt(0.6, () => { setPose(larry, { lean: 0.5 }, 8); moveTo(larry, mx, zs + 0.78, 0.7); say('Dessert!', 1500); });
    } else if (s > 7.4) {
      setReach(larry, null, null);
      const np = avP(0, 1.5, -0.12);
      if (neckBites < 3 && s > 7.4 + neckBites * 0.9) { neckBites++; bite(np, 40); sfx.rip(); setPose(av, Object.assign({}, bp(), { lean: -0.3, side: 0.2, aLx: 0.5, aRx: 0.5 }), 25); dAt(0.25, () => setPose(av, bp(), 8)); addWound(av, [(neckBites - 2) * 0.05, 1.48, -0.13], [0.07, 0.06, 0.02]); spurt(np, 30, V(0, 0, 0.5)); if (neckBites === 3) { dAt(0.9, () => { avFall(5); bloodPoolAt(av.g.position.x - 0.5, av.g.position.z); }); dAt(1.8, () => { setPose(larry, { lean: 0 }, 6); sfx.burp(); say('Mmm. Needs salt.', 2600); }); } }
    }
  };
  dAt(11.6, () => showDead('Larry ate you for lunch.'));
}

// ---------- SCENE: throat rip ----------
function makeThroat() {
  const g = new THREE.Group(), red = redMat(), bone = new THREE.MeshStandardMaterial({ color: 0xf2e8d0, roughness: 0.4 });
  const mass = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), red); mass.scale.set(1.2, 0.9, 0.9); g.add(mass);
  for (let i = 0; i < 9; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.007, 6, 10), bone); r.rotation.x = Math.PI / 2; r.position.y = -0.07 - i * 0.03; g.add(r); }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.004, 0.22, 6), red); tail.position.y = -0.42; g.add(tail); return g;
}
function sceneThroat() {
  const mx = seat.mx, zs = seat.zs, av = death.avatar, t0 = death.t;
  gotoBehind(); setCam(V(mx - 2.8, 1.5, zs + 0.8), V(mx, 1.45, zs + 0.6), 2.2);
  say('Nice neck you got there.', 2400);
  let throat = null, ripped = false, gurgleT = 0, squeezed = false, tossed = false;
  const mouth = mouthBlood();
  death.tick = (dt, time) => {
    const s = death.t - t0, neck = avP(0, 1.52, 0.08), lat = avLat();
    if (s < 1.9) { setReach(larry, null, avP(0.03, 1.5, 0.1)); return; }
    if (!ripped) {
      ripped = true; throat = makeThroat(); scene.add(throat); sfx.rip(); death.shake = 0.6; mouth.visible = false;
      addWound(av, [0, 1.52, 0.075], [0.1, 0.075, 0.04]); addWound(av, [0, 1.42, 0.1], [0.12, 0.12, 0.02]);
      initBlood(); blood.emitPos.copy(neck); blood.emitDir.copy(avFwd()).multiplyScalar(0.9); blood.emit = 4.0; spurt(neck, 80, avFwd().multiplyScalar(0.8));
      setReach(av, neck.clone().addScaledVector(lat, -0.08), neck.clone().addScaledVector(lat, 0.08)); say('Huh. Squishy.', 2400);
    }
    // avatar: clutching, gurgling, convulsing
    const k = Math.min(1, (s - 1.9) / 2.8);
    if (s < 5.0) {
      setReach(av, neck.clone().addScaledVector(lat, -0.08).add(V(rand(-0.01, 0.01), rand(-0.02, 0.02), 0)), neck.clone().addScaledVector(lat, 0.08).add(V(rand(-0.01, 0.01), rand(-0.02, 0.02), 0)));
      setPose(av, Object.assign({}, bp(), { lean: -0.12 + 0.12 * Math.sin(time * 22) * (1 - k * 0.5), side: 0.12 * Math.sin(time * 17) }), 40);
      av.parts.HeadGroup.rotation.set(0.2 * Math.sin(time * 24), 0, 0.15 * Math.sin(time * 19));
      gurgleT -= dt; if (gurgleT <= 0) { gurgleT = 0.35; sfx.gurgle(); if (Math.random() < 0.5) sfx.cough(); }
    } else if (!death.slumped) { death.slumped = true; clearReach(av); av.parts.HeadGroup.rotation.set(0, 0, 0); avFall(5); bloodPoolAt(av.g.position.x - 0.7, av.g.position.z); }
    // Larry holds the throat up, squeezes, tosses
    const hold = s < 2.6 ? neck.clone().add(V(0, 0.05, 0)).lerp(neck.clone().add(avFwd().multiplyScalar(0.45)).add(V(0, 0.1, 0)), (s - 1.9) / 0.7) : lP(0.12, 1.45, 0.5);
    const finalHold = s < 2.6 ? hold : throat.position.clone().lerp(hold, 0.2);
    if (!tossed) {
      setReach(larry, null, finalHold.clone()); throat.position.copy(finalHold); throat.rotation.z = 0.2 * Math.sin(time * 3.4); throat.rotation.x = 0.1 * Math.sin(time * 2.6);
      if (s > 4.4 && !squeezed) { squeezed = true; sfx.wet(); spurt(finalHold, 25, V(0, 0, 0)); }
      if (Math.random() < 0.2) spawnBlood(throat.position.clone().add(V(0, -0.1, 0)), V(0, 0, 0), 0.1, 0.1);
      if (s > 5.6) { tossed = true; clearReach(larry); setPose(larry, { aRx: -2.2, lean: 0.25 }, 14); sfx.swoosh(); death.head = { o: throat, vel: V(-2.4, 2.6, -0.5), axis: V(rand(-1, 1), 0.2, rand(-1, 1)).normalize(), smear: 0 }; dAt(0.5, () => say('Catch!', 1200)); }
    }
  };
  dAt(8.2, () => showDead('Larry ripped your throat out.'));
}

// ---------- SCENE: slit throat, amputate a finger, shove it in, watch you choke ----------
function makeKnife() {
  const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: 0xdcdce4, metalness: 0.9, roughness: 0.2 });
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.034, 0.22), steel); blade.position.z = 0.11;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.034, 0.1), new THREE.MeshStandardMaterial({ color: 0x2a1408, roughness: 0.5 })); handle.position.z = -0.05;
  g.add(blade, handle); return g;
}
function makeFinger() {
  const g = new THREE.Group(), skin = new THREE.MeshStandardMaterial({ color: 0xe6b896, roughness: 0.6 });
  const f = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.09, 8), skin); g.add(f);
  const nail = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.016, 0.006), new THREE.MeshStandardMaterial({ color: 0xf4dccf, roughness: 0.3 })); nail.position.set(0, 0.035, 0.015); g.add(nail);
  const cut = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 8), redMat()); cut.position.y = -0.046; g.add(cut);
  return g;
}
function sceneFinger() {
  const mx = seat.mx, zs = seat.zs, av = death.avatar, t0 = death.t;
  gotoBehind(); setCam(V(mx - 2.6, 1.55, zs + 0.7), V(mx, 1.45, zs + 0.5), 2.2);
  say('Hold still, I wanna try something.', 2600);
  const knife = makeKnife(), finger = makeFinger(); knife.visible = finger.visible = false; scene.add(knife, finger);
  const rh = V(0, 0, 0); let wound = null, cut = false, inserted = false, bubbleT = 0, sawT = 0, coughT = 0, slumped = false, fingerOut = 0.03;
  const cycleStart = 6.0, CYCLE = 2.6, CYCLES = 3;
  death.tick = (dt, time) => {
    const s = death.t - t0, np = avP(0, 1.53, 0.08), f = avFwd(), lat = avLat();
    const clutchL = np.clone().addScaledVector(lat, -0.08), clutchR = np.clone().addScaledVector(lat, 0.08);
    // --- 0.8-1.8 knife appears and moves in ---
    if (s < 0.8) { clearReach(larry); return; }
    if (s < 1.8) { const u = (s - 0.8); rh.copy(avP(0.2, 1.72, -0.2)).lerp(avP(-0.11, 1.55, 0.11), u); knife.visible = true; }
    else if (s < 2.5) {                                      // --- the slit ---
      const u = (s - 1.8) / 0.7; rh.copy(avP(-0.11, 1.54, 0.11)).lerp(avP(0.11, 1.54, 0.11), u);
      if (!wound) { wound = addWound(av, [0, 1.535, 0.078], [0.115, 0.022, 0.03]); addWound(av, [0, 1.43, 0.1], [0.13, 0.14, 0.02]); sfx.slice(); death.shake = 0.5; initBlood(); blood.emitPos.copy(np); blood.emitDir.copy(f).multiplyScalar(0.8); blood.emit = 14; spurt(np, 70, f.clone().multiplyScalar(0.9)); say('Whoopsie.', 1500); }
    }
    else if (s < 3.7) {                                      // --- grab the hand, saw off a finger ---
      rh.copy(clutchR).add(V(0, 0.02 * Math.sin(time * 34), 0)); setReach(larry, clutchR.clone(), null);
      sawT -= dt; if (sawT <= 0) { sawT = 0.45; sfx.saw(); spurt(clutchR, 4, V(0, 0, 0)); }
      if (s > 3.3 && !cut) { cut = true; sfx.rip(); sfx.wet(); finger.visible = true; spurt(clutchR, 50, V(0, 0, 0)); death.shake = 0.4; const st = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), redMat()); st.position.set(0.03, -0.72, 0.03); av.parts.ArmR.add(st); say('Got one!', 1500); }
    }
    else if (s < 4.8) { const u = (s - 3.7) / 1.1; rh.copy(clutchR).lerp(lP(0.15, 1.5, 0.45), u); clearReach(larry); knife.visible = false; }
    else if (s < 5.8) { const u = (s - 4.8) / 1.0; rh.copy(lP(0.15, 1.5, 0.45)).lerp(np.clone().addScaledVector(f, 0.12), u); if (s > 5.3 && !death.said2) { death.said2 = true; say('Right in the slot!', 1800); } }
    else if (!inserted) { inserted = true; sfx.wet(); spurt(np, 40, f.clone().multiplyScalar(0.5)); }
    // --- Larry's hand + held items ---
    if (s < 5.8) { setReach(larry, s > 2.5 && s < 3.7 ? clutchR.clone() : null, rh.clone()); }
    if (knife.visible) { knife.position.copy(rh); lookAlong(knife, np.clone().sub(rh).add(V(0.0001, 0, 0)), V(0, 0, 1)); }
    if (finger.visible && s < 5.8) { finger.position.copy(rh); finger.quaternion.setFromUnitVectors(V(0, 1, 0), np.clone().sub(rh).normalize()); }
    // --- avatar clutches throat ---
    if (s >= 1.9 && s < 5.8) {
      setReach(av, clutchL.clone(), clutchR.clone());
      setPose(av, Object.assign({}, bp(), { lean: -0.1 + 0.08 * Math.sin(time * 15), side: 0.08 * Math.sin(time * 12) }), 30);
      av.parts.HeadGroup.rotation.set(0.12 * Math.sin(time * 20), 0, 0.1 * Math.sin(time * 16));
      coughT -= dt; if (coughT <= 0) { coughT = 0.5; sfx.gurgle(); }
    }
    // --- the finger is in: choking, pulling, getting pushed back in ---
    if (inserted && s < cycleStart + CYCLE * CYCLES) {
      const cs = (s - cycleStart) % CYCLE, ci = Math.floor((s - cycleStart) / CYCLE), ramp = 1 + ci * 0.35;
      let out = 0.03, pushing = false, pulling = false;
      if (cs < 0 ) out = 0.03;
      else if (cs < 0.8) { out = THREE.MathUtils.lerp(0.03, 0.17, cs / 0.8); pulling = true; }
      else if (cs < 1.2) { out = 0.17; pulling = true; }
      else if (cs < 1.6) { out = THREE.MathUtils.lerp(0.17, 0.02, (cs - 1.2) / 0.4); pushing = true; if (!death.pushSfx || death.pushSfx !== ci) { death.pushSfx = ci; sfx.wet(); spurt(np, 25, f.clone().multiplyScalar(0.4)); say(['Nope!', 'Stay in there.', 'Shh shh shh.'][ci % 3], 1400); } }
      else out = 0.02;
      fingerOut = out;
      const fp = np.clone().addScaledVector(f, fingerOut + 0.02);
      finger.position.copy(fp); finger.quaternion.setFromUnitVectors(V(0, 1, 0), f);
      if (pulling) setReach(av, fp.clone().addScaledVector(lat, -0.03), fp.clone().addScaledVector(lat, 0.03));
      else setReach(av, clutchL.clone().add(V(rand(-0.03, 0.03), rand(-0.03, 0.03), 0)), clutchR.clone().add(V(rand(-0.03, 0.03), rand(-0.03, 0.03), 0)));
      setReach(larry, pushing ? fp.clone() : null, pushing ? fp.clone().addScaledVector(f, 0.12) : lP(0.2, 1.3, 0.3));
      setPose(av, Object.assign({}, bp(), { lean: -0.12 + 0.18 * Math.sin(time * 24) * ramp, side: 0.16 * Math.sin(time * 19) * ramp }), 40);
      av.parts.HeadGroup.rotation.set(0.35 * Math.sin(time * 26) * ramp, 0, 0.25 * Math.sin(time * 21));
      coughT -= dt; if (coughT <= 0) { coughT = 0.32; if (Math.random() < 0.6) sfx.cough(); else sfx.gurgle(); death.shake = Math.max(death.shake, 0.12); }
      bubbleT -= dt; if (bubbleT <= 0) { bubbleT = 0.1; spurt(np, 3, f.clone().multiplyScalar(0.3)); }
    } else if (inserted && !slumped) {
      slumped = true; clearReach(av); av.parts.HeadGroup.rotation.set(0.5, 0, 0.2); avFall(4); bloodPoolAt(av.g.position.x - 0.6, av.g.position.z);
      clearReach(larry); setPose(larry, 'stand', 6); say('Shhh. There, there.', 2800);
      finger.position.copy(np.clone().addScaledVector(f, 0.05));
    }
  };
  dAt(6.0 + 2.6 * 3 + 3.2, () => showDead('You choked on your own finger.'));
}

// ---------- break Larry's ankle at the start / kill any NPC ----------
const CINE_STATES = ['dying', 'dead', 'ankle', 'killing', 'swat'];
let realLarry = null, realSeat = null;
sfx.scream = () => { for (let i = 0; i < 10; i++) tone(520 + Math.random() * 700 + i * 30, 0.12, 'sawtooth', 0.08, i * 0.07, 900 + Math.random() * 500); noise(0.7, 2200, 0.12, 'bandpass', 0, 1.5, 0.1); };
const PLAYER_LOOK = { suit: 0x2b4f9a, tie: 0xb30d14, vest: 0x1a1a1a, shirt: 0xffffff, skin: 0xd9a073, hair: 0x3b2314, scale: 1 };
function nearLarry(d = 5.5) { return larry && !larry.poseOn && Math.hypot(larry.g.position.x - player.pos.x, larry.g.position.z - player.pos.z) < d; }
function nearestVictim(maxD = 2.0) {
  let best = null, bd = maxD;
  for (const n of tableNpcs.concat(ambient, spectators)) {
    if (n.dead || n.poseOn || !n.g.visible) continue;
    const d = Math.hypot(player.pos.x - n.g.position.x, player.pos.z - n.g.position.z); if (d < bd) { bd = d; best = n; }
  }
  return best;
}
function canAnkle() { return ['greeting', 'leading', 'arrived'].includes(game.state) && !game.hasSat && !game.ankled && nearLarry(); }
// ============================ THE BAR ============================
const BAR_POS = V(-16, 0, -26.2);
const DRINKS = [
  { name: 'Whiskey on the rocks', cost: 40, buzz: 0.35, icon: '🥃', line: 'Smooth. Don\'t tell Larry.' },
  { name: 'Neon cocktail', cost: 60, buzz: 0.3, icon: '🍹', line: 'Extra umbrella. Extra regrets.' },
  { name: 'Tequila shot', cost: 30, buzz: 0.45, icon: '🥃', line: 'Salt, lime, bad idea.' },
  { name: 'Ice water', cost: 0, buzz: -0.45, icon: '🥤', line: 'Smart. Staying sharp, huh?' },
];
const drunk = { lvl: 0, menu: false, hicT: 9 };
sfx.gulp = () => { tone(190, 0.12, 'sine', 0.2, 0, 90); tone(150, 0.12, 'sine', 0.2, 0.2, 80); tone(130, 0.14, 'sine', 0.2, 0.42, 70); noise(0.25, 500, 0.18, 'lowpass', 0.05); };
const drinkMenuEl = document.createElement('div'); drinkMenuEl.style.cssText = 'position:fixed;left:50%;bottom:16%;transform:translateX(-50%);z-index:30;display:none;background:rgba(18,9,9,.94);border:2px solid #c9a24a;border-radius:12px;padding:14px 18px;color:#fff;font:600 16px system-ui,sans-serif;min-width:340px;box-shadow:0 0 30px rgba(0,0,0,.6)';
const glassEl = document.createElement('div'); glassEl.style.cssText = 'position:fixed;left:50%;bottom:-40px;font-size:150px;z-index:29;display:none;transform:translateX(-50%);filter:drop-shadow(0 8px 12px #000)';
const drunkFx = document.createElement('div'); drunkFx.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2;';
const dstyle = document.createElement('style'); dstyle.textContent = '@keyframes sip{0%{transform:translate(-50%,160px) rotate(0)}30%{transform:translate(-50%,-90px) rotate(0)}60%{transform:translate(-50%,-150px) rotate(-62deg)}80%{transform:translate(-50%,-90px) rotate(-8deg)}100%{transform:translate(-50%,160px) rotate(0)}}';
document.head.appendChild(dstyle); document.body.append(drinkMenuEl, glassEl, drunkFx);
function nearBar() { return Math.hypot(player.pos.x - BAR_POS.x, player.pos.z - BAR_POS.z) < 3.6 && ['greeting', 'leading', 'arrived'].includes(game.state); }
function openDrinkMenu() {
  drunk.menu = true; document.exitPointerLock?.(); setPrompt('');
  drinkMenuEl.innerHTML = '<div style="color:#e8c26a;letter-spacing:.14em;font-size:13px;margin-bottom:8px">THE BAR — WHAT\'LL IT BE?</div>' +
    DRINKS.map((d, i) => `<div data-i="${i}" style="padding:7px 10px;margin:4px 0;border:1px solid #6a5a3a;border-radius:8px;cursor:pointer"><b style="color:#e8c26a;margin-right:10px">${i + 1}</b>${d.icon} ${d.name} <span style="float:right;color:#9fd">${d.cost ? money(d.cost) : 'free'}</span></div>`).join('') +
    '<div style="font-size:12px;color:#999;margin-top:6px">Press 1–4 to order · Esc to leave</div>';
  drinkMenuEl.style.display = 'block'; drinkMenuEl.querySelectorAll('[data-i]').forEach(el => el.onclick = () => drinkOrder(+el.dataset.i));
  say('What can I get you?', 2200, 'Bartender');
}
function closeDrinkMenu() { drunk.menu = false; drinkMenuEl.style.display = 'none'; }
function drinkOrder(i) {
  const d = DRINKS[i]; if (!d) return;
  if (d.buzz > 0 && drunk.lvl > 1.45) { say('You\'re cut off, pal. Have some water.', 2600, 'Bartender'); sfx.click(); return; }
  if (d.cost > game.balance) { say('Come back when you can pay for it.', 2400, 'Bartender'); sfx.lose(); return; }
  game.balance -= d.cost; updateHUD(); closeDrinkMenu(); sfx.click();
  glassEl.textContent = d.icon; glassEl.style.display = 'block'; glassEl.style.animation = 'none'; void glassEl.offsetWidth; glassEl.style.animation = 'sip 1.7s ease-in-out forwards';
  setTimeout(sfx.gulp, 650);
  setTimeout(() => {
    glassEl.style.display = 'none'; drunk.lvl = THREE.MathUtils.clamp(drunk.lvl + d.buzz, 0, 1.8);
    say(d.line, 2600, 'Bartender'); if (drunk.lvl > 0.85 && d.buzz > 0) setTimeout(() => say('Easy there, friend. Gambling and drinking — the house LOVES that.', 3000, 'Larry'), 2800);
  }, 1700);
}
function updateDrunk(dt, time) {
  drunk.lvl = Math.max(0, drunk.lvl - dt * 0.014); const l = drunk.lvl;
  drunkFx.style.backdropFilter = l > 0.04 ? `blur(${(l * 1.9).toFixed(2)}px) saturate(${1 + l * 0.45}) hue-rotate(${(Math.sin(time * 0.9) * l * 14).toFixed(1)}deg)` : 'none';
  drunkFx.style.background = l > 0.5 ? `radial-gradient(ellipse at center, rgba(0,0,0,0) ${60 - l * 12}%, rgba(40,10,40,${0.12 * l}) 100%)` : 'none';
  drunk.hicT -= dt; if (l > 0.5 && drunk.hicT <= 0 && game.state !== 'dying' && game.state !== 'dead') { drunk.hicT = rand(9, 16); say('*hic*', 1200, 'You'); }
}
const dPitch = t => Math.sin(t * 1.3) * 0.035 * drunk.lvl, dYaw = t => Math.sin(t * 0.9 + 1) * 0.05 * drunk.lvl, dRoll = t => Math.sin(t * 1.1) * 0.07 * drunk.lvl;

function roamPrompt() {
  const st = nearestStation(), v = nearestVictim(), parts = [st ? `Press E to play ${st.label}` : 'Walk to any machine stool or table spot, then press E'];
  if (nearBar() && !st) parts.push('Press E to order a drink');
  if (v) parts.push('Press K to kill this person');
  if (canAnkle()) parts.push('Press F to break Larry\'s ankle');
  return parts.join('\n');
}

// ----- ankle break -----
function startAnkle() {
  if (!canAnkle()) return;
  const L = larry, P = player, lp = L.g.position;
  game.state = 'ankle'; setPrompt(''); initBlood(); initFX();
  L.path = []; L.onArrive = null; L.hold = false; L.face = null;
  const k = makeNpc(PLAYER_LOOK); k.g.position.set(P.pos.x, 0, P.pos.z); k.poseOn = true; k.armsLocked = true; k.baseY = 0; k.cur = null; setPose(k, 'stand', 99); k.face = lp;
  Object.assign(death, { on: true, mode: 'ankle', t: 0, ev: [], tweens: [], tick: null, spineTick: null, hold: null, held: null, cleanup: null, head: null, stump: null, shake: 0, fighting: false, fightOpen: false, avatar: k });
  setDeathCamInit(); setCine(true);
  L.g.rotation.y = Math.atan2(lp.x - P.pos.x, lp.z - P.pos.z);                // Larry has his back to you
  L.poseOn = true; L.baseY = 0; L.cur = null; L.armsLocked = true; setPose(L, 'stand', 99);
  const ry = L.g.rotation.y, fx = Math.sin(ry), fz = Math.cos(ry), rx = Math.cos(ry), rz = -Math.sin(ry);
  moveTo(k, lp.x - fx * 0.75, lp.z - fz * 0.75, 0.6);
  setCam(V(lp.x + rx * 1.7 - fx * 0.5, 0.6, lp.z + rz * 1.7 - fz * 0.5), V(lp.x - fx * 0.3, 0.45, lp.z - fz * 0.3), 3.2);
  const ankle = () => L.parts.LegR.localToWorld(V(0, -0.82, 0));
  let down = false;
  dAt(0.8, () => { setPose(k, 'windK', 20); });
  dAt(1.1, () => { setPose(k, 'stomp', 36); sfx.swoosh(); });
  dAt(1.28, () => {
    const a = ankle(); impact(a, 1.7, true); sfx.crack(); dAt(0.1, () => sfx.crack()); dAt(0.25, () => sfx.wet()); slowmo(0.2, 0.9);
    setPose(L, Object.assign({}, PZ.stand, { lRz: 1.15, lRx: 0.5, side: -0.25, lean: 0.12, aLx: -0.5, aRx: -0.5 }), 40);
    const bone = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.2, 6), new THREE.MeshStandardMaterial({ color: 0xf4ecd8, roughness: 0.4 })); bone.position.set(0.08, -0.78, 0.08); bone.rotation.z = -1.1; L.parts.LegR.add(bone);
    spurt(a, 60, V(0, 0, 0)); say('AAAAAAGH!!', 2200, 'Larry'); sfx.scream();
  });
  dAt(2.0, () => { down = true; setPose(L, Object.assign({}, PZ.ko, { y: 0.14, lRz: 1.15 }), 6); });
  dAt(2.6, () => { setPose(k, 'victory', 8); say('MY ANKLE!! YOU BROKE MY ANKLE!!', 2800, 'Larry'); });
  dAt(3.6, () => setCam(V(k.g.position.x - 1.2, 1.7, k.g.position.z + 2.6), V(lp.x, 0.5, lp.z), 2.2));
  let scr = 0;
  death.tick = (dt, time) => {
    if (!down) return;
    setReach(L, null, ankle());
    setPose(L, Object.assign({}, PZ.ko, { y: 0.14, lRz: 1.15, side: 0.35 * Math.sin(time * 8), lean: -1.5 + 0.12 * Math.sin(time * 6), aLx: 0.3 + 0.4 * Math.sin(time * 9) }), 12);
    scr -= dt; if (scr <= 0) { scr = 1.6; sfx.scream(); death.shake = Math.max(death.shake, 0.1); }
  };
  dAt(5.2, () => say('I... I will remember this...', 2400, 'Larry'));
  dAt(6.4, () => endAnkle());
}
function endAnkle() {
  const k = death.avatar, L = larry;
  death.on = false; death.mode = null; setCine(false); death.tick = null;
  player.pos.set(k.g.position.x, 1.7, k.g.position.z); player.yaw = Math.atan2(-(L.g.position.x - k.g.position.x), -(L.g.position.z - k.g.position.z)); player.pitch = 0.2; player.seated = false;
  scene.remove(k.g); death.avatar = null; game.state = 'arrived'; game.ankled = true;
  if (!seat) pickMachine();
  banner('GO ANYWHERE', 2400); say('Larry\'s down. Pick any machine or table you like!', 4200, 'Narrator');
  setTimeout(() => { if (larry === L && L.poseOn) setPose(L, 'stand', 5); }, 9000);
  setTimeout(() => { if (larry !== L || game.state === 'dying' || game.state === 'dead') return; resetPerson(L); L.limp = true; L.speed = 1.1; L.face = null; say('Right... let\'s get you a seat.', 3000, 'Larry'); }, 10500);
}

// ----- kill any NPC with a random death animation -----
function tryKill() {
  if (game.state !== 'arrived') return;
  const v = nearestVictim(); if (!v) { say('Get closer to someone first.', 1800, 'You'); return; }
  beginKill(v, pick(GORE_NOSHOT));
}
function beginKill(npc, kind) {
  game.state = 'killing'; setPrompt(''); initBlood(); initFX(); npc.dead = true;
  realSeat = seat; realLarry = realLarry || larry;
  const vx = npc.g.position.x, vz = npc.g.position.z;
  seat = { mx: vx, mz: vz - 1, zs: vz, aisleZ: vz + 1.6, standing: true, kind: 'kill', eye: V(vx, 1.7, vz), pitch: 0 };
  const k = makeNpc(PLAYER_LOOK); k.g.position.set(player.pos.x, 0, player.pos.z); k.g.rotation.y = Math.atan2(vx - player.pos.x, vz - player.pos.z);
  k.poseOn = true; k.armsLocked = true; k.baseY = 0; k.cur = null; k.path = []; k.face = null; setPose(k, 'stand', 99);
  npc.poseOn = true; npc.cur = null; npc.baseY = 0; npc.armsLocked = true; npc.path = []; npc.face = null; npc.hold = false; npc.cheer = 0; setPose(npc, 'standTable', 99); npc.g.rotation.y = Math.PI;
  larry = k;
  Object.assign(death, { on: true, mode: 'kill', t: 0, ev: [], tweens: [], tick: null, spineTick: null, hold: null, held: null, cleanup: null, head: null, stump: null, shake: 0, fighting: false, fightOpen: false, dir: V(-1, 0, 0),
    nervePulled: false, braidSaid: false, roped: false, hung: false, poolSet: false, tossed: false, slumped: false, said2: false, pushSfx: null, armHeld: null, avatar: npc, avPoseName: 'standTable', baseY: 0 });
  game.speaker = 'You'; setDeathCamInit(); setCine(true); sfx.gasp();
  startScene(kind);
}
function endKill() {
  const k = larry, v = death.avatar; death.on = false; death.mode = null; death.tick = null; death.spineTick = null; death.hold = null; setCine(false); game.speaker = null;
  death.cleanup?.(); death.cleanup = null;
  player.pos.set(k.g.position.x, 1.7, k.g.position.z); player.yaw = Math.atan2(-(v.g.position.x - k.g.position.x), -(v.g.position.z - k.g.position.z)); player.pitch = 0.25; player.seated = false;
  scene.remove(k.g); larry = realLarry; seat = realSeat; death.avatar = null; game.state = 'arrived'; game.kills = (game.kills || 0) + 1;
  spectators.forEach(n => { if (n !== v) { n.cheer = 0; } }); sfx.gasp();
  const lines = ['HEY! Not on my carpet!', 'Who do you think is paying for the cleanup?!', 'You... you can\'t just DO that!'];
  say(pick(lines), 3200, 'Larry'); larry.face = null;
  if (game.kills >= 3 && !game.punishing) { game.punishing = true; setTimeout(() => say('That\'s THREE. You are DONE.', 3000, 'Larry'), 3500); setTimeout(punish, 6500); }
}
function punish() {
  if (!(game.state === 'arrived' || game.state === 'seated')) { setTimeout(punish, 1500); return; }
  if (game.state === 'arrived') seat = { mx: player.pos.x, mz: player.pos.z - 1, zs: player.pos.z, aisleZ: player.pos.z + 1.6, standing: true, kind: 'none', eye: V(player.pos.x, 1.7, player.pos.z), pitch: 0 };
  clearReach(larry); larry.limp = false; die();
}

// ============================ S.W.A.T. RAID + THE BIG CINEMATIC ============================
sfx.rifle = () => { noise(0.07, 3000, 0.35, 'highpass'); tone(180, 0.06, 'square', 0.1, 0, 90); };
sfx.beep = () => tone(1400, 0.12, 'square', 0.12);
sfx.crash = () => { noise(0.5, 500, 0.7, 'lowpass'); tone(70, 0.4, 'sine', 0.5, 0, 30); noise(0.3, 3000, 0.3, 'highpass', 0.05); };
sfx.boom = () => { noise(1.6, 250, 1.0, 'lowpass', 0, 0.6, 0.02); tone(48, 1.4, 'sine', 0.9, 0, 18); noise(0.5, 1500, 0.5, 'bandpass'); };
sfx.wind = () => noise(1.4, 900, 0.14, 'bandpass', 0, 0.6, 0.4);

const swatG = { list: [], lights: [], t: 0, aiT: 0, on: false, sir: null };
let typedBuf = '';
const cin = { P: null, L: null, S: [], proj: [], booms: [], blast: [], fall: [], sky: null, leftFn: null, eyes: null, sp: null, fireOn: false, env: null };

function siren(on) {
  if (!on) { if (swatG.sir) { try { swatG.sir.o.stop(); swatG.sir.l.stop(); } catch (e) {} swatG.sir = null; } return; }
  if (swatG.sir) return;
  const c = A(), o = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
  o.type = 'sawtooth'; o.frequency.value = 760; l.frequency.value = 0.9; lg.gain.value = 260; l.connect(lg).connect(o.frequency); g.gain.value = 0.04; o.connect(g).connect(c.destination); o.start(); l.start(); swatG.sir = { o, l };
}

// ---------- fire / smoke particles (soft additive sprites) ----------
const flames = { pts: null, N: 1000, V: [], life: [], max: [], next: 0, col: null };
function initFire() {
  if (flames.pts) return;
  const pos = new Float32Array(flames.N * 3).fill(-1e4), col = new Float32Array(flames.N * 3);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sprite = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, true);
  flames.pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.3, map: sprite, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); flames.pts.frustumCulled = false; scene.add(flames.pts);
  for (let i = 0; i < flames.N; i++) { flames.V.push(V(0, 0, 0)); flames.life.push(0); flames.max.push(1); }
}
function spawnFire(pos, n = 10, spread = 0.5, speed = 2, up = 1) {
  const p = flames.pts.geometry.attributes.position;
  for (let k = 0; k < n; k++) { const i = flames.next; flames.next = (i + 1) % flames.N; p.setXYZ(i, pos.x + rand(-spread, spread), pos.y + rand(-spread, spread), pos.z + rand(-spread, spread)); flames.V[i].set(rand(-1, 1) * speed, rand(0.2, 1.2) * speed * up, rand(-1, 1) * speed); flames.life[i] = flames.max[i] = rand(0.5, 1.7); }
}
function updateFire(dt) {
  if (!flames.pts) return;
  const p = flames.pts.geometry.attributes.position, c = flames.pts.geometry.attributes.color;
  for (let i = 0; i < flames.N; i++) if (flames.life[i] > 0) {
    flames.life[i] -= dt; const v = flames.V[i], u = Math.max(0, flames.life[i] / flames.max[i]);
    p.setXYZ(i, p.getX(i) + v.x * dt, p.getY(i) + v.y * dt, p.getZ(i) + v.z * dt); v.y += 0.8 * dt;
    c.setXYZ(i, (1.0 * u + 0.1) * 0.6, (0.55 * u * u + 0.05) * 0.6, 0.12 * u * u * u * 0.6);
    if (flames.life[i] <= 0) p.setXYZ(i, 0, -1e4, 0);
  }
  p.needsUpdate = true; c.needsUpdate = true;
}
function bigBoom(pos, r = 3, power = 1) {
  const mk = (color, s, dur) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.copy(pos); scene.add(m); cin.booms.push({ m, t: 0, dur, s }); };
  mk(0xffffff, r * 0.7, 0.35); mk(0xffd060, r, 0.7); mk(0xff6a1a, r * 1.35, 1.1);
  sparkBurst(pos, 120, 12); ring(pos, power * 2.2, 0xffc080); sfx.boom(); death.shake = Math.max(death.shake, 0.8 * power);
  initFire(); spawnFire(pos, 140, r * 0.5, r * 1.1);
}
function whiteFlash(a = 1, fade = 0.9) { const f = $('flash'); f.style.transition = 'none'; f.style.background = '#fff'; f.style.opacity = a; setTimeout(() => { f.style.transition = `opacity ${fade}s`; f.style.opacity = 0; setTimeout(() => f.style.background = '#f00', fade * 1000 + 50); }, 60); }
function cinCommon(dt, time) {
  cin.booms = cin.booms.filter(b => { b.t += dt; const u = Math.min(1, b.t / b.dur); b.m.scale.setScalar(b.s * (0.2 + (1 - Math.pow(1 - u, 3)) * 1.0)); b.m.material.opacity = 0.9 * (1 - u); if (u >= 1) { scene.remove(b.m); return false; } return true; });
  cin.proj = cin.proj.filter(p => { p.t += dt; const u = Math.min(1, p.t / p.dur); p.m.position.lerpVectors(p.from, p.to, u); if (u >= 1) { scene.remove(p.m); p.hit && p.hit(); return false; } return true; });
  cin.blast = cin.blast.filter(b => { b.v.y -= 9.8 * dt; b.o.position.addScaledVector(b.v, dt); b.o.rotation.x += b.w.x * dt; b.o.rotation.z += b.w.z * dt; if (b.o.position.y < 0 && b.v.y < 0) { b.o.position.y = 0; b.v.set(0, 0, 0); b.w.set(0, 0, 0); } if (b.n) b.n.baseY = b.o.position.y; return true; });
  updateFire(dt); drawSpeed(cin.speed || 0);
}
function shootTracer(from, to, hit) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.9), new THREE.MeshBasicMaterial({ color: 0xffe08a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  m.position.copy(from); m.lookAt(to); scene.add(m); cin.proj.push({ m, from: from.clone(), to: to.clone(), t: 0, dur: Math.max(0.05, from.distanceTo(to) / 70), hit });
}

// ---------- SWAT people ----------
const swatTex = () => canvasTex(128, 48, (g, w, h) => { g.fillStyle = '#0a0a0c'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffd23a'; g.font = 'bold 36px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SWAT', w / 2, h / 2 + 2); }, true);
function makeRifle() {
  const g = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.4, metalness: 0.6 });
  const add = (geo, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, dark); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
  add(new THREE.BoxGeometry(0.07, 0.09, 0.55), 0, 0, 0.1); add(new THREE.CylinderGeometry(0.014, 0.014, 0.32, 8), 0, 0.01, 0.52, Math.PI / 2);
  add(new THREE.BoxGeometry(0.05, 0.1, 0.22), 0, -0.01, -0.28); add(new THREE.BoxGeometry(0.05, 0.16, 0.07), 0, -0.12, 0.1); add(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8), 0, 0.07, 0.38, Math.PI / 2);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(0.55, 6, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beam.rotation.x = -Math.PI / 2; beam.position.set(0, 0.07, 3.45); g.add(beam); return g;
}
function makeSwat() {
  const n = makeNpc({ suit: 0x15191f, tie: 0x15191f, vest: 0x0c0f13, shirt: 0x15191f, skin: pick(SKINS), hair: 0x111111, speed: 3.8, scale: rand(0.98, 1.08) });
  const p = n.g.children[0], hg = n.parts.HeadGroup, navy = new THREE.MeshStandardMaterial({ color: 0x10151c, roughness: 0.5, metalness: 0.2 });
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.178, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), navy); helmet.scale.set(1, 0.95, 1.08); helmet.position.set(0, 0.13, -0.005); hg.add(helmet);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.055, 0.04), new THREE.MeshStandardMaterial({ color: 0x0a0a10, roughness: 0.1, metalness: 0.9, emissive: 0x112233 })); visor.position.set(0, 0.135, 0.138); hg.add(visor);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.46, 0.36), navy); vest.position.set(0, 1.22, 0); p.add(vest);
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.13), new THREE.MeshBasicMaterial({ map: swatTex() })); patch.position.set(0, 1.28, -0.182); patch.rotation.y = Math.PI; p.add(patch);
  const rifle = makeRifle(); rifle.position.set(0.02, 1.28, 0.42); p.add(rifle); n.rifle = rifle;
  n.parts.ArmL.rotation.set(-1.45, 0, -0.18); n.parts.ArmR.rotation.set(-1.4, 0, 0.15); n.armsLocked = true; n.isSwat = true;
  return n;
}
const rifleMuzzle = s => s.rifle.localToWorld(V(0, 0.01, 0.7));
const neckOf = n => n.g.children[0].localToWorld(V(0, 1.55, 0));

// ---------- raid trigger ----------
function startRaid() {
  if (!game.started || swatG.on || game.state === 'ready' || game.state === 'raid' || CINE_STATES.includes(game.state)) return;
  swatG.on = true;
  if (player.seated) { player.seated = false; player.pos.set(seat.mx, 1.7, seat.zs + 0.9); $('bets').style.display = 'none'; showPanel(''); }
  game.state = 'raid'; setPrompt(''); larry.path = []; larry.onArrive = null; larry.hold = false;
  banner('S.W.A.T. RAID!', 3200); say('POLICE! EVERYBODY ON THE GROUND! WHERE IS HE?!', 3500, 'SWAT'); siren(true); sfx.gasp();
  for (let i = 0; i < 8; i++) { const s = makeSwat(); s.g.position.set(rand(-1.4, 1.4), 0, 12 + i * 0.9); s.g.rotation.y = Math.PI; swatG.list.push(s); }
  tableNpcs.concat(ambient, spectators).forEach(n => { if (n.poseOn) return; n.path = []; n.cheer = 0; n.poseOn = true; n.baseY = 0; n.cur = null; n.armsLocked = true; setPose(n, { aLx: -2.9, aRx: -2.9, aLz: -0.25, aRz: 0.25, lean: 0.05, y: -0.1 }, 10); });
  [[0xff2020, 0, 6, 2], [0x2040ff, 0, 6, -10]].forEach(([c, x, y, z]) => { const l = new THREE.PointLight(c, 0, 34, 2); l.position.set(x, y, z); scene.add(l); swatG.lights.push(l); });
  swatG.t = 0; swatG.aiT = 0;
}
function updateRaid(dt, time) {
  swatG.t += dt; swatG.aiT -= dt;
  swatG.lights.forEach((l, i) => { l.intensity = (Math.floor(time * 6 + i) % 2) ? 170 : 0; });
  if (swatG.aiT <= 0) { swatG.aiT = 0.35; swatG.list.forEach(s => { s.path = [V(player.pos.x, 0, player.pos.z)]; }); }
  setPrompt('RUN! The SWAT team is hunting for you...');
  const caught = swatG.list.some(s => Math.hypot(s.g.position.x - player.pos.x, s.g.position.z - player.pos.z) < 4.5);
  if (caught || swatG.t > 16) startSwatCinematic();
}

// ---------- the casino part of the cinematic ----------
function startSwatCinematic() {
  if (game.state !== 'raid') return;
  const L = realLarry; game.state = 'swat'; swatG.on = false; setPrompt(''); initBlood(); initFX(); initFire(); setCine(true); realSeat = seat;
  Object.assign(death, { on: true, mode: 'swat', t: 0, ev: [], tweens: [], tick: null, ticks: [cinCommon], spineTick: null, hold: null, held: null, cleanup: null, head: null, stump: null, shake: 0, fighting: false, fightOpen: false, dir: V(-1, 0, 0), avatar: L, avPoseName: 'standTable', baseY: 0 });
  const P = makeNpc(PLAYER_LOOK); P.g.position.set(0, 0, -3); P.g.rotation.y = 0; P.poseOn = true; P.armsLocked = true; P.baseY = 0; P.cur = null; P.path = []; P.face = null; setPose(P, 'guard', 99);
  cin.P = P; cin.L = L; larry = P; cin.S = swatG.list; game.speaker = null;
  resetPerson(L); L.poseOn = true; L.baseY = 0; L.cur = null; L.armsLocked = true; L.path = []; L.hold = false; L.face = null; L.g.position.set(1.4, 0, -4.4); L.g.rotation.y = 0; setPose(L, 'standTable', 99); L.parts.Shotgun.visible = false;
  seat = { mx: 1.4, mz: -5, zs: -4.4, aisleZ: -2.8, standing: true, kind: 'swat', eye: V(1.4, 1.7, -4.4), pitch: 0 };
  const spots = [[-0.7, -1.2], [1.9, -1.8], [-3, 2.5], [-1, 3.4], [1, 3.4], [3, 2.5], [0, 5.5], [0, 9]];
  cin.S.forEach((s, i) => { const sp = spots[i % spots.length]; s.g.position.set(sp[0], 0, sp[1]); s.path = []; s.hold = false; s.face = P.g.position; s.cur = null; s.poseOn = false; s.baseY = 0; s.dead = false; });
  setDeathCamInit(); setCam(V(3.4, 1.8, -8.0), V(0, 1.4, 3), 1.6); death.fov = 60;
  const at = (t, f) => death.ev.push([t, f]);
  at(0.3, () => say('FREEZE! HANDS WHERE I CAN SEE THEM!', 2600, 'SWAT'));
  at(1.8, () => { setPose(L, { aRx: -1.7, aRz: 0.5, lean: 0.1 }, 10); say('That\'s HIM! Shoot him, officers!', 2600, 'Larry'); });
  at(3.4, () => say('...Larry. Seriously?', 2000, 'You'));
  at(3.8, () => { P.face = L.g.position; moveTo(P, 1.4, -5.4, 0.45); setPose(P, 'windR', 18); });
  at(4.2, () => cinRip());
}

function cinRip() {
  const P = cin.P, L = cin.L; let sepT = 0, chained = null;
  setCam(V(-2.2, 1.6, -3.4), V(1.4, 1.55, -4.6), 3); death.fov = 50; setPose(P, 'stand', 10);
  ripSequence((holder, hp) => {
    sepT = death.t; death.held = holder; setPose(L, Object.assign({}, PZ.dead, { y: 0.14 }), 5);
    const sp = makeSpine(); cin.sp = sp; const n0 = avP(0, 1.55, -0.05), n1 = avP(0, 0.95, -0.1);
    for (let i = 0; i < sp.N; i++) { const q = n0.clone().lerp(n1, Math.min(1, i / 10)); sp.p.push(q.clone()); sp.q.push(q.clone()); }
    say('Mmm, nice and crunchy.', 2000, 'You');
    death.hold = (s, hold) => { const Pp = P.g.position; hold.lerp(V(Pp.x + 0.3, 1.5, Pp.z + 0.2), 0.15); setReach(P, cin.leftFn ? cin.leftFn() : null, hold.clone()); };
    death.spineTick = (dt) => {
      const ss = death.t - sepT, top = death.held ? death.held.position.clone().add(V(0, -0.12, 0)) : null;
      let bottom = null; if (ss < 0.9) bottom = avP(0, 0.95, -0.1); else if (chained) bottom = neckOf(chained);
      if (ss >= 0.9 && !cin.spineFree) { cin.spineFree = true; sfx.rip(); spurt(avP(0, 0.95, -0.1), 70, V(0, 0, -0.4)); death.shake = 0.5; }
      spineStep(sp, dt, top, bottom);
    };
    // --- lasso a SWAT officer and chain him with the spine ---
    dAt(1.3, () => {
      const s0 = cin.S[0]; sfx.whip(); death.shake = 0.3; setPose(P, { lean: 0.4, twist: -0.3 }, 20); say('GET IT OFF ME!!', 2000, 'SWAT');
      s0.poseOn = true; s0.cur = null; s0.baseY = 0; s0.armsLocked = true; setPose(s0, 'hurt', 18); moveTo(s0, 0.7, -4.4, 0.4); s0.face = P.g.position;
      dAt(0.45, () => { chained = s0; sfx.crack(); sfx.gurgle(); setPose(s0, Object.assign({}, PZ.crouch, { lean: 0.55 }), 8); setPose(P, 'stand', 8); });
      dAt(1.2, () => sfx.gurgle());
    });
    // --- gouge Larry's eyes ---
    dAt(3.2, () => {
      const hg = death.held.children[0], eyeW = sx => hg.localToWorld(V(sx * 0.052, 0.14, 0.12));
      cin.leftFn = () => eyeW(-0.2); setCam(V(0.3, 1.9, -3.0), V(1.3, 1.55, -4.4), 3); death.fov = 42;
      dAt(0.8, () => {
        sfx.wet(); sfx.wet(); say('Got his peepers!', 1800, 'You');
        const mk = () => { const g = new THREE.Group(), w = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.2 })), i = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0x222233 })); i.position.z = 0.024; g.add(w, i); const t = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 5), redMat()); t.rotation.x = Math.PI / 2; t.position.z = -0.06; g.add(t); scene.add(g); return g; };
        cin.eyes = [mk(), mk()]; spurt(eyeW(0), 40, V(0, 0, 0)); death.shake = 0.3; cin.eyeHand = true; death.ticks.push(() => { if (cin.eyes && cin.eyeHand && cin.leftFn) { const h = cin.leftFn(); if (h) cin.eyes.forEach((e, i) => e.position.copy(h).add(V((i ? 1 : -1) * 0.035, 0, 0))); } });
        [-1, 1].forEach(sx => { const so = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), redMat()); so.position.set(sx * 0.052, 0.14, 0.12); hg.add(so); });
        cin.leftFn = () => P.g.localToWorld(V(-0.15, 1.2, 0.5)); cin.eyeHand = true;
      });
      // --- shove the eyes into a SWAT rifle ---
      dAt(2.2, () => {
        const s1 = cin.S[1]; s1.poseOn = false; moveTo(P, 1.5, -2.9, 0.7); setCam(V(-1.8, 1.7, -1.0), V(1.8, 1.4, -2.2), 3); s1.face = P.g.position; say('Hey—what are you doing?!', 1800, 'SWAT');
        dAt(0.8, () => { cin.leftFn = () => rifleMuzzle(s1); cin.eyeHand = 'rifle'; sfx.wet(); });
        dAt(1.9, () => {
          const mz = rifleMuzzle(s1); bigBoom(mz, 1.4, 0.8); whiteFlash(0.5, 0.35); (cin.eyes || []).forEach(e => scene.remove(e)); cin.eyes = null; cin.eyeHand = false;
          s1.poseOn = true; s1.cur = null; s1.baseY = 0; s1.armsLocked = true; setPose(s1, 'flail', 25); moveTo(s1, s1.g.position.x + 1.6, s1.g.position.z + 2.2, 0.5, 0.8); dAt(0.7, () => setPose(s1, Object.assign({}, PZ.ko, { y: 0.14 }), 8));
          s1.g.traverse(m => { if (m.isMesh && m.material && m.material.name === 'Skin') m.material.color.set(0x140806); }); spurt(V(mz.x, 1.6, mz.z), 80, V(0, 0, 0)); slowmo(0.25, 0.7);
          s1.rifle.visible = false; setPose(P, 'hurt', 20); say('Oops.', 1400, 'You');
          dAt(1.1, () => { // drop Larry's head and spine
            clearReach(P); cin.leftFn = null; const h = death.held; death.held = null; death.hold = null; if (h) death.head = { o: h, vel: V(-1.8, 2.2, -0.8), axis: V(rand(-1, 1), 0.2, rand(-1, 1)).normalize(), smear: 0 };
            setPose(P, 'stand', 8); dAt(0.8, pickupShotgun);
          });
        });
      });
    });
  }, death.t, V(0, 0, -1));
}

function pickupShotgun() {
  const P = cin.P, L = cin.L, src = tpl.larry.getObjectByName('Shotgun'), prop = src.clone(true); prop.visible = true;
  prop.position.set(L.g.position.x + 0.3, 0.12, L.g.position.z - 0.5); prop.rotation.set(0, 0.8, 0); scene.add(prop); setCam(V(-1.8, 1.4, -2.0), V(1.6, 0.6, -5.0), 3);
  moveTo(P, prop.position.x - 0.5, prop.position.z, 0.8); say('That\'s Larry\'s shotgun...', 1800, 'You');
  dAt(0.9, () => {
    P.g.children[0].add(prop); prop.position.copy(POSE.low.pos); prop.rotation.set(0.3, 0, 0); P.parts.Shotgun = prop; P.parts.Pump = prop.getObjectByName('Pump');
    P.rig = { on: true, pos: POSE.low.pos.clone(), tPos: POSE.aim.pos.clone(), pitch: 0.3, tPitch: -0.05, dip: 0, tDip: 0, pump: 0, tPump: 0, pump0: P.parts.Pump.position.z, pumpY: P.parts.Pump.position.y };
    sfx.pumpBack(); dAt(0.2, () => sfx.pumpFwd()); say('Thanks, Larry.', 1600, 'You'); dAt(1.0, fightSquad);
  });
}

function swatShoot(s) {
  const P = cin.P; if (!s || s.dead || s.chained) return; const mz = rifleMuzzle(s), tgt = V(P.g.position.x + rand(-1, 1), rand(0.2, 1.2), P.g.position.z + rand(-0.6, 0.6));
  sfx.rifle(); flashAt(mz, 0.25); sparkBurst(mz, 6, 3); shootTracer(mz, tgt, () => { sparkBurst(tgt, 10, 3); sfx.crack(); });
}
function pFire(tg) {
  const P = cin.P, r = P.rig, dir = V(tg.g.position.x - P.g.position.x, 0, tg.g.position.z - P.g.position.z).normalize();
  P.face = tg.g.position; sfx.shotgun(); death.shake = 0.5; r.tPitch = -0.45; dAt(0.18, () => { r.tPitch = POSE.aim.pitch; });
  P.g.updateMatrixWorld(true); const mz = P.parts.Shotgun.localToWorld(V(0, 0.1, 0.9)); flashAt(mz, 0.7); sparkBurst(mz, 20, 5);
  tg.dead = true; tg.poseOn = true; tg.cur = null; tg.baseY = 0; tg.armsLocked = true; tg.face = null; tg.rifle && (tg.rifle.visible = true);
  impact(chestOf(tg), 1.5, true); spurt(chestOf(tg), 60, dir.clone().multiplyScalar(0.8)); setPose(tg, 'flail', 25);
  moveTo(tg, tg.g.position.x + dir.x * 2.6, tg.g.position.z + dir.z * 2.6, 0.55, 0.7); dAt(0.7, () => { setPose(tg, Object.assign({}, PZ.ko, { y: 0.14 }), 8); bloodPoolAt(tg.g.position.x, tg.g.position.z); });
  dAt(0.45, () => { r.tPump = 0.14; sfx.pumpBack(); }); dAt(0.75, () => { r.tPump = 0; sfx.pumpFwd(); });
}
function fightSquad() {
  const P = cin.P, S = cin.S, targets = [S[2], S[3], S[4], S[5], S[6]]; cin.fireOn = true;
  setCam(V(-4.2, 1.8, -8.0), V(0, 1.3, 1), 2.5); death.fov = 68; say('DROP THE GUN!', 1600, 'SWAT');
  let fireT = 0; death.ticks.push((dt) => { if (!cin.fireOn) return; fireT -= dt; if (fireT <= 0) { fireT = 0.2; const alive = S.filter(s => !s.dead && s !== S[0] && s !== S[1] && s !== S[7]); if (alive.length) swatShoot(pick(alive)); } });
  const times = [1.3, 2.7, 4.0, 5.3, 6.6];
  times.forEach((t, i) => {
    dAt(t - 0.6, () => { moveTo(P, P.g.position.x + (i % 2 ? 1.6 : -1.6), P.g.position.z + 0.3, 0.35); });
    dAt(t, () => { pFire(targets[i]); if (i === 2) slowmo(0.3, 0.5); });
  });
  dAt(2.0, () => setCam(V(4.5, 1.5, -4.5), V(-1, 1.4, 2), 3)); dAt(4.4, () => setCam(V(0, 1.0, -7), V(0, 1.4, 5), 3)); dAt(6.0, () => setCam(V(-3, 1.8, -2), V(1, 1.3, 4), 3));
  dAt(7.6, () => { cin.fireOn = false; bombSequence(); });
}
function bombSequence() {
  const P = cin.P, S7 = cin.S[7]; S7.g.position.set(0, 0, 8); S7.poseOn = true; S7.cur = null; S7.armsLocked = true; S7.baseY = 0; S7.face = P.g.position; setPose(S7, { aRx: -2.6, aRz: 0.3, lean: 0.1 }, 8);
  setCam(V(0, 2.2, -3.5), V(0, 1.6, 8), 3); say('If I can\'t have you... NOBODY CAN!', 2800, 'SWAT'); setPose(P, 'guard', 10);
  const charges = []; [[-3, -1], [3, -1], [-3, -9], [3, -9], [0, 5], [-6, 3], [6, 3]].forEach(([x, z]) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.2), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff0000, emissiveIntensity: 0 })); m.position.set(x, 0.07, z); scene.add(m); charges.push(m); });
  let bt = 0, beepT = 0, n = 0; death.ticks.push((dt, time) => { bt += dt; charges.forEach((m, i) => { m.material.emissiveIntensity = (Math.floor(time * 8 + i) % 2) ? 3 : 0; }); beepT -= dt; if (beepT <= 0 && n < 9) { beepT = 0.5 - n * 0.04; n++; sfx.beep(); } });
  dAt(1.0, () => { moveTo(P, 0, -11, 1.8); say('Charges armed! RUN!', 1800, 'You'); });
  dAt(3.2, casinoBoom);
}
function casinoBoom() {
  const P = cin.P; whiteFlash(1, 1.2); slowmo(0.25, 1.3); death.shake = 1.6; siren(false);
  [[0, 1.5, 6], [-5, 2, 0], [5, 2, -2], [0, 2, -9], [-4, 2, -14], [4, 2, -14]].forEach((p, i) => dAt(i * 0.12, () => bigBoom(V(...p), 4.5, 1.4)));
  machines.forEach(m => { if (Math.hypot(m.mx, m.mz + 4) < 22) { const d = V(m.mx, 0, m.mz + 4).normalize(); cin.blast.push({ o: m.group, v: V(d.x * rand(6, 16), rand(6, 14), d.z * rand(6, 16)), w: V(rand(-4, 4), 0, rand(-4, 4)) }); } });
  [...tableNpcs, ...ambient].forEach(n => { n.poseOn = true; setPose(n, 'flail', 6); cin.blast.push({ o: n.g, n, v: V(rand(-8, 8), rand(5, 10), rand(-8, 8)), w: V(rand(-3, 3), 0, rand(-3, 3)) }); });
  cin.S.forEach(s => { if (!s.dead) { s.poseOn = true; setPose(s, 'flail', 6); cin.blast.push({ o: s.g, n: s, v: V(rand(-5, 5), rand(5, 10), rand(-10, -4)), w: V(rand(-3, 3), 0, rand(-3, 3)) }); } });
  if (P.rig) P.rig.on = false; setPose(P, 'flail', 8); moveTo(P, 0, -29.4, 1.0, 5); setCam(V(0, 2.4, -17), V(0, 1.8, -30), 6); death.fov = 92; say('AAAAAGH!!', 1600, 'You'); sfx.scream();
  dAt(1.1, () => { whiteFlash(1, 0.9); startExterior(); });
}

// ---------- the skyscraper / city (v2: detailed, close-up cameras) ----------
const smoke = { pts: null, N: 500, V: [], life: [], max: [], next: 0 };
function initSmoke() {
  if (smoke.pts) return;
  const pos = new Float32Array(smoke.N * 3).fill(-1e4), col = new Float32Array(smoke.N * 3);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const spr = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, true);
  smoke.pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 14, map: spr, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false })); smoke.pts.frustumCulled = false; scene.add(smoke.pts);
  for (let i = 0; i < smoke.N; i++) { smoke.V.push(V(0, 0, 0)); smoke.life.push(0); smoke.max.push(1); }
}
function spawnSmoke(pos, n = 3, spread = 4) {
  const p = smoke.pts.geometry.attributes.position;
  for (let k = 0; k < n; k++) { const i = smoke.next; smoke.next = (i + 1) % smoke.N; p.setXYZ(i, pos.x + rand(-spread, spread), pos.y + rand(-spread, spread), pos.z + rand(-spread, spread)); smoke.V[i].set(rand(2, 8), rand(6, 14), rand(-2, 2)); smoke.life[i] = smoke.max[i] = rand(3, 6); }
}
function updateSmoke(dt) {
  if (!smoke.pts) return;
  const p = smoke.pts.geometry.attributes.position, c = smoke.pts.geometry.attributes.color;
  for (let i = 0; i < smoke.N; i++) if (smoke.life[i] > 0) {
    smoke.life[i] -= dt; const v = smoke.V[i], u = Math.max(0, smoke.life[i] / smoke.max[i]);
    p.setXYZ(i, p.getX(i) + v.x * dt, p.getY(i) + v.y * dt, p.getZ(i) + v.z * dt);
    c.setXYZ(i, 0.1 + 0.85 * (1 - u), 0.07 + 0.6 * (1 - u), 0.06 + 0.4 * (1 - u));   // dark -> fades into the orange haze
    if (smoke.life[i] <= 0) p.setXYZ(i, 0, -1e4, 0);
  }
  p.needsUpdate = true; c.needsUpdate = true;
}
function drawSpeed(k) {
  const c = $('speedfx'); if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); if (k <= 0.02) return;
  const cx = c.width / 2, cy = c.height / 2, m = Math.min(cx, cy); g.strokeStyle = `rgba(255,240,220,${0.28 * k})`; g.lineWidth = 1.3;
  for (let i = 0; i < 80; i++) { const a = Math.random() * 6.283, r0 = (0.35 + Math.random() * 0.5) * m * 1.5, r1 = r0 + (50 + Math.random() * 220) * k; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke(); }
}

function facadeTex(kind) {
  const W = 512, cols = 6, rows = 8, cw = W / cols, ch = W / rows, mk = () => { const c = document.createElement('canvas'); c.width = c.height = W; return c; };
  const a = mk(), b = mk(), g = a.getContext('2d'), e = b.getContext('2d');
  g.fillStyle = { glass: '#2a3a52', brick: '#5a3a30', dark: '#1d222c' }[kind]; g.fillRect(0, 0, W, W); e.fillStyle = '#000'; e.fillRect(0, 0, W, W);
  const litP = { glass: 0.34, brick: 0.42, dark: 0.22 }[kind];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = c * cw + 9, y = r * ch + 8, w = cw - 18, h = ch - 22, lit = Math.random() < litP, gr = g.createLinearGradient(x, y, x, y + h);
    gr.addColorStop(0, lit ? '#e8c98a' : '#8aa6d0'); gr.addColorStop(1, lit ? '#c99a50' : '#2a3f66'); g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(0,0,0,.38)'; g.fillRect(x + w / 2 - 1, y, 2, h);
    if (lit) { e.fillStyle = pick(['#ffd890', '#ffe9b8', '#fff4d6', '#ffc870', '#cfe4ff']); e.globalAlpha = rand(0.5, 1); e.fillRect(x, y, w, h); e.globalAlpha = 1; if (Math.random() < 0.4) { g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(x, y, w * rand(0.1, 0.5), h); } }
    g.fillStyle = '#0c0f14'; g.fillRect(x, y + h, w, 3);
  }
  for (let r = 0; r <= rows; r++) { g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(0, r * ch - 2, W, 3); }
  const T = cv => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: T(a), em: T(b) };
}
const neonTex = (text, col) => canvasTex(512, 128, (g, w, h) => { g.fillStyle = '#05050a'; g.fillRect(0, 0, w, h); g.shadowColor = col; g.shadowBlur = 24; g.fillStyle = col; g.font = 'bold 76px Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); g.fillText(text, w / 2, h / 2 + 4); g.strokeStyle = col; g.lineWidth = 5; g.strokeRect(10, 10, w - 20, h - 20); }, true);

function makeFloorTemplate() {
  const g = new THREE.Group(), M = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.7 }, o));
  const m = { slab: M(0x55595f), trim: M(0xd0d5dc, { emissive: 0x161c28 }), desk: M(0x7a6a58), part: M(0x8c96a4), chair: M(0x23262c), mon: M(0x111111, { emissive: 0x6aa8ff, emissiveIntensity: 1.3 }), lamp: M(0xffffff, { emissive: 0xfff2d0, emissiveIntensity: 2.4 }), cab: M(0x5a626e), col: M(0x707680), carpet: M(0x2a3040), plant: M(0x2f6a3a), pot: M(0xeeeeee) };
  const add = (mat, w, h, d, x, y, z, ry = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); b.rotation.y = ry; g.add(b); };
  add(m.slab, 70, 0.8, 70, 0, 0, 0); add(m.trim, 71, 0.35, 71, 0, 0.2, 0); add(m.carpet, 68, 0.06, 68, 0, 0.43, 0);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) add(m.lamp, 5, 0.12, 1.8, i * 13, 21.2, j * 13);
  [[-14, -14], [14, -14], [-14, 14], [14, 14], [0, 0]].forEach(([x, z]) => add(m.col, 1.6, 21.6, 1.6, x, 11.2, z));
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
    const x = -26 + c * 10.4 + rand(-0.6, 0.6), z = -27 + r * 10.6; if (Math.abs(x) < 4 && Math.abs(z) < 4) continue;
    add(m.desk, 3, 0.8, 1.4, x, 0.85, z); add(m.mon, 0.9, 0.55, 0.08, x, 1.55, z - 0.35); add(m.chair, 0.55, 0.9, 0.55, x + rand(-0.3, 0.3), 0.9, z + 1.3); add(m.part, 0.1, 1.5, 2.2, x + 1.9, 1.2, z);
  }
  for (let i = 0; i < 8; i++) add(m.cab, 1.2, 1.7, 0.8, -32 + i * 1.3, 1.3, -33.5);
  add(m.desk, 8, 0.9, 3, 0, 0.9, 12); for (let i = 0; i < 6; i++) add(m.chair, 0.6, 0.9, 0.6, -3 + i * 1.2, 0.9, i % 2 ? 10 : 14);
  for (let i = 0; i < 4; i++) { add(m.pot, 0.7, 0.8, 0.7, -31 + i * 20, 0.8, 31); add(m.plant, 1.0, 1.4, 1.0, -31 + i * 20, 1.9, 31); }
  return mergeStatic(g);
}

function makeHeli() {
  const g = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.4, metalness: 0.5 });
  const part = (geo, x, y, z) => { const m = new THREE.Mesh(geo, dark); m.position.set(x, y, z); g.add(m); return m; };
  part(new THREE.BoxGeometry(3.2, 3, 9), 0, 0, 0); part(new THREE.BoxGeometry(0.7, 0.7, 9), 0, 0.4, -8); part(new THREE.BoxGeometry(0.2, 2.4, 1.4), 0, 1.6, -12);
  const rotor = new THREE.Group(); rotor.position.y = 2.2; g.add(rotor); [0, Math.PI / 2].forEach(a => { const b = new THREE.Mesh(new THREE.BoxGeometry(18, 0.12, 0.7), dark); b.rotation.y = a; rotor.add(b); });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); lamp.position.set(0, -1.7, 3); g.add(lamp);
  const beam = new THREE.Group(), cone = new THREE.Mesh(new THREE.ConeGeometry(16, 260, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); cone.position.y = -130; beam.add(cone); beam.position.set(0, -1.7, 3); g.add(beam);
  g.userData = { rotor, beam }; return g;
}

function buildSky(X0) {
  const sky = { slabs: [], g: new THREE.Group(), heli: [], beaconMats: [], X0 }; scene.add(sky.g);
  // ----- sky dome, sun, clouds, lights -----
  const dome = new THREE.Mesh(new THREE.SphereGeometry(8200, 24, 16), new THREE.MeshBasicMaterial({ map: canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#16224a'); gr.addColorStop(0.35, '#5a4a8a'); gr.addColorStop(0.55, '#d8607a'); gr.addColorStop(0.7, '#f59a5a'); gr.addColorStop(0.78, '#ffd08a'); gr.addColorStop(1, '#f2a870'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, true), side: THREE.BackSide, fog: false, depthWrite: false })); dome.position.set(X0, 0, -200); sky.g.add(dome);
  const sunSpr = canvasTex(256, 256, (g, w, h) => { const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.15, 'rgba(255,220,140,.9)'); gr.addColorStop(0.5, 'rgba(255,150,70,.35)'); gr.addColorStop(1, 'rgba(255,120,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, true);
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunSpr, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); sun.position.set(X0 + 900, 260, -6400); sun.scale.set(2600, 2600, 1); sky.g.add(sun);
  const cloudSpr = canvasTex(256, 128, (g, w, h) => { for (let i = 0; i < 18; i++) { const x = 40 + Math.random() * 176, y = 40 + Math.random() * 50, r = 25 + Math.random() * 35, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,230,215,.55)'); gr.addColorStop(1, 'rgba(255,200,190,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); } }, true);
  for (let i = 0; i < 46; i++) { const c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudSpr, transparent: true, opacity: rand(0.45, 0.85), depthWrite: false, color: pick([0xffd9c8, 0xffc0b0, 0xffe6d8]) })); c.position.set(X0 + rand(-1800, 1800), rand(180, 950), rand(-2400, 500)); const s = rand(260, 700); c.scale.set(s, s * 0.45, 1); sky.g.add(c); }
  const dl = new THREE.DirectionalLight(0xffb878, 1.5); dl.position.set(X0 + 600, 900, 1800); dl.target.position.set(X0, 300, -150); sky.g.add(dl, dl.target);
  const dl2 = new THREE.DirectionalLight(0xff8a50, 0.9); dl2.position.set(X0 + 900, 400, -2600); dl2.target.position.set(X0, 400, -150); sky.g.add(dl2, dl2.target);
  sky.g.add(new THREE.HemisphereLight(0xffd0a8, 0x6a4a58, 1.05));
  // ----- streets with traffic -----
  const gt = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#26262c'; g.fillRect(0, 0, w, h); const r = 110; g.fillStyle = '#34343a'; g.fillRect(r / 2 + 8, r / 2 + 8, w - r - 16, h - r - 16); g.fillStyle = '#202026'; g.fillRect(r / 2 + 22, r / 2 + 22, w - r - 44, h - r - 44);
    g.fillStyle = '#6a5c34'; for (let i = 0; i < 6; i++) { g.fillRect(i * 88 + 12, 0, 24, 3); g.fillRect(w - 3, i * 88 + 12, 3, 24); g.fillRect(0, i * 88 + 12, 3, 24); g.fillRect(i * 88 + 12, h - 3, 24, 3); }
    g.fillStyle = '#8a8a8a'; for (let i = 0; i < 7; i++) { g.fillRect(r / 2 + 14 + i * 12, r / 2 - 8, 6, 14); g.fillRect(w - r / 2 - 20 - i * 12, h - r / 2 - 6, 6, 14); }
  }, true); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(9000 / 140, 9000 / 140); gt.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshStandardMaterial({ map: gt, roughness: 0.9 })); ground.rotation.x = -Math.PI / 2; ground.position.set(X0, -0.5, -200); sky.g.add(ground);
  const carG = new THREE.BoxGeometry(2, 1.3, 4.4), lampG = new THREE.BoxGeometry(1.6, 0.4, 0.2), cars = [], rx = j => X0 - 20 + 140 * j, rz = k => 60 + 140 * k;
  for (let j = -9; j <= 9; j++) for (let t = -1400; t < 1400; t += rand(18, 40)) { const lane = Math.random() < 0.5 ? -3.5 : 3.5; cars.push([rx(j) + lane, t - 100, 0, lane > 0 ? 0 : Math.PI]); }
  for (let k = -9; k <= 9; k++) for (let t = -1400; t < 1400; t += rand(18, 40)) { const lane = Math.random() < 0.5 ? -3.5 : 3.5; cars.push([X0 + t, rz(k) + lane, Math.PI / 2, lane > 0 ? 0 : Math.PI]); }
  const carM = new THREE.InstancedMesh(carG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), cars.length), hdM = new THREE.InstancedMesh(lampG, new THREE.MeshBasicMaterial({ color: 0xfff4c8 }), cars.length), tlM = new THREE.InstancedMesh(lampG, new THREE.MeshBasicMaterial({ color: 0xff2a2a }), cars.length);
  const mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), ee = new THREE.Euler();
  cars.forEach(([x, z, rotBase, flip], i) => { const ry = rotBase + flip; qq.setFromEuler(ee.set(0, ry, 0)); const fx = Math.sin(ry), fz = Math.cos(ry);
    mm.compose(V(x, 0.7, z), qq, V(1, 1, 1)); carM.setMatrixAt(i, mm); carM.setColorAt(i, new THREE.Color(pick([0xdddddd, 0x222228, 0x9a1a1a, 0x1a3a7a, 0xe8c030, 0x555a60])));
    mm.compose(V(x + fx * 2.2, 0.75, z + fz * 2.2), qq, V(1, 1, 1)); hdM.setMatrixAt(i, mm); mm.compose(V(x - fx * 2.2, 0.75, z - fz * 2.2), qq, V(1, 1, 1)); tlM.setMatrixAt(i, mm); });
  sky.g.add(carM, hdM, tlM);
  // ----- buildings -----
  const tex = { glass: facadeTex('glass'), brick: facadeTex('brick'), dark: facadeTex('dark') }, mats = [];
  [['glass', 0xffffff], ['glass', 0xcfe0ff], ['glass', 0xffe6cc], ['brick', 0xffffff], ['brick', 0xe8d0c0], ['dark', 0xffffff], ['dark', 0xdde6ff]].forEach(([k, c]) => mats.push(new THREE.MeshStandardMaterial({ color: c, map: tex[k].map, emissiveMap: tex[k].em, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.4, metalness: 0.25 })));
  const concrete = new THREE.MeshStandardMaterial({ color: 0x6a6e76, roughness: 0.9 }), metal = new THREE.MeshStandardMaterial({ color: 0x40444c, roughness: 0.5, metalness: 0.6 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2020 }); sky.beaconMats.push(beaconMat);
  const bld = (w, h, d, mat) => { const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv, su = Math.max(w, d) / 24, sv = h / 32; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return new THREE.Mesh(geo, mat); };
  const roofProps = [], neonT = ['HOTEL', 'BAR', 'CASINO', '24H', 'NOODLES', 'CLUB', 'PIZZA', 'LIVE', 'KARAOKE'].map((t, i) => neonTex(t, ['#ff3a6a', '#3affd0', '#ffd23a', '#6a8aff', '#ff8a2a'][i % 5]));
  const addB = (cx, cz, w, d, h, mat) => {
    const tiered = h > 260 && Math.random() < 0.55, top = (hh, ww, dd, y0) => { roofProps.push([cx + rand(-ww / 4, ww / 4), y0 + hh + 1.5, cz + rand(-dd / 4, dd / 4), rand(4, 9), 3, rand(3, 7)]); };
    if (tiered) {
      const h1 = h * 0.55, h2 = h * 0.28, h3 = h * 0.17, a = bld(w, h1, d, mat), b = bld(w * 0.78, h2, d * 0.78, mat), c = bld(w * 0.5, h3, d * 0.5, mat);
      a.position.set(cx, h1 / 2, cz); b.position.set(cx, h1 + h2 / 2, cz); c.position.set(cx, h1 + h2 + h3 / 2, cz); sky.g.add(a, b, c);
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.2, 40, 6), metal); sp.position.set(cx, h + 20, cz); sky.g.add(sp); const bc = new THREE.Mesh(new THREE.SphereGeometry(1.6, 6, 6), beaconMat); bc.position.set(cx, h + 41, cz); sky.g.add(bc);
    } else { const a = bld(w, h, d, mat); a.position.set(cx, h / 2, cz); sky.g.add(a); top(0, w, d, h); if (h > 300) { const bc = new THREE.Mesh(new THREE.SphereGeometry(1.4, 6, 6), beaconMat); bc.position.set(cx + w / 3, h + 2, cz); sky.g.add(bc); } }
    if (Math.random() < 0.12 && h < 330) { const tk = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 5, 10), concrete), cn = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2.6, 10), metal); tk.position.set(cx + w / 4, h + 5, cz - d / 4); cn.position.set(cx + w / 4, h + 8.8, cz - d / 4); sky.g.add(tk, cn); }
    if (Math.random() < 0.16 && h > 60) { const bb = new THREE.Mesh(new THREE.PlaneGeometry(24, 6), new THREE.MeshBasicMaterial({ map: pick(neonT) })); bb.position.set(cx, h * rand(0.3, 0.75), cz + d / 2 + 0.3); sky.g.add(bb); }
  };
  for (let j = -11; j <= 11; j++) for (let k = -11; k <= 11; k++) {
    const cx = X0 - 20 + 70 + 140 * j, cz = 60 + 70 + 140 * k, dx = cx - X0, dz = cz + 190, dist = Math.hypot(dx, dz);
    if (dist > 1500 || (Math.abs(dx) < 150 && cz > -340 && cz < 120) || Math.random() < 0.12) continue;
    const n = Math.random() < 0.45 ? 2 : 1;
    for (let i = 0; i < n; i++) { const w = n === 2 ? rand(34, 50) : rand(52, 96), d = n === 2 ? rand(34, 50) : rand(52, 96), h = THREE.MathUtils.clamp(rand(70, 380) * (1.55 - dist / 1500) + (Math.random() < 0.18 ? rand(80, 360) : 0), 55, 940); addB(cx + (n === 2 ? (i ? 30 : -30) : rand(-6, 6)), cz + rand(-6, 6), w, d, h, pick(mats)); }
  }
  const rp = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), concrete, roofProps.length); roofProps.forEach(([x, y, z, sx, sy, sz], i) => { mm.compose(V(x, y, z), qq.identity(), V(sx, sy, sz)); rp.setMatrixAt(i, mm); }); sky.g.add(rp);
  // ----- the casino tower (A) -----
  const tower = bld(90, 1000, 90, mats[5]); tower.position.set(X0, 500, 0); sky.g.add(tower);
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a42a, metalness: 0.9, roughness: 0.3, emissive: 0x442200 });
  const crown = new THREE.Mesh(new THREE.BoxGeometry(70, 26, 70), gold); crown.position.set(X0, 1013, 0); sky.g.add(crown); const spire = new THREE.Mesh(new THREE.ConeGeometry(14, 60, 4), gold); spire.position.set(X0, 1056, 0); spire.rotation.y = Math.PI / 4; sky.g.add(spire);
  [[-45, -45], [45, -45], [-45, 45], [45, 45]].forEach(([dx, dz]) => { const s = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1000, 1.5), new THREE.MeshBasicMaterial({ color: 0xff3a6a })); s.position.set(X0 + dx, 500, dz); sky.g.add(s); });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(76, 15), new THREE.MeshBasicMaterial({ map: signTexture('LUCKY STRIKE') })); sign.position.set(X0, 986, -45.4); sky.g.add(sign);
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(26, 14), new THREE.MeshBasicMaterial({ color: 0xff7a22 })); hole.position.set(X0, 950, -45.5); sky.g.add(hole);
  for (let i = 0; i < 14; i++) { const sh = new THREE.Mesh(new THREE.BoxGeometry(rand(1, 4), rand(1, 4), 1.2), new THREE.MeshStandardMaterial({ color: 0x181a20 })); const a = Math.random() * 6.28; sh.position.set(X0 + Math.cos(a) * 14, 950 + Math.sin(a) * 8.5, -45.8); sh.rotation.z = a; sky.g.add(sh); }
  // ----- neighbouring skyscraper (B): glass skeleton with furnished floors -----
  const bz = -190; sky.bz = bz;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(70, 640, 70), new THREE.MeshStandardMaterial({ color: 0x88aacc, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })); glass.position.set(X0, 320, bz); sky.g.add(glass);
  const mull = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 640, 0.5), metal, 60); let mi = 0;
  for (let s = 0; s < 4; s++) for (let i = 0; i < 15; i++) { const u = -35 + i * 5, x = s < 2 ? u : (s === 2 ? -35 : 35), z = s < 2 ? (s === 0 ? -35 : 35) : u; mm.compose(V(X0 + x, 320, bz + z), qq.identity(), V(1, 1, 1)); mull.setMatrixAt(mi++, mm); }
  sky.g.add(mull);
  [[-35, -35], [35, -35], [-35, 35], [35, 35]].forEach(([dx, dz]) => { const c = new THREE.Mesh(new THREE.BoxGeometry(2, 640, 2), metal); c.position.set(X0 + dx, 320, bz + dz); sky.g.add(c); });
  const tpls = [makeFloorTemplate(), makeFloorTemplate(), makeFloorTemplate()];
  const slabYs = []; for (let k = 1; k <= 21; k++) slabYs.push(640 - 22 * k); slabYs.push(160);
  slabYs.forEach((y, i) => { const f = tpls[i % 3].clone(true); f.position.set(X0, y, bz); sky.g.add(f); sky.slabs.push({ m: f, y }); });
  [118, 96, 74, 52, 30, 8].forEach((y, i) => { const f = tpls[i % 3].clone(true); f.position.set(X0, y - 0.2, bz); sky.g.add(f); });
  // office workers on a few floors
  [2, 5, 8, 11, 14, 17].forEach(i => { const s = sky.slabs[i]; for (let k = 0; k < 2; k++) { const n = makeNpc(); n.g.position.set(X0 + rand(-8, 8), 0, bz + rand(-8, 8)); n.g.rotation.y = rand(0, 6); n.poseOn = true; n.armsLocked = true; n.baseY = s.y + 0.45; setPose(n, { aLx: -2.8, aRx: -2.8, aLz: -0.3, aRz: 0.3, lean: 0.05 }, 99); stepPose(n, 1); sky.g.add(n.g); s.m.userData.people = (s.m.userData.people || []).concat(n); } });
  // roof (breakable): parapet, helipad, AC units, antenna
  const roof = new THREE.Group(), rm = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); roof.add(m); return m; };
  rm(new THREE.BoxGeometry(70, 1, 70), concrete, 0, 0, 0); rm(new THREE.BoxGeometry(71, 1.2, 1), concrete, 0, 1, -35); rm(new THREE.BoxGeometry(71, 1.2, 1), concrete, 0, 1, 35); rm(new THREE.BoxGeometry(1, 1.2, 71), concrete, -35, 1, 0); rm(new THREE.BoxGeometry(1, 1.2, 71), concrete, 35, 1, 0);
  const hp = rm(new THREE.CircleGeometry(11, 32), new THREE.MeshBasicMaterial({ map: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#2a2d34'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ffd23a'; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 112, 0, 7); g.stroke(); g.fillStyle = '#ffd23a'; g.font = 'bold 150px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', 128, 136); }, true) }), 0, 0.55, 0); hp.rotation.x = -Math.PI / 2;
  [[-24, -22], [-16, 24], [22, 20], [26, -18], [-26, 10]].forEach(([x, z]) => rm(new THREE.BoxGeometry(rand(5, 8), 3, rand(4, 6)), metal, x, 2, z)); rm(new THREE.CylinderGeometry(0.5, 1, 30, 6), metal, 28, 16, 28);
  roof.position.set(X0, 640.5, bz); sky.g.add(roof); sky.roof = roof; sky.roofY = 641;
  // ----- the hotel room (floor at y=140) -----
  const RC = V(X0, 140, bz + 17), room = new THREE.Group(); sky.g.add(room); sky.RC = RC;
  const paper = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#d8c7a6'; g.fillRect(0, 0, w, h); g.fillStyle = '#c9b48e'; for (let i = 0; i < 8; i++) g.fillRect(i * 16 + 4, 0, 8, h); g.fillStyle = 'rgba(120,90,50,.12)'; for (let i = 0; i < 8; i++) g.fillRect(i * 16, 0, 2, h); }, true); paper.wrapS = paper.wrapT = THREE.RepeatWrapping; paper.repeat.set(4, 2);
  const carpetT = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#5a2a2a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#7a3a3a'; g.lineWidth = 3; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.moveTo(i * 32 + 16, j * 32 + 4); g.lineTo(i * 32 + 28, j * 32 + 16); g.lineTo(i * 32 + 16, j * 32 + 28); g.lineTo(i * 32 + 4, j * 32 + 16); g.closePath(); g.stroke(); } }, true); carpetT.wrapS = carpetT.wrapT = THREE.RepeatWrapping; carpetT.repeat.set(7, 6);
  const wall = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || new THREE.MeshStandardMaterial({ map: paper, roughness: 0.85 })); m.position.set(RC.x + x, RC.y + y, RC.z + z); room.add(m); return m; };
  const box = (w, h, d, x, y, z, c, o = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.7 }, o))); m.position.set(RC.x + x, RC.y + y, RC.z + z); room.add(m); return m; };
  wall(9, 0.3, 7, 0, -0.15, 0, new THREE.MeshStandardMaterial({ map: carpetT, roughness: 1 })); sky.ceil = wall(9, 0.3, 7, 0, 3.75, 0, new THREE.MeshStandardMaterial({ color: 0xe6e0d6, roughness: 0.9 }));
  wall(9, 3.6, 0.3, 0, 1.8, -3.5); wall(0.3, 3.6, 7, -4.5, 1.8, 0); wall(0.3, 3.6, 7, 4.5, 1.8, 0);
  wall(9, 0.9, 0.3, 0, 0.45, 3.5); wall(9, 0.7, 0.3, 0, 3.25, 3.5); wall(2.5, 2.0, 0.3, -3.25, 1.9, 3.5); wall(2.5, 2.0, 0.3, 3.25, 1.9, 3.5);
  [[0, -3.3, 9, 0.12, 0.1], [-4.3, 0, 0.1, 0.12, 7], [4.3, 0, 0.1, 0.12, 7]].forEach(([x, z, w, h, d]) => box(w, h, d, x, 0.07, z, 0x3a2a1a));
  sky.pane = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.0), new THREE.MeshStandardMaterial({ color: 0xaad4ff, transparent: true, opacity: 0.22, metalness: 0.8, roughness: 0.1, side: THREE.DoubleSide })); sky.pane.position.set(RC.x, RC.y + 1.9, RC.z + 3.5); room.add(sky.pane);
  [-2.3, 2.3].forEach(x => { box(0.9, 2.5, 0.12, x, 1.9, 3.3, 0x8a1a2a); }); box(4.8, 0.08, 0.1, 0, 3.1, 3.3, 0x2a2a2a);                       // curtains
  box(2.1, 0.4, 2.3, -2.2, 0.2, -2.1, 0x4a2a1a); box(2.0, 0.28, 2.2, -2.2, 0.55, -2.1, 0xf2f0ea); box(0.7, 0.18, 0.4, -2.6, 0.78, -3.1, 0xffffff); box(0.7, 0.18, 0.4, -1.8, 0.78, -3.1, 0xffffff);
  box(2.0, 0.16, 1.2, -2.2, 0.72, -1.1, 0x7a1a2a); box(2.3, 1.3, 0.2, -2.2, 0.95, -3.35, 0x3a2012);
  [-3.8, -0.6].forEach((x, i) => { box(0.6, 0.6, 0.5, x, 0.3, -3.1, 0x4a2a1a); const l = box(0.3, 0.4, 0.3, x, 0.8, -3.1, 0xfff0c0, { emissive: 0xffc060, emissiveIntensity: 1.5 }); });
  const lampL = new THREE.PointLight(0xffc880, 40, 14, 2); lampL.position.set(RC.x - 0.6, RC.y + 1.5, RC.z - 3.0); room.add(lampL);
  const cl = new THREE.PointLight(0xfff0d8, 25, 12, 2); cl.position.set(RC.x, RC.y + 3.2, RC.z); room.add(cl);
  box(2.2, 0.9, 0.6, 2.6, 0.45, -3.1, 0x5a3a22); box(1.3, 0.8, 0.08, 2.6, 1.4, -3.15, 0x0a0a0e, { emissive: 0x335577, emissiveIntensity: 0.8 }); box(1.4, 2.4, 0.7, 3.8, 1.2, -2.0, 0x4a3320);   // dresser, TV, wardrobe
  box(3.0, 0.03, 2.0, -0.4, 0.02, 0.6, 0x2a3a5a);                                                                              // rug
  box(0.12, 2.6, 1.3, 4.4, 1.3, 1.5, 0x3a2212); sky.door = room.children[room.children.length - 1];
  box(0.05, 0.04, 1.3, 4.38, 0.02, 1.5, 0xffffff, { emissive: 0xcfe8ff, emissiveIntensity: 2 });
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.15), new THREE.MeshBasicMaterial({ map: canvasTex(128, 48, (g, w, h) => { g.fillStyle = '#b8932a'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a1a05'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('3502', w / 2, h / 2 + 2); }, true) })); plaque.position.set(RC.x + 4.32, RC.y + 1.6, RC.z + 1.5); plaque.rotation.y = -Math.PI / 2; room.add(plaque);
  [[0.8, 2.1, -3.33, 1.8, 1.1], [-3.8, 2.3, -3.33, 0.9, 1.2]].forEach(([x, y, z, w, h], i) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: canvasTex(128, 80, (g, ww, hh) => drawPainting(g, ww, hh, ['♠', '♦'][i], '#f3e7c0'), true) })); p.position.set(RC.x + x, RC.y + y, RC.z + z); room.add(p); });
  sky.update = (dt, time) => {
    sky.heli.forEach(h => { h.a += dt * h.s; const x = X0 + Math.cos(h.a) * h.r, z = -60 + Math.sin(h.a) * h.r; h.g.position.set(x, h.y, z); h.g.rotation.y = -h.a + (h.s > 0 ? 0 : Math.PI); h.g.userData.rotor.rotation.y += dt * 40; const d = V(X0, 700, -40).sub(h.g.position).normalize(); h.g.userData.beam.quaternion.setFromUnitVectors(V(0, -1, 0), d.clone().applyQuaternion(h.g.quaternion.clone().invert())); });
    sky.beaconMats.forEach(b => b.color.setHex(Math.floor(time * 1.6) % 2 ? 0xff2020 : 0x330000));
  };
  for (let i = 0; i < 3; i++) { const g = makeHeli(); sky.g.add(g); sky.heli.push({ g, a: rand(0, 6), r: 230 + i * 70, y: 760 + i * 90, s: i % 2 ? 0.2 : -0.17 }); }
  return sky;
}

// camera shots while falling: always close to the character
function fallShot(t, pf, X0) {
  const p = pf.pos;
  if (t < 1.5) return [V(X0 + 5, 951, -62), V(p.x, p.y, p.z - 2), 62, 0, 7];
  if (t < 3.6) return [V(p.x + 3.0, p.y + 2.0, p.z + 5.0), V(p.x, p.y - 0.5, p.z - 2), 86, 0.05 * Math.sin(t * 2.4), 10];
  if (t < 5.4) return [V(p.x - 1.1, p.y + 1.2, p.z - 4.0), V(p.x, p.y + 0.2, p.z), 72, 0.02, 10];
  if (t < 7.0) return [V(p.x + 4.6, p.y + 0.6, p.z - 0.5), V(p.x, p.y, p.z), 78, -0.09, 10];
  return [V(p.x + 0.8, p.y + 3.0, p.z + 3.2), V(p.x, p.y - 14, p.z - 6), 98, 0, 10];
}

function startExterior() {
  const X0 = 4000, P = cin.P; initFire(); initSmoke(); swatG.lights.forEach(l => { l.intensity = 0; });
  cin.env = { bg: scene.background, fog: scene.fog, far: camera.far, near: camera.near };
  scene.background = new THREE.Color(0xf29a5a); scene.fog = new THREE.Fog(0xf0a874, 600, 4300); camera.far = 9000; camera.near = 0.35; camera.updateProjectionMatrix();
  flames.pts.material.size = 2.2;
  const sky = buildSky(X0); cin.sky = sky; cin.fall = []; death.tweens = []; death.t0x = death.t; death.fov = 62;
  const mk = (o, v, w, extra = {}) => { const f = Object.assign({ o, v, w }, extra); cin.fall.push(f); return f; };
  const start = V(X0, 950, -44);
  P.face = null; P.poseOn = true; P.armsLocked = true; clearReach(P); if (P.rig) P.rig.on = false; P.cur = null; P.g.rotation.set(0, Math.PI, 0);
  setPose(P, { lean: 1.25, aLx: -1.5, aRx: -1.5, aLz: -1.35, aRz: 1.35, lLx: 0.35, lRx: 0.35, lLz: -0.4, lRz: 0.4 }, 4);
  const pf = { pos: start.clone(), v: V(0, 6, -15), person: P, spin: V(0, 0, 0) }; cin.pf = pf; cin.fall.push(pf);
  for (let i = 0; i < 10; i++) { const n = makeNpc(), pos = start.clone().add(V(rand(-9, 9), rand(-3, 5), rand(-4, 10)));
    setPose(n, { aLx: rand(-2.8, -1.2), aRx: rand(-2.8, -1.2), aLz: rand(-1, -0.3), aRz: rand(0.3, 1), lLx: rand(-0.6, 0.6), lRx: rand(-0.6, 0.6), lean: rand(-0.6, 0.6) }, 5); n.poseOn = true; n.armsLocked = true; n.baseY = pos.y;
    cin.fall.push({ pos, v: V(rand(-3, 3), rand(3, 9), rand(-17, -9)), person: n, spin: V(rand(-1.5, 1.5), rand(-1, 1), rand(-1.5, 1.5)) }); }
  for (let i = 0; i < 4; i++) { const g = tpl.slot.clone(true); g.position.copy(start).add(V(rand(-10, 10), rand(-2, 6), rand(-2, 8))); scene.add(g); mk(g, V(rand(-3, 3), rand(3, 9), rand(-17, -10)), V(rand(-1, 1), rand(-1, 1), rand(-1, 1)), { burn: true }); }
  const dm = [0x222226, 0x3a2a22, 0xff6a1a, 0x555560, 0x8a1a1a];
  for (let i = 0; i < 90; i++) { const s = rand(0.3, 1.6), m = new THREE.Mesh(new THREE.BoxGeometry(s, s * rand(0.3, 1), s * rand(0.4, 1.4)), new THREE.MeshStandardMaterial({ color: pick(dm), roughness: 0.8, emissive: Math.random() < 0.3 ? 0x883300 : 0x000000 })); m.position.copy(start).add(V(rand(-14, 14), rand(-6, 8), rand(-8, 12))); scene.add(m); mk(m, V(rand(-4, 4), rand(0, 9), rand(-18, -8)), V(rand(-3, 3), rand(-3, 3), rand(-3, 3)), { burn: Math.random() < 0.3 }); }
  const shardM = new THREE.MeshStandardMaterial({ color: 0xaad4ff, transparent: true, opacity: 0.65, side: THREE.DoubleSide, metalness: 0.8, roughness: 0.1 });
  for (let i = 0; i < 110; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(rand(0.4, 1.4), rand(0.4, 1.4)), shardM); m.position.copy(start).add(V(rand(-12, 12), rand(-5, 8), rand(-8, 12))); scene.add(m); mk(m, V(rand(-4, 4), rand(0, 9), rand(-19, -8)), V(rand(-5, 5), rand(-5, 5), rand(-5, 5))); }
  bigBoom(V(X0, 950, -46), 30, 2); bigBoom(V(X0 + 8, 955, -50), 18, 1); death.shake = 1.4;
  const [p0, l0] = fallShot(0, pf, X0); setCam(p0, l0, 8);
  let landed = false, scrT = 0, windT = 0, smokeT = 0;
  death.ticks.push((dt, time) => {
    sky.update(dt, time); updateSmoke(dt);
    scrT -= dt; if (scrT <= 0 && !landed) { scrT = 0.35; sfx.scream(); }
    windT -= dt; if (windT <= 0 && !landed) { windT = 0.7; sfx.wind(); }
    smokeT -= dt; if (smokeT <= 0 && !landed) { smokeT = 0.05; spawnSmoke(V(X0 + rand(-6, 6), 952, -46), 3, 5); if (Math.random() < 0.7) spawnFire(V(X0 + rand(-10, 10), 950 + rand(-5, 5), -46), 3, 1.2, 4, 1); }
    for (const f of cin.fall) {
      if (f.stop) continue;
      if (f.person) {
        f.v.y -= 9.8 * dt; f.pos.addScaledVector(f.v, dt); const n = f.person; n.g.position.x = f.pos.x; n.g.position.z = f.pos.z; n.baseY = f.pos.y; stepPose(n, dt);
        if (n === P) n.g.rotation.y += 0.3 * dt; else { n.g.rotation.x += f.spin.x * dt; n.g.rotation.z += f.spin.z * dt; if (f.pos.y < 0) f.stop = true; } continue;
      }
      f.v.y -= 9.8 * dt; f.o.position.addScaledVector(f.v, dt); f.o.rotation.x += f.w.x * dt; f.o.rotation.y += f.w.y * dt; f.o.rotation.z += f.w.z * dt;
      if (f.burn && Math.random() < 0.4) spawnFire(f.o.position, 1, 0.4, 1.2, 0.4);
      if (f.o.position.y < 0.2) f.stop = true;
    }
    if (!landed) {
      const t = death.t - death.t0x, [pos, look, fov, roll, k] = fallShot(t, pf, X0); setCam(pos, look, k); death.fov = fov + (death.kick || 0); death.roll = roll; cin.speed = t > 1.2 ? Math.min(1, 0.35 + (-pf.v.y) / 90) : 0.2;
      if (pf.pos.y <= sky.roofY) { landed = true; landRoof(pf); }
    }
  });
}
function landRoof(pf) {
  const P = cin.P, sky = cin.sky; pf.stop = true; pf.pos.x = sky.RC.x; pf.pos.z = sky.RC.z; P.baseY = sky.roofY; P.g.position.set(pf.pos.x, sky.roofY, pf.pos.z); P.g.rotation.set(0, 0, 0); setPose(P, Object.assign({}, PZ.ko, { y: 0.14 }), 12);
  const hit = V(pf.pos.x, sky.roofY + 0.2, pf.pos.z); impact(hit, 3.5, true); bigBoom(hit, 6, 1.2); slowmo(0.28, 1.1); sfx.crash(); cin.speed = 0; death.shake = 1.6; death.kick = 22;
  const cr = new THREE.Mesh(new THREE.CircleGeometry(5, 24), new THREE.MeshBasicMaterial({ color: 0x101012 })); cr.rotation.x = -Math.PI / 2; cr.position.set(hit.x, sky.roofY + 0.05, hit.z); scene.add(cr);
  setCam(V(hit.x + 3.2, hit.y + 1.6, hit.z + 4.4), hit.clone().add(V(0, 0.4, 0)), 6); death.fov = 70; death.roll = 0.06;
  dAt(1.5, () => crashFloors(hit));
}
function crashFloors(hit) {
  const P = cin.P, sky = cin.sky, RC = sky.RC; sfx.crash(); death.shake = 1.2;
  const paper = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide }), tile = [0x4a4e57, 0xcfd4dc, 0x6a5a48];
  const burst = (pos, n = 24) => {
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(rand(0.3, 1.4), rand(0.2, 0.7), rand(0.3, 1.4)), new THREE.MeshStandardMaterial({ color: pick(tile) })); m.position.copy(pos).add(V(rand(-3, 3), 0.3, rand(-3, 3))); scene.add(m); cin.fall.push({ o: m, v: V(rand(-9, 9), rand(2, 13), rand(-9, 9)), w: V(rand(-6, 6), rand(-6, 6), rand(-6, 6)) }); }
    for (let i = 0; i < 22; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.55), paper); m.position.copy(pos).add(V(rand(-4, 4), rand(0, 2), rand(-4, 4))); scene.add(m); cin.fall.push({ o: m, v: V(rand(-6, 6), rand(1, 9), rand(-6, 6)), w: V(rand(-8, 8), rand(-8, 8), rand(-8, 8)) }); }
    sparkBurst(pos, 30, 6);
  };
  sky.roof.visible = false; burst(hit, 44); ring(hit, 3, 0xffffff); spawnFire(hit, 60, 2, 4);
  const light = new THREE.PointLight(0xffe0b0, 140, 80, 2); scene.add(light);
  let vy = -18, y = sky.roofY, idx = 0, state = 'floors', shot = 0; const hx = RC.x, hz = RC.z;
  P.g.rotation.set(0, 0.5, 0); setPose(P, { aLx: -2.9, aRx: -2.9, aLz: -0.25, aRz: 0.25, lLx: -0.9, lRx: -0.9, lean: 0.55 }, 6);
  death.ticks.push((dt, time) => {
    if (state !== 'floors') return;
    vy = Math.max(vy - 70 * dt, -105); y += vy * dt; P.baseY = y; stepPose(P, dt); P.g.position.x = hx; P.g.position.z = hz; light.position.set(hx, y + 5, hz + 3);
    death.kick = Math.max(0, (death.kick || 0) - dt * 40); cin.speed = 1;
    while (idx < sky.slabs.length && y < sky.slabs[idx].y) { const s = sky.slabs[idx++]; s.m.visible = false; (s.m.userData.people || []).forEach(n => n.g.visible = false); burst(V(hx, s.y, hz), 16); ring(V(hx, s.y, hz), 2.4, 0xffffff); sfx.crash(); death.shake = Math.max(death.shake, 0.8); death.kick = 16; shot = Math.floor(idx / 2) % 3; if (idx <= 3) slowmo(0.45, 0.35); }
    if (y < RC.y + 16) shot = 0;
    let pos, look, fov = 86;
    if (shot === 0) { pos = V(hx + 2.4, y + 1.3, hz + 3.8); look = V(hx, y - 0.6, hz); }
    else if (shot === 1) { pos = V(hx - 1.6, y - 2.6, hz + 2.8); look = V(hx, y + 1.6, hz); fov = 92; }
    else { pos = V(hx + 0.6, y + 3.0, hz + 2.4); look = V(hx, y - 7, hz); fov = 96; }
    setCam(pos, look, 12); death.fov = fov + (death.kick || 0); death.roll = 0.07 * Math.sin(time * 5);
    if (y < RC.y + 3.9 && sky.ceil.visible) { sky.ceil.visible = false; burst(V(hx, RC.y + 3.9, hz), 30); sfx.crash(); death.shake = 1.3; death.kick = 20; }
    if (y <= RC.y) { state = 'room'; scene.remove(light); y = RC.y; P.baseY = y; cin.speed = 0; landRoom(); }
  });
}
function landRoom() {
  const P = cin.P, sky = cin.sky, RC = sky.RC; slowmo(0.3, 1.0); impact(V(RC.x, RC.y + 0.1, RC.z), 2.5, true); sfx.crash(); death.shake = 1.4; death.kick = 18; camera.near = 0.1; camera.updateProjectionMatrix();
  setPose(P, Object.assign({}, PZ.ko, { y: 0.14 }), 14); P.g.position.set(RC.x, RC.y, RC.z); P.g.rotation.set(0, 0, 0);
  setCam(V(RC.x + 3.4, RC.y + 2.4, RC.z + 2.4), V(RC.x - 1.0, RC.y + 1.0, RC.z - 1.4), 3); death.fov = 66; death.roll = 0.04;
  const man = makeNpc({ suit: 0xe0b08a, tie: 0xe0b08a, vest: 0xe0b08a, shirt: 0xe0b08a, skin: 0xe0b08a, hair: 0x4a3018, scale: 1 });
  const shorts = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.26), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 })); shorts.position.set(0, 0.96, 0); man.g.children[0].add(shorts);
  man.g.position.set(RC.x - 2.2, 0, RC.z - 2.8); man.baseY = RC.y - 0.35; man.poseOn = true; man.armsLocked = true; man.cur = null; man.g.rotation.y = 0; setPose(man, Object.assign({}, PZ.sit, { aLx: -0.3, aRx: -0.3 }), 99); man.face = P.g.position; death.ticks.push((dt, time) => { updatePerson(man, dt, time); death.kick = Math.max(0, (death.kick || 0) - dt * 40); });
  dAt(1.4, () => { setPose(man, Object.assign({}, PZ.sit, { aLx: -2.7, aRx: -2.7, aLz: -0.3, aRz: 0.3 }), 14); say('AHHHHH!!', 2200, 'Hotel Guy'); sfx.scream(); death.shake = 0.5; setCam(V(RC.x + 1.0, RC.y + 1.8, RC.z - 0.4), V(RC.x - 2.2, RC.y + 1.5, RC.z - 2.8), 5); death.fov = 48; });
  dAt(2.6, () => {
    const knife = makeKnife(); scene.add(knife); const from = V(man.g.position.x + 0.2, RC.y + 1.4, man.g.position.z + 0.5), to = V(P.g.position.x, RC.y + 0.9, P.g.position.z); knife.position.copy(from);
    setPose(man, Object.assign({}, PZ.sit, { aRx: -1.6, lean: 0.3 }), 30); sfx.swoosh(); slowmo(0.12, 1.3); setCam(V(RC.x + 1.4, RC.y + 1.3, RC.z - 0.1), P.g.position.clone().add(V(-0.5, 1.0, 0)), 8); death.fov = 40;
    let t = 0; const dur = 0.5; let caught = false;
    death.ticks.push((dt) => {
      if (caught) return; t += dt; const u = Math.min(1, t / dur); knife.position.lerpVectors(from, to, u); knife.lookAt(to); setReach(P, null, knife.position.clone());
      if (u >= 1) { caught = true; sfx.crack(); P.g.updateMatrixWorld(true); const hand = P.g.localToWorld(V(0.3, 1.1, 0.4)); knife.position.copy(hand); setReach(P, null, hand); death.ticks.push(() => { knife.position.copy(hand); });
        setCam(V(P.g.position.x + 0.5, RC.y + 1.4, P.g.position.z + 1.1), hand.clone(), 8); death.fov = 38; death.shake = 0.3;
        dAt(0.7, () => { setPose(P, { lean: 0.1, aLx: -0.3, aRx: -1.0 }, 6); P.face = V(RC.x + 4.5, 0, RC.z + 1.5); setCam(V(RC.x + 1.2, RC.y + 1.7, RC.z - 0.6), V(RC.x + 4.4, RC.y + 1.3, RC.z + 1.4), 5); death.fov = 58; doorScene(); }); }
    });
  });
}
function doorScene() {
  const sky = cin.sky, RC = sky.RC, P = cin.P, X0 = sky.X0; let bang = 0, shake = true;
  say('OPEN UP! S.W.A.T.!', 2400, 'SWAT'); sfx.punch(); death.shake = 0.6;
  death.ticks.push((dt, time) => { if (!shake) return; sky.door.position.x = RC.x + 4.4 + 0.03 * Math.sin(time * 50); bang -= dt; if (bang <= 0) { bang = 0.5; sfx.punch(); death.shake = Math.max(death.shake, 0.35); death.kick = 6; } death.fov = 58 + (death.kick || 0); death.kick = Math.max(0, (death.kick || 0) - dt * 30); });
  dAt(2.2, () => { shake = false; say('...Well. That\'s my cue.', 1800, 'You'); setCam(V(RC.x + 1.0, RC.y + 1.8, RC.z - 2.4), V(RC.x, RC.y + 1.3, RC.z + 3.0), 4); death.fov = 62; moveTo(P, RC.x, RC.z + 3.0, 1.0, 0.35); setPose(P, { lean: 0.5, aLx: -2.0, aRx: -2.0, lLx: -0.6, lRx: 0.6 }, 10); clearReach(P); });
  dAt(3.1, () => {   // jump through the window
    sky.pane.visible = false; sfx.crash(); death.shake = 1.2; const wp = V(RC.x, RC.y + 1.9, RC.z + 3.5);
    for (let i = 0; i < 50; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(rand(0.2, 0.7), rand(0.2, 0.7)), new THREE.MeshStandardMaterial({ color: 0xaad4ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide })); m.position.copy(wp).add(V(rand(-1.8, 1.8), rand(-0.9, 0.9), 0)); scene.add(m); cin.fall.push({ o: m, v: V(rand(-3, 3), rand(0, 5), rand(2, 9)), w: V(rand(-6, 6), rand(-6, 6), rand(-6, 6)) }); }
    setPose(P, { lean: 1.1, aLx: -2.0, aRx: -2.0, aLz: -1.0, aRz: 1.0, lLx: 0.3, lRx: 0.3, lLz: -0.3, lRz: 0.3 }, 6); slowmo(0.4, 0.8);
    const pf = { pos: V(RC.x, RC.y + 0.9, RC.z + 3.3), v: V(0, 2.5, 8), person: P, spin: V(0, 0, 0) }; P.baseY = pf.pos.y; P.g.rotation.set(0, 0, 0); cin.fall.push(pf); pf.stop = false; cin.speed = 0.6;
    setCam(V(RC.x + 2.4, RC.y + 1.6, RC.z + 8.0), V(RC.x, RC.y + 1.3, RC.z + 3.5), 8); death.fov = 70;
    dAt(0.5, () => {
      const c = V(RC.x, RC.y + 1.6, RC.z - 0.5); bigBoom(c, 7, 2); bigBoom(V(RC.x - 2, RC.y + 1.4, RC.z - 2), 5, 1.4); whiteFlash(0.8, 1.2); slowmo(0.25, 1.6);
      for (let i = 0; i < 200; i++) { spawnFire(wp, 1, 0.6, 1, 1); flames.V[(flames.next + flames.N - 1) % flames.N].set(rand(-3, 3), rand(-1, 4), rand(8, 26)); }
      pf.v.z += 10; death.shake = 2;
      death.ticks.push(() => { const p = pf.pos; setCam(V(p.x + 1.8, p.y + 0.7, p.z + 3.8), V(p.x, p.y, p.z), 9); death.fov = 84; cin.speed = 0.8; });
    });
    dAt(3.9, () => { whiteFlash(1, 0.8); const t = $('tbc'); t.style.display = 'flex'; t.classList.add('on'); document.exitPointerLock?.(); game.state = 'dead'; setCine(false); drawSpeed(0); });
  });
}

// ============================ CINEMATIC ANIME SOUNDTRACK (synthesised live) ============================
const music = (() => {
  let c = null, bus = null, rev = null, timer = null, nextT = 0, step = 0, mode = null, lvl = 1;
  const BPM = { pre: 70, dom: 96, fight: 154, titan: 82, fly: 116 };
  const mtof = n => 440 * Math.pow(2, (n - 69) / 12);
  const CH = [[62, 65, 69], [58, 62, 65], [65, 69, 72], [60, 64, 67]];     // Dm  Bb  F  C
  const ROOT = [38, 34, 41, 36];
  const LEAD = [
    [[0, 74, 2], [2, 77, 2], [4, 81, 4], [8, 79, 2], [10, 77, 2], [12, 76, 4]],
    [[0, 74, 2], [2, 77, 2], [4, 82, 4], [8, 81, 2], [10, 77, 2], [12, 74, 4]],
    [[0, 72, 2], [2, 77, 2], [4, 81, 4], [8, 84, 4], [12, 81, 2], [14, 79, 2]],
    [[0, 79, 2], [2, 76, 2], [4, 79, 4], [8, 77, 2], [10, 76, 2], [12, 74, 4]],
  ];
  function init() {
    if (c) return; c = A();
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    bus = c.createGain(); bus.gain.value = 0.0001; bus.connect(comp); comp.connect(c.destination);
    const conv = c.createConvolver(), len = c.sampleRate * 2.8, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4); }
    conv.buffer = ir; rev = c.createGain(); rev.gain.value = 0.55; rev.connect(conv); conv.connect(comp);
  }
  const osc = (type, f, t, d, dest, det = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(dest); o.start(t); o.stop(t + d + 0.6); return o; };
  const envG = (t, a, d, v, r = 0.12, wet = 0.4) => { const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.setTargetAtTime(0.0001, t + a + d, r); g.connect(bus); const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(rev); return g; };
  const nz = (t, d, freq, type, v, q = 1, wet = 0.15) => { const n = Math.floor(c.sampleRate * d), b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = Math.random() * 2 - 1; const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = envG(t, 0.004, d * 0.4, v, d * 0.3, wet); s.connect(f); f.connect(g); s.start(t); };
  const kick = (t, v = 0.9) => { const o = c.createOscillator(), g = envG(t, 0.002, 0.12, v, 0.07, 0.05); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); o.connect(g); o.start(t); o.stop(t + 0.4); nz(t, 0.03, 4000, 'highpass', 0.12); };
  const snare = (t, v = 0.55) => { nz(t, 0.2, 1900, 'bandpass', v, 0.8, 0.3); const o = osc('triangle', 190, t, 0.12, envG(t, 0.002, 0.08, v * 0.5, 0.05, 0.2)); };
  const hat = (t, v = 0.14) => nz(t, 0.05, 8500, 'highpass', v, 1, 0.05);
  const taiko = (t, v = 1.0) => { const o = c.createOscillator(), g = envG(t, 0.003, 0.35, v, 0.18, 0.55); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.35); o.connect(g); o.start(t); o.stop(t + 1.2); nz(t, 0.12, 300, 'lowpass', v * 0.5, 0.7, 0.5); };
  const bass = (n, t, d, v = 0.45) => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520; const g = envG(t, 0.01, d * 0.7, v, 0.06, 0.05); osc('sawtooth', mtof(n), t, d, f); osc('sine', mtof(n - 12), t, d, f); f.connect(g); };
  const strings = (n, t, d, v = 0.12) => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(3200, t + d * 0.8); const g = envG(t, 0.01, d, v, 0.05, 0.3); [-6, 6].forEach(det => osc('sawtooth', mtof(n), t, d, f, det)); f.connect(g); };
  const brass = (ns, t, d, v = 0.2) => { ns.forEach(n => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(3000, t + 0.08); f.frequency.setTargetAtTime(900, t + 0.2, 0.2); const g = envG(t, 0.02, d, v / ns.length * 2, 0.1, 0.35); [-7, 0, 7].forEach(det => osc('sawtooth', mtof(n), t, d, f, det)); f.connect(g); }); };
  const choir = (ns, t, d, v = 0.2) => { ns.forEach(n => { const g = envG(t, 0.5, d, v / ns.length * 2, 0.7, 0.8); [[800, 1], [1150, 0.7], [2800, 0.2]].forEach(([fq, q]) => { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fq; b.Q.value = 5; const gg = c.createGain(); gg.gain.value = q; b.connect(gg); gg.connect(g); [-10, 0, 10].forEach(det => osc('sawtooth', mtof(n), t, d, b, det)); }); const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 5.2; lg.gain.value = 6; l.connect(lg); l.start(t); l.stop(t + d + 1); }); };
  const lead = (n, t, d, v = 0.13) => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3600; const g = envG(t, 0.012, d, v, 0.08, 0.5); const lf = c.createOscillator(), lg = c.createGain(); lf.frequency.value = 5.5; lg.gain.value = 9; lf.connect(lg); const o1 = osc('sawtooth', mtof(n), t, d, f), o2 = osc('square', mtof(n), t, d, f, 4); lg.connect(o1.detune); lf.start(t); lf.stop(t + d + 0.6); f.connect(g); };
  const bell = (n, t, v = 0.1) => { osc('sine', mtof(n), t, 1.6, envG(t, 0.004, 1.4, v, 0.5, 0.9)); osc('sine', mtof(n + 12) * 1.003, t, 1.0, envG(t, 0.004, 0.8, v * 0.4, 0.3, 0.9)); };
  const riser = (t, d, v = 0.22) => { const n = Math.floor(c.sampleRate * d), b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = Math.random() * 2 - 1; const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(7000, t + d); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + d); g.gain.linearRampToValueAtTime(0.0001, t + d + 0.05); s.connect(f); f.connect(g); g.connect(bus); s.start(t); };
  function playStep(s, t) {
    const b = Math.floor(s / 16) % 4, i = s % 16, ch = CH[b], root = ROOT[b], bar = Math.floor(s / 16);
    if (mode === 'pre') {
      if (i === 0) { choir([ch[0] - 12, ch[1] - 12], t, 60 / 70 * 4, 0.12); bass(root, t, 3.2, 0.3); }
      if (i === 0 || i === 8) taiko(t, 0.35); if (i === 6 || i === 14) bell(ch[(i >> 2) % 3] + 12, t, 0.09);
    } else if (mode === 'dom') {
      if (i === 0) { choir(ch, t, 60 / 96 * 4, 0.2); } if (i % 2 === 0) bass(root + (i % 8 === 6 ? 7 : 0), t, 0.2, 0.34);
      if (i === 0 || i === 8) taiko(t, 0.7); if (i === 4 || i === 12) snare(t, 0.25); if (i % 4 === 2) hat(t, 0.08);
      if (b === 3 && i === 0) riser(t, 60 / 96 * 4, 0.2); if (i === 0 && bar % 2 === 0) brass([ch[0], ch[2]], t, 0.6, 0.12);
    } else if (mode === 'fight') {
      if (i === 0) choir(ch.map(n => n + 12), t, 60 / 154 * 4, 0.15 + lvl * 0.03);
      if (i % 2 === 0) bass(root + (i === 6 || i === 14 ? 12 : 0), t, 0.14, 0.4);
      if ([0, 6, 10].includes(i) || (lvl >= 2 && [4, 8, 12].includes(i))) kick(t, 0.85);
      if (i === 4 || i === 12 || (lvl >= 3 && i === 14)) snare(t, 0.5);
      if (i % (lvl >= 3 ? 1 : 2) === 0) hat(t, i % 4 === 0 ? 0.16 : 0.1);
      if (lvl >= 2) { const arp = [ch[0], ch[1], ch[2], ch[1]][i % 4] + 12 + (i >= 8 ? 0 : 0); strings(arp, t, 0.11, 0.1); }
      if (lvl >= 2 && (i === 0 || i === 10)) brass([ch[0], ch[1] + 12, ch[2]], t, 0.5, 0.2);
      if (lvl >= 3) LEAD[b].forEach(([st, n, d]) => { if (st === i) lead(n, t, d * 60 / 154 / 4 * 4 * 0.9, 0.12); });
      if (lvl >= 4 && i % 4 === 0) taiko(t, 0.5);
      if (i === 15 && b === 3 && lvl >= 2) riser(t - 0.4, 0.4, 0.12);
    } else if (mode === 'titan') {
      if (i === 0 || i === 8) taiko(t, 1.0); if (i === 4 || i === 12) taiko(t, 0.5);
      if (i === 0) { brass([root + 12, root + 19], t, 60 / 82 * 4, 0.25); choir(ch, t, 60 / 82 * 4, 0.24); }
      if (lvl >= 2 && i % 2 === 0) strings(ch[(i >> 1) % 3] + 12, t, 0.18, 0.1); if (b === 3 && i === 0) riser(t, 60 / 82 * 4, 0.3);
      if (i === 14) bass(root, t, 0.3, 0.45);
    } else if (mode === 'fly') {
      if (i === 0) { choir(ch.map(n => n + 12), t, 60 / 116 * 4, 0.28); brass([ch[0], ch[1] + 12], t, 0.9, 0.16); }
      if (i % 4 === 0) kick(t, 0.6); if (i === 4 || i === 12) snare(t, 0.3); if (i % 2 === 0) strings(ch[(i >> 1) % 3] + 12, t, 0.18, 0.12);
      if (i % 2 === 0) bass(root, t, 0.2, 0.34); LEAD[b].forEach(([st, n, d]) => { if (st === i) lead(n + 12, t, d * 60 / 116 / 4 * 4 * 0.95, 0.12); });
    }
  }
  function pump() { while (nextT < c.currentTime + 0.3) { playStep(step, nextT); nextT += 60 / BPM[mode] / 4; step++; } }
  return {
    play(m, level = 1) { try { init(); } catch (e) { return; } lvl = level; if (mode !== m) { mode = m; step = 0; nextT = c.currentTime + 0.08; } bus.gain.cancelScheduledValues(c.currentTime); bus.gain.setTargetAtTime(0.62, c.currentTime, 0.4); if (!timer) timer = setInterval(() => { try { pump(); } catch (e) {} }, 40); },
    setLevel(l) { lvl = l; },
    stop(fade = 1.6) { if (!c || !timer) return; bus.gain.cancelScheduledValues(c.currentTime); bus.gain.setTargetAtTime(0.0001, c.currentTime, fade / 3); const tm = timer; setTimeout(() => { if (timer === tm) { clearInterval(timer); timer = null; mode = null; } }, fade * 1000 + 200); },
  };
})();

window.__music = music;
// ============================ THE MULTIVERSE BRAWL: Gojo, Goku, Sukuna, Doom, Ash, Naruto... then the Titans ============================
sfx.charge = () => { tone(110, 1.5, 'sawtooth', 0.14, 0, 700); noise(1.3, 2600, 0.22, 'bandpass', 0, 0.6, 0.25); };
sfx.beamfire = () => { noise(1.6, 1300, 0.55, 'bandpass'); tone(90, 1.6, 'sawtooth', 0.32, 0, 38); tone(1300, 1.1, 'sine', 0.1, 0, 220); };
sfx.zap = () => { noise(0.16, 6200, 0.4, 'highpass'); tone(2600, 0.12, 'square', 0.08, 0, 300); };
sfx.blink = () => { tone(1800, 0.14, 'sine', 0.1, 0, 300); noise(0.12, 4000, 0.25, 'highpass'); };
sfx.kiblast = () => { tone(700, 0.1, 'square', 0.05, 0, 200); noise(0.06, 3200, 0.15, 'bandpass'); };
sfx.roar = () => { tone(70, 2.2, 'sawtooth', 0.4, 0, 30); tone(95, 2.0, 'square', 0.18, 0.1, 45); noise(1.8, 400, 0.5, 'lowpass', 0, 0.5, 0.2); };
sfx.stomp = () => { noise(0.3, 200, 0.7, 'lowpass'); tone(45, 0.4, 'sine', 0.7, 0, 22); };
sfx.poof = () => { noise(0.25, 1800, 0.3, 'bandpass'); tone(500, 0.2, 'triangle', 0.08, 0, 120); };
function sceneClash() {
  const av = death.avatar, mx = seat.mx, zs = seat.zs, at = dAt, D = V(4000, 0, 0), LAND = V(9000, 0, 0);
  death.ticks = [cinCommon]; cin.speed = 0;
  const mk = (key, o) => { const n = makePerson(o, key); scene.add(n.g); n.poseOn = true; n.armsLocked = true; n.cur = null; n.baseY = 0; n.g.visible = false; setPose(n, 'stand', 99); return n; };
  const gojo = mk('gojo', { suit: 0x14151d, tie: 0x14151d, shirt: 0x14151d, vest: 0x14151d, skin: 0xf0d2bb, hair: 0xf2f6ff, scale: 1.08 });
  const goku = mk('goku', { suit: 0xf0720c, tie: 0x1a3a9a, shirt: 0x1a3a9a, vest: 0x1a3a9a, skin: 0xe0ac80, hair: 0x0a0806, scale: 1.04 });
  const sukuna = mk('sukuna', { suit: 0xf2eee4, tie: 0x1a1418, shirt: 0x1a1418, vest: 0x1a1418, skin: 0xdcaa88, hair: 0xf09ab4, scale: 1.1 });
  const doom = mk('doom', { suit: 0x1c4a24, tie: 0x1c4a24, shirt: 0x1c4a24, vest: 0x1c4a24, skin: 0x8a8f94, hair: 0x101010, scale: 1.12 });
  const ash = mk('ash', { suit: 0x2c4fa8, tie: 0x2c4fa8, shirt: 0xffffff, vest: 0x2c4fa8, skin: 0xe0b08a, hair: 0x101010, scale: 0.92 });
  const naruto = mk('naruto', { suit: 0xf08014, tie: 0xf08014, shirt: 0xf08014, vest: 0xf08014, skin: 0xe8b890, hair: 0xf5d020, scale: 0.95 });
  const clones = []; for (let i = 0; i < 12; i++) clones.push(mk('naruto', { suit: 0xf08014, tie: 0xf08014, shirt: 0xf08014, vest: 0xf08014, skin: 0xe8b890, hair: 0xf5d020, scale: 0.95 }));
  const titan = mk('titan', { suit: 0x8a2f24, tie: 0x8a2f24, shirt: 0x8a2f24, vest: 0x8a2f24, skin: 0x9c4636, hair: 0x1a1008, scale: 40 }); const titans = [titan];
  const mon = (key, s) => { const g = new THREE.Group(), p = tpl[key].clone(true); g.add(p); g.scale.setScalar(s); g.visible = false; scene.add(g); const parts = {}; p.traverse(o => { parts[o.name] = o; }); return { g, p, parts, s, ph: rand(0, 6.28), baseY: 0, extraY: 0, isMon: true }; };
  const pika = mon('pikachu', 1.7), gren = mon('greninja', 1.9), blast = mon('blastoise', 1.7);
  const hairMats = []; goku.g.traverse(m => { if (m.isMesh && m.material.name === 'Hair') hairMats.push(m.material); });
  const H_G = V(D.x - 6, 0, D.z - 1.5), H_K = V(D.x + 6, 0, D.z + 1.5), H_S = V(D.x + 11, 0, D.z - 8), H_D = V(D.x - 11, 0, D.z - 9), H_A = V(D.x + 12, 0, D.z + 8), H_N = V(D.x - 11, 0, D.z + 8);
  const WP = (n) => n.g.position;
  const persons = [gojo, goku, sukuna, doom, ash, naruto];
  // ---- Gojo's domain: an endless starfield void ----
  const dom = new THREE.Group(); dom.position.copy(D); dom.visible = false; scene.add(dom);
  const skyT = canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#02030a'; g.fillRect(0, 0, w, h);
    const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, h * 0.9); gr.addColorStop(0, 'rgba(90,70,220,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const r = rand(0.5, 2.4); g.fillStyle = `rgba(${pick([200, 150, 255])},${pick([220, 200, 255])},255,${rand(0.4, 1)})`; g.fillRect(rand(0, w), rand(0, h), r, r); }
    for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(120,190,255,${rand(0.1, 0.5)})`; g.lineWidth = rand(1, 3); g.beginPath(); const x = rand(0, w), y = rand(0, h); g.moveTo(x, y); g.lineTo(x + rand(-200, 200), y + rand(-24, 24)); g.stroke(); }
  });
  const gSky = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 16), new THREE.MeshBasicMaterial({ map: skyT, side: THREE.BackSide, fog: false })); dom.add(gSky);
  const fl = new THREE.Mesh(new THREE.CircleGeometry(45, 48), new THREE.MeshStandardMaterial({ color: 0x070a18, roughness: 0.25, metalness: 0.8, emissive: 0x0c1450, emissiveIntensity: 0.7 })); fl.rotation.x = -Math.PI / 2; fl.position.y = -0.02; dom.add(fl);
  const rings = [5, 11, 19, 30].map((r, i) => { const m = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.12, 64), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xb070ff : 0x5aa0ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 0.02; dom.add(m); return m; });
  const streaks = []; for (let i = 0; i < 90; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(rand(2, 8), 0.04, 0.04), new THREE.MeshBasicMaterial({ color: pick([0x7ab8ff, 0xffffff, 0xb890ff]), transparent: true, opacity: rand(0.3, 0.9), blending: THREE.AdditiveBlending, depthWrite: false })); m.position.set(rand(-60, 60), rand(0.3, 40), rand(-60, 60)); dom.add(m); streaks.push({ m, v: rand(8, 30) }); }
  const dl1 = new THREE.PointLight(0x7aa0ff, 260, 80, 1.6); dl1.position.set(0, 12, 0); dom.add(dl1); const dl2 = new THREE.PointLight(0xb070ff, 180, 70, 1.6); dl2.position.set(-10, 5, -8); dom.add(dl2); const dl3 = new THREE.PointLight(0xffa060, 120, 60, 1.6); dl3.position.set(10, 4, 8); dom.add(dl3);
  const amb = new THREE.AmbientLight(0x7078b8, 1.4); amb.visible = false; dom.add(amb);
  // ---- Sukuna's domain: Malevolent Shrine (blood-red dome + a skull-roofed shrine) ----
  const redT = canvasTex(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#2a0306'); gr.addColorStop(0.6, '#6a0c12'); gr.addColorStop(1, '#1a0204'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(10,0,0,${rand(0.15, 0.5)})`; g.beginPath(); g.ellipse(rand(0, w), rand(0, h), rand(40, 160), rand(10, 40), 0, 0, 6.28); g.fill(); }
    for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(255,${pick([200, 120, 255])},${pick([200, 120, 255])},${rand(0.15, 0.7)})`; g.lineWidth = rand(1, 3); g.beginPath(); const x = rand(0, w), y = rand(0, h), a = rand(0, 6.28), l = rand(30, 200); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  });
  const sDome = new THREE.Mesh(new THREE.SphereGeometry(172, 32, 16), new THREE.MeshBasicMaterial({ map: redT, side: THREE.BackSide, transparent: true, opacity: 0, fog: false, depthWrite: false })); sDome.visible = false; dom.add(sDome);
  const shrine = new THREE.Group(); shrine.position.set(-2, -18, -27); shrine.visible = false; dom.add(shrine);
  { const red = new THREE.MeshStandardMaterial({ color: 0x8a1018, roughness: 0.55, emissive: 0x2a0306, emissiveIntensity: 0.8 }), blk = new THREE.MeshStandardMaterial({ color: 0x120a0c, roughness: 0.5 }), bone = new THREE.MeshStandardMaterial({ color: 0xece4d2, roughness: 0.6 });
    const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); shrine.add(o); return o; };
    add(new THREE.BoxGeometry(18, 1.2, 16), blk, 0, 0.6, 0); add(new THREE.BoxGeometry(12, 0.6, 3), blk, 0, 0.3, 9.4);
    for (const [x, z] of [[-6.5, -5.5], [6.5, -5.5], [-6.5, 5.5], [6.5, 5.5]]) add(new THREE.CylinderGeometry(0.65, 0.75, 7.5, 14), red, x, 4.9, z);
    add(new THREE.BoxGeometry(14.5, 0.8, 12.5), blk, 0, 8.9, 0); add(new THREE.ConeGeometry(11.5, 3.4, 4), blk, 0, 11, 0, 0, Math.PI / 4, 0); add(new THREE.ConeGeometry(7, 2.8, 4), red, 0, 13.4, 0, 0, Math.PI / 4, 0); add(new THREE.ConeGeometry(2.6, 2.4, 4), blk, 0, 15.6, 0, 0, Math.PI / 4, 0);
    const skull = (x, y, z, sc) => { const o = add(new THREE.SphereGeometry(0.55 * sc, 10, 8), bone, x, y, z); const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.14 * sc, 6, 6), blk); e1.position.set(-0.2 * sc, 0.05 * sc, 0.45 * sc); const e2 = e1.clone(); e2.position.x = 0.2 * sc; o.add(e1, e2); return o; };
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; skull(Math.cos(a) * 7.4, 9.6, Math.sin(a) * 6.4, 1); }
    const big = skull(0, 7.3, 6.3, 2.6); add(new THREE.ConeGeometry(0.4, 2.2, 8), bone, -1.9, 8.6, 6.3, 0, 0, 0.9); add(new THREE.ConeGeometry(0.4, 2.2, 8), bone, 1.9, 8.6, 6.3, 0, 0, -0.9); }
  const blood = new THREE.Mesh(new THREE.RingGeometry(10, 22, 48), new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); blood.rotation.x = -Math.PI / 2; blood.position.set(-2, 0.05, -20); dom.add(blood);
  const sl = new THREE.PointLight(0xff2030, 0, 90, 1.5); sl.position.set(0, 14, -10); dom.add(sl);
  // ---- Doom's rift (a green tear in the sky) ----
  const riftT = canvasTex(256, 256, (g, w, h) => { g.translate(128, 128); for (let i = 0; i < 60; i++) { g.beginPath(); for (let k = 0; k < 40; k++) { const a = k * 0.25 + i * 0.1, r = k * 3.1; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.strokeStyle = `rgba(60,255,110,${rand(0.2, 0.8)})`; g.lineWidth = rand(1, 3); g.stroke(); } });
  const rift = new THREE.Group(); rift.position.set(D.x, 26, D.z - 6); const rI = new THREE.Mesh(new THREE.CircleGeometry(9, 40), new THREE.MeshBasicMaterial({ map: riftT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); const rO = new THREE.Mesh(new THREE.RingGeometry(9, 9.8, 48), new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); rI.rotation.x = rO.rotation.x = Math.PI / 2; rift.add(rI, rO); rift.visible = false; scene.add(rift);
  // ---- the open land (appears when the Titans shatter the domains) ----
  const land = new THREE.Group(); land.position.copy(LAND); land.visible = false; scene.add(land);
  { const gT = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#4b6b2c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${rand(20, 90) | 0},${rand(60, 130) | 0},${rand(10, 50) | 0},0.5)`; g.fillRect(rand(0, w), rand(0, h), rand(1, 4), rand(2, 6)); } }); gT.wrapS = gT.wrapT = THREE.RepeatWrapping; gT.repeat.set(160, 160);
    const gr = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200), new THREE.MeshStandardMaterial({ map: gT, roughness: 1 })); gr.rotation.x = -Math.PI / 2; land.add(gr);
    const skyL = canvasTex(4, 256, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); [['#27406f', 0], ['#7a6a9a', 0.45], ['#f09a6a', 0.7], ['#ffd08a', 0.8], ['#f2b87a', 1]].forEach(([c, p]) => q.addColorStop(p, c)); g.fillStyle = q; g.fillRect(0, 0, w, h); });
    land.add(new THREE.Mesh(new THREE.SphereGeometry(2600, 24, 16), new THREE.MeshBasicMaterial({ map: skyL, side: THREE.BackSide, fog: false })));
    const stone = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#8c8a84'; g.fillRect(0, 0, w, h); for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { g.fillStyle = `rgb(${130 + rand(-18, 18) | 0},${128 + rand(-18, 18) | 0},${122 + rand(-18, 18) | 0})`; g.fillRect(c * 32 + (r % 2) * 16 - 16, r * 32 + 1, 30, 30); } }); stone.wrapS = stone.wrapT = THREE.RepeatWrapping; stone.repeat.set(120, 4);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(3000, 110, 30), new THREE.MeshStandardMaterial({ map: stone, roughness: 0.9 })); wall.position.set(0, 55, -620); land.add(wall);
    const rm = new THREE.MeshStandardMaterial({ color: 0x6a5a48, roughness: 0.9 }), rf = new THREE.MeshStandardMaterial({ color: 0x8a3a2a, roughness: 0.8 });
    for (let i = 0; i < 40; i++) { const a = rand(0, 6.28), d = rand(55, 300), x = Math.cos(a) * d, z = Math.sin(a) * d - 30; const b = new THREE.Mesh(new THREE.BoxGeometry(rand(8, 18), rand(6, 12), rand(8, 18)), rm); b.position.set(x, 4, z); b.rotation.y = rand(0, 3); land.add(b); const r = new THREE.Mesh(new THREE.ConeGeometry(rand(7, 12), 5, 4), rf); r.position.set(x, 11, z); r.rotation.y = b.rotation.y + 0.78; land.add(r); }
    for (let i = 0; i < 90; i++) { const a = rand(0, 6.28), d = rand(45, 400), x = Math.cos(a) * d, z = Math.sin(a) * d - 30; const t = new THREE.Mesh(new THREE.ConeGeometry(rand(2.5, 4.5), rand(9, 16), 8), new THREE.MeshStandardMaterial({ color: 0x1f4a2a, roughness: 1 })); t.position.set(x, 7, z); land.add(t); }
    const ll = new THREE.DirectionalLight(0xffc890, 2.2); ll.position.set(-120, 90, -60); land.add(ll); land.add(new THREE.HemisphereLight(0xffd8b0, 0x4a5a3a, 1.3)); const cT = canvasTex(256, 256, (g, w, h) => { for (let i = 0; i < 22; i++) { const x = rand(50, 206), y = rand(70, 186), r = rand(30, 70), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,245,235,0.55)'); gr.addColorStop(1, 'rgba(255,240,230,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); } });
    for (let i = 0; i < 90; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cT, transparent: true, opacity: rand(0.7, 1), depthWrite: false, fog: false })); sp.position.set(rand(-350, 350), rand(170, 360), rand(-1700, 150)); const s2 = rand(260, 560); sp.scale.set(s2, s2 * 0.5, 1); land.add(sp); }
    land.userData.on = true; }
  // ---- shared textures / meshes ----
  const hexT = canvasTex(256, 256, (g, w, h) => { g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 3; const R = 22; for (let r = 0; r < 9; r++) for (let c = 0; c < 8; c++) { const x = c * R * 1.75 + (r % 2 ? R * 0.87 : 0), y = r * R * 1.5; g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k + Math.PI / 6; g.lineTo(x + Math.cos(a) * R * 0.95, y + Math.sin(a) * R * 0.95); } g.closePath(); g.stroke(); } });
  const crackT = canvasTex(256, 256, (g, w, h) => { g.translate(128, 128); for (let i = 0; i < 12; i++) { let x = 0, y = 0; const a = i / 12 * 6.283 + rand(-0.2, 0.2); g.beginPath(); g.moveTo(0, 0); for (let k = 0; k < 7; k++) { const aa = a + rand(-0.5, 0.5), l = rand(12, 26); x += Math.cos(aa) * l; y += Math.sin(aa) * l; g.lineTo(x, y); } g.strokeStyle = 'rgba(255,150,50,0.95)'; g.lineWidth = 3; g.shadowColor = '#ff7a20'; g.shadowBlur = 10; g.stroke(); } });
  const auraT = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  const ADD = (c, o = 0.9) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
  const glow = (color, size) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), ADD(color, 0.95)); m.add(new THREE.Mesh(new THREE.SphereGeometry(1.7, 20, 14), ADD(color, 0.25))); m.scale.setScalar(size); m.visible = false; scene.add(m); return m; };
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true);
  const beam = (color) => { const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })), c = new THREE.Mesh(beamGeo, ADD(0xffffff, 0.9)); c.scale.set(0.45, 1, 0.45); m.add(c); m.visible = false; scene.add(m); return m; };
  const setBeam = (m, a, b, r) => { const d = V().subVectors(b, a), l = d.length() || 0.001; m.position.copy(a).addScaledVector(d, 0.5); m.scale.set(r, l, r); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); m.visible = true; };
  const aura = (color) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraT, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })); s.scale.set(3.4, 4.6, 1); scene.add(s); return s; };
  const gAura = aura(0x7a9bff), kAura = aura(0xffd24a), dAura = aura(0x40ff70), nAura = aura(0xffa030), kLight = new THREE.PointLight(0xffd060, 0, 22, 1.6); scene.add(kLight); const dLight = new THREE.PointLight(0x40ff70, 0, 30, 1.6); scene.add(dLight);
  const bBlue = glow(0x3a7aff, 0.3), bRed = glow(0xff3a4a, 0.3), bPurple = glow(0xb040ff, 0.3), bKame = glow(0x6ac8ff, 0.3), bClash = glow(0xffffff, 0.3), nova = glow(0xffffff, 0.3), bRas = glow(0x9ad8ff, 0.3), bDoom = glow(0x40ff70, 0.3);
  const beamG = beam(0xb040ff), beamK = beam(0x6ac8ff), beamQ = beam(0x6ac8ff), beamD = beam(0x40ff70), beamD2 = beam(0x40ff70), beamW1 = beam(0x5ab8ff), beamW2 = beam(0x5ab8ff), beamT = beam(0xffee40);
  const shield = new THREE.Mesh(new THREE.SphereGeometry(1.7, 24, 16), new THREE.MeshBasicMaterial({ map: hexT, color: 0x6aa8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); scene.add(shield);
  const redWave = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), ADD(0xff3040, 0)); redWave.visible = false; scene.add(redWave);
  const gWave = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); gWave.rotation.x = -Math.PI / 2; gWave.visible = false; scene.add(gWave);
  const S = { purple: false, kame: false, clash: false, cs: 0.4, merge: 0, ssj: false, nova: 0, shield: 0, vortex: false, vp: V(), redT: -1, eyes: false, kT: -1, dc: false, shrineT: -1, rift: false, doomT: null, doomOn: false, hydro: null, thunder: null, ras: false, gT: -1, held: [], thrown: [], follow: null, scoop: null, gc: V(), steamT: 0, titanWalk: false, onLand: false, allBeams: false };
  const steam = [], titanLight = new THREE.PointLight(0xff7a40, 0, 500, 1.2); scene.add(titanLight);
  window.__S = S; window.__av = av; window.__titan = titan;
  // ---- floating debris ----
  const rocks = []; for (let i = 0; i < 46; i++) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.2, 0.75), 0), new THREE.MeshStandardMaterial({ color: 0x2c2e3e, roughness: 0.9, emissive: 0x0a0a22 })); const b = V(D.x + rand(-22, 22), rand(0.4, 9), D.z + rand(-22, 22)); m.position.copy(b); m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3)); scene.add(m); m.visible = false; rocks.push({ m, base: b, ph: rand(0, 6.28), v: V(), mode: 0, t: 0 }); }
  const scatterRocks = (p, power = 12) => rocks.forEach(r => { const d = V().subVectors(r.m.position, p); const l = d.length() || 1; if (l < 26) { r.mode = 2; r.t = 0; r.v.copy(d).normalize().multiplyScalar(power * rand(0.5, 1.2) * (1 - l / 30)).add(V(0, rand(4, 10), 0)); } });
  // ---- generic effects ----
  const fades = [], projs = [], cracks = [], shards = [];
  const fade = (m, dur, op = 0.8) => { m.material.opacity = op; fades.push({ m, t: 0, dur, op }); };
  const ghost = (n, color) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 1.9, 10), ADD(color, 0.55)); m.position.copy(WP(n)).add(V(0, 0.95 + (n.baseY || 0), 0)); scene.add(m); fade(m, 0.55, 0.55); };
  const trail = (a, b, color, r = 0.12) => { const m = beam(color); setBeam(m, a, b, r); fade(m, 0.4, 0.8); fade(m.children[0], 0.4, 0.9); };
  const lightning = (a, b, color = 0xffee55, seg = 12, amp = 0.9) => { const pts = []; for (let i = 0; i <= seg; i++) { const t = i / seg, p = V().lerpVectors(a, b, t); if (i > 0 && i < seg) p.add(V(rand(-amp, amp), rand(-amp, amp), rand(-amp, amp))); pts.push(p); } const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); l.frustumCulled = false; scene.add(l); fade(l, 0.22, 1); };
  const slash = (p, ang, len, color = 0xffffff) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.09), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); m.position.copy(p); m.rotation.set(rand(-0.4, 0.4), rand(0, 6.28), ang); scene.add(m); fade(m, 0.3, 1); const m2 = m.clone(); m2.material = m.material.clone(); m2.scale.y = 3; m2.material.color.setHex(0xff3040); scene.add(m2); fade(m2, 0.3, 0.6); };
  const poof = (p, size = 2) => { flashAt(p, size); ring(p, size * 0.8, 0xffffff); sparkBurst(p, 24, 5); const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xeeeeee, transparent: true, opacity: 0.8, depthWrite: false })); m.position.copy(p); m.scale.setScalar(size * 0.5); scene.add(m); fades.push({ m, t: 0, dur: 0.6, op: 0.8, grow: size }); sfx.poof(); };
  const flashFrame = () => { renderer.domElement.style.filter = 'invert(1) contrast(1.5)'; setTimeout(() => setCine(true), 70); };
  const blink = (n, to, color) => {
    ghost(n, color); const a = WP(n).clone().add(V(0, 1.1 + (n.baseY || 0), 0)); death.tweens = death.tweens.filter(t => t.n !== n); WP(n).set(to.x, WP(n).y, to.z); n.extraY = 0;
    const b = WP(n).clone().add(V(0, 1.1 + (n.baseY || 0), 0)); trail(a, b, color); ring(a, 1.2, color); ring(b, 1.6, color); sparkBurst(b, 24, 6); sfx.blink(); cin.speed = 0.5; setTimeout(() => { cin.speed = 0; }, 260);
  };
  const crack = (p, size = 6) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: crackT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.rotation.z = rand(0, 6.28); m.position.set(p.x, 0.05, p.z); m.scale.setScalar(0.2); scene.add(m); cracks.push({ m, t: 0, s: size }); if (cracks.length > 20) { const o = cracks.shift(); scene.remove(o.m); } };
  const ki = (from, to, color, size, dur, shielded) => {
    const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), ADD(color, 0.95)); c.add(new THREE.Mesh(new THREE.SphereGeometry(1.8, 10, 8), ADD(color, 0.25))); g.add(c);
    const tail = new THREE.Mesh(beamGeo, ADD(color, 0.5)); g.add(tail); g.scale.setScalar(size); scene.add(g); projs.push({ g, tail, from: from.clone(), to: to.clone(), t: 0, dur, color, size, shielded }); sfx.kiblast();
  };
  const bolts = []; for (let i = 0; i < 7; i++) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9 * 3), 3)); const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xfff08a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })); l.frustumCulled = false; l.visible = false; scene.add(l); bolts.push(l); }
  // ---- helpers ----
  const hand = (n, fwd = 0.8) => { n.g.updateMatrixWorld(true); return n.g.children[0].localToWorld(V(0, 1.42, fwd)); };
  const handPos = (T) => { T.g.updateMatrixWorld(true); return T.parts.ArmR.localToWorld(V(0, -0.78, 0.05)); };
  const chest = (n) => WP(n).clone().add(V(0, 1.3 * (n.g.scale.y || 1) + (n.baseY || 0), 0));
  const mid = () => V().addVectors(WP(gojo), WP(goku)).multiplyScalar(0.5).add(V(0, 1.6, 0));
  const near = (a, b, dist) => { const d = V().subVectors(b, a); d.y = 0; const l = d.length() || 1; return V(b.x - d.x / l * dist, 0, b.z - d.z / l * dist); };
  const cam = (x, y, z, lx = 0, ly = 1.7, lz = 0, fov = 54, k = 3, roll = 0) => { setCam(V(D.x + x, y, D.z + z), V(D.x + lx, ly, D.z + lz), k); death.fov = fov; death.roll = roll; };
  const camOn = (n, side = 1, dist = 6, h = 1.7, fov = 48, k = 4) => { const p = WP(n); setCam(V(p.x + side * dist * 0.6, p.y + h, p.z + dist), V(p.x, 1.6 + (n.baseY || 0), p.z), k); death.fov = fov; death.roll = 0; };
  const faceTo = (m, p) => { m.g.rotation.y = Math.atan2(p.x - m.g.position.x, p.z - m.g.position.z); };
  const hit = (A, B, atk, hp = 'hurt', power = 1.7) => {
    setPose(A, atk, 36); const to = near(WP(A), WP(B), 1.35); moveTo(A, to.x, to.z, 0.14, 0.3);
    at(0.14, () => { const p = V().addVectors(WP(A), WP(B)).multiplyScalar(0.5).add(V(0, 1.6, 0)); impact(p, power, true); ring(p, power * 2.2, 0xffe0a0); setPose(B, hp, 36); const d = V().subVectors(WP(B), WP(A)).setY(0).normalize(); moveTo(B, WP(B).x + d.x * 1.6, WP(B).z + d.z * 1.6, 0.18, 0.2); sfx.punch(); });
  };
  const ready = () => { setPose(gojo, 'guard', 10); setPose(goku, 'guard', 10); };
  // the player rushes in, hopelessly (nobody controls this: it is a cutscene)
  const avRush = (target, line, thenCam) => {
    say(line, 1500, 'You'); const to = near(WP(av), WP(target), 1.6); setPose(av, 'punchR', 30); moveTo(av, to.x, to.z, 0.5, 0.5); sfx.swoosh();
    at(0.5, () => { const p = V().addVectors(WP(av), WP(target)).multiplyScalar(0.5).add(V(0, 1.6, 0)); impact(p, 0.8, false); setPose(av, 'hurt', 30); sfx.punch();
      at(0.25, () => { const d = V().subVectors(WP(av), WP(target)).setY(0).normalize(); impact(p, 2.2, true); flashAt(p, 2); moveTo(av, WP(av).x + d.x * 9, WP(av).z + d.z * 9, 0.6, 2.4); setPose(av, 'flail', 20); death.shake = Math.max(death.shake, 1.6); sfx.slam();
        at(0.65, () => { setPose(av, 'ko', 12); at(1.0, () => setPose(av, 'limp', 8)); }); }); });
    if (thenCam) thenCam();
  };
  // =============== PRELUDE: Gojo walks into the casino ===============
  at(0.0, () => { WP(gojo).set(mx + 1.7, 0, zs + 2.2); gojo.g.visible = true; gojo.face = larry.g.position; whiteFlash(0.7, 0.6); sfx.slam(); death.shake = 0.8; setCam(V(mx - 2.2, 1.55, zs + 2.6), V(mx + 0.9, 1.5, zs + 1.6), 3); death.fov = 52; say('Hey. You threw it all away on a slot machine? Bold.', 2800, 'Gojo'); });
  at(2.9, () => say('W-who the heck are you?! This is MY casino!', 2000, 'Larry'));
  at(5.0, () => { say('Relax. I\'ll show everyone what gambling really costs.', 2600, 'Gojo'); setPose(gojo, 'tie', 14); setCam(V(mx + 0.4, 1.7, zs + 3.6), V(mx + 1.7, 1.7, zs + 2.2), 4); death.fov = 38; });
  at(7.4, () => { banner('DOMAIN EXPANSION: UNLIMITED VOID', 2600); sfx.slam(); death.shake = 1.6; gojo.face = null; setPose(gojo, { aLx: -1.5, aRx: -1.5, aLz: -0.1, aRz: 0.1, lean: 0.05 }, 20); const r = renderer.domElement; r.style.filter = 'invert(1) hue-rotate(180deg)'; setTimeout(() => setCine(true), 140); setTimeout(() => { r.style.filter = 'invert(1)'; }, 280); setTimeout(() => setCine(true), 420); });
  at(9.4, () => {   // into the void
    scene.fog = null; camera.far = 500; camera.updateProjectionMatrix(); whiteFlash(1, 1.2); sfx.boom(); dom.visible = true; amb.visible = true; larry.g.visible = false; rocks.forEach(r => r.m.visible = true);
    spectators.forEach(n => n.g.visible = false);
    av.baseY = 0; WP(av).set(D.x, 0, D.z); av.g.rotation.y = 0; av.face = null; setPose(av, 'limp', 99);
    WP(gojo).copy(H_G); gojo.baseY = 0.8; gojo.face = WP(av); setPose(gojo, 'stand', 12);
    cam(-7, 2.4, 12, -6, 2.4, -1.5, 54, 3);
  });
  at(10.0, () => {   // SIX EYES
    gojo.g.traverse(o => { if (['Blindfold', 'BlindEdge', 'BlindKnot', 'BlindTail1', 'BlindTail2'].includes(o.name)) o.visible = false; if (o.name.startsWith('EyeGlow') && o.material) { o.material.emissive.setHex(0x59c8ff); o.material.emissiveIntensity = 7; o.material.color.setHex(0xaaf0ff); } });
    setPose(gojo, { aRx: -2.2, aRz: 0.35, aLx: 0, lean: -0.1 }, 20); S.eyes = true; sfx.charge(); death.shake = 0.8;
    const hp = gojo.parts.HeadGroup.getWorldPosition(V()); setCam(V(hp.x + 0.2, hp.y + 0.1, hp.z + 1.5), V(hp.x, hp.y + 0.03, hp.z), 6); death.fov = 28;
  });
  at(11.6, () => { setPose(gojo, 'guard', 12); cam(-9, 2.2, 5, -6, 1.9, -1.5, 46, 4); say('Perfect. I needed an audience.', 1500, 'Gojo'); });
  at(12.3, () => { whiteFlash(0.8, 0.5); WP(goku).set(D.x + 9, 0, D.z + 4); goku.baseY = 0.8; goku.g.visible = true; goku.face = WP(gojo); setPose(goku, 'guard', 14); ring(WP(goku).clone().add(V(0, 1, 0)), 2.5, 0xffd060); sfx.blink(); cam(10, 2.2, 8, 8, 1.8, 3, 52, 4); say('Whoa! What is this place?! Hey — you trapped that guy!', 2300, 'Goku'); });
  // =============== ARRIVALS: everyone gets pulled into the void ===============
  at(14.4, () => say('He trapped himself. Now he gets to listen.', 1800, 'Gojo'));
  at(15.6, () => {   // SUKUNA
    whiteFlash(0.9, 0.7); death.shake = 2.5; sfx.boom(); WP(sukuna).set(H_S.x, 0, H_S.z); sukuna.baseY = 9; sukuna.fall = true; sukuna.g.visible = true; sukuna.face = WP(gojo); setPose(sukuna, 'stand', 10);
    for (const t of [0, 0.15, 0.3]) at(t, () => slash(WP(sukuna).clone().add(V(rand(-3, 3), rand(2, 6), rand(-3, 3))), rand(-1, 1), 8));
    banner('RYOMEN SUKUNA', 2000); camOn(sukuna, -1, 9, 3, 50, 3); ring(WP(sukuna).clone().add(V(0, 3, 0)), 5, 0xff3040);
    say('Gambling? Hah. Mortals bet their lives on a coin and call it fate. Pathetic.', 2800, 'Sukuna');
  });
  at(18.6, () => { ready(); camOn(gojo, -1, 7, 1.8, 50, 3); say('Heh. A curse with opinions. Then let\'s see whose house wins.', 2100, 'Gojo'); });
  at(20.4, () => {   // DOMAIN EXPANSION: MALEVOLENT SHRINE — the domains clash
    banner('DOMAIN EXPANSION: MALEVOLENT SHRINE', 2800); sfx.boom(); death.shake = 3; whiteFlash(0.8, 0.5); setPose(sukuna, { aLx: -1.4, aRx: -1.4, aLz: 0.5, aRz: -0.5, lean: 0.05 }, 18);
    shrine.visible = true; S.shrineT = 0; sDome.visible = true; S.dc = true; blood.material.opacity = 0.5; sl.intensity = 700; crack(V(D.x - 2, 0, D.z - 20), 20); crack(V(D.x + 6, 0, D.z - 12), 14);
    cam(0, 8, 24, 0, 6, -10, 62, 3, 0.06); renderer.domElement.style.filter = 'invert(1) hue-rotate(180deg)'; setTimeout(() => setCine(true), 130);
    for (let i = 0; i < 12; i++) at(0.3 + i * 0.28, () => { const from = WP(sukuna).clone().add(V(rand(-2, 2), rand(1, 4), rand(-2, 2))); const tgt = i % 2 ? gojo : goku; slash(from.clone().lerp(chest(tgt), rand(0.2, 0.8)), rand(-1.2, 1.2), rand(5, 10)); if (i % 3 === 0) { S.shield = 1; sfx.crack(); death.shake = Math.max(death.shake, 1.2); } });
  });
  at(22.4, () => { say('A domain clash! Every bet is built against you — you can\'t out-math the house!', 2300, 'Gojo'); camOn(gojo, 1, 6, 2, 54, 4); });
  at(24.2, () => { say('Domains are for the strong. Gamblers are weak — they surrender to chance.', 2000, 'Sukuna'); camOn(sukuna, 1, 6, 2.4, 52, 4); });
  at(25.6, () => {   // DOCTOR DOOM
    banner('DOCTOR DOOM', 1800); S.rift = true; rift.visible = true; sfx.charge(); death.shake = 2; cam(0, 2, 20, 0, 22, -4, 66, 3, 0.05);
    WP(doom).set(D.x - 2, 0, D.z - 6); doom.baseY = 26; doom.fall = true; doom.g.visible = true; setPose(doom, { aLx: -0.6, aRx: -0.6, aLz: -0.5, aRz: 0.5, lean: 0 }, 10); doom.face = WP(gojo);
    for (let i = 0; i < 8; i++) at(i * 0.15, () => lightning(V(D.x + rand(-8, 8), 26, D.z - 6 + rand(-5, 5)), V(D.x + rand(-12, 12), 0, D.z + rand(-12, 8)), 0x40ff70, 14, 1.4));
    at(0.9, () => { moveTo(doom, H_D.x, H_D.z, 1.0, 0); dLight.intensity = 80; });
  });
  at(27.2, () => { say('Doom does not gamble. Doom DECIDES. Only fools trust chance.', 2400, 'Doom'); camOn(doom, -1, 6, 1.8, 46, 4); S.doomOn = true; setPose(doom, { aLx: -1.4, aRx: -1.4, aLz: 0.3, aRz: -0.3, lean: 0.05 }, 12); sfx.charge(); });
  at(28.8, () => {   // green energy storm (aimed at empty air)
    S.doomT = chest(spar); sfx.beamfire(); death.shake = 2.2; S.gT = 0; gWave.position.set(D.x, 0.1, D.z); camOn(doom, 1, 8, 2, 60, 5);
    for (let i = 0; i < 10; i++) at(i * 0.12, () => { ki(hand(doom, 0.6), chest(spar).add(V(rand(-3, 3), rand(-1, 2), 0)), 0x40ff70, 0.3, 0.3, false); lightning(hand(doom, 0.6), chest(spar).add(V(rand(-4, 4), 0, 0)), 0x70ff90, 10, 0.7); });
    say('Debt. Ruin. Desperation. Every gambler writes his own downfall.', 2300, 'Doom');
  });
  at(30.6, () => { S.doomT = null; beamD.visible = false; beamD2.visible = false; scatterRocks(V(D.x, 2, D.z), 20); crack(WP(doom), 9); });
  at(31.6, () => {   // ASH, Pikachu, Greninja, Blastoise
    banner('ASH KETCHUM', 1800); WP(ash).set(H_A.x, 0, H_A.z); ash.g.visible = true; faceTo(ash, WP(doom)); setPose(ash, 'point', 14); poof(WP(ash).clone().add(V(0, 1, 0)), 2.5);
    const place = (m, off, s = 1) => { m.g.position.set(H_A.x + off[0], 0, H_A.z + off[1]); m.g.visible = true; faceTo(m, WP(doom)); poof(m.g.position.clone().add(V(0, 1, 0)), 2.2 * s); };
    place(pika, [-2.2, 1.4]); place(gren, [1.6, 2.6]); place(blast, [4.5, -1.2], 1.5);
    camOn(ash, -1, 8, 2.2, 54, 3); say('Gambling is a terrible bet, pal! A real trainer earns it by training!', 2600, 'Ash');
  });
  at(33.6, () => { say('Pikachu, Thunderbolt!', 1300, 'Ash'); S.thunder = { t: 0, from: pika, to: spar }; sfx.charge(); camOn(pika, 1, 6, 1.4, 50, 5); setPose(ash, { aRx: -1.55, aRz: 0.1, aLx: 0.1 }, 18); });
  at(35.2, () => { S.thunder = null; beamT.visible = false; say('Pika-pika! (Gambling = bad!)', 1500, 'Pikachu'); say('Greninja, Water Shuriken!', 1200, 'Ash'); camOn(gren, -1, 6, 1.6, 52, 5);
    for (let i = 0; i < 8; i++) at(i * 0.16, () => ki(gren.g.position.clone().add(V(rand(-0.5, 0.5), 2, 0)), chest(spar).add(V(rand(-3, 3), rand(-1, 1), 0)), 0x5ac8ff, 0.5, 0.5, false)); });
  at(36.6, () => {
    flashAt(blast.g.position.clone().add(V(0, 2, 0)), 6); ring(blast.g.position.clone().add(V(0, 1.5, 0)), 7, 0xffd0ff); ring(blast.g.position.clone().add(V(0, 1.5, 0)), 9, 0xd0ffff); whiteFlash(0.5, 0.5); sfx.charge(); S.megaT = 0; banner('MEGA BLASTOISE', 1600); camOn(blast, -1, 10, 3, 56, 4); say('Blastoise, MEGA EVOLVE — then Hydro Cannon!', 2000, 'Ash');
    at(1.7, () => { S.hydro = { t: 0, to: spar }; sfx.beamfire(); death.shake = 2; camOn(blast, 1, 12, 2.4, 58, 5); });
  });
  at(37.2, () => {   // NARUTO + shadow clones
    banner('NARUTO UZUMAKI', 1700); WP(naruto).set(H_N.x, 0, H_N.z); naruto.g.visible = true; faceTo(naruto, WP(sukuna)); poof(WP(naruto).clone().add(V(0, 1, 0)), 2.5);
    setPose(naruto, { aLx: -1.4, aRx: -1.4, aLz: 0.8, aRz: -0.8, lean: 0.1 }, 20); say('Shadow Clone Jutsu!', 1300, 'Naruto');
    at(0.9, () => { clones.forEach((c, i) => { const a = i / clones.length * 6.283, p = V(H_N.x + Math.cos(a) * 3, 0, H_N.z + Math.sin(a) * 3); WP(c).copy(p); c.g.visible = true; faceTo(c, WP(sukuna)); setPose(c, 'guard', 20); poof(p.clone().add(V(0, 1, 0)), 1.4); }); sfx.poof(); camOn(naruto, -1, 9, 2.6, 58, 4); });
    at(2.0, () => say('Believe it! You don\'t win by luck — you win by never giving up and working hard!', 2600, 'Naruto'));
  });
  at(40.4, () => { clones.forEach(c => { poof(WP(c).clone().add(V(0, 1, 0)), 1.2); c.g.visible = false; }); banner('THE BIG BRAWL', 1500); cam(0, 20, 30, 0, 3, 0, 60, 2); });
  // =============== RANDOMISED TOURNAMENT: a new bracket, new powers and a new winner every time ===============
  const ALL = [gojo, goku, sukuna, doom, ash, naruto];
  const NAME = new Map([[gojo, 'GOJO'], [goku, 'GOKU'], [sukuna, 'SUKUNA'], [doom, 'DOCTOR DOOM'], [ash, 'ASH'], [naruto, 'NARUTO']]);
  const WHO = new Map([[gojo, 'Gojo'], [goku, 'Goku'], [sukuna, 'Sukuna'], [doom, 'Doom'], [ash, 'Ash'], [naruto, 'Naruto']]);
  const LINES = {
    Gojo: ['The house always wins — every game is built against you.', 'Near-misses feel like almost winning. That\'s the trick.', 'Gambling steals savings first, then everything else.', 'Never bet what you can\'t afford to lose. Better: don\'t bet.'],
    Goku: ['You can\'t train luck! Real strength comes from hard work!', 'Chasing losses turns small mistakes into huge ones!', 'If it stops being a game — talk to someone! 1-800-GAMBLER!', 'A win from luck teaches you nothing. Training does!'],
    Sukuna: ['Gamblers hand their fate to chance. Weak.', 'The odds were never yours, little gambler.', 'You lose slowly, then all at once. Pathetic.', 'A fool bets what he cannot replace.'],
    Doom: ['Doom does not gamble. Doom DECIDES.', 'Debt, ruin, desperation: every gambler writes his own downfall.', 'Chance is for fools. Doom owns the house.', 'Only the house profits from your hope.'],
    Ash: ['A real trainer earns it by training — not by gambling!', 'Gambling is a terrible bet, pal! Believe in hard work!', 'Pikachu says: gambling = bad. And Pikachu is always right!', 'Friends and hard work beat luck every time!'],
    Naruto: ['Believe it! You win by never giving up — not by luck!', 'Hard work is my ninja way. Gambling is the lazy way out!', 'I never bet on luck. I bet on my friends!', 'If you\'re in trouble, ask for help. That\'s real strength!'],
  };
  const LOSE = ['Tch... the odds were never mine.', 'I... lost?!', 'Not like this!', 'Hm. This round is yours.', 'Argh — I misjudged you!', 'Impossible...'];
  const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const spar = { g: { position: V(D.x, 0, D.z - 16), scale: V(1, 1, 1) }, baseY: 3 };   // a harmless target for warm-up shots
  const beamFxList = [];
  const beamFx = (fromFn, toFn, color, dur, r) => { const m = beam(color); beamFxList.push({ m, fromFn, toFn, t: 0, dur, r }); sfx.beamfire(); };
  const ko = new Set();
  const RING = n => { const a = ALL.indexOf(n) / 6 * 6.283 + 0.5; return V(D.x + Math.cos(a) * 15, 0, D.z + Math.sin(a) * 15); };
  const KOPOS = n => { const a = ALL.indexOf(n) / 6 * 6.283 + 0.5; return V(D.x + Math.cos(a) * 21, 0, D.z + Math.sin(a) * 21); };
  const monsNear = (p) => { moveTo(pika, p.x - 3, p.z + 2.5, 0.7); moveTo(gren, p.x - 1, p.z + 4.5, 0.7); moveTo(blast, p.x - 6, p.z - 1, 0.7); [pika, gren, blast].forEach(m => faceTo(m, V(D.x + 5, 0, D.z))); };
  const shout = (n, text) => say(text, 900, WHO.get(n));
  // each hero has four powers; every power calls back at the moment it lands
  const POW = {
    Gojo: [
      (A, B, cb) => { shout(A, 'Blue!'); S.vp.copy(WP(B)).add(V(0, 2, 0)); bBlue.visible = true; bBlue.position.copy(S.vp); bBlue.scale.setScalar(0.15); S.vortex = true; rocks.forEach(r => { r.mode = 1; }); sfx.charge(); setPose(A, { aRx: -1.5, aRz: 0.2, aLx: -0.2, lean: 0.05 }, 20); at(1.2, () => { S.vortex = false; bBlue.visible = false; const p = S.vp.clone(); impact(p, 2.6, true); ring(p, 6, 0x3a7aff); scatterRocks(p, 16); cb(); }); },
      (A, B, cb) => { shout(A, 'Red!'); setPose(A, { aRx: -1.55, aRz: -0.2, aLx: -0.3, lean: 0.1 }, 20); S.redP = hand(A, 1.5); bRed.visible = true; bRed.position.copy(S.redP); bRed.scale.setScalar(0.5); sfx.charge(); at(0.8, () => { const p = S.redP.clone(); S.redT = 0; redWave.position.copy(p); bRed.visible = false; impact(p, 2.8, true); ring(p, 7, 0xff3040); scatterRocks(p, 18); cb(); }); },
      (A, B, cb) => { shout(A, 'Hollow... Purple.'); S.merge = 0.001; sfx.charge(); setPose(A, { aLx: -1.45, aRx: -1.45, aLz: 0.35, aRz: -0.35, lean: 0.05 }, 12); at(0.9, () => { S.purple = true; at(0.15, () => { beamFx(() => hand(A), () => chest(B), 0xb040ff, 0.7, 0.6); at(0.5, () => { S.purple = false; S.merge = 0; bPurple.visible = false; bBlue.visible = bRed.visible = false; cb(); }); }); }); },
      (A, B, cb) => { blink(A, near(WP(A), WP(B), 1.4), 0x7aa8ff); setPose(A, 'kick', 36); sfx.swoosh(); at(0.2, () => { const p = chest(B); impact(p, 2.2, true); ring(p, 5, 0xffffff); cb(); }); },
    ],
    Goku: [
      (A, B, cb) => { shout(A, 'Kame-hame-HAAA!'); S.kame = true; sfx.charge(); setPose(A, { aLx: -1.4, aRx: -1.4, aLz: 0.2, aRz: -0.2, lean: -0.3, lLx: 0.4, lRx: -0.3 }, 12); at(0.8, () => { S.kame = false; bKame.visible = false; beamFx(() => hand(A, 0.9), () => chest(B), 0x6ac8ff, 0.7, 0.6); at(0.55, () => cb()); }); },
      (A, B, cb) => { setPose(A, { aLx: -1.4, aRx: -1.4 }, 14); for (let i = 0; i < 16; i++) at(i * 0.07, () => ki(hand(A, 0.5).add(V(rand(-0.4, 0.4), rand(-0.2, 0.3), 0)), chest(B).add(V(rand(-1, 1), rand(-1, 1), rand(-1, 1))), pick([0xffe060, 0xffb030, 0xfff0a0]), rand(0.16, 0.28), 0.32, false)); at(1.3, () => cb()); },
      (A, B, cb) => { blink(A, near(WP(A), WP(B), 1.4), 0xffd060); setPose(A, 'punchR', 36); sfx.swoosh(); at(0.2, () => { const p = chest(B); impact(p, 2.2, true); ring(p, 5, 0xffe0a0); cb(); }); },
      (A, B, cb) => { shout(A, 'Dragon Fist!'); setPose(A, 'punchR', 24); const a = chest(A), b = chest(B); trail(a, b, 0xffd060, 0.6); trail(a.clone().add(V(0, 0.6, 0)), b, 0xff9a30, 0.35); blink(A, near(WP(A), WP(B), 1.2), 0xffd060); at(0.3, () => { const p = chest(B); bigBoom(p, 2.4, 1.1); cb(); }); },
    ],
    Sukuna: [
      (A, B, cb) => { shout(A, 'Dismantle.'); setPose(A, { aRx: -1.3, aLx: -1.3, aLz: 0.4, aRz: -0.4 }, 16); for (let i = 0; i < 14; i++) at(0.1 + i * 0.08, () => slash(chest(B).add(V(rand(-1.5, 1.5), rand(-1.2, 1.2), rand(-1.5, 1.5))), rand(-1.4, 1.4), rand(4, 9))); at(1.3, () => cb()); },
      (A, B, cb) => { shout(A, 'Cleave.'); setPose(A, 'punchR', 24); for (let i = 0; i < 4; i++) at(i * 0.18, () => { slash(chest(B), 0.7 - i * 0.5, 11); sfx.crack(); }); at(0.9, () => { crack(WP(B), 10); cb(); }); },
      (A, B, cb) => { shout(A, 'Open — Fuga.'); setPose(A, { aRx: -1.55, aLx: -0.4 }, 16); sfx.charge(); at(0.8, () => { ki(hand(A, 1), chest(B), 0xff7a20, 1.2, 0.5, false); at(0.5, () => { bigBoom(chest(B), 3.2, 1.4); cb(); }); }); },
      (A, B, cb) => { shout(A, 'Kneel.'); setPose(A, { aLx: -1.4, aRx: -1.4, aLz: 0.5, aRz: -0.5 }, 18); [0, 0.25, 0.5].forEach(t => at(t, () => { ring(WP(A).clone().add(V(0, 0.4, 0)), 7 + t * 8, 0xff3040); death.shake = 2; sfx.slam(); })); for (let i = 0; i < 6; i++) at(0.4 + i * 0.1, () => slash(chest(B).add(V(rand(-2, 2), rand(-1, 2), rand(-2, 2))), rand(-1.4, 1.4), 8)); at(1.2, () => cb()); },
    ],
    Doom: [
      (A, B, cb) => { shout(A, 'Bow before Doom!'); setPose(A, { aLx: -1.5, aRx: -1.5, aLz: 0.3, aRz: -0.3 }, 14); sfx.charge(); S.doomOn = true; at(0.6, () => { beamFx(() => hand(A, 0.7), () => chest(B), 0x40ff70, 0.8, 0.55); at(0.6, () => cb()); }); },
      (A, B, cb) => { setPose(A, { aLx: -1.4, aRx: -1.4 }, 14); for (let i = 0; i < 12; i++) at(i * 0.09, () => { ki(hand(A, 0.6), chest(B).add(V(rand(-1, 1), rand(-1, 1), 0)), 0x40ff70, 0.3, 0.3, false); lightning(hand(A, 0.6), chest(B), 0x70ff90, 10, 0.7); }); at(1.3, () => cb()); },
      (A, B, cb) => { shout(A, 'Doom\'s will!'); setPose(A, { aLx: -2.4, aRx: -2.4, lean: -0.1 }, 14); sfx.charge(); at(0.6, () => { S.gT = 0; gWave.position.set(WP(A).x, 0.1, WP(A).z); sfx.boom(); death.shake = 2; for (let i = 0; i < 6; i++) lightning(V(WP(A).x, 6, WP(A).z), chest(B).add(V(rand(-2, 2), 0, rand(-2, 2))), 0x40ff70, 12, 1.2); at(0.5, () => cb()); }); },
      (A, B, cb) => { shout(A, 'Latveria\'s thunder!'); setPose(A, { aLx: -2.6, aRx: -2.6 }, 14); for (let i = 0; i < 10; i++) at(0.1 + i * 0.1, () => lightning(V(WP(B).x + rand(-3, 3), 24, WP(B).z + rand(-3, 3)), chest(B).add(V(rand(-1, 1), 0, rand(-1, 1))), 0x70ff90, 14, 1.6)); at(1.3, () => { sparkBurst(chest(B), 60, 12); cb(); }); },
    ],
    Ash: [
      (A, B, cb) => { shout(A, 'Pikachu, Thunderbolt!'); setPose(A, { aRx: -1.55, aRz: 0.1, aLx: 0.1 }, 18); faceTo(pika, WP(B)); sfx.charge(); at(0.5, () => { S.thunder = { t: 0, from: pika, to: B }; at(0.9, () => { S.thunder = null; beamT.visible = false; cb(); }); }); },
      (A, B, cb) => { shout(A, 'Greninja, Water Shuriken!'); setPose(A, 'point', 18); faceTo(gren, WP(B)); for (let i = 0; i < 7; i++) at(0.3 + i * 0.14, () => ki(gren.g.position.clone().add(V(rand(-0.5, 0.5), 2, 0)), chest(B).add(V(rand(-1, 1), rand(-1, 1), 0)), 0x5ac8ff, 0.5, 0.45, false)); at(1.5, () => cb()); },
      (A, B, cb) => { shout(A, 'Blastoise, Hydro Cannon!'); setPose(A, 'point', 18); faceTo(blast, WP(B)); sfx.charge(); at(0.6, () => { S.hydro = { t: 0, to: B }; at(1.1, () => { S.hydro = null; beamW1.visible = beamW2.visible = false; cb(); }); }); },
      (A, B, cb) => { shout(A, 'Pikachu, Iron Tail!'); faceTo(pika, WP(B)); const to = near(pika.g.position, WP(B), 2.2); moveTo(pika, to.x, to.z, 0.35, 1.4); at(0.4, () => { const p = chest(B); impact(p, 2, true); lightning(pika.g.position.clone().add(V(0, 1.5, 0)), p, 0xffee40, 10, 1); cb(); at(0.3, () => { const r = near(WP(B), pika.g.position, 0); }); }); },
    ],
    Naruto: [
      (A, B, cb) => { shout(A, 'Shadow Clone Jutsu!'); setPose(A, { aLx: -1.4, aRx: -1.4, aLz: 0.8, aRz: -0.8 }, 20); const cs = clones.slice(0, 5); at(0.3, () => cs.forEach((c, i) => { const a = i / 5 * 6.283, p = V(WP(A).x + Math.cos(a) * 2, 0, WP(A).z + Math.sin(a) * 2); WP(c).copy(p); c.g.visible = true; faceTo(c, WP(B)); setPose(c, 'guard', 20); poof(p.clone().add(V(0, 1, 0)), 1.3); })); at(0.8, () => cs.forEach((c, i) => { const to = near(WP(c), WP(B), 1.5 + i * 0.3); moveTo(c, to.x, to.z, 0.5, 0.6); setPose(c, i % 2 ? 'kick' : 'punchR', 22); })); at(1.35, () => { cs.forEach((c, i) => at(i * 0.06, () => { impact(chest(c), 1.0, false); })); cb(); at(0.5, () => cs.forEach(c => { poof(WP(c).clone().add(V(0, 1, 0)), 1.2); c.g.visible = false; })); }); },
      (A, B, cb) => { shout(A, 'Rasengan!'); S.ras = true; sfx.charge(); setPose(A, { aRx: -1.55, aLx: -0.4, lean: 0.4 }, 16); const to = near(WP(A), WP(B), 1.6); moveTo(A, to.x, to.z, 0.8, 0.8); at(0.95, () => { S.ras = false; bRas.visible = false; const p = chest(B); impact(p, 3, true); bigBoom(p, 2.8, 1.2); cb(); }); },
      (A, B, cb) => { shout(A, 'Rasenshuriken!'); setPose(A, { aRx: -2.4, aLx: -0.2 }, 16); S.ras = true; sfx.charge(); at(0.8, () => { S.ras = false; bRas.visible = false; ki(hand(A, 1), chest(B), 0x9ad8ff, 1.3, 0.55, false); at(0.55, () => { bigBoom(chest(B), 3, 1.3); cb(); }); }); },
      (A, B, cb) => { shout(A, 'Unlimited clone barrage!'); const cs = clones.slice(5, 11); cs.forEach((c, i) => at(i * 0.1, () => { const p = near(WP(B), WP(B), 0); const q = V(WP(B).x + rand(-4, 4), 0, WP(B).z + rand(-4, 4)); WP(c).copy(q); c.g.visible = true; faceTo(c, WP(B)); setPose(c, i % 2 ? 'kick' : 'punchR', 26); poof(q.clone().add(V(0, 1, 0)), 1.1); at(0.3, () => impact(chest(c), 0.9, false)); at(0.6, () => { poof(WP(c).clone().add(V(0, 1, 0)), 1.0); c.g.visible = false; }); })); at(1.3, () => cb()); },
    ],
  };
  // ---- build the bracket right now (so each playthrough is different) ----
  let alive = shuffle(ALL.slice()); const rounds = [];
  while (alive.length > 1) { const i = Math.floor(Math.random() * alive.length); let j; do { j = Math.floor(Math.random() * alive.length); } while (j === i); const A = alive[i], B = alive[j], W = Math.random() < 0.5 ? A : B, L = W === A ? B : A; rounds.push({ A, B, W, L }); alive = alive.filter(x => x !== L); }
  const champion = alive[0];
  const exchange = (att, def, mode) => {
    cam(rand(-9, 9), rand(1.8, 4.5), rand(9, 13), 0, 1.8, 0, rand(44, 60), 4, rand(-0.07, 0.07)); faceTo(att, WP(def)); faceTo(def, WP(att));
    const pw = pick(POW[WHO.get(att)]);
    pw(att, def, () => {
      const p = chest(def); const dd = V().subVectors(WP(def), WP(att)).setY(0).normalize();
      if (mode === 'deflect') { impact(p, 1.6, true); ring(p, 5, 0x7ab0ff); if (def === gojo) S.shield = 1; setPose(def, 'guard', 30); setPose(att, 'hurt', 30); moveTo(att, WP(att).x - dd.x * 2.5, WP(att).z - dd.z * 2.5, 0.3, 0.3); flashFrame(); say(pick(['Not bad.', 'Is that all?', 'Predictable.', 'Heh... nice try.']), 1000, WHO.get(def)); }
      else if (mode === 'hurt') { impact(p, 1.8, true); setPose(def, 'hurt', 30); moveTo(def, WP(def).x + dd.x * 2.2, WP(def).z + dd.z * 2.2, 0.3, 0.3); death.shake = 1.5; }
      else { bigBoom(p, 3.4, 1.5); flashFrame(); scatterRocks(p, 16); setPose(def, 'flail', 20); const kp = KOPOS(def); moveTo(def, kp.x, kp.z, 0.9, 3.0); ko.add(def); death.shake = 3.2; slowmo(0.35, 0.5); at(0.95, () => { crack(kp, 9); impact(V(kp.x, 0.6, kp.z), 2, true); setPose(def, 'ko', 10); }); }
    });
  };
  const roundTimes = [41.0, 46.6, 52.2, 61.4, 67.0];
  rounds.forEach((R, r) => {
    const t0 = roundTimes[r], firstLoser = Math.random() < 0.6;
    at(t0, () => {
      banner(`ROUND ${r + 1}:  ${NAME.get(R.A)}  vs  ${NAME.get(R.B)}`, 1500); ready();
      ALL.forEach(n => { if (n === R.A || n === R.B || ko.has(n)) return; const p = RING(n); moveTo(n, p.x, p.z, 0.7, 0.4); setPose(n, 'guard', 10); n.face = V(D.x, 0, D.z); });
      const pa = V(D.x - 5, 0, D.z), pb = V(D.x + 5, 0, D.z); [[R.A, pa], [R.B, pb]].forEach(([n, p]) => { moveTo(n, p.x, p.z, 0.7, 0.5); n.face = null; setPose(n, 'guard', 10); });
      if (R.A === ash) monsNear(pa); if (R.B === ash) monsNear(pb);
      cam(0, 6, 19, 0, 2, 0, 56, 3, 0); sfx.charge();
    });
    at(t0 + 1.2, () => firstLoser ? exchange(R.L, R.W, 'deflect') : exchange(R.W, R.L, 'hurt'));
    at(t0 + 3.4, () => exchange(R.W, R.L, 'ko'));
    at(t0 + 5.0, () => { say(pick(LOSE), 1200, WHO.get(R.L)); setPose(R.W, 'victory', 10); camOn(R.W, 1, 6, 1.8, 46, 4); at(0.8, () => say(pick(LINES[WHO.get(R.W)]), 2800, WHO.get(R.W))); banner(`${NAME.get(R.W)} WINS`, 1400); });
  });
  // the player tries to join the fight (a cutscene: nobody controls this) and always loses
  at(57.9, () => { const live = ALL.filter(n => !ko.has(n)); const tgt = pick(live); avRush(tgt, 'I\'LL TAKE YOU ALL ON!', () => camOn(av, 1, 5, 1.8, 52, 5)); });
  at(72.6, () => { ALL.forEach(n => { if (n !== champion && !ko.has(n)) setPose(n, 'guard', 8); }); banner(`${NAME.get(champion)} IS THE LAST ONE STANDING`, 2400); setPose(champion, 'victory', 10); camOn(champion, 1, 6, 1.8, 46, 3); say(pick(LINES[WHO.get(champion)]), 2400, WHO.get(champion)); });
  at(74.6, () => avRush(champion, 'Please... just let me— ', () => camOn(av, -1, 5, 1.8, 52, 5)));
  // =============== THE GIANT TITAN ===============
  const Tt = 77.2;
  at(Tt, () => {   // a terrible roar; the domains shatter
    sfx.roar(); death.shake = 4; whiteFlash(1, 1.5); banner('THE COLOSSAL TITAN', 2400); S.dc = false; S.clash = false; S.allBeams = false; [beamG, beamK, beamQ, beamD, beamD2, beamW1, beamW2, beamT].forEach(b => b.visible = false); S.thunder = null; S.hydro = null; S.ras = false; S.ssj = S.ssj;
    for (let i = 0; i < 100; i++) { const m = new THREE.Mesh(new THREE.CircleGeometry(rand(1.5, 5), 3), ADD(pick([0x5aa0ff, 0xff3040, 0xb070ff, 0x40ff70]), 0.9)); m.position.set(D.x + rand(-60, 60), rand(2, 60), D.z + rand(-60, 60)); m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3)); scene.add(m); shards.push({ m, v: V(rand(-14, 14), rand(-4, 14), rand(-14, 14)), t: 0 }); }
    cam(0, 18, 16, 0, 28, -6, 80, 3, 0.1);
    at(0.7, () => {
      scene.fog = null; scene.background = new THREE.Color(0xf2a870); camera.far = 9000; camera.updateProjectionMatrix(); dom.visible = false; sDome.visible = false; shrine.visible = false; rift.visible = false; S.rift = false; S.onLand = true; land.visible = true; rocks.forEach(r => r.m.visible = false); sl.intensity = 0; dLight.intensity = 0; blood.material.opacity = 0; S.doomOn = false;
      renderer.domElement.style.filter = ''; setCine(true);
      // everyone huddles together as the giant approaches
      ALL.forEach((n, i) => { const a = i / 6 * 6.283; WP(n).set(LAND.x + Math.cos(a) * 6, 0, LAND.z + 1 + Math.sin(a) * 6); n.baseY = 0; n.extraY = 0; n.g.rotation.set(0, 0, 0); death.tweens = death.tweens.filter(t => t.n !== n); n.face = V(LAND.x, 0, LAND.z - 60); setPose(n, 'guard', 12); n.g.visible = true; });
      WP(av).set(LAND.x, 0, LAND.z + 2); av.baseY = 0; av.g.rotation.set(0, 0, 0); setPose(av, 'limp', 12); av.g.visible = true;
      [[pika, -5, 6], [gren, 7, 6], [blast, 10, 0]].forEach(([m, dx, dz]) => { m.g.position.set(LAND.x + dx, 0, LAND.z + dz); m.g.rotation.set(0, Math.PI, 0); m.g.visible = true; });
      WP(titan).set(LAND.x, 0, LAND.z - 250); titan.g.visible = true; titan.baseY = 0; faceTo(titan, LAND); setPose(titan, 'guard', 6); death.tweens = death.tweens.filter(t => t.n !== titan); moveTo(titan, LAND.x, LAND.z - 70, 7.2, 0); S.titanWalk = true;
      setCam(V(LAND.x + 26, 5, LAND.z + 40), V(LAND.x, 38, LAND.z - 70), 3); death.fov = 66; death.roll = 0; S.titanLook = true;
      say('...What... is THAT?!', 2000, 'Ash');
    });
  });
  at(Tt + 3.2, () => say('It\'s... the size of a mountain!', 1900, 'Naruto'));
  at(Tt + 5.4, () => say('Infinity should hold it... right?', 1900, 'Gojo'));
  at(Tt + 7.6, () => { S.titanWalk = false; sfx.roar(); death.shake = 4; say('AAAAAAAAAAAGH!', 1700, 'Titan'); setCam(V(LAND.x + 34, 6, LAND.z + 30), V(LAND.x, 40, LAND.z - 60), 3); death.fov = 70; S.titanLook = false; });
  at(Tt + 9.2, () => {   // the hand comes down to scoop up EVERYONE
    S.gc = V(LAND.x, 0, LAND.z + 1.5); S.scoop = 'reach'; death.tweens = death.tweens.filter(t => t.n !== titan); setPose(titan, { aRx: -0.35, aLx: -0.3, lean: 0.55, lLx: 0.35, lRx: -0.2 }, 6); sfx.stomp(); death.shake = 2.5;
    setCam(V(LAND.x + 42, 8, LAND.z + 36), V(LAND.x, 12, LAND.z), 3); death.fov = 62;
    say('It\'s reaching for us!', 1500, 'Goku');
  });
  at(Tt + 11.6, () => {   // the fist closes: everyone is in one hand
    S.scoop = 'lift'; sfx.slam(); death.shake = 3.5; flashAt(chest(av), 6);
    const grabbed = [...ALL, av, pika, gren, blast]; grabbed.forEach((n, i) => { const a = i / grabbed.length * 6.283; S.held.push({ n, off: V(Math.cos(a) * 2.6 * 1, 1.4 + (i % 3) * 0.5, Math.sin(a) * 2.6), ph: rand(0, 6) }); if (!n.isMon) setPose(n, 'flail', 14); });
    setPose(titan, { aRx: -2.7, aLx: -0.4, lean: -0.1, lLx: 0, lRx: 0 }, 4);
    setCam(V(LAND.x + 90, 30, LAND.z + 120), V(LAND.x, 60, LAND.z - 55), 2.5); death.fov = 62;
    say('UNHAND DOOM!', 1100, 'Doom'); at(1.1, () => say('Not again! Put us DOWN!', 1300, 'Goku')); at(2.0, () => { say('Infinity... isn\'t... working?!', 1600, 'Gojo'); S.shield = 1; }); at(3.0, () => say('N-NOOOOO!', 1500, 'You'));
  });
  at(Tt + 15.4, () => { setPose(titan, { aRx: 0.7, aLx: 0.3, lean: -0.6, lLx: 0.2, lRx: -0.2 }, 5); sfx.roar(); death.shake = 3; setCam(V(LAND.x - 70, 26, LAND.z + 100), V(LAND.x, 55, LAND.z - 55), 3); death.fov = 66; });
  at(Tt + 16.8, () => {   // THE THROW — across the clouds
    setPose(titan, { aRx: -1.2, aLx: -0.3, lean: 0.7, lLx: 0.3, lRx: -0.3 }, 28); sfx.swoosh(); death.shake = 4;
    at(0.22, () => {
      const hp0 = handPos(titan); S.held.forEach(h => { S.thrown.push({ n: h.n, v: V(rand(-6, 6) + (h.off.x * 0.4), 125 + rand(-5, 5) + h.off.y, -90 + rand(-5, 5)), spin: rand(2, 7), g: 14 }); }); S.held = []; S.scoop = null;
      S.follow = av; cin.speed = 0.85; whiteFlash(0.5, 0.5); sfx.boom(); death.shake = 5; sfx.whoosh?.(); S.ceilClouds = true;
      say('AAAAAAAAAAAHHH—!', 2600, 'You');
    });
  });
  at(0.0, () => music.play('pre', 1)); at(9.4, () => music.play('dom', 1)); at(12.3, () => music.play('fight', 1)); at(20.4, () => music.setLevel(2)); at(40.4, () => music.setLevel(3)); at(61.4, () => music.setLevel(4));
  at(Tt, () => music.play('titan', 1)); at(Tt + 9.2, () => music.setLevel(2)); at(Tt + 16.8, () => music.play('fly', 3));
  at(Tt + 21.2, () => { whiteFlash(0.7, 1.2); say('...we\'re above the clouds...', 1800, 'Naruto'); });
  at(Tt + 24.2, () => { whiteFlash(1, 2.4); death.shake = 3; });
  at(Tt + 26.0, () => showDead('Scooped up and thrown across the clouds by a colossal Titan. The house always wins.'));
  // ===== per-frame =====
  death.ticks.push((dt, time) => {
    persons.forEach(n => updatePerson(n, dt, time)); clones.forEach(c => { if (c.g.visible) updatePerson(c, dt, time); }); titans.forEach(t => updatePerson(t, dt, time));
    // sukuna's extra arms mirror the main arms
    { const sc = sukuna.cur; if (sc && sukuna.parts.ArmL2) { sukuna.parts.ArmL2.rotation.set((sc.aLx || 0) * 0.8 + 0.1, 0, (sc.aLz || 0) - 0.15); sukuna.parts.ArmR2.rotation.set((sc.aRx || 0) * 0.8 + 0.1, 0, (sc.aRz || 0) + 0.15); } }
    if (S.titanWalk) { titans.forEach((t, i) => { const w = Math.sin(time * 1.7 + i); t.tgt.lLx = w * 0.55; t.tgt.lRx = -w * 0.55; t.tgt.aLx = -w * 0.3; t.tgt.aRx = w * 0.3; S.stompT = (S.stompT || 0) - dt; if (Math.abs(w) > 0.985 && S.stompT <= 0) { S.stompT = 0.6; sfx.stomp(); death.shake = Math.max(death.shake, 2.6); const fp = WP(t).clone().add(V(w > 0 ? 6 : -6, 0, 4)); crack(fp, 40); ring(fp.clone().add(V(0, 0.5, 0)), 20, 0xd8c8a0); sparkBurst(fp.clone().add(V(0, 1, 0)), 40, 14); } }); }
    streaks.forEach(s => { s.m.position.x -= s.v * dt; if (s.m.position.x < -60) s.m.position.x += 120; });
    rings.forEach((r, i) => { r.material.opacity = 0.45 + Math.sin(time * 2 + i) * 0.25; });
    if (dom.visible) dl1.intensity = 240 + Math.sin(time * 3) * 40 + S.shield * 200;
    if (!S.onLand) { [gojo, goku, sukuna, doom, ash, naruto].forEach((n, i) => { if (!(n.g.visible && dom.visible)) return; if (n.fall) { n.baseY = Math.max(0.8, n.baseY - dt * 26); if (n.baseY <= 0.8) n.fall = false; return; } const base = n === ash || n === naruto ? 0 : 0.8; n.baseY = base + Math.sin(time * 1.8 + i) * (base ? 0.12 : 0); }); }
    // domain clash: the two domains fight for the sky
    if (S.dc) { const f = Math.sin(time * 11) * Math.sin(time * 5.3); sDome.material.opacity = 0.5 + f * 0.4; sDome.scale.setScalar(1 + Math.sin(time * 7) * 0.012); gSky.material.color.setHex(f > 0.2 ? 0x331122 : 0xffffff); fl.material.emissive.setHex(f > 0.2 ? 0x5a0a10 : 0x0c1450); dl1.color.setHex(f > 0.2 ? 0xff3040 : 0x7aa0ff); sl.intensity = 500 + f * 300; blood.rotation.z += dt * 0.6; if (Math.random() < 0.18) { const q = V(D.x + rand(-14, 14), rand(0.5, 9), D.z + rand(-14, 6)); lightning(q, q.clone().add(V(rand(-6, 6), rand(-2, 6), rand(-6, 6))), pick([0xff3040, 0x7ab0ff, 0xffffff]), 8, 1); } }
    if (S.shrineT >= 0) { S.shrineT += dt; shrine.position.y = THREE.MathUtils.lerp(-18, 0, Math.min(1, S.shrineT / 1.6)); if (S.shrineT < 1.6) death.shake = Math.max(death.shake, 1.4); }
    // Doom's rift + green energy
    if (S.rift) { rift.children[0].rotation.z += dt * 1.6; rift.children[1].rotation.z -= dt * 0.8; if (Math.random() < 0.3) lightning(rift.position.clone().add(V(rand(-8, 8), 0, rand(-8, 8))), V(D.x + rand(-14, 14), 0, D.z + rand(-14, 8)), 0x40ff70, 12, 1.2); }
    dAura.material.opacity += ((S.doomOn ? 0.75 : 0) - dAura.material.opacity) * Math.min(1, dt * 4); dAura.position.copy(WP(doom)).add(V(0, 1.4 + doom.baseY, 0)); dLight.position.copy(WP(doom)).add(V(0, 2, 0)); dLight.intensity += ((S.doomOn ? 90 : (dLight.intensity > 1 ? 40 : 0)) - dLight.intensity) * Math.min(1, dt * 3);
    if (S.doomT) { setBeam(beamD, hand(doom, 0.7), S.doomT, 0.45 + Math.sin(time * 35) * 0.08); setBeam(beamD2, hand(doom, 0.7).add(V(0.4, 0, 0)), chest(spar), 0.3); death.shake = Math.max(death.shake, 1.4); if (Math.random() < 0.8) sparkBurst(S.doomT, 5, 9); S.shield = Math.max(S.shield, 0.7); }
    if (S.gT >= 0) { S.gT += dt; gWave.visible = true; gWave.scale.setScalar(1 + S.gT * 40); gWave.material.opacity = Math.max(0, 0.8 * (1 - S.gT / 1.4)); if (S.gT > 1.4) { S.gT = -1; gWave.visible = false; } }
    // Ash's Pokemon
    [pika, gren, blast].forEach(m => { if (!m.g.visible || S.thrownSet?.has?.(m)) return; m.ph += dt; if (!S.thrown.some(t => t.n === m)) m.g.position.y = Math.abs(Math.sin(m.ph * 3)) * 0.15 * (m === pika ? 1.5 : 0.8); });
    if (pika.parts.Tail) pika.parts.Tail.rotation.z = Math.sin(time * 9) * 0.35; if (gren.parts.Scarf) gren.parts.Scarf.rotation.z = Math.sin(time * 5) * 0.25;
    if (S.megaT !== undefined && S.megaT >= 0) { S.megaT += dt; blast.g.scale.setScalar(1.7 + Math.min(0.5, S.megaT * 0.8)); }
    if (S.thunder) { S.thunder.t += dt; const a = S.thunder.from.g.position.clone().add(V(0, 1.3, 0)), b = chest(S.thunder.to); if (Math.random() < 0.9) { lightning(a, b, 0xffee40, 14, 1.2); lightning(a, b.clone().add(V(rand(-2, 2), rand(-1, 1), rand(-2, 2))), 0xffffff, 10, 1); } setBeam(beamT, a, b, 0.12); sparkBurst(b, 6, 10); death.shake = Math.max(death.shake, 1.2); S.shield = Math.max(S.shield, 0.5); }
    if (S.hydro) { S.hydro.t += dt; const tg = chest(S.hydro.to); ['CannonL', 'CannonR'].forEach((nm, i) => { const c = blast.parts[nm]; if (!c) return; blast.g.updateMatrixWorld(true); const mz = c.localToWorld(V(0, 0, 0.9)); setBeam(i ? beamW2 : beamW1, mz, tg, 0.34); }); sparkBurst(tg, 8, 11); death.shake = Math.max(death.shake, 1.4); if (S.hydro.t > 3.2) { S.hydro = null; beamW1.visible = beamW2.visible = false; } }
    if (S.ras) { bRas.visible = true; bRas.position.copy(hand(naruto, 0.9)); bRas.scale.setScalar(0.5 + Math.sin(time * 25) * 0.05); bRas.rotation.y += dt * 20; if (Math.random() < 0.5) sparkBurst(bRas.position, 3, 5); }
    // titans' hands carry the people they grabbed
    S.held.forEach(h => { const hp = handPos(titan); h.n.g.position.lerp(hp.add(h.off), Math.min(1, dt * 7)); if (!h.n.isMon) h.n.baseY = h.n.g.position.y; h.n.g.rotation.z = Math.sin(time * 12 + h.ph) * 0.3; });
    if (S.scoop === 'reach') { const hp = handPos(titan); titan.baseY += (3 - hp.y) * Math.min(1, dt * 0.9); titan.g.position.x += (S.gc.x - hp.x) * Math.min(1, dt * 1.6); titan.g.position.z += (S.gc.z - hp.z) * Math.min(1, dt * 1.6); }
    if (S.scoop === 'lift') titan.baseY += (0 - titan.baseY) * Math.min(1, dt * 1.2);
    if (S.onLand && titan.g.visible) { S.steamT -= dt; if (S.steamT <= 0) { S.steamT = 0.06; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraT, color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false, fog: false })); sp.position.set(WP(titan).x + rand(-10, 10), WP(titan).y + rand(0.05, 1.75) * titan.g.scale.y, WP(titan).z + rand(-6, 6)); const sz = rand(9, 20); sp.scale.set(sz, sz, 1); scene.add(sp); steam.push({ sp, t: 0 }); } titanLight.position.copy(WP(titan)).add(V(0, 1.7 * titan.g.scale.y, 10)); titanLight.intensity = 900; }
    for (let i = steam.length - 1; i >= 0; i--) { const q = steam[i]; q.t += dt; q.sp.position.y += 6 * dt; q.sp.material.opacity = Math.max(0, 0.4 - q.t * 0.2); if (q.t > 2) { scene.remove(q.sp); steam.splice(i, 1); } }
    for (let i = beamFxList.length - 1; i >= 0; i--) { const b = beamFxList[i]; b.t += dt; const fa = b.fromFn(), fc = b.toFn(); setBeam(b.m, fa, fc, b.r * (1 + Math.sin(time * 40) * 0.1)); sparkBurst(fc, 4, 10); death.shake = Math.max(death.shake, 1.4); if (b.t >= b.dur) { scene.remove(b.m); beamFxList.splice(i, 1); } }
    // thrown people fly across the land
    for (let i = S.thrown.length - 1; i >= 0; i--) { const th = S.thrown[i], n = th.n, p = n.g.position; th.v.y -= (th.g || 22) * dt; th.y = (th.y === undefined ? p.y : th.y) + th.v.y * dt; p.x += th.v.x * dt; p.z += th.v.z * dt; p.y = th.y; if (!n.isMon) n.baseY = th.y; n.g.rotation.x += th.spin * dt; if (Math.random() < 0.6) sparkBurst(p, 2, 5);
      if (th.y <= 0 && th.v.y < 0) { th.y = 0; p.y = 0; if (!n.isMon) n.baseY = 0; const lp = p.clone(); bigBoom(lp, 5, 1.6); crack(lp, 12); sfx.slam(); death.shake = Math.max(death.shake, 2.5); n.g.rotation.x = 0; n.g.rotation.z = 0; if (n.isMon) { n.g.rotation.x = 1.3; } else setPose(n, 'ko', 12); S.thrown.splice(i, 1); if (n === av) { for (let k = 0; k < 6; k++) at(k * 0.2, () => { bigBoom(lp.clone().add(V(rand(-6, 6), rand(0, 5), rand(-6, 6))), 6 + k, 2.4); }); whiteFlash(1, 2.4); death.shake = 5; } } }
    if (S.follow) { const p = S.follow.g.position; setCam(V(p.x + 9, p.y + 4 + Math.max(0, 2 - p.y * 0.1), p.z + 15), V(p.x, p.y + 0.5, p.z), 4); death.fov = 62; }
    // cracks / fades / projectiles
    for (let i = fades.length - 1; i >= 0; i--) { const f = fades[i]; f.t += dt; const u = Math.min(1, f.t / f.dur); f.m.material.opacity = f.op * (1 - u); if (f.grow) f.m.scale.setScalar(f.grow * (0.5 + u)); if (u >= 1) { f.m.parent ? f.m.parent.remove(f.m) : 0; scene.remove(f.m); fades.splice(i, 1); } }
    for (let i = projs.length - 1; i >= 0; i--) { const p = projs[i]; p.t += dt; const u = Math.min(1, p.t / p.dur); const pos = V().lerpVectors(p.from, p.to, u); p.g.position.copy(pos); const dir = V().subVectors(p.to, p.from).normalize(); p.tail.scale.set(0.5, 3.2, 0.5); p.tail.position.copy(dir).multiplyScalar(-1.7); p.tail.quaternion.setFromUnitVectors(V(0, 1, 0), dir);
      if (u >= 1) { sparkBurst(pos, 16, 7); flashAt(pos, p.size * 3); ring(pos, 1.0, p.color); if (p.shielded) S.shield = Math.max(S.shield, 0.9); if (Math.random() < 0.4) death.shake = Math.max(death.shake, 0.7); scene.remove(p.g); projs.splice(i, 1); } }
    for (let i = shards.length - 1; i >= 0; i--) { const s = shards[i]; s.t += dt; s.m.position.addScaledVector(s.v, dt); s.m.rotation.x += dt * 3; s.m.material.opacity = Math.max(0, 0.9 - s.t * 0.5); if (s.t > 1.8) { scene.remove(s.m); shards.splice(i, 1); } }
    cracks.forEach(c => { c.t += dt; c.m.scale.setScalar(Math.min(1, 0.2 + c.t * 5)); });
    if (S.redT >= 0) { S.redT += dt; redWave.visible = true; redWave.position.copy(S.redP); redWave.scale.setScalar(0.5 + S.redT * 40); redWave.material.opacity = Math.max(0, 0.7 * (1 - S.redT / 0.6)); if (S.redT > 0.6) { S.redT = -1; redWave.visible = false; } }
    // Infinity shield follows Gojo
    S.shield = Math.max(0, S.shield - dt * 2.4); shield.visible = gojo.g.visible && (dom.visible || S.onLand); shield.position.copy(chest(gojo)).add(V(0, 0.1, 0)); shield.material.opacity = 0.12 + S.shield * 0.8; shield.rotation.y += dt * 0.5; shield.scale.setScalar(1 + S.shield * 0.08);
    // floating rocks
    rocks.forEach(r => { const p = r.m.position;
      if (r.mode === 0) { p.y += (r.base.y + Math.sin(time * 0.8 + r.ph) * 0.3 - p.y) * Math.min(1, dt * 2); p.x += (r.base.x - p.x) * Math.min(1, dt * 1.2); p.z += (r.base.z - p.z) * Math.min(1, dt * 1.2); r.m.rotation.y += dt * 0.2; }
      else if (r.mode === 1) { const d = V().subVectors(S.vp, p), l = Math.max(d.length(), 0.8); d.normalize(); p.addScaledVector(d, (7 + 16 / l) * dt); p.x += -d.z * 7 * dt; p.z += d.x * 7 * dt; r.m.rotation.x += dt * 5; r.m.rotation.z += dt * 3; if (!S.vortex) r.mode = 2; }
      else { r.v.y -= 7 * dt; p.addScaledVector(r.v, dt); r.m.rotation.x += dt * 4; if (p.y < 0.3) { p.y = 0.3; r.v.multiplyScalar(0.4); r.t += dt; if (r.t > 1.4) { r.mode = 0; r.t = 0; } } } });
    // auras
    gAura.material.opacity += ((S.purple || S.merge > 0 || S.eyes ? 0.7 : 0) - gAura.material.opacity) * Math.min(1, dt * 4); kAura.material.opacity += ((S.ssj ? 0.9 : 0) - kAura.material.opacity) * Math.min(1, dt * 4);
    gAura.position.copy(WP(gojo)).add(V(0, 1.4 + gojo.baseY, 0)); kAura.position.copy(WP(goku)).add(V(0, 1.3 + goku.baseY, 0)); kLight.position.copy(WP(goku)).add(V(0, 2, 0)); kLight.intensity += ((S.ssj ? 90 : 0) - kLight.intensity) * Math.min(1, dt * 4);
    kAura.scale.set(3.4 + Math.sin(time * 18) * 0.25, 4.6 + Math.cos(time * 14) * 0.3, 1);
    nAura.material.opacity += ((S.ras || (S.allBeams) ? 0.5 : 0) - nAura.material.opacity) * Math.min(1, dt * 4); nAura.position.copy(WP(naruto)).add(V(0, 1.3, 0));
    if (S.ssj) { if (Math.random() < 0.8) sparkBurst(WP(goku).clone().add(V(rand(-0.6, 0.6), rand(0.4, 2.6) + goku.baseY, rand(-0.6, 0.6))), 2, 3);
      bolts.forEach((l) => { l.visible = true; if (Math.random() < 0.35 || !l.userData.k) { l.userData.k = 1; const a = rand(0, 6.28), r0 = rand(0.4, 0.9); let x = Math.cos(a) * r0, y = rand(0.2, 2.2), z = Math.sin(a) * r0; const p = l.geometry.attributes.position; for (let k = 0; k < 9; k++) { p.setXYZ(k, x, y, z); x += rand(-0.35, 0.35) + Math.cos(a) * 0.12; y += rand(-0.3, 0.3); z += rand(-0.35, 0.35) + Math.sin(a) * 0.12; } p.needsUpdate = true; } l.position.copy(WP(goku)).add(V(0, goku.baseY, 0)); }); }
    if (S.eyes) { const hp = gojo.parts.HeadGroup.getWorldPosition(V()); if (Math.random() < 0.5) sparkBurst(hp.add(V(rand(-0.1, 0.1), 0, 0.12)), 1, 2); }
    if (S.vortex) { bBlue.scale.setScalar(Math.min(1.1, bBlue.scale.x + dt * 0.6)); S.shield = Math.max(S.shield, 0.2); }
    if (bRed.visible) bRed.scale.setScalar(0.7 + Math.sin(time * 16) * 0.06);
    // all-in: every power converges on the centre, above the player
    if (S.allBeams) { S.cs += dt * (0.9 + S.cs * 0.1); const P = V(D.x, 2.8, D.z); bClash.visible = true; bClash.position.copy(P); bClash.scale.setScalar(S.cs); bClash.material.color.setHex(S.cs > 5 ? 0xffe8c0 : 0xffffff);
      setBeam(beamG, hand(gojo), P, 0.45 + S.cs * 0.05); setBeam(beamK, hand(goku), P, 0.45 + S.cs * 0.05); setBeam(beamD, hand(doom), P, 0.4 + S.cs * 0.04); setBeam(beamQ, hand(sukuna), P, 0.3 + S.cs * 0.03); setBeam(beamT, hand(ash), P, 0.25); setBeam(beamD2, hand(naruto), P, 0.3);
      death.shake = Math.max(death.shake, Math.min(3.2, 1 + S.cs * 0.25)); if (Math.random() < 0.9) sparkBurst(P, 6, 12 + S.cs); if (Math.random() < 0.18) { const q = P.clone().add(V(rand(-4, 4), rand(-2, 3), rand(-3, 3))); ring(q, 2, pick([0xb070ff, 0x6ac8ff, 0x40ff70, 0xff3040])); flashAt(q, 1.5); } }
    if (S.nova > 0) { S.nova += dt; nova.visible = true; nova.position.set(D.x, 3, D.z); nova.scale.setScalar(1 + S.nova * S.nova * 60); nova.material.opacity = Math.max(0, 1 - S.nova * 0.35); }
  });
}

// ---------- director ----------
function startScene(kind) { ({ clash: sceneClash, shotgun: sceneShotgun, headrip: sceneHeadRip, spine: sceneSpine, nerves: sceneNerves, eat: sceneEat, throat: sceneThroat, finger: sceneFinger })[kind](); }
const CLASH_CHANCE = 0.5;   // 50%: Gojo vs Goku domain clash instead of Larry's usual
const FIGHT_CHANCE = 0.45;   // chance that the fight-back prompt appears at all
const GORE_ALL = ['shotgun', 'headrip', 'spine', 'nerves', 'eat', 'throat', 'finger'], GORE_NOSHOT = GORE_ALL.filter(k => k !== 'shotgun');
function die() {
  game.speaker = null; game.state = 'dying'; $('bets').style.display = 'none'; showPanel(''); setPrompt('');
  initBlood(); initFX(); sfx.gasp();
  const mx = seat.mx, zs = seat.zs, baseY = seat.standing ? 0 : -0.3;
  Object.assign(death, { on: true, mode: 'death', t: 0, ev: [], tweens: [], tick: null, spineTick: null, hold: null, held: null, cleanup: null, baseY, head: null, stump: null, shake: 0, fighting: false, fightOpen: false, dir: V(-1, 0, 0), nervePulled: false, braidSaid: false, roped: false, hung: false, poolSet: false, tossed: false, slumped: false, said2: false, pushSfx: null, armHeld: null, avPoseName: seat.standing ? 'standTable' : 'sit', offered: false });
  const av = makeNpc({ suit: 0x2b4f9a, tie: 0xb30d14, vest: 0x1a1a1a, shirt: 0xffffff, skin: 0xd9a073, hair: 0x3b2314, scale: 1 });
  av.g.position.set(mx, baseY, zs); av.g.rotation.y = Math.PI; av.face = null; av.armsLocked = true; av.poseOn = true; av.baseY = baseY; av.cur = null;
  setPose(av, seat.standing ? 'standTable' : 'sit', 99); av.g.visible = false; death.avatar = av;
  spectators.forEach(n => { n.cheer = 0; n.face = null; n.speed = 4.4; n.path = [V(0, 0, seat.aisleZ), V(0, 0, 10), V(0, 0, 17)]; n.onArrive = () => { n.g.visible = false; }; });
  larry.hold = false; larry.path = []; larry.face = V(mx, 0, zs); larry.onArrive = null; resetPerson(larry); larry.poseOn = true; larry.baseY = 0; larry.armsLocked = true; larry.rig.on = false;
  setPose(larry, 'stand', 99); moveTo(larry, mx, zs + 1.25, 1.4);
  setDeathCamInit(); setCam(V(mx - 2.8, 1.55, zs + 0.9), V(mx, 1.4, zs + 0.4), 1.6); setCine(true);
  const clash = window.__forceClash ?? (Math.random() < CLASH_CHANCE);
  const kind = clash ? 'clash' : pick(GORE_ALL); death.kind = kind;
  dAt(0.3, () => say('Looks like you\'re all out of money, friend.', 2800));
  dAt(0.5, () => { av.g.visible = true; });
  death.offered = !clash && Math.random() < FIGHT_CHANCE;   // you only sometimes get the chance to fight back
  if (clash) { dAt(1.8, () => say('Time to pay up, pal...', 2200)); dAt(3.2, () => startScene('clash')); }
  else if (death.offered) {
    dAt(2.0, () => { death.fightOpen = true; showQTE('<div class="qt">LARRY IS COMING FOR YOU</div><div class="qk">F</div><div class="qs">FIGHT BACK!</div><div class="bar"></div>', 3.2); });
    dAt(5.2, () => { if (death.fightOpen) { death.fightOpen = false; hideQTE(); startScene(kind); } });
  } else {
    dAt(1.8, () => say('Don\'t bother. Nobody fights Larry.', 2200));
    dAt(3.6, () => startScene(kind));
  }
}
window.__die = () => die();
function headPhysics(dt) {
  const h = death.head; if (!h) return;
  const o = h.o, v = h.vel; v.y -= 9.8 * dt; o.position.addScaledVector(v, dt);
  let air = true;
  if (o.position.y < 0.15) { o.position.y = 0.15; air = false; if (v.y < -0.6) { v.y *= -0.38; sfx.thud(); } else v.y = 0; const f = Math.max(0, 1 - 3.2 * dt); v.x *= f; v.z *= f; }
  const sp = Math.hypot(v.x, v.z);
  if (air) o.rotateOnWorldAxis(h.axis, 9 * dt); else if (sp > 0.05) o.rotateOnWorldAxis(_p3.set(v.z, 0, -v.x).normalize(), sp * dt / 0.15);
  if (!air && sp > 0.3) { h.smear -= dt; if (h.smear <= 0) { h.smear = 0.07; addDecal(o.position.x, o.position.z, rand(0.18, 0.32)); } }
}
function updateDeath(dt, time) {
  updateBlood(dt); updateFX(dt); headPhysics(dt);
  if (!death.on) return;
  death.t += dt;
  const due = death.ev.filter(e => e[0] <= death.t).sort((a, b) => a[0] - b[0]);
  if (due.length) { death.ev = death.ev.filter(e => e[0] > death.t); due.forEach(e => e[1]()); }
  death.tweens = death.tweens.filter(tw => {
    tw.t += dt; const u = Math.min(1, tw.t / tw.dur), e = u * u * (3 - 2 * u);
    tw.n.g.position.x = tw.x0 + (tw.x1 - tw.x0) * e; tw.n.g.position.z = tw.z0 + (tw.z1 - tw.z0) * e; tw.n.extraY = tw.arc * 4 * u * (1 - u);
    if (u >= 1) tw.n.extraY = 0; return u < 1;
  });
  if (death.avatar) updatePerson(death.avatar, dt, time);
  if (larry.rig && larry.rig.on) updateRig(dt);
  if (death.tick) death.tick(dt, time);
  applyReach(larry); if (death.avatar) applyReach(death.avatar);
  if (death.spineTick) death.spineTick(dt);
  if (death.ticks) for (const f of death.ticks.slice()) f(dt, time);
  if (death.stump && blood && blood.emit > 0 && death.stump.parent) death.stump.getWorldPosition(blood.emitPos);
}
function updateTPCamera(dt, time) {
  const c = death.cam, f = 1 - Math.exp(-c.k * dt);
  camera.position.lerp(c.pos, f); death.lookCur.lerp(c.look, f);
  if (death.shake > 0) { death.shake = Math.max(0, death.shake - dt * 1.6); camera.position.x += rand(-1, 1) * death.shake * 0.12; camera.position.y += rand(-1, 1) * death.shake * 0.12; }
  if (death.fov) { const tf = death.fov; if (Math.abs(camera.fov - tf) > 0.05) { camera.fov += (tf - camera.fov) * (1 - Math.exp(-7 * dt)); camera.updateProjectionMatrix(); } }
  camera.lookAt(death.lookCur); if (death.roll) camera.rotateZ(death.roll);
}

// ============================ INPUT ============================
function lockPointer() { try { const r = renderer.domElement.requestPointerLock?.(); r && r.catch && r.catch(() => {}); } catch (e) {} }
addEventListener('keydown', e => {
  if (e.repeat && e.code === 'Space') return;
  keys[e.code] = true;
  if (!game.started) return;
  typedBuf = (typedBuf + (e.key || '').toLowerCase()).slice(-4); if (typedBuf === 'swat') { typedBuf = ''; startRaid(); }
  if (drunk.menu) { if (/^Digit[1-4]$/.test(e.code)) drinkOrder(+e.code.slice(5) - 1); else if (['Escape', 'KeyE', 'KeyX'].includes(e.code)) closeDrinkMenu(); return; }
  if (e.code === 'KeyE' && nearBar() && !nearestStation()) { openDrinkMenu(); return; }
  if (e.code === 'KeyE') { if (['arrived', 'leading', 'greeting'].includes(game.state)) trySit(); else if (game.state === 'seated') { game.betIdx = mod(game.betIdx + 1, BETS.length); updateHUD(); } }
  if (e.code === 'KeyQ' && game.state === 'seated') { game.betIdx = mod(game.betIdx - 1, BETS.length); updateHUD(); }
  if (e.code === 'KeyX') standUp();
  if (e.code === 'Space') { e.preventDefault(); primaryAction(); }
  if (game.state === 'seated') gameKey(e.code);
  if (game.state === 'dying') fightKey(e.code);
  if (e.code === 'KeyF') startAnkle();
  if (e.code === 'KeyK') tryKill();
  if (/^Digit[1-6]$/.test(e.code) && game.state === 'seated') { game.betIdx = +e.code.slice(5) - 1; sfx.click(); updateHUD(); }
  if (e.code === 'KeyR' && game.state === 'dead') location.reload();
});
addEventListener('keyup', e => keys[e.code] = false);
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement || !game.started) return;
  if (CINE_STATES.includes(game.state)) return;
  player.yaw -= e.movementX * 0.0022; player.pitch = THREE.MathUtils.clamp(player.pitch - e.movementY * 0.0022, -1.4, 1.4);
});
renderer.domElement.addEventListener('click', () => { if (game.started && game.state !== 'dead') lockPointer(); });
$('startBtn').onclick = startGame;
$('again').onclick = () => location.reload();

// ============================ UPDATE ============================
const clock = new THREE.Clock();
let simT = 1000;
function movePlayer(dt) {
  const look = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0), lookV = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
  player.yaw += look * 1.8 * dt; player.pitch = THREE.MathUtils.clamp(player.pitch + lookV * 1.4 * dt, -1.4, 1.4);
  if (player.seated || CINE_STATES.includes(game.state)) return;
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  if (!f && !r) return;
  const sp = (keys.ShiftLeft || keys.ShiftRight ? 6.0 : 3.6) * dt, len = Math.hypot(f, r);
  const fw = V(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)), rt = V(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const old = player.pos.clone();
  player.pos.addScaledVector(fw, f / len * sp).addScaledVector(rt, r / len * sp + Math.sin(performance.now() / 600) * drunk.lvl * 0.6 * dt);
  const p = player.pos;
  if (p.z < 10.5) { p.x = THREE.MathUtils.clamp(p.x, -23.4, 23.4); p.z = Math.max(p.z, -29.4); } else { p.x = THREE.MathUtils.clamp(p.x, -45, 45); p.z = Math.min(p.z, 55); }
  if (Math.abs(p.x) > 1.6 && Math.abs(p.z - 10) < 0.55) p.z = old.z > 10 ? 10.55 : 9.45;   // front wall
  for (const s of solids) { const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz), m = s.r + 0.3; if (d < m && d > 0.001) { p.x = s.x + dx / d * m; p.z = s.z + dz / d * m; } }
}

function update(dt, time) {
  updateDrunk(dt, time);
  if (!game.started) return;
  if (sl.t > 0) { sl.t -= dt; dt *= sl.scale; }
  movePlayer(dt);

  // camera
  if (CINE_STATES.includes(game.state)) updateTPCamera(dt, time);
  else if (player.seated) {
    player.seatT = Math.min(1, player.seatT + dt * 1.2);
    const k = player.seatT * player.seatT * (3 - 2 * player.seatT);
    const eye = seat.eye;
    if (game.state === 'dying' || game.state === 'dead') updateTPCamera(dt, time);
    else {
      camera.position.lerpVectors(player.from, eye, k);
      if (game.state === 'seated') player.yaw = THREE.MathUtils.clamp(player.yaw, -1.6, 1.6);
      camera.rotation.set(player.pitch + dPitch(time), player.yaw + dYaw(time), dRoll(time));
    }
  } else {
    camera.position.copy(player.pos);
    camera.position.y = 1.7 + (keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD ? Math.sin(time * 9) * 0.03 : 0);
    camera.rotation.set(player.pitch + dPitch(time), player.yaw + dYaw(time), dRoll(time));
  }

  // phase logic
  if (game.state === 'outside' && player.pos.z < 8) {
    game.state = 'greeting';
    larry.face = player.pos; setPrompt('');
    say('Welcome to the Lucky Strike. I\'m Larry.', 3000);
    setTimeout(() => say('Everybody gets a seat. Follow me.', 2600), 3100);
    setTimeout(larryLeads, 5600);
  }
  if (game.state === 'greeting') { larry.face = player.pos; { const st0 = nearestStation(), ln = []; if (st0) ln.push(`Press E to play ${st0.label}`); if (nearBar() && !st0) ln.push('Press E to order a drink'); if (canAnkle()) ln.push('Press F to break Larry\'s ankle'); setPrompt(ln.join('\n')); } }
  if (game.state === 'leading') {
    const d = Math.hypot(larry.g.position.x - player.pos.x, larry.g.position.z - player.pos.z);
    if (d > 7 && !larry.hold) { larry.hold = true; larry.face = player.pos; if (!game.nagT || time - game.nagT > 6) { game.nagT = time; say('Keep up, friend. This way.', 2500); } }
    else if (d < 4.5 && larry.hold) { larry.hold = false; larry.face = null; }
    { const st0 = nearestStation(), ln = [st0 ? `Press E to play ${st0.label}` : (nearBar() ? 'Press E to order a drink' : 'Follow Larry, or walk to any machine')]; if (canAnkle()) ln.push('Press F to break Larry\'s ankle'); setPrompt(ln.join('\n')); }
  }
  if (game.state === 'arrived') {
    setPrompt(roamPrompt());
    if (larry.face === null) larry.face = player.pos;
    else if (!player.seated) larry.face = player.pos;
  }
  if (game.state === 'seated') larry.face = V(seat.mx, 0, seat.zs);

  reels.update(dt);
  // lever animation
  if (seat && seat.lever) {
    const u = seat.lever.userData; u.pull = Math.max(0, (u.pull || 0) - dt * 1.6);
    seat.lever.rotation.x = Math.sin(u.pull * Math.PI) * 0.9;
  }

  updatePerson(larry, dt, time);
  swatG.list.forEach(n => updatePerson(n, dt, time));
  if (game.state === 'raid') updateRaid(dt, time);
  if (realLarry && realLarry !== larry) updatePerson(realLarry, dt, time);
  spectators.forEach(n => {
    // watch the machine when arrived, react by facing
    updatePerson(n, dt, time);
  });
  ambient.forEach(n => updatePerson(n, dt, time));
  tableNpcs.forEach(n => updatePerson(n, dt, time));
  animateDecor(dt, time);
  updateRoulette(dt);
  updateDeath(dt, time);
  updateConfetti(dt);
  // marquee shimmer
}

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  update(dt, t);
  renderer.render(scene, camera);
}

// ============================ LOAD ============================
async function init() {
  const loader = new GLTFLoader();
  const names = ['slot_machine', 'larry', 'stool', 'pillar', 'chandelier', 'roulette_table', 'craps_table', 'blackjack_table', 'bar', 'plant', 'stanchion', 'gojo', 'goku', 'doom', 'ash', 'naruto', 'sukuna', 'titan', 'pikachu', 'greninja', 'blastoise'];
  try {
    const load = async (n, tries = 3) => { try { return await loader.loadAsync(`models/${n}.glb?v=${Date.now()}`); } catch (e) { if (tries <= 1) throw e; await new Promise(r => setTimeout(r, 400)); return load(n, tries - 1); } };
    const gl = await Promise.all(names.map(n => load(n)));
    const S = i => gl[i].scene;
    const personKeep = ['LegL', 'LegR', 'ArmL', 'ArmR', 'HeadGroup', 'Shotgun', 'Pump', 'ArmL2', 'ArmR2', 'Blindfold', 'BlindEdge', 'BlindKnot', 'BlindTail1', 'BlindTail2', 'EyeGlow-1', 'EyeGlow1'];
    const npcScene = S(1).clone(true);
    ['Monocle', 'MonocleChain', 'Mustache', 'MustacheTip1', 'MustacheTip-1', 'Pompadour', 'LapelPin', 'Chain', 'Watch', 'WatchFace', 'Shotgun',
      'Tongue', 'BuckTeeth', 'OpenMouth', 'Cowlick', 'Cowlick2']
      .forEach(nm => { const o = npcScene.getObjectByName(nm); o && o.parent.remove(o); });
    tpl = {
      slot: mergeStatic(S(0), ['Screen', 'Lever']),
      larry: mergeStatic(S(1), personKeep),
      person: mergeStatic(npcScene, personKeep),
      stool: mergeStatic(S(2)), pillar: mergeStatic(S(3)), chandelier: mergeStatic(S(4)),
      roulette: mergeStatic(S(5), ['Wheel', 'Ball', 'LayoutRoulette']),
      craps: mergeStatic(S(6), ['Die1', 'Die2', 'LayoutCraps']),
      blackjack: mergeStatic(S(7), ['LayoutBlackjack']),
      bar: mergeStatic(S(8)), plant: mergeStatic(S(9)), stanchion: mergeStatic(S(10)),
      gojo: mergeStatic(S(11), personKeep), goku: mergeStatic(S(12), personKeep),
      doom: mergeStatic(S(13), personKeep), ash: mergeStatic(S(14), personKeep), naruto: mergeStatic(S(15), personKeep), sukuna: mergeStatic(S(16), personKeep), titan: mergeStatic(S(17), personKeep),
      pikachu: mergeStatic(S(18), ['Tail']), greninja: mergeStatic(S(19), ['ArmL', 'ArmR', 'Scarf']), blastoise: mergeStatic(S(20), ['CannonL', 'CannonR']),
    };
    applyPaints();
  } catch (e) {
    $('loading').textContent = 'Failed to load models: ' + e.message + ' (serve this folder with a local web server)'; console.error(e); throw e;
  }
  buildWorld(); reels.init();
  larry = makePerson({ suit: 0x1b1f2e, tie: 0x7a0a1c, vest: 0x5a0a1a, skin: 0xe0b08a, hair: 0x0b0b0b, scale: 1.04, speed: 2.4 }, 'larry');
  setupLarryRig(); realLarry = larry;
  larry.g.position.set(0, 0, 5.2); larry.g.rotation.y = 0; larry.face = V(0, 0, 30); scene.add(larry.g);
  game.state = 'ready'; $('startBtn').disabled = false; $('startBtn').textContent = 'ENTER THE CASINO'; $('loading').textContent = '';
  camera.position.copy(player.pos); camera.rotation.set(0, 0, 0);
  loop();
}
init();

// test hooks
window.__game = { game, player, keys, get seat() { return seat; }, get larry() { return larry; }, get spectators() { return spectators; }, get tableNpcs() { return tableNpcs; }, decor, death, V,
  step(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) { simT += dt; update(dt, simT); } renderer.render(scene, camera); }, spin, trySit, die, camera, scene, reels, sfx, stations, roul, bj, crap, standUp, primaryAction, gameKey, nearestStation, startScene, startFight, fightKey, fight, startAnkle, tryKill, beginKill, nearestVictim };
