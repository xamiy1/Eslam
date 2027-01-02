import * as THREE from 'three';

export const GRID = 10;          // عدد المربعات في كل اتجاه
export const CELL = 84;          // حجم الخلية (طريق + مبنى)
export const ROAD = 18;          // عرض الطريق
export const HALF = (GRID * CELL) / 2;

export const roadPos = (i) => -HALF + i * CELL;   // i = 0 .. GRID
export const blockCenter = (i) => roadPos(i) + CELL / 2; // i = 0 .. GRID-1

function rand(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function makeWindowTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  const cols = 4, rows = 4, pad = 8, w = 18, h = 18;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const lit = rand(r * 13 + col * 7 + 3);
      g.fillStyle = lit > 0.55 ? '#152033' : '#2c3d55';
      g.fillRect(pad + col * 30, pad + r * 30, w, h);
      g.fillStyle = 'rgba(255,240,190,0.35)';
      if (lit > 0.72) g.fillRect(pad + col * 30 + 2, pad + r * 30 + 2, w - 4, h - 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#333a44';
  g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 240; i++) {
    g.fillStyle = rand(i * 3.1) > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    g.fillRect(rand(i + 1) * 64, rand(i + 20) * 64, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWorld(scene) {
  const colliders = [];
  const intersections = [];
  const dummy = new THREE.Object3D();

  // ---------- السماء والضوء ----------
  scene.fog = new THREE.Fog(0x9dc8ef, 150, 620);
  const hemi = new THREE.HemisphereLight(0xbfe0ff, 0x4b5a44, 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3d6, 1.5);
  sun.position.set(160, 260, 120);
  scene.add(sun);
  scene.background = new THREE.Color(0x9dc8ef);

  // ---------- الأرض ----------
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(3000, 3000),
    new THREE.MeshLambertMaterial({ color: 0x557b48 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  scene.add(ground);

  // ---------- الطرق الأسفلتية ----------
  const roadTex = makeRoadTexture();
  roadTex.repeat.set(1, 40);
  const roadMat = new THREE.MeshLambertMaterial({ map: roadTex, color: 0xb8bec7 });
  const span = GRID * CELL + ROAD;
  for (let i = 0; i <= GRID; i++) {
    const p = roadPos(i);
    const h = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, span), roadMat);
    h.rotation.x = -Math.PI / 2;
    h.position.set(0, 0.01, p);
    scene.add(h);
    const v = new THREE.Mesh(new THREE.PlaneGeometry(span, ROAD), roadMat);
    v.rotation.x = -Math.PI / 2;
    v.position.set(p, 0.012, 0);
    scene.add(v);
    for (let j = 0; j <= GRID; j++) intersections.push({ x: p, z: roadPos(j), i, j });
  }

  // خطوط الطريق المتقطعة
  const dashCount = (GRID + 1) * (GRID * CELL / 12) * 2;
  const dashes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.35, 0.03, 4),
    new THREE.MeshBasicMaterial({ color: 0xf1d36b }),
    dashCount
  );
  let d = 0;
  for (let i = 0; i <= GRID; i++) {
    const p = roadPos(i);
    for (let s = -HALF; s < HALF; s += 12) {
      if (Math.abs((s - roadPos(0)) % CELL) < 11) continue; // لا خط عند التقاطع
      dummy.position.set(p, 0.04, s); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      dashes.setMatrixAt(d++, dummy.matrix);
      dummy.position.set(s, 0.04, p); dummy.rotation.set(0, Math.PI / 2, 0); dummy.updateMatrix();
      dashes.setMatrixAt(d++, dummy.matrix);
    }
  }
  dashes.count = d;
  dashes.instanceMatrix.needsUpdate = true;
  scene.add(dashes);

  // ---------- الأرصفة ----------
  const sidewalks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CELL - ROAD, 0.25, CELL - ROAD),
    new THREE.MeshLambertMaterial({ color: 0x9aa3ac }),
    GRID * GRID
  );
  let sIdx = 0;
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      dummy.position.set(blockCenter(i), 0.12, blockCenter(j));
      dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      dummy.updateMatrix(); sidewalks.setMatrixAt(sIdx++, dummy.matrix);
    }
  }
  sidewalks.instanceMatrix.needsUpdate = true;
  scene.add(sidewalks);

  // ---------- المباني (3 ارتفاعات لتفادي تمدد النوافذ) ----------
  const winTex = makeWindowTexture();
  const tiers = [14, 32, 58].map((h) => {
    const tex = winTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set(2, Math.max(2, Math.round(h / 11)));
    return { h, mat: new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff }), tex };
  });
  const buckets = [[], [], []];
  const palette = [0xd9cfc0, 0xc2ccd6, 0xd8b9a2, 0xbfc7bd, 0xe0d5c3, 0xa8b6c4, 0xcbb2a8];
  const parkBlocks = [];

  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      const seed = i * 31 + j * 97 + 5;
      const isPark = rand(seed) < 0.14;
      const cx = blockCenter(i), cz = blockCenter(j);
      if (isPark) { parkBlocks.push({ x: cx, z: cz, seed }); continue; }

      const count = 2 + Math.floor(rand(seed + 1) * 3); // 2-4 مبانٍ
      const area = CELL - ROAD - 8; // 58
      for (let k = 0; k < count; k++) {
        const w = 12 + rand(seed + k * 11) * 14;
        const dep = 12 + rand(seed + k * 17 + 2) * 14;
        const tier = Math.floor(rand(seed + k * 23 + 4) * 3);
        const h = tiers[tier].h * (0.8 + rand(seed + k * 29 + 6) * 0.45);
        const ox = (rand(seed + k * 37 + 8) - 0.5) * (area - w);
        const oz = (rand(seed + k * 41 + 10) - 0.5) * (area - dep);
        const bx = cx + ox, bz = cz + oz;
        buckets[tier].push({
          x: bx, y: 0.25 + h / 2, z: bz, w, h, dep,
          color: palette[Math.floor(rand(seed + k * 43 + 12) * palette.length)],
        });
        colliders.push({
          minX: bx - w / 2 - 0.9, maxX: bx + w / 2 + 0.9,
          minZ: bz - dep / 2 - 0.9, maxZ: bz + dep / 2 + 0.9,
        });
      }
    }
  }

  tiers.forEach((tier, t) => {
    const list = buckets[t];
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), tier.mat, list.length);
    const color = new THREE.Color();
    list.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.dep);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      mesh.setColorAt(idx, color.setHex(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
  });
  // ---------- الحدائق والأشجار ----------
  const parkGround = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CELL - ROAD - 2, 0.28, CELL - ROAD - 2),
    new THREE.MeshLambertMaterial({ color: 0x4f8a47 }),
    Math.max(1, parkBlocks.length)
  );
  parkBlocks.forEach((p, idx) => {
    dummy.position.set(p.x, 0.15, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    dummy.updateMatrix(); parkGround.setMatrixAt(idx, dummy.matrix);
  });
  parkGround.instanceMatrix.needsUpdate = true;
  scene.add(parkGround);

  const treeCount = parkBlocks.length * 7 + GRID * GRID;
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.45, 0.6, 3.2, 6),
    new THREE.MeshLambertMaterial({ color: 0x6b4a2f }), treeCount
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.6, 6.5, 7),
    new THREE.MeshLambertMaterial({ color: 0x2e7d32 }), treeCount
  );
  let tIdx = 0;
  const addTree = (x, z, scale = 1) => {
    if (tIdx >= treeCount) return;
    dummy.rotation.set(0, 0, 0); dummy.scale.set(scale, scale, scale);
    dummy.position.set(x, 0.25 + 1.6 * scale, z); dummy.updateMatrix();
    trunks.setMatrixAt(tIdx, dummy.matrix);
    dummy.position.set(x, 0.25 + 5.4 * scale, z); dummy.updateMatrix();
    crowns.setMatrixAt(tIdx, dummy.matrix);
    tIdx++;
  };
  parkBlocks.forEach((p) => {
    for (let k = 0; k < 7; k++) {
      const a = rand(p.seed + k * 9) * Math.PI * 2;
      const r = 6 + rand(p.seed + k * 13) * 18;
      addTree(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 0.8 + rand(p.seed + k) * 0.5);
    }
  });
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      if (rand(i * 19 + j * 53) > 0.45) {
        addTree(blockCenter(i) - (CELL - ROAD) / 2 + 2.5, blockCenter(j) - (CELL - ROAD) / 2 + 2.5, 0.75);
      }
    }
  }
  trunks.count = crowns.count = tIdx;
  trunks.instanceMatrix.needsUpdate = crowns.instanceMatrix.needsUpdate = true;
  scene.add(trunks, crowns);

  // ---------- أعمدة الإنارة ----------
  const lampCount = (GRID + 1) * (GRID + 1);
  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.18, 0.22, 7, 5),
    new THREE.MeshLambertMaterial({ color: 0x57616d }), lampCount
  );
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x444b55 });
  const bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 0.4, 0.6), lampMat, lampCount);
  let lIdx = 0;
  for (let i = 0; i <= GRID; i++) {
    for (let j = 0; j <= GRID; j++) {
      const x = roadPos(i) + ROAD / 2 + 0.8;
      const z = roadPos(j) + ROAD / 2 + 0.8;
      dummy.position.set(x, 3.5, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      dummy.updateMatrix(); poles.setMatrixAt(lIdx, dummy.matrix);
      dummy.position.set(x - 0.5, 7.1, z - 0.5); dummy.updateMatrix();
      bulbs.setMatrixAt(lIdx, dummy.matrix);
      lIdx++;
    }
  }
  poles.instanceMatrix.needsUpdate = bulbs.instanceMatrix.needsUpdate = true;
  scene.add(poles, bulbs);

  // ---------- الجبال المحيطة ----------
  const mountains = new THREE.InstancedMesh(
    new THREE.ConeGeometry(90, 150, 6),
    new THREE.MeshLambertMaterial({ color: 0x6d7f6a, flatShading: true }), 36
  );
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2;
    const r = HALF + 180 + rand(k * 7) * 140;
    dummy.position.set(Math.cos(a) * r, 55 + rand(k * 11) * 40, Math.sin(a) * r);
    dummy.rotation.set(0, rand(k * 13) * 6, 0);
    const sc = 0.7 + rand(k * 17) * 1.1;
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix(); mountains.setMatrixAt(k, dummy.matrix);
  }
  mountains.instanceMatrix.needsUpdate = true;
  scene.add(mountains);

  // ---------- أوقات اليوم ----------
  const palettes = [
    { sky: 0x9dc8ef, fog: 0x9dc8ef, sun: 0xfff3d6, sunI: 1.5, hemiI: 1.15, bulb: 0x444b55, pos: [160, 260, 120] },
    { sky: 0xf59e6c, fog: 0xe89a72, sun: 0xff9c52, sunI: 1.25, hemiI: 0.85, bulb: 0xffd27d, pos: [320, 65, -80] },
    { sky: 0x0b162e, fog: 0x0b162e, sun: 0x7fa4d8, sunI: 0.35, hemiI: 0.4, bulb: 0xffe89a, pos: [-120, 180, -140] },
  ];
  function setTimeOfDay(mode) {
    const p = palettes[mode % 3];
    scene.background.setHex(p.sky);
    scene.fog.color.setHex(p.fog);
    scene.fog.near = mode === 2 ? 90 : 150;
    scene.fog.far = mode === 2 ? 420 : 620;
    sun.color.setHex(p.sun); sun.intensity = p.sunI;
    sun.position.set(...p.pos);
    hemi.intensity = p.hemiI;
    lampMat.color.setHex(p.bulb);
  }
  setTimeOfDay(0);

  return { colliders, intersections, setTimeOfDay };
}

/** إرجاع موضع خالٍ على أحد الطرق لبدء اللعب */
export function spawnPoint() {
  return { x: roadPos(5), z: roadPos(3) + CELL * 0.3, yaw: 0 };
}
