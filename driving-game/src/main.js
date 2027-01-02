import * as THREE from 'three';
import { createWorld, spawnPoint, HALF } from './world.js';
import { Car } from './car.js';
import { Traffic } from './traffic.js';
import { drawMinimap, drawFullMap } from './minimap.js';
import { CAR_TYPES } from './carModel.js';
import { CarAudio } from './audio.js';

// ---------- إعداد المشهد ----------
const container = document.getElementById('game');
const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const renderer = new THREE.WebGLRenderer({
  antialias: !isMobile, powerPreference: 'high-performance',
  stencil: false,
});
const maxDpr = isMobile ? 1.0 : 1.75;
let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
// الظلال: على الحاسوب فقط (الهواتف الضعيفة لا تتحمّل shadow map)
renderer.shadowMap.enabled = !isMobile;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.4, 6000);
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
scene.environment = makeEnvMap();
scene.environmentIntensity = 0.75;

// القمر والشمس كجسم مرئي في السماء
const sunSprite = new THREE.Mesh(
  new THREE.SphereGeometry(34, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false })
);
scene.add(sunSprite);

const world = createWorld(scene, isMobile);
// خريطة التضاريس الحقيقية (تُرسم مرة واحدة وتُستخدم في الخريطة المصغّرة والكاملة)
let terrainCanvas = null;
try { terrainCanvas = world.drawTerrainMap(7600, isMobile ? 384 : 512); } catch (e) { terrainCanvas = null; }

// ---------- حالة اللعبة ----------
let state = 'start'; // start | playing | paused | map
let score = 0;
let checkpointsHit = 0;
let timeMode = 0;
let camMode = 0;         // 0 خلف السيارة، 1 غطاء المحرك، 2 علوي، 3 جانبي
// توجيه الكاميرا باللمس: زاويتان مطلقتان (yaw/pitch) تدوران حول السيارة
let camYaw = 0;          // زاوية الكاميرا حول السيارة (0 = خلف السيارة)
let camPitch = 0.28;     // ارتفاع/انخفاض زاوية النظر
let camZoom = 0;
let soundOn = true;
let carColor = 0xe63946;
let carType = 'sports';

const COLORS = [0xe63946, 0x1d3557, 0xf4a261, 0x2a9d8f, 0xffffff, 0x111111, 0xffd60a, 0x7b2cbf, 0x34a853];
const TYPE_LABELS = { sports: 'رياضية', sedan: 'سيدان', suv: 'دفع رباعي', van: 'فان', pickup: 'بيك آب' };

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
  rpmBar: document.getElementById('rpm-bar'),
  carPreview: document.getElementById('car-preview'),
  carTypeName: document.getElementById('car-type-name'),
  btnSound: document.getElementById('btn-sound'),
};
const bestEl = document.getElementById('best');
bestEl.textContent = localStorage.getItem('owd_best') || '0';

const audio = new CarAudio();

