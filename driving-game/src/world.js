import * as THREE from 'three';
import {
  createTerrain, createMountainRoad, heightAt, surfaceHeightAt, setCityHalf, tunnelInfo,
} from './terrain.js';

export const GRID = 60;          // شبكة المدينة 60×60
export const CELL = 88;          // تباعد الطرق (متر)
export const ROAD = 18;          // عرض الطريق
export const HALF = (GRID * CELL) / 2;   // 2640
export const LANE = 4.4;         // إزاحة المسار عن منتصف الطريق

export const roadPos = (i) => -HALF + i * CELL;
export const roadIndex = (p) => Math.round((p + HALF) / CELL);
export const blockCenter = (i) => roadPos(i) + CELL / 2;

// ---------------- مولّد عشوائي سريع ----------------
function hash2(i, j) {
  let n = i * 374761393 + j * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

// ---------------- خامات إجرائية ----------------
function noiseTexture(base, spots, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < spots; i++) {
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    g.fillRect(Math.random() * size, Math.random() * size, 2 + Math.random() * 4, 2 + Math.random() * 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** واجهة مبنى: خامة نهارية + خامة مضيئة ليلاً (بمتوسط تكرار أفقي واحد) */
function facadeTexture(style, seed) {
  const c = document.createElement('canvas');
  const e = document.createElement('canvas');
  c.width = e.width = 256; c.height = e.height = 256;
  const g = c.getContext('2d'), eg = e.getContext('2d');
  const base = { glass: '#3f5b78', apartment: '#d9c9b4', office: '#c6ccd2', shop: '#e0d3bc' }[style];
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  eg.fillStyle = '#000000'; eg.fillRect(0, 0, 256, 256);
  const cols = style === 'glass' ? 4 : 3;
  const rows = 4;
  const cw = 256 / cols, rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw + 8, y = r * rh + 10;
      const w = cw - 16, h = rh - 20;
      const lit = hash2(seed * 71 + r * 17, col * 29 + seed) > 0.5;
      if (style === 'glass') {
        const grad = g.createLinearGradient(x, y, x + w, y + h);
        grad.addColorStop(0, '#7fb4d8'); grad.addColorStop(0.5, '#2b4a68'); grad.addColorStop(1, '#5b86a6');
        g.fillStyle = grad; g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w * 0.5, y); g.lineTo(x + w * 0.75, y);
        g.lineTo(x + w * 0.25, y + h); g.closePath(); g.fill();
        g.strokeStyle = '#22384c'; g.lineWidth = 3; g.strokeRect(x, y, w, h);
      } else if (style === 'office') {
        g.fillStyle = '#8b9198'; g.fillRect(x - 2, y - 2, w + 4, h + 4);
        const grad = g.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, '#5f7f9c'); grad.addColorStop(1, '#22364a');
        g.fillStyle = grad; g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(x, y + h * 0.45, w, 2);
      } else {
        // نوافذ سكنية بإطار ومصراعان
        g.fillStyle = style === 'shop' ? '#8e8578' : '#a3937f';
        g.fillRect(x - 3, y - 3, w + 6, h + 6);
        const grad = g.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, '#54728c'); grad.addColorStop(1, '#1e2c3c');
        g.fillStyle = grad; g.fillRect(x, y, w, h);
        g.fillStyle = '#b9a892'; g.fillRect(x + w / 2 - 1, y, 2, h);
        g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(x, y, w, 3);
      }
      if (lit) {
        eg.fillStyle = hash2(seed + r, col * 3) > 0.35 ? '#ffdf9a' : '#cfe4ff';
        eg.fillRect(x, y, w, h);
      }
      // لافتات إضاءة للمحال
      if (style === 'shop' && r === rows - 1) {
        g.fillStyle = '#39434e'; g.fillRect(x - 4, y + h + 6, w + 8, 10);
        eg.fillStyle = hash2(seed + 7, col) > 0.4 ? '#7dd3fc' : '#fcd34d';
        eg.fillRect(x - 4, y + h + 6, w + 8, 10);
      }
    }
    // أفاريز أفقية
    if (style === 'apartment') { g.fillStyle = '#b8ac9b'; g.fillRect(0, (r + 1) * rh - 4, 256, 4); }
    if (style === 'glass') { g.fillStyle = '#25384b'; g.fillRect(0, (r + 1) * rh - 4, 256, 5); }
  }
  const t = new THREE.CanvasTexture(c);
  const em = new THREE.CanvasTexture(e);
  t.wrapS = t.wrapT = em.wrapS = em.wrapT = THREE.RepeatWrapping;
  t.colorSpace = em.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { map: t, emissiveMap: em };
}

