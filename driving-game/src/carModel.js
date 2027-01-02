import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ============================================================================
//  موديل السيارة — مُدمَج (merged) لتقليل استدعاءات الرسم والذاكرة
//  كل سيارة = ~15 شبكة فقط بدلاً من أكثر من 100، والأشكال مُشتركة بين كل
//  السيارات من نفس النوع (تُبنى مرة واحدة وتُعاد استخدامها).
// ============================================================================

const PRESETS = {
  sedan:  { w: 1.96, wheelR: 0.44, wheelBase: 1.42, roof: 1.56, hood: 1.02, spoiler: false },
  sports: { w: 2.02, wheelR: 0.43, wheelBase: 1.45, roof: 1.28, hood: 0.84, spoiler: true },
  suv:    { w: 2.12, wheelR: 0.52, wheelBase: 1.48, roof: 1.88, hood: 1.16, spoiler: false, rack: true },
  van:    { w: 2.06, wheelR: 0.48, wheelBase: 1.55, roof: 2.08, hood: 1.10, spoiler: false },
  pickup: { w: 2.08, wheelR: 0.50, wheelBase: 1.52, roof: 1.70, hood: 1.14, spoiler: false, bed: true },
};
export const CAR_TYPES = ['sports', 'sedan', 'suv', 'van', 'pickup'];

// ---------- خامات مشتركة (نسخة واحدة لكل الأنواع لتوفير الذاكرة) ----------
function treadTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#181a1e'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#2c3036'; g.lineWidth = 4;
  for (let y = 0; y < 64; y += 12) { g.beginPath(); g.moveTo(0, y); g.lineTo(64, y + 5); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 2);
  return t;
}
function treadBumpTexture() {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, 32, 64);
  g.fillStyle = '#e8e8e8';
  for (let y = 0; y < 64; y += 10) g.fillRect(0, y, 32, 5);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}
const treadTex = treadTexture();
const treadBump = treadBumpTexture();

const SHARED = {
  rubber: new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.94, metalness: 0.02, map: treadTex, bumpMap: treadBump, bumpScale: 0.03 }),
  metal: new THREE.MeshStandardMaterial({ color: 0xd6dce2, roughness: 0.22, metalness: 0.9 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xe8eef4, roughness: 0.12, metalness: 0.96 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x171b20, roughness: 0.72, metalness: 0.25 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x0b1624, roughness: 0.06, metalness: 0.82 }),
  caliper: new THREE.MeshStandardMaterial({ color: 0xd92b2b, roughness: 0.4, metalness: 0.35 }),
  beam: new THREE.MeshBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }),
  shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false }),
};

// ---------- أدوات دمج الأشكال ----------
function normalizeGeo(g) {
  let geo = g.index ? g.toNonIndexed() : g.clone();
  if (!geo.attributes.uv) {
    const n = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  if (!geo.attributes.normal) geo.computeVertexNormals();
  for (const key of Object.keys(geo.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') geo.deleteAttribute(key);
  }
  geo.morphAttributes = {};
  return geo;
}
function place(geo, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
  m.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), q, new THREE.Vector3(scale[0], scale[1], scale[2]));
  geo.applyMatrix4(m);
  return geo;
}
function mergeList(list) {
  if (!list.length) return null;
  const merged = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  return merged;
}

