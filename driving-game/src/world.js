import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  createTerrain, createMountainRoad, heightAt, surfaceHeightAt, setCityHalf, tunnelInfo, createTerrainMapTexture,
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

/** واجهة مبنى: خامة نهارية + خامة مضيئة ليلاً */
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
      if (style === 'shop' && r === rows - 1) {
        g.fillStyle = '#39434e'; g.fillRect(x - 4, y + h + 6, w + 8, 10);
        eg.fillStyle = hash2(seed + 7, col) > 0.4 ? '#7dd3fc' : '#fcd34d';
        eg.fillRect(x - 4, y + h + 6, w + 8, 10);
      }
    }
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

// ---------- خامة شريط الطريق (خطوط مرسومة داخل الخامة = صفر هندسة إضافية) ----------
function roadStripTexture(withCenter, withDashes) {
  const W = 128, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#3a4049'); grad.addColorStop(0.5, '#424952'); grad.addColorStop(1, '#3a4049');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // تنقيط/حبيبات الإسفلت
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
    g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  // خط أصفر مزدوج في المنتصف
  if (withCenter) {
    g.fillStyle = '#e2b437';
    g.fillRect(W * 0.5 - 4.5, 0, 3, H);
    g.fillRect(W * 0.5 + 1.5, 0, 3, H);
  }
  // خطوط بيضاء متقطعة على حافتي المسارين
  if (withDashes) {
    g.fillStyle = '#d9e0e8';
    for (let y = 0; y < H; y += 52) {
      g.fillRect(W * 0.215, y, 3.4, 26);
      g.fillRect(W * 0.775, y, 3.4, 26);
    }
  }
  // حواف الطريق البيضاء المتصلة
  g.fillStyle = '#c8d1da';
  g.fillRect(1.5, 0, 2.4, H);
  g.fillRect(W - 4, 0, 2.4, H);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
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
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(4200, 20, 14), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}


const topDispose = (arr) => arr.forEach((g) => g.dispose());

// دمج مع خياطة الرؤوس المكرّرة (يقلّص الحجم والذاكرة بشكل كبير)
function mergeWeld(geos) {
  if (!geos.length) return null;
  const merged = mergeGeometries(geos);
  geos.forEach((g) => g.dispose());
  try {
    const welded = mergeVertices(merged, 1e-4);
    merged.dispose();
    return welded;
  } catch (e) { return merged; }
}

