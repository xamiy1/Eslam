import * as THREE from 'three';
import { createWorld, spawnPoint, HALF } from './world.js';
import { Car } from './car.js';
import { Traffic } from './traffic.js';
import { drawMinimap, drawFullMap } from './minimap.js';

// ---------- إعداد المشهد ----------
const container = document.getElementById('game');
const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const renderer = new THREE.WebGLRenderer({ antialias: !isMobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.35 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.4, 1400);
camera.position.set(0, 12, -20);

// بيئة انعكاسات بسيطة لطلاء السيارات والزجاج
function makeEnvMap() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#6fb0e8');
  grad.addColorStop(0.48, '#dcecf8');
  grad.addColorStop(0.52, '#8a939b');
  grad.addColorStop(1, '#3f4a52');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const envTex = makeEnvMap();
scene.environment = envTex;

const world = createWorld(scene, isMobile);
const player = new Car(scene, { color: 0xe63946, isPlayer: true, type: 'sports' });
// مادة الزجاج تستقبل البيئة أيضاً
if (scene.environment) scene.environmentIntensity = 0.75;
const traffic = new Traffic(scene, isMobile ? 12 : 18, world);
player.setPosition(spawnPoint().x, spawnPoint().z, spawnPoint().yaw);

// ---------- بوابة نقطة التفتيش ----------
const gate = new THREE.Group();
const ring = new THREE.Mesh(
  new THREE.TorusGeometry(5.2, 0.55, 8, 24),
  new THREE.MeshBasicMaterial({ color: 0xffc107 })
);
ring.position.y = 5.4;
gate.add(ring);
const pillarMat = new THREE.MeshBasicMaterial({ color: 0xffc107, transparent: true, opacity: 0.4 });
const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 10.8, 8), pillarMat);
pillar.position.set(5.2, 5.4, 0);
gate.add(pillar);
const pillar2 = pillar.clone();
pillar2.position.x = -5.2;
gate.add(pillar2);
scene.add(gate);

let checkpoint = null;
function spawnCheckpoint() {
  const candidates = world.intersections.filter((p) =>
    Math.hypot(p.x - player.x, p.z - player.z) > 140 && Math.abs(p.x) < HALF - 40 && Math.abs(p.z) < HALF - 40
  );
  const p = candidates[Math.floor(Math.random() * candidates.length)] || world.intersections[0];
  checkpoint = { x: p.x, z: p.z };
  gate.position.set(p.x, 0, p.z);
  gate.rotation.y = Math.random() > 0.5 ? 0 : Math.PI / 2;
}
spawnCheckpoint();

// ---------- حالة اللعبة ----------
let state = 'start'; // start | playing | paused | map
let score = 0;
let checkpointsHit = 0;
let timeMode = 0;
let camMode = 0; // 0 خلف السيارة، 1 غطاء المحرك، 2 علوي، 3 جانبي
const bestEl = document.getElementById('best');
bestEl.textContent = localStorage.getItem('owd_best') || '0';

const el = {
  topbar: document.getElementById('topbar'),
  hud: document.getElementById('hud'),
  controls: document.getElementById('controls'),
  start: document.getElementById('start-screen'),
  pause: document.getElementById('pause-overlay'),
  map: document.getElementById('map-overlay'),
  toast: document.getElementById('toast'),
  speed: document.getElementById('speed'),
  gear: document.getElementById('gear'),
  score: document.getElementById('score'),
  distance: document.getElementById('distance'),
  checkpoints: document.getElementById('checkpoints'),
  minimap: document.getElementById('minimap'),
  fullmap: document.getElementById('fullmap'),
  btnTime: document.getElementById('btn-time'),
  slip: document.getElementById('slip'),
};

function showToast(text) {
  el.toast.textContent = text;
  el.toast.classList.remove('hidden');
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => el.toast.classList.add('hidden'), 1800);
}

function startGame() {
  state = 'playing';
  el.start.classList.add('hidden');
  el.pause.classList.add('hidden');
  el.map.classList.add('hidden');
  el.topbar.classList.remove('hidden');
  el.hud.classList.remove('hidden');
  el.controls.classList.remove('hidden');
}

function resetGame() {
  const sp = spawnPoint();
  player.setPosition(sp.x, sp.z, sp.yaw);
  player.distance = 0;
  score = 0; checkpointsHit = 0;
  spawnCheckpoint();
  updateHud();
  startGame();
}

// ---------- الإدخال ----------
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, hand: false };

function bindButton(id, key) {
  const btn = document.getElementById(id);
  if (!btn) return;
  const on = (e) => { e.preventDefault(); touch[key] = true; btn.classList.add('pressed'); };
  const off = (e) => { e.preventDefault(); touch[key] = false; btn.classList.remove('pressed'); };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
}
bindButton('btn-left', 'left');
bindButton('btn-right', 'right');
bindButton('btn-gas', 'gas');
bindButton('btn-brake', 'brake');
bindButton('btn-hand', 'hand');

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyC') cycleCamera();
  if (e.code === 'KeyM') toggleMap();
  if (e.code === 'KeyT') cycleTime();
  if (e.code === 'Escape') togglePause();
  if (e.code === 'Enter' && state === 'start') startGame();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

function getInput() {
  const left = touch.left || keys.ArrowLeft || keys.KeyA;
  const right = touch.right || keys.ArrowRight || keys.KeyD;
  return {
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    throttle: (touch.gas || keys.ArrowUp || keys.KeyW) ? 1 : 0,
    brake: (touch.brake || keys.ArrowDown || keys.KeyS) ? 1 : 0,
    handbrake: touch.hand || !!keys.Space,
  };
}