/** تشكيل جانبي للسيارة (نقاط z,y تُبثق على عرض السيارة) */
function profileGeo(points, width, bevel = 0.08) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 2, curveSegments: 2,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate(width / 2, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

// ---------- ذاكرة مؤقتة للأشكال حسب نوع السيارة ----------
const geoCache = new Map();
const wheelCache = new Map();

function wheelGeometry(radius = 0.44, width = 0.28) {
  const key = `${radius.toFixed(2)}_${width.toFixed(2)}`;
  if (wheelCache.has(key)) return wheelCache.get(key);
  // المطاط: الإطار + الجدارين الجانبيين
  const rubber = [];
  const tire = new THREE.CylinderGeometry(radius, radius, width, 18, 1, false);
  tire.rotateZ(Math.PI / 2);
  rubber.push(normalizeGeo(tire));
  const sideGeo = new THREE.TorusGeometry(radius - 0.055, 0.05, 5, 16);
  sideGeo.rotateY(Math.PI / 2);
  for (const sx of [-width / 2 + 0.02, width / 2 - 0.02]) {
    const g = normalizeGeo(sideGeo.clone());
    g.translate(sx, 0, 0);
    rubber.push(g);
  }
  // المعدن: الطارة + الأضلاع الخمسة + المحور + قرص الفرامل
  const metal = [];
  const rimOuter = new THREE.CylinderGeometry(radius * 0.64, radius * 0.64, 0.04, 16);
  rimOuter.rotateZ(Math.PI / 2);
  const disc = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, 0.05, 14);
  disc.rotateZ(Math.PI / 2);
  for (const sx of [-width / 2 - 0.008, width / 2 + 0.008]) {
    const rim = normalizeGeo(rimOuter.clone());
    rim.translate(sx, 0, 0);
    metal.push(rim);
    for (let k = 0; k < 5; k++) {
      const spoke = normalizeGeo(new THREE.BoxGeometry(0.035, radius * 0.6, 0.065));
      const a = (k / 5) * Math.PI * 2;
      spoke.translate(0, radius * 0.3, 0);
      spoke.rotateX(-a);
      spoke.translate(sx + Math.sign(sx) * 0.022, 0, 0);
      metal.push(spoke);
    }
  }
  const discG = normalizeGeo(disc.clone());
  discG.translate(-width * 0.08, 0, 0);
  metal.push(discG);
  const hub = normalizeGeo(new THREE.CylinderGeometry(0.075, 0.075, width + 0.05, 10));
  hub.rotateZ(Math.PI / 2);
  metal.push(hub);
  sideGeo.dispose(); rimOuter.dispose();
  const out = { rubber: mergeList(rubber), metal: mergeList(metal) };
  wheelCache.set(key, out);
  return out;
}