// ---------- معاينة السيارة في شاشة البداية ----------
let previewRenderer = null, previewScene = null, previewCar = null, previewCamera = null;
function initPreview() {
  if (!el.carPreview || previewRenderer) return;
  try {
    previewRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    previewRenderer.setSize(el.carPreview.clientWidth || 320, el.carPreview.clientHeight || 180, false);
    previewRenderer.outputColorSpace = THREE.SRGBColorSpace;
    previewRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    previewScene = new THREE.Scene();
    previewScene.environment = scene.environment;
    previewScene.environmentIntensity = 1.1;
    previewScene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(4, 7, 5);
    previewScene.add(key);
    const rim = new THREE.DirectionalLight(0x88bbff, 1.0);
    rim.position.set(-5, 3, -4);
    previewScene.add(rim);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(5.5, 40),
      new THREE.MeshStandardMaterial({ color: 0x162a45, roughness: 0.35, metalness: 0.2 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    previewScene.add(floor);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(5.2, 5.4, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01;
    previewScene.add(ring);
    previewCamera = new THREE.PerspectiveCamera(38, (el.carPreview.clientWidth || 320) / (el.carPreview.clientHeight || 180), 0.1, 60);
    previewCamera.position.set(5.2, 2.6, 5.6);
    previewCamera.lookAt(0, 0.9, 0);
    el.carPreview.appendChild(previewRenderer.domElement);
    rebuildPreviewCar();
  } catch (e) { previewRenderer = null; }
}
let previewYaw = 0;
function rebuildPreviewCar() {
  if (!previewScene) return;
  if (previewCar) {
    previewScene.remove(previewCar.parts.group);
    previewCar = null;
  }
  previewCar = new Car(previewScene, { color: carColor, type: carType, isPlayer: true });
  previewCar.setPosition(0, 0, Math.PI * 0.82);
  previewCar.mesh.position.set(0, 0, 0);
  previewCar.mesh.rotation.set(0, Math.PI * 0.82, 0);
  previewCar.setNight(false);
  if (el.carTypeName) el.carTypeName.textContent = TYPE_LABELS[carType] || carType;
}
function renderPreview(dt) {
  if (!previewRenderer || state !== 'start' && state !== 'paused') return;
  previewYaw += dt * 0.35;
  const r = 7.4;
  previewCamera.position.set(Math.cos(previewYaw) * r, 2.8, Math.sin(previewYaw) * r);
  previewCamera.lookAt(0, 0.85, 0);
  previewRenderer.render(previewScene, previewCamera);
}
function resizePreview() {
  if (!previewRenderer || !el.carPreview) return;
  const w = el.carPreview.clientWidth || 320, h = el.carPreview.clientHeight || 180;
  previewRenderer.setSize(w, h, false);
  previewCamera.aspect = w / h;
  previewCamera.updateProjectionMatrix();
}

// ---------- بناء اللاعب + المرور ----------
const player = new Car(scene, { color: carColor, type: carType, isPlayer: true, world });
player.setPosition(spawnPoint().x, spawnPoint().z, spawnPoint().yaw);
const traffic = new Traffic(scene, isMobile ? 16 : 30, world);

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
  const candidates = world.intersections.filter((p) => {
    const d = Math.hypot(p.x - player.x, p.z - player.z);
    return d > 220 && d < 900 && Math.abs(p.x) < HALF - 60 && Math.abs(p.z) < HALF - 60;
  });
  const p = candidates[Math.floor(Math.random() * candidates.length)] || world.intersections[0];
  checkpoint = { x: p.x, z: p.z };
  gate.position.set(p.x, 0, p.z);
  gate.rotation.y = Math.random() > 0.5 ? 0 : Math.PI / 2;
}

function showToast(text) {
  el.toast.textContent = text;
  el.toast.classList.remove('hidden');
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => el.toast.classList.add('hidden'), 1900);
}

function disposePreview() {
  if (!previewRenderer) return;
  try {
    previewRenderer.dispose();
    if (previewRenderer.domElement?.parentNode) {
      previewRenderer.domElement.parentNode.removeChild(previewRenderer.domElement);
    }
    if (previewScene && previewCar) previewScene.remove(previewCar.parts.group);
  } catch (e) { /* ignore */ }
  previewRenderer = null; previewScene = null; previewCar = null; previewCamera = null;
}

function startGame() {
  initPreview();
  resizePreview();
  state = 'playing';
  // تحرير سياق WebGL الثاني بعد بدء اللعب لتوفير الذاكرة على الهاتف
  setTimeout(disposePreview, 400);
  el.start.classList.add('hidden');
  el.pause.classList.add('hidden');
  el.map.classList.add('hidden');
  el.topbar.classList.remove('hidden');
  el.hud.classList.remove('hidden');
  el.controls.classList.remove('hidden');
  spawnCheckpoint();
  audio.start();
}

function resetGame() {
  traffic.resetCars();
  const sp = spawnPoint();
  player.setPosition(sp.x, sp.z, sp.yaw);
  player.distance = 0;
  score = 0; checkpointsHit = 0;
  spawnCheckpoint();
  updateHud({ speedKmh: 0, vf: 0, gear: 1, slip: 0, rpm: 0 });
  startGame();
}

// ---------- اختيار السيارة قبل البدء ----------
function selectCar(type, color) {
  if (type) carType = type;
  if (color !== undefined) carColor = color;
  player.changeModel(carColor, carType);
  initPreview();
  resizePreview();
  rebuildPreviewCar();
  // تحديث محدّدات الألوان والأنواع
  document.querySelectorAll('#type-row .type-pill').forEach((b) => {
    b.classList.toggle('active', b.dataset.type === carType);
  });
  document.querySelectorAll('#color-row .swatch').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.color) === carColor);
  });
  if (el.carTypeName) el.carTypeName.textContent = TYPE_LABELS[carType] || carType;
}
function buildCarPicker() {
  // أزرار الأنواع
  const typeRow = document.getElementById('type-row');
  if (typeRow && !typeRow.dataset.built) {
    typeRow.dataset.built = '1';
    typeRow.innerHTML = '';
    for (const t of CAR_TYPES) {
      const b = document.createElement('button');
      b.className = 'type-pill' + (t === carType ? ' active' : '');
      b.dataset.type = t;
      b.textContent = TYPE_LABELS[t] || t;
      b.addEventListener('click', () => { audio.start(); selectCar(t); });
      typeRow.appendChild(b);
    }
  }
  // ألوان الطلاء
  const colorRow = document.getElementById('color-row');
  if (colorRow && !colorRow.dataset.built) {
    colorRow.dataset.built = '1';
    colorRow.innerHTML = '';
    for (const c of COLORS) {
      const b = document.createElement('button');
      b.className = 'swatch' + (c === carColor ? ' active' : '');
      b.dataset.color = String(c);
      b.style.background = '#' + c.toString(16).padStart(6, '0');
      b.addEventListener('click', () => { audio.start(); selectCar(null, c); });
      colorRow.appendChild(b);
    }
    // زر اختيار عشوائي
    const rnd = document.createElement('button');
    rnd.className = 'swatch random';
    rnd.textContent = '🎲';
    rnd.addEventListener('click', () => {
      audio.start();
      const t = CAR_TYPES[Math.floor(Math.random() * CAR_TYPES.length)];
      const c = COLORS[Math.floor(Math.random() * COLORS.length)];
      selectCar(t, c);
    });
    colorRow.appendChild(rnd);
  }
}

