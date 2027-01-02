import * as THREE from 'three';
import { createWorld, spawnPoint, HALF } from './world.js';
import { Car } from './car.js';
import { Traffic } from './traffic.js';
import { drawMinimap, drawFullMap } from './minimap.js';

// ---------- إعداد المشهد ----------
const container = document.getElementById('game');
const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const renderer = new THREE.WebGLRenderer({ antialias: !isMobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.4 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 900);
camera.position.set(0, 12, -20);

const world = createWorld(scene);
const player = new Car(scene, { color: 0xe63946, isPlayer: true });
const traffic = new Traffic(scene, isMobile ? 12 : 16);
player.setPosition(spawnPoint().x, spawnPoint().z, spawnPoint().yaw);

// ---------- بوابة نقطة التفتيش ----------
const gate = new THREE.Group();
const ring = new THREE.Mesh(
  new THREE.TorusGeometry(5.2, 0.55, 8, 24),
  new THREE.MeshBasicMaterial({ color: 0xffc107 })
);
ring.position.y = 5.4;
gate.add(ring);
const pillar = new THREE.Mesh(
  new THREE.CylinderGeometry(0.5, 0.5, 10.8, 8),
  new THREE.MeshBasicMaterial({ color: 0xffc107, transparent: true, opacity: 0.4 })
);
pillar.position.set(5.2, 5.4, 0);
gate.add(pillar);
const pillar2 = pillar.clone();
pillar2.position.x = -5.2;
gate.add(pillar2);
scene.add(gate);

let checkpoint = null;
function spawnCheckpoint() {
  // اختر تقاطعاً بعيداً عن السيارة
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
let camMode = 0; // 0 = خلف السيارة، 1 = غطاء المحرك، 2 = علوي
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
  player.setPosition(spawnPoint().x, spawnPoint().z, spawnPoint().yaw);
  player.distance = 0;
  score = 0; checkpointsHit = 0;
  spawnCheckpoint();
  updateHud();
  startGame();
}

// ---------- الإدخال ----------
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false };

function bindButton(id, key) {
  const btn = document.getElementById(id);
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
    handbrake: !!keys.Space,
  };
}

function cycleCamera() {
  camMode = (camMode + 1) % 3;
  const names = ['كاميرا خلفية', 'كاميرا غطاء المحرك', 'كاميرا علوية'];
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

// ---------- تحديث الكاميرا ----------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
function updateCamera(dt) {
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  if (camMode === 0) {
    const speed = Math.min(1, Math.abs(player.speedKmh) / 180);
    const dist = 9.5 + speed * 3.5;
    camPos.set(player.x - sin * dist, 4.4 + speed * 0.8, player.z - cos * dist);
    camLook.set(player.x + sin * 6, 1.6, player.z + cos * 6);
    camera.position.lerp(camPos, Math.min(1, dt * 6));
  } else if (camMode === 1) {
    camPos.set(player.x + sin * 0.6, 1.65, player.z + cos * 0.6);
    camLook.set(player.x + sin * 20, 1.5, player.z + cos * 20);
    camera.position.copy(camPos);
  } else {
    camPos.set(player.x, 42, player.z - 6);
    camLook.set(player.x, 0, player.z);
    camera.position.lerp(camPos, Math.min(1, dt * 5));
  }
  camera.lookAt(camLook);
}

// ---------- HUD ----------
let mapTick = 0;
function updateHud() {
  el.speed.textContent = player.speedKmh;
  el.gear.textContent = player.speedKmh === 0 ? 'N' : (player.speedKmh < 4 ? 'R' : 'D');
  el.score.textContent = score;
  el.distance.textContent = (player.distance / 1000).toFixed(2);
  el.checkpoints.textContent = checkpointsHit;
}

// ---------- الحلقة الرئيسية ----------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (state === 'playing') {
    const info = player.update(dt, getInput(), world.colliders);
    traffic.update(dt, player);
    if (info.speedKmh > 0) score += Math.floor(info.speedKmh * dt * 0.05);

    if (checkpoint && Math.hypot(player.x - checkpoint.x, player.z - checkpoint.z) < 8) {
      score += 100; checkpointsHit++;
      const best = Number(localStorage.getItem('owd_best') || 0);
      if (score > best) localStorage.setItem('owd_best', String(score));
      bestEl.textContent = Math.max(best, score);
      showToast('⭐ +100 نقطة! هدف جديد');
      spawnCheckpoint();
    }
    updateHud();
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