function bodyGeometry(type) {
  if (geoCache.has(type)) return geoCache.get(type);
  const P = PRESETS[type] || PRESETS.sedan;
  const W = P.w;
  const paint = [], glass = [], dark = [], chrome = [], extras = [];

  // الهيكل السفلي
  const lowProfile = [
    [-2.22, 0.34], [2.22, 0.34], [2.30, 0.58], [2.28, 0.86],
    [1.60, P.hood], [0.90, P.hood + 0.04], [-1.45, P.hood + 0.04],
    [-2.16, P.hood], [-2.30, 0.80],
  ];
  paint.push(normalizeGeo(profileGeo(lowProfile, W, 0.09)));

  // المقصورة الزجاجية
  const cabinProfile = [
    [0.96, P.hood - 0.02], [0.30, P.roof - 0.06], [-0.95, P.roof - 0.04],
    [-1.58, P.hood - 0.02],
  ];
  glass.push(normalizeGeo(profileGeo(cabinProfile, W * 0.84, 0.035)));

  // السقف
  const roofLen = P.bed ? 1.0 : 1.28;
  const roofZ = P.bed ? -0.15 : -0.32;
  paint.push(normalizeGeo(place(new THREE.BoxGeometry(W * 0.86, 0.09, roofLen), [0, P.roof - 0.02, roofZ])));

  // أعمدة A و C والمرايا والمقابض
  for (const sx of [-1, 1]) {
    paint.push(normalizeGeo(place(new THREE.BoxGeometry(0.09, 0.65, 0.10), [sx * W * 0.42, P.hood + 0.30, 0.62], [-0.62, 0, 0])));
    paint.push(normalizeGeo(place(new THREE.BoxGeometry(0.10, 0.55, 0.12), [sx * W * 0.42, P.hood + 0.26, -1.26], [0.85, 0, 0])));
    paint.push(normalizeGeo(place(new THREE.BoxGeometry(0.22, 0.12, 0.14), [sx * (W / 2 + 0.11), P.hood + 0.12, 0.72])));
    chrome.push(normalizeGeo(place(new THREE.BoxGeometry(0.04, 0.04, 0.2), [sx * (W / 2 + 0.07), P.hood - 0.18, -0.25])));
  }

  // الصدامات والشبك والعادم والحواف
  dark.push(normalizeGeo(place(new THREE.BoxGeometry(W + 0.04, 0.26, 0.24), [0, 0.47, 2.28])));
  dark.push(normalizeGeo(place(new THREE.BoxGeometry(W + 0.04, 0.26, 0.24), [0, 0.47, -2.28])));
  chrome.push(normalizeGeo(place(new THREE.BoxGeometry(W * 0.52, 0.22, 0.06), [0, 0.68, 2.31])));
  for (const sx of [-0.58, 0.58]) {
    chrome.push(normalizeGeo(place(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 8), [sx, 0.40, -2.34], [Math.PI / 2, 0, 0])));
  }
  for (const sx of [-1, 1]) {
    dark.push(normalizeGeo(place(new THREE.BoxGeometry(0.08, 0.12, 2.3), [sx * (W / 2 + 0.02), 0.34, 0])));
  }
  if (P.spoiler) {
    const wing = normalizeGeo(place(new THREE.BoxGeometry(W * 0.9, 0.06, 0.28), [0, P.hood + 0.30, -2.05]));
    // لون الجناح من طلاء الهيكل
    paint.push(wing);
    for (const sx of [-0.62, 0.62]) {
      dark.push(normalizeGeo(place(new THREE.BoxGeometry(0.06, 0.28, 0.08), [sx, P.hood + 0.16, -2.02])));
    }
  }
  // حاملات أمتعة للسقف في الـ SUV
  if (P.rack) {
    for (const sx of [-0.72, 0.72]) {
      dark.push(normalizeGeo(place(new THREE.BoxGeometry(0.06, 0.07, 2.0), [sx, P.roof + 0.08, -0.3])));
    }
  }
  // صندوق البيك آب
  if (P.bed) {
    dark.push(normalizeGeo(place(new THREE.BoxGeometry(W * 0.86, 0.06, 1.05), [0, P.hood - 0.02, -1.62])));
    for (const sx of [-1, 1]) {
      paint.push(normalizeGeo(place(new THREE.BoxGeometry(0.09, 0.34, 1.05), [sx * (W * 0.43), P.hood + 0.15, -1.62])));
    }
  }
  // أقواس العجلات (توسيع بسيط للهيكل)
  for (const sx of [-1, 1]) for (const zz of [P.wheelBase, -P.wheelBase]) {
    dark.push(normalizeGeo(place(new THREE.BoxGeometry(0.1, 0.34, 1.02), [sx * (W / 2 + 0.005), P.wheelR + 0.12, zz])));
  }

  // مصابيح (تُدمج في مجموعات منفصلة حسب الخامة التي تتغيّر ديناميكياً)
  const headList = [], tailList = [], sigList = [];
  for (const sx of [-1, 1]) {
    headList.push(normalizeGeo(place(new THREE.BoxGeometry(0.44, 0.18, 0.08), [sx * W * 0.34, 0.76, 2.30])));
    tailList.push(normalizeGeo(place(new THREE.BoxGeometry(0.52, 0.16, 0.08), [sx * W * 0.32, 0.78, -2.30])));
    sigList.push(normalizeGeo(place(new THREE.BoxGeometry(0.15, 0.13, 0.09), [sx * W * 0.45, 0.74, 2.27])));
    sigList.push(normalizeGeo(place(new THREE.BoxGeometry(0.15, 0.13, 0.09), [sx * W * 0.45, 0.74, -2.27])));
  }
  // لوحة أرقام خلفية
  extras.push(normalizeGeo(place(new THREE.BoxGeometry(0.5, 0.14, 0.03), [0, 0.58, -2.33])));

  const out = {
    paint: mergeList(paint),
    glass: mergeList(glass),
    dark: mergeList(dark),
    chrome: mergeList(chrome),
    plate: mergeList(extras),
    head: mergeList(headList),
    tail: mergeList(tailList),
    signal: mergeList(sigList),
    P,
  };
  geoCache.set(type, out);
  return out;
}

/**
 * بناء سيارة ثلاثية الأبعاد مدمجة
 * الاتجاه الأمامي = +Z، الأعلى = +Y
 */