function skyDome() {
  const uniforms = {
    topColor: { value: new THREE.Color(0x2868ad) },
    horizonColor: { value: new THREE.Color(0xb8d8f2) },
    sunColor: { value: new THREE.Color(0xfff2cc) },
    sunDir: { value: new THREE.Vector3(0.5, 0.5, 0.3).normalize() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 topColor, horizonColor, sunColor, sunDir;
      varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.55));
        float sun = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        col += sunColor * pow(sun, 64.0) * 0.7;
        col += sunColor * pow(sun, 6.0) * 0.1;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(4200, 24, 16), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

// ---------------- بناء العالم ----------------
export function createWorld(scene, isMobile = false) {
  setCityHalf(HALF);
  const colliders = [];
  const intersections = [];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // السماء والضباب والإضاءة
  const sky = skyDome();
  scene.add(sky.mesh);
  scene.fog = new THREE.Fog(0xb8d8f2, 260, 1900);
  const hemi = new THREE.HemisphereLight(0xcbe4ff, 0x586b4b, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d4, 2.0);
  sun.castShadow = true;
  const sm = isMobile ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  sun.shadow.camera.left = -95; sun.shadow.camera.right = 95;
  sun.shadow.camera.top = 95; sun.shadow.camera.bottom = -95;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 460;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  // التضاريس الحقيقية
  createTerrain(scene, isMobile);

  // أرض مسطحة داخل المدينة (عشب/إسمنت)
  const grassTex = noiseTexture('#547f49', 700);
  grassTex.repeat.set(180, 180);
  const cityGround = new THREE.Mesh(
    new THREE.PlaneGeometry(GRID * CELL + CELL, GRID * CELL + CELL),
    new THREE.MeshLambertMaterial({ map: grassTex })
  );
  cityGround.rotation.x = -Math.PI / 2;
  cityGround.position.y = -0.05;
  cityGround.receiveShadow = true;
  scene.add(cityGround);

  // ---------------- القناة المائية ----------------
  // قناة تجري من الشمال للجنوب في منتصف عمود 20، تعبرها الجسور عند كل طريق أفقي
  const CANAL_COL = 20;
  const CANAL_X = roadPos(CANAL_COL) + CELL / 2;
  const CANAL_W = 34;
  const canal = new THREE.Mesh(
    new THREE.PlaneGeometry(CANAL_W, GRID * CELL + CELL),
    new THREE.MeshStandardMaterial({
      color: 0x1f74ad, roughness: 0.1, metalness: 0.6,
      transparent: true, opacity: 0.92,
    })
  );
  canal.rotation.x = -Math.PI / 2;
  canal.position.set(CANAL_X, -1.45, 0);
  scene.add(canal);
  // أرصفة القناة (جدران حجرية) + رصيف علوي
  const canalWallMat = new THREE.MeshLambertMaterial({ color: 0x8d949b });
  for (const sx of [-1, 1]) {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 2.6, GRID * CELL + CELL), canalWallMat
    );
    wall.position.set(CANAL_X + sx * (CANAL_W / 2 + 0.7), -0.25, 0);
    scene.add(wall);
  }
  // حاجز أمان على طرفي القناة (يمنع السقوط في الماء) — مقاطع بين الجسور
  for (let j = 0; j < GRID; j++) {
    const z0 = roadPos(j) + ROAD / 2 + 1.2;
    const z1 = roadPos(j + 1) - ROAD / 2 - 1.2;
    const cz = (z0 + z1) / 2, len = z1 - z0;
    if (len <= 1) continue;
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.95, len), canalWallMat);
      rail.position.set(CANAL_X + sx * (CANAL_W / 2 + 1.6), 0.48, cz);
      scene.add(rail);
      colliders.push({
        minX: CANAL_X + sx * (CANAL_W / 2 + 1.6) - 0.5,
        maxX: CANAL_X + sx * (CANAL_W / 2 + 1.6) + 0.5,
        minZ: z0, maxZ: z1, low: true,
      });
    }
  }

  // ---------------- الطرق ----------------
  const asphaltTex = noiseTexture('#3b424b', 900);
  const asphaltH = asphaltTex.clone(); asphaltH.needsUpdate = true; asphaltH.repeat.set(1, 240);
  const asphaltV = asphaltTex.clone(); asphaltV.needsUpdate = true; asphaltV.repeat.set(240, 1);
  const roadMatH = new THREE.MeshLambertMaterial({ map: asphaltH });
  const roadMatV = new THREE.MeshLambertMaterial({ map: asphaltV });
  const SPAN = GRID * CELL + ROAD;
  for (let i = 0; i <= GRID; i++) {
    const p = roadPos(i);
    // طريق أفقي (يمتد على المحور X عند z=p)
    const h = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, ROAD), roadMatH);
    h.rotation.x = -Math.PI / 2; h.position.set(0, 0.012, p); h.receiveShadow = true;
    scene.add(h);
    // طريق عمودي (على المحور Z عند x=p)
    const v = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, SPAN), roadMatV);
    v.rotation.x = -Math.PI / 2; v.position.set(p, 0.014, 0); v.receiveShadow = true;
    scene.add(v);
    for (let j = 0; j <= GRID; j++) intersections.push({ x: p, z: roadPos(j), i, j });
  }

  // ---------------- جسور القناة ----------------
  {
    const deckLen = CANAL_W + 14;                 // بطول امتداد الجسر على المحور X
    const deckMat = new THREE.MeshLambertMaterial({ color: 0x6f767d });
    const deckTopMat = new THREE.MeshLambertMaterial({ map: asphaltH });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xd6dde4, roughness: 0.35, metalness: 0.8 });
    const decks = new THREE.InstancedMesh(new THREE.BoxGeometry(deckLen, 0.16, ROAD + 4), deckMat, GRID + 1);
    const tops = new THREE.InstancedMesh(new THREE.PlaneGeometry(deckLen, ROAD), deckTopMat, GRID + 1);
    const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(deckLen, 0.55, 0.22), railMat, (GRID + 1) * 2);
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 1.05, 0.26), railMat, (GRID + 1) * 6);
    const d2 = new THREE.Object3D();
    let ri = 0, pi2 = 0;
    for (let j = 0; j <= GRID; j++) {
      const z = roadPos(j);
      d2.rotation.set(0, 0, 0); d2.scale.set(1, 1, 1);
      d2.position.set(CANAL_X, 0.0, z); d2.updateMatrix(); decks.setMatrixAt(j, d2.matrix);
      d2.position.set(CANAL_X, 0.09, z); d2.rotation.set(-Math.PI / 2, 0, 0);
      d2.updateMatrix(); tops.setMatrixAt(j, d2.matrix);
      d2.rotation.set(0, 0, 0);
      for (const sz of [-1, 1]) {
        d2.position.set(CANAL_X, 0.42, z + sz * (ROAD / 2 + 1.9));
        d2.updateMatrix(); rails.setMatrixAt(ri++, d2.matrix);
      }
      for (let k = -1; k <= 1; k++) {
        for (const sz of [-1, 1]) {
          if (pi2 >= (GRID + 1) * 6) break;
          d2.position.set(CANAL_X + k * (deckLen / 2.2), 0.55, z + sz * (ROAD / 2 + 1.9));
          d2.updateMatrix(); posts.setMatrixAt(pi2++, d2.matrix);
        }
      }
    }
    rails.count = ri; posts.count = pi2;
    decks.instanceMatrix.needsUpdate = tops.instanceMatrix.needsUpdate = true;
    rails.instanceMatrix.needsUpdate = posts.instanceMatrix.needsUpdate = true;
    scene.add(decks, tops, rails, posts);
  }

  // ---------------- الأرصفة ----------------
  const tileTex = noiseTexture('#aeb4ba', 400);
  tileTex.repeat.set(4, 4);
  const sidewalkTiles = [];
  const SW = CELL - ROAD;
  {
    const sidewalkGeo = new THREE.BoxGeometry(SW, 0.26, SW);
    for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
      const cx = blockCenter(i), cz = blockCenter(j);
      if (Math.abs(cx - CANAL_X) < CANAL_W / 2 + SW / 2) continue;   // لا أرصفة فوق القناة
      sidewalkTiles.push({ x: cx, z: cz });
    }
  }
  const sidewalks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(SW, 0.26, SW),
    new THREE.MeshLambertMaterial({ map: tileTex }), Math.max(1, sidewalkTiles.length)
  );
  const curbs = new THREE.InstancedMesh(
    new THREE.BoxGeometry(SW + 0.7, 0.30, SW + 0.7),
    new THREE.MeshLambertMaterial({ color: 0x8d959e }), Math.max(1, sidewalkTiles.length)
  );
  sidewalkTiles.forEach((t, k) => {
    dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    dummy.position.set(t.x, 0.13, t.z); dummy.updateMatrix();
    sidewalks.setMatrixAt(k, dummy.matrix);
    dummy.position.y = 0.09; dummy.updateMatrix();
    curbs.setMatrixAt(k, dummy.matrix);
  });
  curbs.count = sidewalks.count = sidewalkTiles.length;
  sidewalks.instanceMatrix.needsUpdate = curbs.instanceMatrix.needsUpdate = true;
  scene.add(curbs, sidewalks);

  // ---------------- خطوط الطريق ----------------
  const lineDummy = new THREE.Object3D();
  const centerPos = [], dashPos = [], zebraPos = [];
  for (let i = 0; i <= GRID; i++) {
    const p = roadPos(i);
    for (let j = 0; j < GRID; j++) {
      const c = blockCenter(j);
      // خط أصفر مزدوج
      centerPos.push({ x: p - 0.16, z: c, ry: 0 }, { x: p + 0.16, z: c, ry: 0 });
      centerPos.push({ x: c, z: p - 0.16, ry: Math.PI / 2 }, { x: c, z: p + 0.16, ry: Math.PI / 2 });
    }
    for (let k = 0; k <= GRID; k++) {
      const center = roadPos(k);
      for (let o = -35; o <= 35; o += 8.5) {
        const z = center + o;
        for (const off of [-8.1, 8.1]) {
          // لا خطوط على سطح الماء
          if (Math.abs(p + off - CANAL_X) < CANAL_W / 2 + 1) continue;
          if (Math.abs(z - CANAL_X) < CANAL_W / 2 + 1) continue;
          dashPos.push({ x: p + off, z, ry: 0 });
          dashPos.push({ x: z, z: p + off, ry: Math.PI / 2 });
        }
      }
    }
    // ممرات مشاة عند التقاطعات (عدد أقل للأداء: كل تقاطعين)
    for (let j = 0; j <= GRID; j++) {
      if ((i + j) % 2 !== 0) continue;
      const ix = p, iz = roadPos(j);
      if (Math.abs(ix - CANAL_X) < CANAL_W / 2 + 4) continue;
      for (const side of [-1, 1]) {
        for (let k = -2; k <= 2; k++) {
          zebraPos.push({ x: ix + k * 2.5, z: iz + side * (ROAD / 2 + 2.4), ry: 0 });
          zebraPos.push({ x: ix + side * (ROAD / 2 + 2.4), z: iz + k * 2.5, ry: Math.PI / 2 });
        }
      }
    }
  }
  const centerLines = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.16, 0.02, CELL - 18),
    new THREE.MeshBasicMaterial({ color: 0xe8b93b }), Math.max(1, centerPos.length)
  );
  centerPos.forEach((m, idx) => {
    lineDummy.position.set(m.x, 0.035, m.z);
    lineDummy.rotation.set(0, m.ry, 0); lineDummy.scale.set(1, 1, 1);
    lineDummy.updateMatrix(); centerLines.setMatrixAt(idx, lineDummy.matrix);
  });
  centerLines.count = centerPos.length; centerLines.instanceMatrix.needsUpdate = true;
  scene.add(centerLines);

  const laneDashes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.14, 0.02, 3.0),
    new THREE.MeshBasicMaterial({ color: 0xdfe5ec }), Math.max(1, dashPos.length)
  );
  dashPos.forEach((m, idx) => {
    lineDummy.position.set(m.x, 0.033, m.z);
    lineDummy.rotation.set(0, m.ry, 0);
    lineDummy.updateMatrix(); laneDashes.setMatrixAt(idx, lineDummy.matrix);
  });
  laneDashes.count = dashPos.length; laneDashes.instanceMatrix.needsUpdate = true;
  scene.add(laneDashes);

  const cross = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.1, 0.025, 2.8),
    new THREE.MeshBasicMaterial({ color: 0xe8edf2 }), Math.max(1, zebraPos.length)
  );
  zebraPos.forEach((m, idx) => {
    lineDummy.position.set(m.x, 0.036, m.z);
    lineDummy.rotation.set(0, m.ry, 0); lineDummy.scale.set(1, 1, 1);
    lineDummy.updateMatrix(); cross.setMatrixAt(idx, lineDummy.matrix);
  });
  cross.count = zebraPos.length; cross.instanceMatrix.needsUpdate = true;
  scene.add(cross);

  // ---------------- القطاع الحضري ----------------
  // 0: ضواحٍ منخفضة، 1: وسط، 2: أبراج وسط المدينة
  const sectorOf = (i, j) => {
    const d = Math.hypot(i - GRID / 2, j - GRID / 2);
    return d < GRID * 0.22 ? 2 : (d < GRID * 0.45 ? 1 : 0);
  };
  const SECTORS = [
    { hMax: 15, whMax: 30, dc: 0.34, styleW: [0.45, 0.35, 0.0, 0.2] },   // ضواحي: سكني/محال
    { hMax: 32, whMax: 34, dc: 0.5, styleW: [0.25, 0.3, 0.25, 0.2] },    // وسط
    { hMax: 86, whMax: 40, dc: 0.72, styleW: [0.45, 0.1, 0.45, 0.0] },   // وسط المدينة
  ];
  const styles = ['glass', 'apartment', 'office', 'shop'];
  const baseMats = styles.map((st) => {
    const f = facadeTexture(st, 3 + styles.indexOf(st));
    return new THREE.MeshStandardMaterial({
      map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff,
      emissiveIntensity: 0, roughness: st === 'glass' ? 0.22 : 0.78,
      metalness: st === 'glass' ? 0.5 : 0.05,
    });
  });
  const mats = [];
  for (const st of styles) {
    for (const sector of SECTORS) {
      mats.push(baseMats[styles.indexOf(st)].clone());
    }
  }
  const matOf = (stIdx, sector) => mats[stIdx * 3 + sector];

  const buckets = styles.map(() => SECTORS.map(() => []));
  const parkBlocks = [];
  const roofCaps = [], rooftopUnits = [], awnings = [];
  const buildingPalettes = {
    glass: [0xffffff, 0xdbe9f5, 0xc8d9e8, 0xe2edf7],
    apartment: [0xf2e2cf, 0xe8d4bd, 0xdfd0c0, 0xd9c7b5, 0xece0d0],
    office: [0xe4e8ec, 0xd5dce3, 0xebe7de, 0xcdd6de],
    shop: [0xf0e2cb, 0xe5d4b8, 0xeedcc2, 0xdccbb6],
  };
  const awningColors = [0xd94848, 0x2f7dd1, 0x2f9e65, 0xe69b2c, 0x7c4dbe];
  const pickWeighted = (weights, r) => {
    let acc = 0;
    for (let k = 0; k < weights.length; k++) { acc += weights[k]; if (r <= acc) return k; }
    return weights.length - 1;
  };

  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
    const cx = blockCenter(i), cz = blockCenter(j);
    // لا مبانٍ في ممر القناة
    if (Math.abs(cx - CANAL_X) < CANAL_W / 2 + 16) continue;
    const h1 = hash2(i * 31 + 7, j * 97 + 13);
    if (h1 < 0.12) { parkBlocks.push({ x: cx, z: cz, seed: h1 * 1e4 }); continue; }
    // ممر أخضر بمحاذاة القناة
    if (Math.abs(cx - CANAL_X) < CANAL_W / 2 + 26 && Math.abs(cx - CANAL_X) > CANAL_W / 2 + 14) {
      parkBlocks.push({ x: cx, z: cz, seed: h1 * 1e4 });
      continue;
    }

    const sector = sectorOf(i, j);
    const S = SECTORS[sector];
    // فرص أقل للمباني داخل المدينة الكبيرة للحفاظ على الأداء + كثافة أعلى في المركز
    const dens = S.dc * (0.9 + 0.2 * hash2(i, j));
    const styleIdx = pickWeighted(S.styleW, hash2(i * 7 + 3, j * 11 + 5));
    const style = styles[styleIdx];
    let count = styleIdx === 0 || styleIdx === 2 ? 1 : 2;
    if (hash2(i * 5, j * 3) > dens) count = Math.max(1, count - 1);
    if (hash2(i * 13, j * 17) > dens + 0.25) continue;

    const area = SW - 8;
    for (let k = 0; k < count; k++) {
      const w = Math.min(S.whMax, 12 + hash2(i * 11 + k, j * 13 + 2) * 16);
      const dep = Math.min(S.whMax, 12 + hash2(i * 17 + k, j * 19 + 4) * 16);
      const hr = hash2(i * 23 + k, j * 29 + 6);
      const h = Math.max(8, S.hMax * (0.35 + hr * 0.75));
      const bx = cx + (hash2(i * 37 + k, j * 41 + 8) - 0.5) * Math.max(0, area - w);
      const bz = cz + (hash2(i * 43 + k, j * 47 + 10) - 0.5) * Math.max(0, area - dep);
      const pal = buildingPalettes[style];
      const tint = pal[Math.floor(hash2(i * 53 + k, j * 59 + 12) * pal.length)];
      buckets[styleIdx][sector].push({ x: bx, y: 0.26 + h / 2, z: bz, w, h, dep, tint });
      colliders.push({
        minX: bx - w / 2 - 0.9, maxX: bx + w / 2 + 0.9,
        minZ: bz - dep / 2 - 0.9, maxZ: bz + dep / 2 + 0.9,
      });
      roofCaps.push({ x: bx, y: 0.26 + h + 0.25, z: bz, w: w + 0.5, dep: dep + 0.5, tint: 0x9aa1a8 });
      if (hr > 0.45) {
        rooftopUnits.push({
          x: bx + (hash2(i * 61 + k, j * 67) - 0.5) * w * 0.5,
          y: 0.26 + h + 0.9, z: bz + (hash2(i * 71 + k, j * 73) - 0.5) * dep * 0.5,
          w: 2.2 + hash2(i * 79 + k, j * 83) * 2.4, h: 1.2 + hash2(i * 89 + k, j * 97) * 1.2,
        });
      }
      if ((style === 'shop' || (style === 'apartment' && hr > 0.6)) && sector < 2) {
        awnings.push({
          x: bx, y: 3.2, z: bz + dep / 2 + 0.7, w: w * 0.82,
          tint: awningColors[Math.floor(hash2(i * 101 + k, j * 103) * awningColors.length)],
        });
      }
    }
  }

  const addBucket = (list, material) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, list.length);
    mesh.castShadow = true; mesh.receiveShadow = true;
    list.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.dep); dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      if (b.tint !== undefined) mesh.setColorAt(idx, color.setHex(b.tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
  };
  for (let s = 0; s < styles.length; s++) for (let sector = 0; sector < 3; sector++) {
    const list = buckets[s][sector];
    if (!list.length) continue;
    const mat = matOf(s, sector);
    const rep = Math.max(1, Math.round(SECTORS[sector].hMax / 26));
    mat.map.repeat.set(rep, rep);
    mat.emissiveMap.repeat.set(rep, rep);
    addBucket(list, mat);
  }
  const addInstancedBoxes = (list, mat, shadow = false) => {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length);
    m.castShadow = shadow; m.receiveShadow = true;
    list.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h ?? 0.45, b.dep ?? 0.8); dummy.updateMatrix();
      m.setMatrixAt(idx, dummy.matrix);
      if (b.tint) m.setColorAt(idx, color.setHex(b.tint));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    scene.add(m);
  };
  addInstancedBoxes(roofCaps, new THREE.MeshLambertMaterial({ color: 0xffffff }));
  addInstancedBoxes(rooftopUnits, new THREE.MeshLambertMaterial({ color: 0x8c949c }), true);
  addInstancedBoxes(awnings, new THREE.MeshLambertMaterial({ color: 0xffffff }));

  // ---------------- الحدائق والأشجار ----------------
  const parkGround = new THREE.InstancedMesh(
    new THREE.BoxGeometry(SW - 2, 0.28, SW - 2),
    new THREE.MeshLambertMaterial({ map: grassTex }), Math.max(1, parkBlocks.length)
  );
  parkBlocks.forEach((p, idx) => {
    dummy.position.set(p.x, 0.16, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    dummy.updateMatrix(); parkGround.setMatrixAt(idx, dummy.matrix);
  });
  parkGround.count = parkBlocks.length;
  parkGround.instanceMatrix.needsUpdate = true; scene.add(parkGround);

  const barkTex = noiseTexture('#6b4c33', 200);
  const trunkMat = new THREE.MeshLambertMaterial({ map: barkTex });
  const treeSlots = [];
  parkBlocks.forEach((p, pi) => {
    const n = 6;
    for (let k = 0; k < n; k++) {
      const a = hash2(pi * 9 + k, 3) * Math.PI * 2;
      const r = 5 + hash2(pi * 13 + k, 7) * 21;
      treeSlots.push({
        x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r,
        scale: 0.85 + hash2(pi + k, 11) * 0.55,
        species: hash2(pi * 19 + k, 13) > 0.7 ? 'pine' : 'broad',
      });
    }
  });
  // صفوف أشجار على الأرصفة (عينة فقط من الكتل للحفاظ على الأداء)
  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
    if (hash2(i * 19 + 5, j * 53 + 9) > 0.14) continue;
    const cx = blockCenter(i), cz = blockCenter(j);
    if (Math.abs(cx - CANAL_X) < CANAL_W / 2 + 8) continue;
    const s = SW / 2;
    for (const [ox, oz] of [[-s + 2.6, -s + 2.6], [s - 2.6, s - 2.6]]) {
      treeSlots.push({
        x: cx + ox, z: cz + oz,
        scale: 0.7 + hash2(i * 3 + j * 7, 17) * 0.35,
        species: hash2(i * 11 + j * 29, 19) > 0.78 ? 'pine' : 'broad',
      });
    }
  }
  // أشجار جبلية على التضاريس المحيطة
  const mountainTreeCount = isMobile ? 500 : 1100;
  for (let k = 0; k < mountainTreeCount; k++) {
    const ang = hash2(k, 101) * Math.PI * 2;
    const rad = HALF + 90 + hash2(k, 103) * 950;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const y = heightAt(x, z);
    treeSlots.push({
      x, z, y,
      scale: 0.8 + hash2(k, 107) * 0.8,
      species: hash2(k, 109) > 0.45 ? 'pine' : 'broad',
      terrain: true,
    });
  }
  const broad = treeSlots.filter((t) => t.species === 'broad');
  const pines = treeSlots.filter((t) => t.species === 'pine');

  const baseYOf = (t) => (t.terrain ? (t.y ?? heightAt(t.x, t.z)) : 0.28);
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.28, 0.48, 4.0, 6), trunkMat, Math.max(1, broad.length));
  const branches = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.12, 0.22, 2.4, 4), trunkMat, Math.max(1, broad.length * 3));
  const crowns = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }),
    Math.max(1, broad.length * 4));
  let bIdx = 0, brIdx = 0, cIdx = 0;
  const leafColors = [0x3f8f3d, 0x2d6e34, 0x62a143, 0x4d943f];
  broad.forEach((t, idx) => {
    const sc = t.scale, by = baseYOf(t);
    dummy.position.set(t.x, by + 2 * sc, t.z);
    dummy.rotation.set(0, idx * 1.3, 0); dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix(); trunks.setMatrixAt(bIdx++, dummy.matrix);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + idx;
      dummy.position.set(t.x + Math.cos(a) * 0.65 * sc, by + (3.2 + k * 0.25) * sc, t.z + Math.sin(a) * 0.65 * sc);
      dummy.rotation.set(Math.sin(a) * 0.6, 0, Math.cos(a) * 0.6);
      dummy.updateMatrix(); branches.setMatrixAt(brIdx++, dummy.matrix);
    }
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + idx * 0.7;
      const r = k === 0 ? 0 : 1.35 * sc;
      dummy.position.set(t.x + Math.cos(a) * r, by + (5.3 + (k % 2) * 0.8) * sc, t.z + Math.sin(a) * r);
      dummy.rotation.set(hash2(idx, k) * 3, hash2(idx * 3, k) * 3, 0);
      const s = (k === 0 ? 2.5 : 1.9) * sc;
      dummy.scale.set(s, s * 0.85, s); dummy.updateMatrix();
      crowns.setMatrixAt(cIdx, dummy.matrix);
      crowns.setColorAt(cIdx, color.setHex(leafColors[k]));
      cIdx++;
    }
  });
  trunks.count = bIdx; branches.count = brIdx; crowns.count = cIdx;
  trunks.instanceMatrix.needsUpdate = branches.instanceMatrix.needsUpdate = crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  scene.add(trunks, branches, crowns);

  const pineTrunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.2, 0.36, 3.0, 5), trunkMat, Math.max(1, pines.length));
  const pineLeaves = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.2, 4.2, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }),
    Math.max(1, pines.length * 3));
  let pt = 0, pl = 0;
  const pineColors = [0x22552d, 0x2b6635, 0x34753c];
  pines.forEach((t, idx) => {
    const sc = t.scale, by = baseYOf(t);
    dummy.position.set(t.x, by + 1.5 * sc, t.z);
    dummy.rotation.set(0, 0, 0); dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix(); pineTrunks.setMatrixAt(pt++, dummy.matrix);
    for (let k = 0; k < 3; k++) {
      dummy.position.set(t.x, by + (3.4 + k * 1.9) * sc, t.z);
      dummy.rotation.set(0, idx + k, 0);
      const s = (1.15 - k * 0.24) * sc;
      dummy.scale.set(s, sc, s); dummy.updateMatrix();
      pineLeaves.setMatrixAt(pl, dummy.matrix);
      pineLeaves.setColorAt(pl, color.setHex(pineColors[k]));
      pl++;
    }
  });
  pineTrunks.count = pt; pineLeaves.count = pl;
  pineTrunks.instanceMatrix.needsUpdate = pineLeaves.instanceMatrix.needsUpdate = true;
  if (pineLeaves.instanceColor) pineLeaves.instanceColor.needsUpdate = true;
  scene.add(pineTrunks, pineLeaves);

  // ---------------- أعمدة الإنارة ----------------
  const lampPos = [];
  for (let i = 0; i <= GRID; i++) {
    for (let j = 0; j <= GRID; j++) {
      // عمود واحد على أركان التقاطع (توفير للأداء على خريطة 60×60)
      lampPos.push({ x: roadPos(i) + ROAD / 2 + 0.9, z: roadPos(j) + ROAD / 2 + 0.9, s: 1 });
      if ((i + j) % 3 === 0) {
        lampPos.push({ x: roadPos(i) - ROAD / 2 - 0.9, z: roadPos(j) - ROAD / 2 - 0.9, s: -1 });
      }
    }
  }
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x4a535d });
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 7.4, 5), poleMat, lampPos.length);
  const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.14, 0.14), poleMat, lampPos.length);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x333a44, emissive: 0xffdf99, emissiveIntensity: 0 });
  const bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.16, 0.4), lampMat, lampPos.length);
  lampPos.forEach((p, idx) => {
    const toward = -p.s;
    dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    dummy.position.set(p.x, 3.7, p.z); dummy.updateMatrix(); poles.setMatrixAt(idx, dummy.matrix);
    dummy.position.set(p.x + toward * 0.85, 7.35, p.z + toward * 0.85);
    dummy.rotation.y = toward < 0 ? Math.PI / 4 : Math.PI / 4 + Math.PI;
    dummy.updateMatrix(); arms.setMatrixAt(idx, dummy.matrix);
    dummy.rotation.y = 0;
    dummy.position.set(p.x + toward * 1.5, 7.22, p.z + toward * 1.5);
    dummy.updateMatrix(); bulbs.setMatrixAt(idx, dummy.matrix);
  });
  poles.instanceMatrix.needsUpdate = arms.instanceMatrix.needsUpdate = bulbs.instanceMatrix.needsUpdate = true;
  scene.add(poles, arms, bulbs);

  // ---------------- إشارات المرور ----------------
  const sigPairs = [];
  for (const it of intersections) {
    // إشارات فقط للتقاطعات المهمة (تقليل العدد الإجمالي) — نمط ثابت
    if ((it.i * 3 + it.j * 5) % 4 !== 0) continue;
    sigPairs.push(it);
  }
  const signalPoleMat = new THREE.MeshLambertMaterial({ color: 0x2f363e });
  const signalBox = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 1.5, 0.45), signalPoleMat, Math.max(1, sigPairs.length * 2));
  const signalPoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 5.2, 4), signalPoleMat, Math.max(1, sigPairs.length * 2));
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lenses = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.34, 0.08), lensMat, Math.max(1, sigPairs.length * 2));
  const signalMeta = [];
  let sigIdx = 0;
  for (const it of sigPairs) {
    for (const axis of ['z', 'x']) {
      const px = it.x + (axis === 'z' ? ROAD / 2 + 1.5 : -ROAD / 2 - 1.5);
      const pz = it.z + (axis === 'x' ? ROAD / 2 + 1.5 : -ROAD / 2 - 1.5);
      dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(px, 2.6, pz); dummy.updateMatrix(); signalPoles.setMatrixAt(sigIdx, dummy.matrix);
      dummy.position.set(px, 5.3, pz); dummy.updateMatrix(); signalBox.setMatrixAt(sigIdx, dummy.matrix);
      dummy.position.set(px, 5.3, pz + (axis === 'z' ? 0.26 : 0));
      dummy.rotation.y = axis === 'x' ? Math.PI / 2 : 0;
      dummy.updateMatrix(); lenses.setMatrixAt(sigIdx, dummy.matrix);
      signalMeta.push({ it, axis, index: sigIdx, has: true });
      sigIdx++;
    }
  }
  signalBox.count = signalPoles.count = lenses.count = sigIdx;
  signalBox.instanceMatrix.needsUpdate = signalPoles.instanceMatrix.needsUpdate = lenses.instanceMatrix.needsUpdate = true;
  scene.add(signalPoles, signalBox, lenses);

  // مجموعة الإشارات المفعّلة (مفاتيح i*1000+j) + منطق التوقيت
  const signalSet = new Set(sigPairs.map((it) => it.i * 1000 + it.j));
  const SIGNAL_CYCLE = 12;
  let signalTime = 0;
  function signalState(axis, i, j) {
    if (!signalSet.has(i * 1000 + j)) return 'green';        // تقاطع بدون إشارة = مفتوح
    const t = signalTime % SIGNAL_CYCLE;
    const offset = ((i + j) % 2) * (SIGNAL_CYCLE / 2);
    const local = (t + offset) % SIGNAL_CYCLE;
    const greenForZ = local < 5.5;
    const yellow = (local >= 5.5 && local < 6.5) || (local >= 11.5);
    const green = axis === 'z' ? greenForZ : !greenForZ;
    return green ? 'green' : (yellow ? 'yellow' : 'red');
  }
  let sigAcc = 0;
  function updateSignals(dt) {
    signalTime += dt;
    sigAcc += dt;
    if (sigAcc < 0.12) return;          // تحديث ألوان المصابيح ~8 مرات/ثانية لتوفير الأداء
    sigAcc = 0;
    for (const s of signalMeta) {
      const st = signalState(s.axis, s.it.i, s.it.j);
      lenses.setColorAt(s.index, color.setHex(st === 'green' ? 0x22e05a : st === 'yellow' ? 0xffc107 : 0xff2b2b));
    }
    if (lenses.instanceColor) lenses.instanceColor.needsUpdate = true;
  }
  updateSignals(0);

  // ---------------- الطريق الجبلي الملتوي + النفق ----------------
  const mountainRoad = createMountainRoad(scene, isMobile);
  for (const c of (tunnelInfo()?.colliders || [])) colliders.push(c);

  // ---------------- الغيوم ----------------
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
  const clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), cloudMat, 60);
  for (let k = 0; k < 60; k++) {
    const a = hash2(k, 5) * Math.PI * 2, r = hash2(k, 9) * 2200;
    dummy.position.set(Math.cos(a) * r, 420 + hash2(k, 11) * 260, Math.sin(a) * r);
    dummy.rotation.set(0, hash2(k, 13) * 3, 0);
    dummy.scale.set(60 + hash2(k, 17) * 70, 14 + hash2(k, 19) * 12, 36 + hash2(k, 23) * 44);
    dummy.updateMatrix(); clouds.setMatrixAt(k, dummy.matrix);
  }
  clouds.instanceMatrix.needsUpdate = true;
  scene.add(clouds);

  // ---------------- أوقات اليوم ----------------
  const palettes = [
    { top: 0x2467ad, horizon: 0xbcdcf4, fog: 0xbcdcf4, sun: 0xfff3d8, sunI: 2.0, hemiI: 1.05,
      dir: [0.55, 0.72, 0.42], near: 260, far: 1900, win: 0, lamp: 0, cloud: 0xffffff },
    { top: 0x3d4d8a, horizon: 0xf5a06a, fog: 0xe8a67c, sun: 0xff9d52, sunI: 1.55, hemiI: 0.8,
      dir: [0.9, 0.18, -0.3], near: 220, far: 1500, win: 0.5, lamp: 0.9, cloud: 0xffd5b8 },
    { top: 0x050c20, horizon: 0x16294a, fog: 0x101d36, sun: 0x8fb4e8, sunI: 0.35, hemiI: 0.4,
      dir: [-0.4, 0.7, -0.45], near: 140, far: 1150, win: 1.6, lamp: 2.6, cloud: 0x30405a },
  ];
  function setTimeOfDay(mode) {
    const p = palettes[mode % 3];
    sky.uniforms.topColor.value.setHex(p.top);
    sky.uniforms.horizonColor.value.setHex(p.horizon);
    sky.uniforms.sunColor.value.setHex(p.sun);
    sky.uniforms.sunDir.value.set(...p.dir).normalize();
    scene.fog.color.setHex(p.fog);
    scene.fog.near = p.near; scene.fog.far = p.far;
    sun.color.setHex(p.sun); sun.intensity = p.sunI;
    sun.userData.dir = p.dir;
    hemi.intensity = p.hemiI;
    for (const m of mats) m.emissiveIntensity = p.win;
    lampMat.emissiveIntensity = p.lamp;
    cloudMat.color.setHex(p.cloud);
  }
  setTimeOfDay(0);

  function updateSun(px, pz) {
    const d = sun.userData.dir || [0.55, 0.72, 0.42];
    sun.position.set(px + d[0] * 200, d[1] * 240, pz + d[2] * 200);
    sun.target.position.set(px, 0, pz);
    sun.target.updateMatrixWorld();
  }

  // هل النقطة داخل نفق أو قريب منها؟ (تعتيم الإضاءة لاحقاً)
  function inTunnel(x, z) {
    const t = tunnelInfo();
    if (!t) return 0;
    if (t.alongZ) {
      if (Math.abs(x - t.ax) < t.halfWidth + 2) {
        const f = (z - t.az) / (t.bz - t.az);
        if (f > -0.02 && f < 1.02) return 1;
      }
    } else if (Math.abs(z - t.az) < t.halfWidth + 2) {
      const f = (x - t.ax) / (t.bx - t.ax);
      if (f > -0.02 && f < 1.02) return 1;
    }
    return 0;
  }

  return {
    colliders, intersections,
    setTimeOfDay, updateSun, signalState,
    update: updateSignals,
    mountainRoad, inTunnel,
    canalX: CANAL_X, canalW: CANAL_W,
    get sunDir() { return sun.userData.dir || [0.55, 0.72, 0.42]; },
  };
}

export function spawnPoint() {
  // على الطريق مباشرة في المسار الأيمن (yaw=0 يعني الاتجاه +z، واليمين = +x)
  return { x: roadPos(GRID - 8) + LANE, z: roadPos(GRID - 10), yaw: 0 };
}

/**
 * موقع ولادة سيارات المرور: يختار طريقاً بأمان دون قفز القناة إلا عبر الجسر
 */
export function laneWorld(t) {
  const rp = roadPos(t.line);
  if (t.axis === 'z') return { x: rp + t.dir * LANE, z: t.pos };
  return { x: t.pos, z: rp - t.dir * LANE };
}

export { heightAt, surfaceHeightAt };
