import * as THREE from 'three';

// هندسيات وأخام مشتركة بين كل السيارات لتقليل استهلاك الذاكرة
// مولد مواد مشتركة: كل سيارة تأخذ نسخها الخاصة حتى لا تتأثر إضاءة سيارة بغيرها
const baseMats = {
  rubber: { color: 0x141619, roughness: 0.92, metalness: 0.02 },
  rim: { color: 0xd8dde3, roughness: 0.22, metalness: 0.88 },
  chrome: { color: 0xe6ecf2, roughness: 0.14, metalness: 0.95 },
  dark: { color: 0x1a1e24, roughness: 0.7, metalness: 0.2 },
  glass: { color: 0x0e1c2c, roughness: 0.08, metalness: 0.75 },
  brakeDisc: { color: 0x6b7078, roughness: 0.45, metalness: 0.7 },
  caliper: { color: 0xd92b2b, roughness: 0.35, metalness: 0.4 },
};
function makeMats() {
  const out = {};
  for (const k in baseMats) out[k] = new THREE.MeshStandardMaterial({ ...baseMats[k] });
  return out;
}

function treadTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#1a1c20'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#30343a'; g.lineWidth = 4;
  for (let y = 0; y < 64; y += 12) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(64, y + 5); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 2);
  return t;
}
const treadTex = treadTexture();

/** تشكيل جانبي للسيارة: النقاط (z, y) تُبثق على عرض السيارة */
function profileMesh(points, width, material, bevel = 0.08) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 3,
  });
  // local x (z_pos) ←→ world z، local z (width) ←→ world -x
  geo.rotateY(-Math.PI / 2);
  geo.translate(width / 2, 0, 0);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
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
const treadBump = treadBumpTexture();

function buildWheel(radius = 0.44, width = 0.28, M) {
  const group = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20, 1, false);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, M.rubber);
  tire.castShadow = true;
  tire.receiveShadow = true;
  group.add(tire);

  // جدار جانبي بارز
  const sideGeo = new THREE.TorusGeometry(radius - 0.06, 0.055, 6, 18);
  sideGeo.rotateY(Math.PI / 2);
  for (const sx of [-width / 2 + 0.02, width / 2 - 0.02]) {
    const side = new THREE.Mesh(sideGeo, M.rubber);
    side.position.x = sx;
    group.add(side);
  }

  // قرص الفرامل وملقط أحمر
  const discGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.05, 16);
  discGeo.rotateZ(Math.PI / 2);
  const disc = new THREE.Mesh(discGeo, M.brakeDisc);
  disc.position.x = -width * 0.1;
  group.add(disc);
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.12), M.caliper);
  caliper.position.set(-width * 0.1, radius * 0.35, -radius * 0.3);
  group.add(caliper);

  // طارة معدنية بـ 5 أضلاع
  const rimOuter = new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, 0.05, 18);
  rimOuter.rotateZ(Math.PI / 2);
  const rimSide = width / 2 + 0.005;
  for (const sx of [-rimSide, rimSide]) {
    const rim = new THREE.Mesh(rimOuter, M.rim);
    rim.position.x = sx;
    group.add(rim);
    for (let k = 0; k < 5; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.045, radius * 0.62, 0.075), M.chrome);
      const a = (k / 5) * Math.PI * 2;
      spoke.position.set(sx + Math.sign(sx) * 0.025, Math.cos(a) * radius * 0.3, Math.sin(a) * radius * 0.3);
      spoke.rotation.x = -a;
      group.add(spoke);
    }
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, width + 0.06, 10), M.chrome);
  hub.rotation.z = Math.PI / 2;
  group.add(hub);
  return group;
}

const PRESETS = {
  sedan:  { w: 1.96, wheelR: 0.44, wheelBase: 1.42, roof: 1.56, hood: 1.02, spoiler: false },
  sports: { w: 2.02, wheelR: 0.43, wheelBase: 1.45, roof: 1.30, hood: 0.86, spoiler: true },
  suv:    { w: 2.12, wheelR: 0.52, wheelBase: 1.48, roof: 1.88, hood: 1.16, spoiler: false },
  van:    { w: 2.06, wheelR: 0.48, wheelBase: 1.55, roof: 2.08, hood: 1.10, spoiler: false },
  pickup: { w: 2.08, wheelR: 0.50, wheelBase: 1.52, roof: 1.72, hood: 1.14, spoiler: false },
};
export const CAR_TYPES = ['sports', 'sedan', 'suv', 'van', 'pickup'];

/**
 * بناء سيارة ثلاثية الأبعاد بتفاصيل واقعية
 * الاتجاه الأمامي = +Z، الأعلى = +Y
 */