function cycleCamera() {
  camMode = (camMode + 1) % 4;
  const names = ['كاميرا خلفية', 'كاميرا غطاء المحرك', 'كاميرا علوية', 'كاميرا جانبية'];
  showToast('🎥 ' + names[camMode]);
}
function cycleTime() {
  timeMode = (timeMode + 1) % 3;
  world.setTimeOfDay(timeMode);
  const isNight = timeMode === 2;
  player.setNight(isNight);
  traffic.setNight(isNight);
  el.btnTime.textContent = ['☀️', '🌅', '🌙'][timeMode];
  showToast(['☀️ نهار', '🌅 غروب', '🌙 ليل'][timeMode]);
}
function toggleMap() {
  if (state === 'playing') { state = 'map'; el.map.classList.remove('hidden'); }
  else if (state === 'map') { state = 'playing'; el.map.classList.add('hidden'); }
}
function togglePause() {
  if (state === 'playing') { state = 'paused'; el.pause.classList.remove('hidden'); }
  else if (state === 'paused') { state = 'playing'; el.pause.classList.add('hidden'); }
}

document.getElementById('btn-start').addEventListener('click', startGame);
document.getElementById('btn-resume').addEventListener('click', () => { state = 'playing'; el.pause.classList.add('hidden'); });
document.getElementById('btn-restart').addEventListener('click', resetGame);
document.getElementById('btn-close-map').addEventListener('click', toggleMap);
el.btnTime.addEventListener('click', cycleTime);
document.getElementById('btn-cam').addEventListener('click', cycleCamera);
document.getElementById('btn-map').addEventListener('click', toggleMap);
document.getElementById('btn-pause').addEventListener('click', togglePause);

// ---------- الكاميرا ----------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const camTarget = new THREE.Vector3();
let shake = 0;
function updateCamera(dt) {
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  const speed = Math.min(1, Math.abs(player.speedKmh) / 170);
  if (camMode === 0) {
    const dist = 9.2 + speed * 3.2;
    camPos.set(player.x - sin * dist, 4.3 + speed * 1.1, player.z - cos * dist);
    camLook.set(player.x + sin * 7, 1.55, player.z + cos * 7);
    camera.position.lerp(camPos, Math.min(1, dt * 7));
  } else if (camMode === 1) {
    camPos.set(player.x + sin * 0.35, 1.28, player.z + cos * 0.35);
    camLook.set(player.x + sin * 24, 1.35, player.z + cos * 24);
    camera.position.copy(camPos);
  } else if (camMode === 2) {
    camPos.set(player.x - sin * 6, 40, player.z - cos * 6);
    camLook.set(player.x, 0, player.z);
    camera.position.lerp(camPos, Math.min(1, dt * 5));
  } else {
    camPos.set(player.x - cos * 11, 3.6, player.z + sin * 11);
    camLook.set(player.x, 1.2, player.z);
    camera.position.lerp(camPos, Math.min(1, dt * 5));
  }
  // اهتزاز عند التصادم
  if (player.impact > 0.02) {
    shake = player.impact * 0.55;
    camPos.x += (Math.random() - 0.5) * shake;
    camPos.y += (Math.random() - 0.5) * shake;
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
  }
  camTarget.lerp(camLook, Math.min(1, dt * (camMode === 1 ? 30 : 9)));
  camera.lookAt(camTarget);
  // شدّة مجال الرؤية مع السرعة
  const fovTarget = camMode === 1 ? 72 : 60 + speed * 12;
  camera.fov += (fovTarget - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
}

// ---------- HUD ----------
let mapTick = 0;
function updateHud(info) {
  el.speed.textContent = info.speedKmh;
  const gearNames = ['R', '1', '2', '3', '4', '5'];
  el.gear.textContent = info.vf < -0.4 ? 'R' : (info.speedKmh < 1 ? 'N' : String(info.gear));
  el.score.textContent = score;
  el.distance.textContent = (player.distance / 1000).toFixed(2);
  el.checkpoints.textContent = checkpointsHit;
  if (el.slip) el.slip.style.opacity = info.slip > 0.25 ? '1' : '0';
}

// ---------- الحلقة الرئيسية ----------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  // العالم يعمل دائماً حتى في شاشة البداية
  world.update(dt);
  world.updateSun(player.x, player.z);

  if (state === 'playing') {
    const info = player.update(dt, getInput(), world.colliders);
    traffic.update(dt, player);
    // إشارات انعطاف اللاعب تعمل تلقائياً عند التوجيه بسرعة
    const wantSignal = Math.abs(player.steer) > 0.55 && player.speedKmh > 12;
    player.signal = wantSignal ? (player.steer > 0 ? 1 : -1) : 0;
    if (info.speedKmh > 0) score += Math.floor(info.speedKmh * dt * 0.05);

    if (checkpoint && Math.hypot(player.x - checkpoint.x, player.z - checkpoint.z) < 8.5) {
      score += 100; checkpointsHit++;
      const best = Number(localStorage.getItem('owd_best') || 0);
      if (score > best) localStorage.setItem('owd_best', String(score));
      bestEl.textContent = Math.max(best, score);
      showToast('⭐ +100 نقطة! هدف جديد');
      spawnCheckpoint();
    }
    updateHud(info);
  } else {
    // في القوائم: أضف دوران العجلات ببطء للسيارات الأخرى
    traffic.update(dt, player);
  }

  // نبض البوابة
  if (gate.visible) {
    ring.material.color.setHSL((0.12 + Math.sin(t * 2) * 0.03) % 1, 1, 0.55);
    ring.scale.setScalar(1 + Math.sin(t * 4) * 0.05);
  }

  if (state === 'map') drawFullMap(el.fullmap, player, traffic, checkpoint);
  else if (mapTick++ % 3 === 0) drawMinimap(el.minimap, player, traffic, checkpoint);

  updateCamera(dt);
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