// ============================================================================
//  بناء العالم
// ============================================================================
export function createWorld(scene, isMobile = false) {
  setCityHalf(HALF);
  const colliders = [];
  const intersections = [];
  const color = new THREE.Color();

  // ---------- السماء والضباب والإضاءة ----------
  const sky = skyDome();
  scene.add(sky.mesh);
  scene.fog = new THREE.Fog(0xb8d8f2, 320, 2100);
  const hemi = new THREE.HemisphereLight(0xcbe4ff, 0x586b4b, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d4, 2.0);
  // الظلال على الحاسوب فقط — الهواتف ضعيفة الرام/المعالج تستخدم ظلالاً بلاطية خفيفة
  sun.castShadow = !isMobile;
  if (!isMobile) {
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -85; sun.shadow.camera.right = 85;
    sun.shadow.camera.top = 85; sun.shadow.camera.bottom = -85;
    sun.shadow.camera.near = 10; sun.shadow.camera.far = 440;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
  }
  scene.add(sun, sun.target);

  // ---------- التضاريس الحقيقية ----------
  createTerrain(scene, isMobile);

  // أرض مسطحة داخل المدينة
  const grassTex = noiseTexture('#4f7b45', 500, 128);
  grassTex.repeat.set(160, 160);
  const cityGround = new THREE.Mesh(
    new THREE.PlaneGeometry(GRID * CELL + CELL, GRID * CELL + CELL),
    new THREE.MeshLambertMaterial({ map: grassTex })
  );
  cityGround.rotation.x = -Math.PI / 2;
  cityGround.position.y = -0.05;
  cityGround.receiveShadow = !isMobile;
  scene.add(cityGround);

  // ---------- القناة المائية ----------
  const CANAL_COL = 20;
  const CANAL_X = roadPos(CANAL_COL) + CELL / 2;
  const CANAL_W = 34;
  {
    const canal = new THREE.Mesh(
      new THREE.PlaneGeometry(CANAL_W, GRID * CELL + CELL),
      new THREE.MeshStandardMaterial({ color: 0x1f74ad, roughness: 0.12, metalness: 0.55, transparent: true, opacity: 0.94 })
    );
    canal.rotation.x = -Math.PI / 2;
    canal.position.set(CANAL_X, -1.45, 0);
    scene.add(canal);
  }
  const canalWallMat = new THREE.MeshLambertMaterial({ color: 0x8d949b });
  const canalWalls = [], canalRails = [];
  for (const sx of [-1, 1]) {
    canalWalls.push(translateGeo(new THREE.BoxGeometry(1.4, 2.6, GRID * CELL + CELL), CANAL_X + sx * (CANAL_W / 2 + 0.7), -0.25, 0));
  }
  for (let j = 0; j < GRID; j++) {
    const z0 = roadPos(j) + ROAD / 2 + 1.2;
    const z1 = roadPos(j + 1) - ROAD / 2 - 1.2;
    const cz = (z0 + z1) / 2, len = z1 - z0;
    if (len <= 1) continue;
    for (const sx of [-1, 1]) {
      canalRails.push(translateGeo(new THREE.BoxGeometry(0.5, 0.95, len), CANAL_X + sx * (CANAL_W / 2 + 1.6), 0.48, cz));
      colliders.push({
        minX: CANAL_X + sx * (CANAL_W / 2 + 1.6) - 0.5,
        maxX: CANAL_X + sx * (CANAL_W / 2 + 1.6) + 0.5,
        minZ: z0, maxZ: z1, low: true,
      });
    }
  }
  scene.add(new THREE.Mesh(mergeGeometries(canalWalls), canalWallMat));
  scene.add(new THREE.Mesh(mergeGeometries(canalRails), canalWallMat));

  // ---------- الطرق: 122 شريطاً فقط مع خطوط مرسومة في الخامة ----------
  const texH = roadStripTexture(true, true);
  const texV = roadStripTexture(true, true);
  texH.repeat.set(1, GRID * CELL / 44);
  texV.repeat.set(1, GRID * CELL / 44);
  const roadMatH = new THREE.MeshLambertMaterial({ map: texH });
  const roadMatV = new THREE.MeshLambertMaterial({ map: texV });
  const SPAN = GRID * CELL + ROAD;
  {
    const listH = [], listV = [];
    for (let i = 0; i <= GRID; i++) {
      const p = roadPos(i);
      const h = new THREE.PlaneGeometry(ROAD, SPAN);
      h.rotateX(-Math.PI / 2);
      h.translate(0, 0.012, p);
      listH.push(h);
      const v = new THREE.PlaneGeometry(ROAD, SPAN);
      v.rotateX(-Math.PI / 2);
      v.translate(p, 0.014, 0);
      listV.push(v);
      for (let j = 0; j <= GRID; j++) intersections.push({ x: p, z: roadPos(j), i, j });
    }
    const meshH = new THREE.Mesh(mergeGeometries(listH), roadMatH);
    meshH.receiveShadow = !isMobile;
    const meshV = new THREE.Mesh(mergeGeometries(listV), roadMatV);
    meshV.receiveShadow = !isMobile;
    scene.add(meshH, meshV);
  }

  // ---------- جسور القناة (مدمجة) ----------
  {
    const deckLen = CANAL_W + 14;
    const decks = [], tops = [], rails = [], posts = [];
    for (let j = 0; j <= GRID; j++) {
      const z = roadPos(j);
      decks.push(translateGeo(new THREE.BoxGeometry(deckLen, 0.16, ROAD + 4), CANAL_X, 0.0, z));
      const top = new THREE.PlaneGeometry(deckLen, ROAD);
      top.rotateX(-Math.PI / 2);
      top.translate(CANAL_X, 0.095, z);
      tops.push(top);
      for (const sz of [-1, 1]) {
        rails.push(translateGeo(new THREE.BoxGeometry(deckLen, 0.55, 0.22), CANAL_X, 0.42, z + sz * (ROAD / 2 + 1.9)));
        for (let k = -1; k <= 1; k++) {
          posts.push(translateGeo(new THREE.BoxGeometry(0.26, 1.05, 0.26), CANAL_X + k * (deckLen / 2.2), 0.55, z + sz * (ROAD / 2 + 1.9)));
        }
      }
    }
    scene.add(new THREE.Mesh(mergeGeometries(decks), new THREE.MeshLambertMaterial({ color: 0x6f767d })));
    const topMesh = new THREE.Mesh(mergeGeometries(tops), new THREE.MeshLambertMaterial({ map: texH }));
    scene.add(topMesh);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xd6dde4, roughness: 0.35, metalness: 0.8 });
    scene.add(new THREE.Mesh(mergeGeometries(rails), railMat));
    scene.add(new THREE.Mesh(mergeGeometries(posts), railMat));
  }

  // ---------- الأرصفة: مستوى علوي لكل بلوك (2 مثلث لكل بلوك) ----------
  const SW = CELL - ROAD;
  {
    const tileTex = noiseTexture('#aeb4ba', 300, 128);
    tileTex.repeat.set(6, 6);
    const tops = [];
    for (let i = 0; i < GRID; i++) {
      if (i === CANAL_COL) continue;
      for (let j = 0; j < GRID; j++) {
        const g = new THREE.PlaneGeometry(SW, SW);
        g.rotateX(-Math.PI / 2);
        g.translate(blockCenter(i), 0.13, blockCenter(j));
        tops.push(g);
      }
    }
    // حافة الرصيف: إطار رفيع حول كل بلوك (مستطيلات مسطحة)
    const swMesh = new THREE.Mesh(mergeGeometries(tops), new THREE.MeshLambertMaterial({ map: tileTex }));
    topDispose(tops);
    swMesh.receiveShadow = !isMobile;
    scene.add(swMesh);
  }

  // ---------- ممرات المشاة: مستطيلات مخططة (خامة واحدة) كل 3 تقاطعات ----------
  {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 32;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 128, 32);
    g.fillStyle = '#dfe5ec';
    for (let x = 4; x < 128; x += 22) g.fillRect(x, 2, 11, 28);
    const ztex = new THREE.CanvasTexture(c);
    ztex.colorSpace = THREE.SRGBColorSpace;
    ztex.wrapS = ztex.wrapT = THREE.RepeatWrapping;
    ztex.repeat.set(2, 1);
    const mat = new THREE.MeshBasicMaterial({ map: ztex, transparent: true, alphaTest: 0.4 });
    const planes = [];
    for (let i = 0; i <= GRID; i += 3) for (let j = 0; j <= GRID; j += 3) {
      const ix = roadPos(i), iz = roadPos(j);
      if (Math.abs(ix - CANAL_X) < CANAL_W / 2 + 6) continue;
      for (const side of [-1, 1]) {
        const a = new THREE.PlaneGeometry(ROAD, 3.2);
        a.rotateX(-Math.PI / 2);
        a.translate(ix, 0.038, iz + side * (ROAD / 2 + 2.6));
        planes.push(a);
        const b = new THREE.PlaneGeometry(ROAD, 3.2);
        b.rotateX(-Math.PI / 2);
        b.rotateY(Math.PI / 2);
        b.translate(ix + side * (ROAD / 2 + 2.6), 0.038, iz);
        planes.push(b);
      }
    }
    if (planes.length) {
      const m = new THREE.Mesh(mergeGeometries(planes), mat);
      topDispose(planes);
      scene.add(m);
    }
  }

  // ---------- المباني: 4 أنماط × 3 مناطق = 12 شبكة مدمجة ----------
  const sectorOf = (i, j) => {
    const d = Math.hypot(i - GRID / 2, j - GRID / 2);
    return d < GRID * 0.22 ? 2 : (d < GRID * 0.45 ? 1 : 0);
  };
  const SECTORS = [
    { hMax: 15, whMax: 30, dc: 0.32, styleW: [0.45, 0.35, 0.0, 0.2] },
    { hMax: 32, whMax: 34, dc: 0.5, styleW: [0.25, 0.3, 0.25, 0.2] },
    { hMax: 86, whMax: 40, dc: 0.72, styleW: [0.45, 0.1, 0.45, 0.0] },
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
  for (const st of styles) for (const sector of SECTORS) mats.push(baseMats[styles.indexOf(st)].clone());
  const matOf = (stIdx, sector) => mats[stIdx * 3 + sector];

  // هندسة مكعّب بسيطة مع إحداثيات UV صحيحة للتكرار
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const paintBatches = styles.map(() => []);
  const roofList = [], unitList = [], awningList = [];
  const parkBlocks = [];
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
    if (Math.abs(cx - CANAL_X) < CANAL_W / 2 + 16) continue;
    const h1 = hash2(i * 31 + 7, j * 97 + 13);
    if (h1 < 0.12) { parkBlocks.push({ x: cx, z: cz, seed: h1 * 1e4 }); continue; }
    if (Math.abs(cx - CANAL_X) < CANAL_W / 2 + 26 && Math.abs(cx - CANAL_X) > CANAL_W / 2 + 14) {
      parkBlocks.push({ x: cx, z: cz, seed: h1 * 1e4 });
      continue;
    }
    const sector = sectorOf(i, j);
    const S = SECTORS[sector];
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
      // نُخزّن المباني في دفعات (سector) لبناء شبكة واحدة لكل نمط×قطاع
      paintBatches[styleIdx].push({ sector, x: bx, y: 0.26 + h / 2, z: bz, w, h, dep, tint });
      colliders.push({
        minX: bx - w / 2 - 0.9, maxX: bx + w / 2 + 0.9,
        minZ: bz - dep / 2 - 0.9, maxZ: bz + dep / 2 + 0.9,
      });
      {
        const rg = new THREE.PlaneGeometry(w + 0.6, dep + 0.6);
        rg.rotateX(-Math.PI / 2);
        rg.translate(bx, 0.26 + h + 0.02, bz);
        roofList.push(rg);
      }
      if (!isMobile && hr > 0.62) {
        unitList.push(translateGeo(
          new THREE.BoxGeometry(2.2 + hash2(i * 79 + k, j * 83) * 2.4, 1.2 + hash2(i * 89 + k, j * 97) * 1.2, 2.2),
          bx + (hash2(i * 61 + k, j * 67) - 0.5) * w * 0.5,
          0.26 + h + 0.9,
          bz + (hash2(i * 71 + k, j * 73) - 0.5) * dep * 0.5
        ));
      }
      if ((style === 'shop' || (style === 'apartment' && hr > 0.62)) && sector < 2) {
        awningList.push({
          x: bx, y: 3.2, z: bz + dep / 2 + 0.7, w: w * 0.82,
          tint: awningColors[Math.floor(hash2(i * 101 + k, j * 103) * awningColors.length)],
        });
      }
    }
  }
  for (let s = 0; s < styles.length; s++) {
    for (let sector = 0; sector < 3; sector++) {
      const list = paintBatches[s].filter((b) => b.sector === sector);
      if (!list.length) continue;
      const mat = matOf(s, sector);
      const rep = Math.max(1, Math.round(SECTORS[sector].hMax / 26));
      mat.map.repeat.set(rep, rep);
      mat.emissiveMap.repeat.set(rep, rep);
      // نبني أشكالاً بمقياس الحجم (undivided) ثم نكوّن شبكة واحدة
      const geos = list.map((b) => {
        const g = unitBox.clone();
        g.scale(b.w, b.h, b.dep);
        g.translate(b.x, b.y, b.z);
        return g;
      });
      const merged = mergeWeld(geos);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !isMobile;
      mesh.receiveShadow = !isMobile;
      scene.add(mesh);
    }
  }
  // غطاء أسطح موحّد (شبكة واحدة)
  if (roofList.length) { const rm = new THREE.Mesh(mergeWeld(roofList), new THREE.MeshLambertMaterial({ color: 0x9aa1a8 })); scene.add(rm); }
  if (unitList.length) scene.add(new THREE.Mesh(mergeWeld(unitList), new THREE.MeshLambertMaterial({ color: 0x8c949c })));
  if (awningList.length) {
    const geos = awningList.map((b) => translateGeo(new THREE.BoxGeometry(b.w, 0.45, 0.8), b.x, b.y, b.z));
    scene.add(new THREE.Mesh(mergeWeld(geos), new THREE.MeshLambertMaterial({ color: 0xc0504a })));
  }

  // ---------- الحدائق ----------
  if (parkBlocks.length) {
    const geos = parkBlocks.map((p) => {
      const g = new THREE.PlaneGeometry(SW - 2, SW - 2);
      g.rotateX(-Math.PI / 2);
      g.translate(p.x, 0.17, p.z);
      return g;
    });
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshLambertMaterial({ map: grassTex }));
    topDispose(geos);
    scene.add(m);
  }

  // ---------- الأشجار (نصف العدد، هندسة أبسط، 4 شبكات مدمجة فقط) ----------
  const barkTex = noiseTexture('#6b4c33', 120, 64);
  const trunkMat = new THREE.MeshLambertMaterial({ map: barkTex });
  const treeSlots = [];
  parkBlocks.forEach((p, pi) => {
    const n = isMobile ? 3 : 4;
    for (let k = 0; k < n; k++) {
      const a = hash2(pi * 9 + k, 3) * Math.PI * 2;
      const r = 6 + hash2(pi * 13 + k, 7) * 20;
      treeSlots.push({
        x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r,
        scale: 0.85 + hash2(pi + k, 11) * 0.5,
        species: hash2(pi * 19 + k, 13) > 0.7 ? 'pine' : 'broad',
      });
    }
  });
  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
    if (hash2(i * 19 + 5, j * 53 + 9) > (isMobile ? 0.06 : 0.1)) continue;
    const cx = blockCenter(i), cz = blockCenter(j);
    if (Math.abs(cx - CANAL_X) < CANAL_W / 2 + 8) continue;
    treeSlots.push({
      x: cx + SW / 2 - 2.6, z: cz + SW / 2 - 2.6,
      scale: 0.7 + hash2(i * 3 + j * 7, 17) * 0.3,
      species: hash2(i * 11 + j * 29, 19) > 0.78 ? 'pine' : 'broad',
    });
  }
  const mountainTreeCount = isMobile ? 170 : 340;
  for (let k = 0; k < mountainTreeCount; k++) {
    const ang = hash2(k, 101) * Math.PI * 2;
    const rad = HALF + 110 + hash2(k, 103) * 950;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    treeSlots.push({
      x, z, y: heightAt(x, z),
      scale: 0.85 + hash2(k, 107) * 0.75,
      species: hash2(k, 109) > 0.45 ? 'pine' : 'broad',
      terrain: true,
    });
  }
  const broad = treeSlots.filter((t) => t.species === 'broad');
  const pines = treeSlots.filter((t) => t.species === 'pine');
  const baseYOf = (t) => (t.terrain ? (t.y ?? heightAt(t.x, t.z)) : 0.28);

  // جذوع الأشجار العريضة (مدمجة)
  if (broad.length) {
    const trunkGeos = [];
    const leafGeos = [];
    broad.forEach((t, idx) => {
      const sc = t.scale, by = baseYOf(t);
      trunkGeos.push(translateGeo(new THREE.CylinderGeometry(0.28, 0.48, 4.0, 5), t.x, by + 2 * sc, t.z, [sc, sc, sc]));
      // كرتان أوراق بدل 4
      for (let k = 0; k < 2; k++) {
        const a = (k / 2) * Math.PI * 2 + idx * 0.7;
        const r = k === 0 ? 0 : 1.3 * sc;
        leafGeos.push(translateGeo(
          new THREE.IcosahedronGeometry(1, isMobile ? 0 : 1),
          t.x + Math.cos(a) * r, by + (5.3 + (k % 2) * 0.7) * sc, t.z + Math.sin(a) * r,
          [(k === 0 ? 2.5 : 2.0) * sc, (k === 0 ? 2.1 : 1.7) * sc, (k === 0 ? 2.5 : 2.0) * sc]
        ));
      }
    });
    const tm = new THREE.Mesh(mergeWeld(trunkGeos), trunkMat);
    tm.castShadow = !isMobile;
    const lm = new THREE.Mesh(mergeWeld(leafGeos), new THREE.MeshLambertMaterial({ color: 0x3f8f3d }));
    lm.castShadow = !isMobile;
    scene.add(tm, lm);
  }
  // الصنوبر (مدمج)
  if (pines.length) {
    const trunkGeos = [], leafGeos = [];
    pines.forEach((t) => {
      const sc = t.scale, by = baseYOf(t);
      trunkGeos.push(translateGeo(new THREE.CylinderGeometry(0.2, 0.36, 3.0, 5), t.x, by + 1.5 * sc, t.z, [sc, sc, sc]));
      for (let k = 0; k < 2; k++) {
        leafGeos.push(translateGeo(
          new THREE.ConeGeometry(2.2, 4.6, 6),
          t.x, by + (4.2 + k * 2.1) * sc, t.z,
          [(1.15 - k * 0.3) * sc, sc, (1.15 - k * 0.3) * sc]
        ));
      }
    });
    const tm = new THREE.Mesh(mergeWeld(trunkGeos), trunkMat);
    tm.castShadow = !isMobile;
    const lm = new THREE.Mesh(mergeWeld(leafGeos), new THREE.MeshLambertMaterial({ color: 0x255c30 }));
    lm.castShadow = !isMobile;
    scene.add(tm, lm);
  }

  // ---------- أعمدة الإنارة (مدمجة: عدد أقل) ----------
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x333a44, emissive: 0xffdf99, emissiveIntensity: 0 });
  {
    const poleGeos = [], bulbGeos = [];
    for (let i = 0; i <= GRID; i += 2) for (let j = 0; j <= GRID; j += 2) {
      const x = roadPos(i) + ROAD / 2 + 0.9, z = roadPos(j) + ROAD / 2 + 0.9;
      poleGeos.push(translateGeo(new THREE.CylinderGeometry(0.12, 0.18, 7.4, 5), x, 3.7, z));
      poleGeos.push(translateGeo(new THREE.BoxGeometry(1.8, 0.14, 0.14), x - 0.85, 7.35, z - 0.85, [1, 1, 1], [0, Math.PI / 4, 0]));
      bulbGeos.push(translateGeo(new THREE.BoxGeometry(0.7, 0.16, 0.4), x - 1.5, 7.22, z - 1.5));
    }
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x4a535d });
    const pm = new THREE.Mesh(mergeGeometries(poleGeos), poleMat);
    poleGeos.forEach((g) => g.dispose());
    scene.add(pm);
    const bm = new THREE.Mesh(mergeGeometries(bulbGeos), lampMat);
    bulbGeos.forEach((g) => g.dispose());
    scene.add(bm);
  }

  // ---------- إشارات المرور: تُحدَّث عبر خامة واحدة (InstancedMesh صغير) ----------
  const sigPairs = [];
  for (const it of intersections) {
    if ((it.i * 3 + it.j * 5) % 6 !== 0) continue;
    sigPairs.push(it);
  }
  const signalPoleMat = new THREE.MeshLambertMaterial({ color: 0x2f363e });
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lenses = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.34, 0.08), lensMat, Math.max(1, sigPairs.length * 2));
  const signalMeta = [];
  {
    const poleGeos = [], boxGeos = [];
    let idx = 0;
    const dm = new THREE.Object3D();
    for (const it of sigPairs) {
      for (const axis of ['z', 'x']) {
        const px = it.x + (axis === 'z' ? ROAD / 2 + 1.5 : -ROAD / 2 - 1.5);
        const pz = it.z + (axis === 'x' ? ROAD / 2 + 1.5 : -ROAD / 2 - 1.5);
        poleGeos.push(translateGeo(new THREE.CylinderGeometry(0.08, 0.1, 5.2, 4), px, 2.6, pz));
        boxGeos.push(translateGeo(new THREE.BoxGeometry(0.55, 1.5, 0.45), px, 5.3, pz));
        dm.position.set(px, 5.3, pz + (axis === 'z' ? 0.26 : 0));
        dm.rotation.set(0, axis === 'x' ? Math.PI / 2 : 0, 0);
        dm.scale.set(1, 1, 1);
        dm.updateMatrix();
        lenses.setMatrixAt(idx, dm.matrix);
        lenses.setColorAt(idx, color.setHex(0x22e05a));
        signalMeta.push({ it, axis, index: idx });
        idx++;
      }
    }
    const pm = new THREE.Mesh(mergeGeometries(poleGeos), signalPoleMat);
    const bm = new THREE.Mesh(mergeGeometries(boxGeos), signalPoleMat);
    poleGeos.forEach((g) => g.dispose()); boxGeos.forEach((g) => g.dispose());
    scene.add(pm, bm);
    lenses.count = idx;
    lenses.instanceMatrix.needsUpdate = true;
    if (lenses.instanceColor) lenses.instanceColor.needsUpdate = true;
    scene.add(lenses);
  }
  const signalSet = new Set(sigPairs.map((it) => it.i * 1000 + it.j));
  const SIGNAL_CYCLE = 12;
  let signalTime = 0;
  let sigAcc = 0;
  function signalState(axis, i, j) {
    if (!signalSet.has(i * 1000 + j)) return 'green';
    const t = signalTime % SIGNAL_CYCLE;
    const offset = ((i + j) % 2) * (SIGNAL_CYCLE / 2);
    const local = (t + offset) % SIGNAL_CYCLE;
    const greenForZ = local < 5.5;
    const yellow = (local >= 5.5 && local < 6.5) || (local >= 11.5);
    const green = axis === 'z' ? greenForZ : !greenForZ;
    return green ? 'green' : (yellow ? 'yellow' : 'red');
  }
  function updateSignals(dt) {
    signalTime += dt;
    sigAcc += dt;
    if (sigAcc < 0.14) return;    // ~7 تحديثات في الثانية
    sigAcc = 0;
    for (const s of signalMeta) {
      const st = signalState(s.axis, s.it.i, s.it.j);
      lenses.setColorAt(s.index, color.setHex(st === 'green' ? 0x22e05a : st === 'yellow' ? 0xffc107 : 0xff2b2b));
    }
    if (lenses.instanceColor) lenses.instanceColor.needsUpdate = true;
  }
  updateSignals(0);


  // ---------- تلال/أودية إضافية بعيدة (أشرطة جبال منخفضة الكثافة) ----------
  {
    const ridges = [];
    for (let k = 0; k < 14; k++) {
      const ang = (k / 14) * Math.PI * 2 + 0.4;
      const rad = HALF + 1150 + hash2(k, 211) * 500;
      const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
      const sc = 1.6 + hash2(k, 213) * 2.6;
      ridges.push(translateGeo(new THREE.ConeGeometry(300, 420, 5), x, 120 * sc, z, [sc, sc, sc], [0, hash2(k, 215) * 3, 0]));
    }
    const rm = new THREE.Mesh(mergeWeld(ridges), new THREE.MeshLambertMaterial({ color: 0x6d7f6f, flatShading: true }));
    scene.add(rm);
  }
  // ---------- الطريق الجبلي الملتوي + النفق ----------
  const mountainRoad = createMountainRoad(scene, isMobile);
  for (const c of (tunnelInfo()?.colliders || [])) colliders.push(c);

  // ---------- الغيوم: عدد أقل، مدمجة ----------
  {
    const geos = [];
    for (let k = 0; k < 22; k++) {
      const a = hash2(k, 5) * Math.PI * 2, r = hash2(k, 9) * 2300;
      geos.push(translateGeo(
        new THREE.IcosahedronGeometry(1, 1),
        Math.cos(a) * r, 460 + hash2(k, 11) * 260, Math.sin(a) * r,
        [60 + hash2(k, 17) * 70, 14 + hash2(k, 19) * 12, 36 + hash2(k, 23) * 44],
        [0, hash2(k, 13) * 3, 0]
      ));
    }
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    const cm = new THREE.Mesh(mergeGeometries(geos), cloudMat);
    geos.forEach((g) => g.dispose());
    cm.frustumCulled = false;
    scene.add(cm);
    var cloudMatRef = cloudMat;
  }

  // ---------- أوقات اليوم ----------
  const palettes = [
    { top: 0x2467ad, horizon: 0xbcdcf4, fog: 0xbcdcf4, sun: 0xfff3d8, sunI: 2.0, hemiI: 1.1,
      dir: [0.55, 0.72, 0.42], near: 320, far: 2100, win: 0, lamp: 0, cloud: 0xffffff },
    { top: 0x3d4d8a, horizon: 0xf5a06a, fog: 0xe8a67c, sun: 0xff9d52, sunI: 1.55, hemiI: 0.85,
      dir: [0.9, 0.18, -0.3], near: 260, far: 1650, win: 0.5, lamp: 0.9, cloud: 0xffd5b8 },
    { top: 0x050c20, horizon: 0x16294a, fog: 0x101d36, sun: 0x8fb4e8, sunI: 0.35, hemiI: 0.4,
      dir: [-0.4, 0.7, -0.45], near: 160, far: 1300, win: 1.6, lamp: 2.6, cloud: 0x30405a },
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
    cloudMatRef.color.setHex(p.cloud);
  }
  setTimeOfDay(0);

  function updateSun(px, pz) {
    const d = sun.userData.dir || [0.55, 0.72, 0.42];
    sun.position.set(px + d[0] * 200, d[1] * 240, pz + d[2] * 200);
    sun.target.position.set(px, 0, pz);
    sun.target.updateMatrixWorld();
  }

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
    drawTerrainMap: createTerrainMapTexture,
    get sunDir() { return sun.userData.dir || [0.55, 0.72, 0.42]; },
  };
}

// ---------- أدوات مساعدة ----------
function translateGeo(geo, x, y, z, scale = [1, 1, 1], rot = null) {
  const g = geo;
  if (rot) g.rotateX(rot[0]); if (rot && rot[1]) g.rotateY(rot[1]); if (rot && rot[2]) g.rotateZ(rot[2]);
  if (scale[0] !== 1 || scale[1] !== 1 || scale[2] !== 1) g.scale(scale[0], scale[1], scale[2]);
  g.translate(x, y, z);
  return g;
}

export function spawnPoint() {
  return { x: roadPos(GRID - 8) + LANE, z: roadPos(GRID - 10), yaw: 0 };
}

export function laneWorld(t) {
  const rp = roadPos(t.line);
  if (t.axis === 'z') return { x: rp + t.dir * LANE, z: t.pos };
  return { x: t.pos, z: rp - t.dir * LANE };
}

export { heightAt, surfaceHeightAt };