// ---------- الإدخال ----------
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, hand: false };

function bindButton(id, key) {
  const btn = document.getElementById(id);
  if (!btn) return;
  const on = (e) => { e.preventDefault(); touch[key] = true; btn.classList.add('pressed'); audio.start(); };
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
  if (e.code === 'KeyN') toggleSound();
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
  camYaw = 0; camPitch = 0.28; camZoom = 0;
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
function toggleSound() {
  soundOn = !soundOn;
  if (!soundOn) audio.mute(true); else { audio.mute(false); audio.start(); }
  if (el.btnSound) el.btnSound.textContent = soundOn ? '🔊' : '🔇';
  showToast(soundOn ? '🔊 الصوت مفعّل' : '🔇 الصوت مكتوم');
}
function toggleMap() {
  if (state === 'playing') { state = 'map'; el.map.classList.remove('hidden'); }
  else if (state === 'map') { state = 'playing'; el.map.classList.add('hidden'); }
}
function togglePause() {
  if (state === 'playing') { state = 'paused'; el.pause.classList.remove('hidden'); }
  else if (state === 'paused') { state = 'playing'; el.pause.classList.add('hidden'); }
}

document.getElementById('btn-start').addEventListener('click', () => { audio.start(); startGame(); });
document.getElementById('btn-resume').addEventListener('click', () => {
  state = 'playing'; el.pause.classList.add('hidden'); audio.resume();
});
document.getElementById('btn-restart').addEventListener('click', resetGame);
document.getElementById('btn-close-map').addEventListener('click', toggleMap);
el.btnTime.addEventListener('click', cycleTime);
document.getElementById('btn-cam').addEventListener('click', cycleCamera);
document.getElementById('btn-map').addEventListener('click', toggleMap);
document.getElementById('btn-pause').addEventListener('click', togglePause);
if (el.btnSound) el.btnSound.addEventListener('click', toggleSound);
buildCarPicker();
initPreview();
window.addEventListener('resize', () => { resizePreview(); });

// ---------- تحريك الكاميرا باللمس (سحب على الشاشة) ----------
const camTouch = { active: false, id: -1, x: 0, y: 0, moved: 0, pinch: 0 };
const camEl = renderer.domElement;
camEl.style.touchAction = 'none';
camEl.addEventListener('pointerdown', (e) => {
  if (state !== 'playing') return;
  if (camTouch.active) {
    // إصبع ثانٍ: احتفظ به للقرص (pinch)
    camTouch.pinchId = e.pointerId;
    camTouch.pinchStart = Math.hypot(e.clientX - camTouch.x, e.clientY - camTouch.y);
    camTouch.pinchZoomStart = camZoom;
    return;
  }
  camTouch.active = true; camTouch.id = e.pointerId;
  camTouch.x = e.clientX; camTouch.y = e.clientY; camTouch.moved = 0;
  camEl.setPointerCapture?.(e.pointerId);
});
camEl.addEventListener('pointermove', (e) => {
  if (!camTouch.active) return;
  if (e.pointerId === camTouch.pinchId) {
    const d = Math.hypot(e.clientX - camTouch.x, e.clientY - camTouch.y);
    camZoom = Math.max(-3.5, Math.min(8, (d - camTouch.pinchStart) * 0.035 + camTouch.pinchZoomStart));
    return;
  }
  if (e.pointerId !== camTouch.id) return;
  const dx = e.clientX - camTouch.x, dy = e.clientY - camTouch.y;
  camTouch.x = e.clientX; camTouch.y = e.clientY;
  camTouch.moved += Math.abs(dx) + Math.abs(dy);
  camYaw -= dx * 0.0075;
  camPitch = Math.max(-0.15, Math.min(1.05, camPitch + dy * 0.0045));
});
const endCamDrag = (e) => {
  if (e.pointerId === camTouch.pinchId) { camTouch.pinchId = -1; camTouch.pinchStart = 0; return; }
  if (e.pointerId === camTouch.id) {
    camTouch.active = false; camTouch.id = -1;
    camYaw = Math.atan2(Math.sin(camYaw), Math.cos(camYaw));
  }
};
camEl.addEventListener('pointerup', endCamDrag);
camEl.addEventListener('pointercancel', endCamDrag);

//mouse drag for desktop
let mouseDown = false;
camEl.addEventListener('mousedown', (e) => { if (state === 'playing') { mouseDown = true; camTouch.x = e.clientX; camTouch.y = e.clientY; } });
window.addEventListener('mousemove', (e) => {
  if (!mouseDown) return;
  const dx = e.clientX - camTouch.x, dy = e.clientY - camTouch.y;
  camTouch.x = e.clientX; camTouch.y = e.clientY;
  camYaw -= dx * 0.0075;
  camPitch = Math.max(-0.15, Math.min(1.05, camPitch + dy * 0.0045));
});
window.addEventListener('mouseup', () => { mouseDown = false; });
// دعم عجلة الفأرة للتكبير/التصغير
window.addEventListener('wheel', (e) => {
  if (state !== 'playing') return;
  camZoom = Math.max(-3.5, Math.min(8, camZoom + Math.sign(e.deltaY) * 0.6));
}, { passive: true });

// ---------- الكاميرا ----------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const camTarget = new THREE.Vector3(0, 1.5, 0);
let shake = 0;
let crashCooldown = false;
function updateCamera(dt) {
  const sinY = Math.sin(player.yaw), cosY = Math.cos(player.yaw);
  const speed = Math.min(1, Math.abs(player.speedKmh) / 170);

  // الكاميرا الحرة: تدور حول السيارة بالسحب، وترتفع/تنخفض عمودياً
  const yaw = player.yaw + camYaw;
  const dist = Math.max(4.2, 8.6 + speed * 3.0 + camZoom);

  if (camMode === 0) {
    // كاميرا خلفية قابلة للدوران 360° حول السيارة
    const pitch = Math.max(0.03, camPitch);
    const horiz = dist * Math.cos(pitch);
    camPos.set(
      player.x - Math.sin(yaw) * horiz,
      player.y + 1.6 + dist * Math.sin(pitch) + speed * 0.6,
      player.z - Math.cos(yaw) * horiz
    );
    camLook.set(player.x + Math.sin(yaw) * 6, player.y + 1.5, player.z + Math.cos(yaw) * 6);
    camera.position.lerp(camPos, Math.min(1, dt * 9));
  } else if (camMode === 1) {
    // من داخل السيارة / عند لوحة العدادات
    camPos.set(player.x + sinY * 0.2, player.y + 1.22, player.z + cosY * 0.2);
    camLook.set(
      player.x + Math.sin(yaw) * 26,
      player.y + 1.36 - camPitch * 7,
      player.z + Math.cos(yaw) * 26
    );
    camera.position.copy(camPos);
  } else if (camMode === 2) {
    // علوية: تدور بالسحب وتقترب بالقرص
    const h = Math.max(14, 44 + camZoom * 5) * (1 + camPitch * 0.25);
    camPos.set(player.x - Math.sin(yaw) * h * 0.28, player.y + h, player.z - Math.cos(yaw) * h * 0.28);
    camLook.set(player.x, player.y, player.z);
    camera.position.lerp(camPos, Math.min(1, dt * 5));
  } else {
    // جانبية: تقابل السيارة وتدور معها
    const side = yaw + Math.PI / 2;
    camPos.set(
      player.x - Math.cos(side) * (8.5 + camZoom * 0.5),
      player.y + 2.9 + Math.sin(camPitch) * 4,
      player.z + Math.sin(side) * (8.5 + camZoom * 0.5)
    );
    camLook.set(player.x, player.y + 1.15, player.z);
    camera.position.lerp(camPos, Math.min(1, dt * 5));
  }
  if (player.impact > 0.02) {
    shake = player.impact * 0.55;
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
  }
  camTarget.lerp(camLook, Math.min(1, dt * (camMode === 1 ? 30 : 12)));
  camera.lookAt(camTarget);
  const fovTarget = camMode === 1 ? 72 : 58 + speed * 14;
  camera.fov += (fovTarget - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
}

// ---------- HUD ----------
let mapTick = 0;
function updateHud(info) {
  el.speed.textContent = info.speedKmh;
  el.gear.textContent = info.vf < -0.4 ? 'R' : (info.speedKmh < 1 ? 'N' : String(info.gear));
  el.score.textContent = score;
  el.distance.textContent = (player.distance / 1000).toFixed(2);
  el.checkpoints.textContent = checkpointsHit;
  if (el.slip) el.slip.style.opacity = info.slip > 0.25 ? '1' : '0';
  if (el.rpmBar) el.rpmBar.style.width = Math.round(Math.min(1, info.rpm || 0) * 100) + '%';
}

// ---------- الحلقة الرئيسية ----------
const clock = new THREE.Clock();
let fpsAcc = 0, fpsFrames = 0, qualityMode = 0;
function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  const t = clock.elapsedTime;

  // تكيّف الجودة: إن كانت الإطارات بطيئة، إخفاء الظلال وخفض الدقة
  fpsAcc += rawDt; fpsFrames++;
  if (fpsAcc > 2.0) {
    const fps = fpsFrames / fpsAcc;
    if (fps < 30 && qualityMode < 3) {
      qualityMode++;
      if (qualityMode === 1) {
        renderer.shadowMap.enabled = false;
        renderer.shadowMap.needsUpdate = true;
        renderer.setPixelRatio(Math.min(dpr, 1));
        renderer.setSize(window.innerWidth, window.innerHeight);
      } else if (qualityMode === 2) {
        renderer.setPixelRatio(0.8);
        renderer.setSize(window.innerWidth, window.innerHeight);
        scene.fog.far = Math.min(scene.fog.far, 1100);
      } else {
        renderer.setPixelRatio(0.65);
        renderer.setSize(window.innerWidth, window.innerHeight);
        el.minimap.style.display = 'none';
      }
    }
    fpsAcc = 0; fpsFrames = 0;
  }

  world.update(dt);
  world.updateSun(player.x, player.z);

  if (state === 'playing') {
    const info = player.update(dt, getInput(), world.colliders);
    traffic.update(dt, player);
    if (player.impact > 0.25 && !crashCooldown) { audio.crash(player.impact); crashCooldown = true; setTimeout(() => { crashCooldown = false; }, 600); }
    const wantSignal = Math.abs(player.steer) > 0.55 && player.speedKmh > 12;
    player.signal = wantSignal ? (player.steer > 0 ? 1 : -1) : 0;
    if (info.speedKmh > 0) score += Math.floor(info.speedKmh * dt * 0.05);
    audio.update(dt, info.rpm, info.speedKmh, getInput().throttle, info.offroad, player.braking, info.slip, info.gear);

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
    traffic.update(dt, player);
    if (state === 'start' || state === 'paused') renderPreview(dt);
  }

  // تعتيم خفيف عند دخول النفق
  const inTun = world.inTunnel(player.x, player.z);
  const targetExp = inTun ? 0.55 : 1.05;
  renderer.toneMappingExposure += (targetExp - renderer.toneMappingExposure) * Math.min(1, dt * 4);

  // موقع الشمس/القمر في السماء + لونه حسب الوقت
  const dir = world.sunDir || [0.55, 0.72, 0.42];
  sunSprite.material.color.setHex(timeMode === 2 ? 0xdfe9ff : (timeMode === 1 ? 0xffb066 : 0xfff3c4));
  sunSprite.scale.setScalar(timeMode === 2 ? 0.7 : 1);
  sunSprite.position.set(
    camera.position.x + dir[0] * 3000,
    camera.position.y + dir[1] * 2600,
    camera.position.z + dir[2] * 3000
  );

  if (gate.visible) {
    ring.material.color.setHSL((0.12 + Math.sin(t * 2) * 0.03) % 1, 1, 0.55);
    ring.scale.setScalar(1 + Math.sin(t * 4) * 0.05);
  }

  if (state === 'map') drawFullMap(el.fullmap, player, traffic, checkpoint, terrainCanvas);
  else if (mapTick++ % 3 === 0) drawMinimap(el.minimap, player, traffic, checkpoint, terrainCanvas);

  updateCamera(dt);
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  resizePreview();
});