export function createCarModel(color = 0xe63946, type = 'sedan') {
  const P = PRESETS[type] || PRESETS.sedan;
  const M = makeMats();
  M.rubber.map = treadTex;
  M.rubber.bumpMap = treadBump;
  M.rubber.bumpScale = 0.035;
  const W = P.w;
  const paint = new THREE.MeshStandardMaterial({
    color, roughness: 0.28, metalness: 0.55, envMapIntensity: 0.75,
  });

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group(); // يتحرك للـ roll/pitch
  root.add(bodyGroup);

  // ---------- الهيكل السفلي (غطاء محرك + صندوق + أبواب) ----------
  const lowProfile = [
    [-2.22, 0.34], [2.22, 0.34], [2.30, 0.58], [2.28, 0.86],
    [1.60, P.hood], [0.90, P.hood + 0.04], [-1.45, P.hood + 0.04],
    [-2.16, P.hood], [-2.30, 0.80],
  ];
  bodyGroup.add(profileMesh(lowProfile, W, paint, 0.09));

  // ---------- المقصورة الزجاجية (أضيق من الهيكل) ----------
  const cabinProfile = [
    [0.96, P.hood - 0.02], [0.30, P.roof - 0.06], [-0.95, P.roof - 0.04],
    [-1.58, P.hood - 0.02],
  ];
  bodyGroup.add(profileMesh(cabinProfile, W * 0.84, M.glass, 0.04));

  // سقف بلون السيارة
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.86, 0.09, 1.28), paint
  );
  roof.position.set(0, P.roof - 0.02, -0.32);
  roof.castShadow = true;
  bodyGroup.add(roof);

  // أعمدة A و C بلون الهيكل
  for (const sx of [-1, 1]) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.65, 0.10), paint);
    a.position.set(sx * W * 0.42, P.hood + 0.30, 0.62);
    a.rotation.x = -0.62;
    bodyGroup.add(a);
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.55, 0.12), paint);
    c.position.set(sx * W * 0.42, P.hood + 0.26, -1.26);
    c.rotation.x = 0.85;
    bodyGroup.add(c);
    // مرآة جانبية
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.14), paint);
    mirror.position.set(sx * (W / 2 + 0.12), P.hood + 0.12, 0.72);
    bodyGroup.add(mirror);
    // مقبض باب
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.20), M.chrome);
    handle.position.set(sx * (W / 2 + 0.08), P.hood - 0.18, -0.25);
    bodyGroup.add(handle);
  }

  // ---------- الصدامات، الشبك، العادم ----------
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.26, 0.24), M.dark);
  bumperF.position.set(0, 0.47, 2.28); bodyGroup.add(bumperF);
  const bumperB = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.26, 0.24), M.dark);
  bumperB.position.set(0, 0.47, -2.28); bodyGroup.add(bumperB);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.52, 0.22, 0.06), M.chrome);
  grille.position.set(0, 0.68, 2.31); bodyGroup.add(grille);
  for (const sx of [-0.58, 0.58]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 8), M.chrome);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(sx, 0.40, -2.34);
    bodyGroup.add(pipe);
  }
  // جناح خلفي للسيارة الرياضية
  if (P.spoiler) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.06, 0.28), paint);
    wing.position.set(0, P.hood + 0.30, -2.05);
    wing.castShadow = true; bodyGroup.add(wing);
    for (const sx of [-0.62, 0.62]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.08), M.dark);
      strut.position.set(sx, P.hood + 0.16, -2.02);
      bodyGroup.add(strut);
    }
  }
  // حواف جانبية
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 2.3), M.dark);
    skirt.position.set(sx * (W / 2 + 0.02), 0.34, 0);
    bodyGroup.add(skirt);
  }

  // ---------- المصابيح ----------
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff6d8, emissive: 0xffe9a8, emissiveIntensity: 0.4,
    roughness: 0.1, metalness: 0.2,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xaa1111, emissive: 0x880808, emissiveIntensity: 0.5,
    roughness: 0.2, metalness: 0.1,
  });
  const signalMat = new THREE.MeshStandardMaterial({
    color: 0x995500, emissive: 0xff9900, emissiveIntensity: 0,
    roughness: 0.2,
  });
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.18, 0.08), headMat);
    h.position.set(sx * (W * 0.34), 0.76, 2.30); bodyGroup.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.08), tailMat);
    t.position.set(sx * (W * 0.32), 0.78, -2.30); bodyGroup.add(t);
    // إشارات الانعطاف: أمامية وخلفية
    const sMat = signalMat.clone();
    for (const zz of [2.27, -2.27]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.09), sMat);
      s.position.set(sx * (W * 0.45), 0.74, zz); bodyGroup.add(s);
    }
  }

  // أشعة ضوئية للّيل
  const beamGroup = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff1b8, transparent: true, opacity: 0.11,
    depthWrite: false, side: THREE.DoubleSide,
  });
  for (const sx of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 22, 10, 1, true), beamMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(sx * (W * 0.34), 0.55, 13.2);
    beamGroup.add(cone);
  }
  beamGroup.visible = false;
  bodyGroup.add(beamGroup);

  // ---------- العجلات والتعليق ----------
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
    const wheel = buildWheel(P.wheelR, 0.28, M);
    pivot.add(wheel);
    root.add(pivot);
    wheels.push({ pivot, wheel, front, baseY: P.wheelR, side: Math.sign(x) });
    if (front) steerPivots.push(pivot);
  }

  // ظل أرضي ناعم يكمل ظل الشمس
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 0.9, 5.1),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  root.add(shadow);

  return {
    group: root, bodyGroup, wheels, steerPivots,
    tailMat, headMat, signalMat, beamGroup,
    wheelRadius: P.wheelR, width: W,
  };
}