export function createCarModel(color = 0xe63946, type = 'sedan') {
  const G = bodyGeometry(type);
  const P = G.P;
  const W = P.w;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const paintMat = new THREE.MeshStandardMaterial({ color, roughness: 0.26, metalness: 0.58 });
  paintMat.userData.perCar = true;
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffe9a8, emissiveIntensity: 0.4, roughness: 0.1 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xaa1111, emissive: 0x880808, emissiveIntensity: 0.5, roughness: 0.2 });
  const signalLMat = new THREE.MeshStandardMaterial({ color: 0x995500, emissive: 0xff9900, emissiveIntensity: 0, roughness: 0.2 });
  const signalRMat = signalLMat.clone();

  const add = (geo, mat) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    bodyGroup.add(m);
    return m;
  };
  add(G.paint, paintMat);
  add(G.glass, SHARED.glass);
  add(G.dark, SHARED.dark);
  add(G.chrome, SHARED.chrome);
  add(G.plate, SHARED.chrome);
  const headMesh = add(G.head, headMat);
  const tailMesh = add(G.tail, tailMat);
  // إشارات اليمين واليسار منفصلة: نجعل اليسار مجموعة الأشكال التي x<0
  if (G.signal) {
    const pos = G.signal.attributes.position;
    const leftPos = [], rightPos = [], leftNor = [], rightNor = [], leftUv = [], rightUv = [];
    const uv = G.signal.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const isLeft = pos.getX(i) < 0;
      (isLeft ? leftPos : rightPos).push(pos.getX(i), pos.getY(i), pos.getZ(i));
      (isLeft ? leftNor : rightNor).push(
        G.signal.attributes.normal.getX(i), G.signal.attributes.normal.getY(i), G.signal.attributes.normal.getZ(i)
      );
      (isLeft ? leftUv : rightUv).push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    const mk = (arrP, arrN, arrU) => {
      if (!arrP.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arrP, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(arrN, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(arrU, 2));
      return g;
    };
    const lg = mk(leftPos, leftNor, leftUv), rg = mk(rightPos, rightNor, rightUv);
    if (lg) bodyGroup.add(new THREE.Mesh(lg, signalLMat));
    if (rg) bodyGroup.add(new THREE.Mesh(rg, signalRMat));
  }

  // ---------- العجلات ----------
  const WG = wheelGeometry(P.wheelR, 0.28);
  const wheels = [];
  const steerPivots = [];
  const wheelPositions = [
    [-W / 2 + 0.02, P.wheelBase, true],
    [W / 2 - 0.02, P.wheelBase, true],
    [-W / 2 + 0.02, -P.wheelBase, false],
    [W / 2 - 0.02, -P.wheelBase, false],
  ];
  for (const [x, z, front] of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(x, P.wheelR, z);
    const wheel = new THREE.Group();
    const tireMesh = new THREE.Mesh(WG.rubber, SHARED.rubber);
    tireMesh.castShadow = true;
    const rimMesh = new THREE.Mesh(WG.metal, SHARED.metal);
    wheel.add(tireMesh, rimMesh);
    pivot.add(wheel);
    root.add(pivot);
    wheels.push({ pivot, wheel, front, baseY: P.wheelR, side: Math.sign(x) });
    if (front) steerPivots.push(pivot);
  }

  // أشعة الضوء ليلاً (شبكة واحدة مدمجة بدل اثنتين)
  const beamGroup = new THREE.Group();
  for (const sx of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 22, 8, 1, true), SHARED.beam);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(sx * W * 0.34, 0.55, 13.2);
    beamGroup.add(cone);
  }
  beamGroup.visible = false;
  bodyGroup.add(beamGroup);

  // ظل أرضي ناعم (يُستخدم بدل ظل الشمس على الأجهزة الضعيفة)
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.9, 5.1), SHARED.shadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  shadow.renderOrder = 1;
  root.add(shadow);

  return {
    group: root, bodyGroup, wheels, steerPivots,
    tailMat, headMat, signalLMat, signalRMat, signalMat: signalLMat,
    beamGroup, wheelRadius: P.wheelR, width: W, shadowMesh: shadow,
  };
}

/** تحرير ما يخص سيارة واحدة (المواد الفريدة) — الأشكال مشتركة فلا تُحرَّر */
export function disposeCarModel(parts) {
  if (!parts) return;
  try {
    parts.tailMat.dispose();
    parts.headMat.dispose();
    parts.signalLMat.dispose();
    parts.signalRMat.dispose();
    parts.bodyGroup.traverse((o) => { if (o.isMesh && o.material !== SHARED.glass && o.material !== SHARED.dark && o.material !== SHARED.chrome) { /* paint disposed by owner */ } });
  } catch (e) { /* ignore */ }
}
