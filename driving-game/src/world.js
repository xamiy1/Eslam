import * as THREE from 'three';

export const GRID = 10;
export const CELL = 84;
export const ROAD = 18;
export const HALF = (GRID * CELL) / 2;

export const roadPos = (i) => -HALF + i * CELL;             // 0 .. GRID
export const blockCenter = (i) => roadPos(i) + CELL / 2;   // 0 .. GRID-1

function rand(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// ---------- خامات إجرائية ----------
function noiseTexture(base, spots, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < spots; i++) {
    g.fillStyle = rand(i * 3.7) > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.055)';
    g.fillRect(rand(i + 1) * size, rand(i + 31) * size, 2 + rand(i + 7) * 4, 2 + rand(i + 13) * 4);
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
  const base = {
    glass: '#3f5b78', apartment: '#d9c9b4', office: '#c6ccd2', shop: '#e0d3bc',
  }[style];
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  eg.fillStyle = '#000000'; eg.fillRect(0, 0, 256, 256);

  const cols = style === 'glass' ? 6 : 4;
  const rows = 5;
  const cw = 256 / cols, rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw + 6, y = r * rh + 7;
      const w = cw - 12, h = rh - 14;
      // إطار النافذة
      g.fillStyle = style === 'glass' ? '#243649' : '#8d8b84';
      g.fillRect(x - 2, y - 2, w + 4, h + 4);
      // الزجاج مع تدرج انعكاس
      const grad = g.createLinearGradient(x, y, x + w, y + h);
      if (style === 'glass') {
        grad.addColorStop(0, '#6ea4c8'); grad.addColorStop(0.5, '#2e4d6b'); grad.addColorStop(1, '#567f9e');
      } else {
        grad.addColorStop(0, '#47657e'); grad.addColorStop(1, '#1d2d3e');
      }
      g.fillStyle = grad; g.fillRect(x, y, w, h);
      // انعكاس مائل
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w * 0.45, y); g.lineTo(x + w * 0.7, y);
      g.lineTo(x + w * 0.25, y + h); g.closePath(); g.fill();
      // إضاءة ليلية عشوائية
      if (rand(seed * 71 + r * 17 + col * 29) > 0.52) {
        eg.fillStyle = rand(seed + r * 9 + col) > 0.3 ? '#ffdf9a' : '#cfe4ff';
        eg.fillRect(x, y, w, h);
      }
    }
    // شرفات للمباني السكنية
    if (style === 'apartment') {
      g.fillStyle = '#b8ac9b';
      g.fillRect(0, (r + 1) * rh - 6, 256, 5);
    }
    // عوارض أفقية للمباني الزجاجية
    if (style === 'glass') {
      g.fillStyle = '#25384b';
      g.fillRect(0, (r + 1) * rh - 3, 256, 4);
    }
  }
  if (style === 'shop') {
    g.fillStyle = '#3a434d'; g.fillRect(0, 210, 256, 46);
    g.fillStyle = '#7dd3fc'; g.fillRect(8, 216, 110, 32);
    g.fillStyle = '#fcd34d'; g.fillRect(138, 216, 110, 32);
  }
  const t = new THREE.CanvasTexture(c);
  const em = new THREE.CanvasTexture(e);
  t.wrapS = t.wrapT = em.wrapS = em.wrapT = THREE.RepeatWrapping;
  t.colorSpace = em.colorSpace = THREE.SRGBColorSpace;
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
        col += sunColor * pow(sun, 48.0) * 0.65;
        col += sunColor * pow(sun, 6.0) * 0.10;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1200, 24, 16), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

export function createWorld(scene, isMobile = false) {
  const colliders = [];
  const intersections = [];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // ---------- السماء والإضاءة والظلال ----------
  const sky = skyDome();
  scene.add(sky.mesh);
  scene.fog = new THREE.Fog(0xb8d8f2, 160, 680);
  const hemi = new THREE.HemisphereLight(0xcbe4ff, 0x586b4b, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d4, 1.85);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
  sun.shadow.camera.left = -75; sun.shadow.camera.right = 75;
  sun.shadow.camera.top = 75; sun.shadow.camera.bottom = -75;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 420;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  // ---------- الأرض ----------
  const grassTex = noiseTexture('#537e47', 700);
  grassTex.repeat.set(60, 60);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(3000, 3000),
    new THREE.MeshLambertMaterial({ map: grassTex })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.08;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---------- الطرق ----------
  const asphaltTex = noiseTexture('#3b424b', 900);
  const asphaltH = asphaltTex.clone(); asphaltH.needsUpdate = true; asphaltH.repeat.set(1, 40);
  const asphaltV = asphaltTex.clone(); asphaltV.needsUpdate = true; asphaltV.repeat.set(40, 1);
  const roadMatH = new THREE.MeshLambertMaterial({ map: asphaltH });
  const roadMatV = new THREE.MeshLambertMaterial({ map: asphaltV });
  const span = GRID * CELL + ROAD;
  for (let i = 0; i <= GRID; i++) {
    const p = roadPos(i);
    const h = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, span), roadMatH);
    h.rotation.x = -Math.PI / 2; h.position.set(0, 0.01, p); h.receiveShadow = true;
    scene.add(h);
    const v = new THREE.Mesh(new THREE.PlaneGeometry(span, ROAD), roadMatV);
    v.rotation.x = -Math.PI / 2; v.position.set(p, 0.012, 0); v.receiveShadow = true;
    scene.add(v);
    for (let j = 0; j <= GRID; j++) intersections.push({ x: p, z: roadPos(j), i, j });
  }

  // أرصفة حجرية وحواف (Curb)
  const tileTex = noiseTexture('#aeb4ba', 400);
  tileTex.repeat.set(3, 3);
  const sidewalks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CELL - ROAD, 0.26, CELL - ROAD),
    new THREE.MeshLambertMaterial({ map: tileTex }), GRID * GRID
  );
  sidewalks.receiveShadow = true;
  const curbs = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CELL - ROAD + 0.6, 0.30, CELL - ROAD + 0.6),
    new THREE.MeshLambertMaterial({ color: 0x8d959e }), GRID * GRID
  );
  let sIdx = 0;
  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
    dummy.position.set(blockCenter(i), 0.14, blockCenter(j));
    dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
    sidewalks.setMatrixAt(sIdx, dummy.matrix);
    dummy.position.y = 0.10; dummy.updateMatrix();
    curbs.setMatrixAt(sIdx, dummy.matrix);
    sIdx++;
  }
  sidewalks.instanceMatrix.needsUpdate = curbs.instanceMatrix.needsUpdate = true;
  scene.add(curbs, sidewalks);

  // خطوط الطريق: مزدوج أصفر في المنتصف + حافتان بيضاء متقطعتان
  const lineDummy = new THREE.Object3D();
  const centerPos = [], dashPos = [];
  for (let i = 0; i <= GRID; i++) {
    const p = roadPos(i);
    for (let j = 0; j < GRID; j++) {
      const c = blockCenter(j);
      centerPos.push({ x: p - 0.16, z: c, ry: 0 }, { x: p + 0.16, z: c, ry: 0 });
      centerPos.push({ x: c, z: p - 0.16, ry: Math.PI / 2 }, { x: c, z: p + 0.16, ry: Math.PI / 2 });
    }
    for (let k = 0; k <= GRID; k++) {
      const center = roadPos(k);
      for (let o = -34; o <= 34; o += 8.5) {
        if (Math.abs(o) > 31) continue;
        const z = center + o;
        for (const off of [-8.1, 8.1]) {
          dashPos.push({ x: p + off, z, ry: 0 });
          dashPos.push({ x: z, z: p + off, ry: Math.PI / 2 });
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
  centerLines.count = centerPos.length;
  centerLines.instanceMatrix.needsUpdate = true;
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
  laneDashes.count = dashPos.length;
  laneDashes.instanceMatrix.needsUpdate = true;
  scene.add(laneDashes);

  // ممرات المشاة (Zebra) عند التقاطعات
  const zebraPos = [];
  for (const it of intersections) {
    for (const side of [-1, 1]) {
      for (let k = -2; k <= 2; k++) {
        zebraPos.push({ x: it.x + k * 2.5, z: it.z + side * (ROAD / 2 + 2.4), ry: 0 });
        zebraPos.push({ x: it.x + side * (ROAD / 2 + 2.4), z: it.z + k * 2.5, ry: Math.PI / 2 });
      }
    }
  }
  const cross = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.1, 0.025, 2.8),
    new THREE.MeshBasicMaterial({ color: 0xe8edf2 }), Math.max(1, zebraPos.length)
  );
  zebraPos.forEach((m, idx) => {
    lineDummy.position.set(m.x, 0.036, m.z);
    lineDummy.rotation.set(0, m.ry, 0); lineDummy.scale.set(1, 1, 1);
    lineDummy.updateMatrix(); cross.setMatrixAt(idx, lineDummy.matrix);
  });
  cross.count = zebraPos.length;
  cross.instanceMatrix.needsUpdate = true;
  scene.add(cross);

  // ---------- المباني ----------
  const styles = ['glass', 'apartment', 'office', 'shop'];
  // كل نمط له 3 مستويات ارتفاع لتناسب تكرار النوافذ
  const heightTiers = [16, 34, 62];
  const buildingGroups = styles.map(() => heightTiers.map(() => ({ instances: [] })));
  const roofCaps = [], rooftopUnits = [], awnings = [], balconies = [];
  const buildingPalettes = {
    glass: [0xffffff, 0xdbe9f5, 0xc8d9e8, 0xe2edf7],
    apartment: [0xf2e2cf, 0xe8d4bd, 0xdfd0c0, 0xd9c7b5, 0xece0d0],
    office: [0xe4e8ec, 0xd5dce3, 0xebe7de, 0xcdd6de],
    shop: [0xf0e2cb, 0xe5d4b8, 0xeedcc2, 0xdccbb6],
  };
  const awningColors = [0xd94848, 0x2f7dd1, 0x2f9e65, 0xe69b2c, 0x7c4dbe];
  const parkBlocks = [];

  // خامات منفصلة لكل (نمط × ارتفاع) حتى يختلف تكرار النوافذ
  const tierMats = styles.map((st, s) => heightTiers.map((h, t) => {
    const f = facadeTexture(st, s * 7 + t + 1);
    const repY = Math.max(2, Math.round(h / 10));
    f.map.repeat.set(2, repY);
    f.emissiveMap.repeat.set(2, repY);
    return new THREE.MeshStandardMaterial({
      map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff,
      emissiveIntensity: 0, roughness: st === 'glass' ? 0.25 : 0.78,
      metalness: st === 'glass' ? 0.45 : 0.05,
    });
  }));
  const nightMats = tierMats.flat();

  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
    const seed = i * 31 + j * 97 + 5;
    const cx = blockCenter(i), cz = blockCenter(j);
    if (rand(seed) < 0.14) { parkBlocks.push({ x: cx, z: cz, seed }); continue; }

    const style = styles[Math.floor(rand(seed + 41) * styles.length)];
    const sIdx = styles.indexOf(style);
    const count = style === 'office' || style === 'glass' ? (1 + Math.floor(rand(seed + 2) * 2))
      : (2 + Math.floor(rand(seed + 2) * 3));
    const area = CELL - ROAD - 8;
    for (let k = 0; k < count; k++) {
      const w = 12 + rand(seed + k * 11) * 15;
      const dep = 12 + rand(seed + k * 17 + 2) * 15;
      const tier = style === 'glass' ? (1 + Math.floor(rand(seed + k * 23) * 2))
        : Math.floor(rand(seed + k * 23 + 4) * 3);
      const h = heightTiers[tier] * (0.82 + rand(seed + k * 29 + 6) * 0.38);
      const bx = cx + (rand(seed + k * 37 + 8) - 0.5) * (area - w);
      const bz = cz + (rand(seed + k * 41 + 10) - 0.5) * (area - dep);
      const pal = buildingPalettes[style];
      const tint = pal[Math.floor(rand(seed + k * 43 + 12) * pal.length)];
      buildingGroups[sIdx][tier].instances.push({ x: bx, y: 0.26 + h / 2, z: bz, w, h, dep, tint });
      colliders.push({ minX: bx - w / 2 - 0.9, maxX: bx + w / 2 + 0.9, minZ: bz - dep / 2 - 0.9, maxZ: bz + dep / 2 + 0.9 });

      // غطاء السطح + حافة بارزة
      roofCaps.push({ x: bx, y: 0.26 + h + 0.25, z: bz, w: w + 0.5, dep: dep + 0.5, tint: 0x9aa1a8 });
      if (rand(seed + k * 59) > 0.35) {
        rooftopUnits.push({
          x: bx + (rand(seed + k * 61) - 0.5) * w * 0.5,
          y: 0.26 + h + 0.9, z: bz + (rand(seed + k * 67) - 0.5) * dep * 0.5,
          w: 2.2 + rand(seed + k * 71) * 2.4, h: 1.2 + rand(seed + k * 73) * 1.2,
        });
      }
      // مظلات المحلات في الدور الأرضي
      if (style === 'shop' || (style === 'apartment' && rand(seed + k * 79) > 0.55)) {
        awnings.push({
          x: bx, y: 3.2, z: bz + dep / 2 + 0.7, w: w * 0.82,
          tint: awningColors[Math.floor(rand(seed + k * 83) * awningColors.length)],
        });
      }
      // شرفات للمباني السكنية
      if (style === 'apartment') {
        const floors = Math.min(6, Math.floor(h / 4.5));
        for (let f = 1; f < floors; f++) {
          balconies.push({ x: bx, y: 0.26 + f * 4.3, z: bz + dep / 2 + 0.55, w: w * 0.72 });
        }
      }
    }
  }

  for (let s = 0; s < styles.length; s++) for (let t = 0; t < heightTiers.length; t++) {
    const list = buildingGroups[s][t].instances;
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), tierMats[s][t], list.length);
    mesh.castShadow = true; mesh.receiveShadow = true;
    list.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.dep); dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      mesh.setColorAt(idx, color.setHex(b.tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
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
  addInstancedBoxes(balconies, new THREE.MeshLambertMaterial({ color: 0xd8d2c6 }));

  // ---------- الحدائق وأشجار واقعية متعددة الأنواع ----------
  const parkGround = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CELL - ROAD - 2, 0.28, CELL - ROAD - 2),
    new THREE.MeshLambertMaterial({ map: grassTex }), Math.max(1, parkBlocks.length)
  );
  parkBlocks.forEach((p, idx) => {
    dummy.position.set(p.x, 0.16, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    dummy.updateMatrix(); parkGround.setMatrixAt(idx, dummy.matrix);
  });
  parkGround.instanceMatrix.needsUpdate = true; scene.add(parkGround);

  const barkTex = noiseTexture('#6b4c33', 200);
  const trunkMat = new THREE.MeshLambertMaterial({ map: barkTex });
  const treeSlots = [];
  parkBlocks.forEach((p) => {
    for (let k = 0; k < 9; k++) {
      const a = rand(p.seed + k * 9) * Math.PI * 2;
      const r = 5 + rand(p.seed + k * 13) * 21;
      treeSlots.push({
        x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r,
        scale: 0.85 + rand(p.seed + k) * 0.55,
        species: rand(p.seed + k * 19) > 0.7 ? 'pine' : 'broad',
      });
    }
  });
  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
    if (rand(i * 19 + j * 53) > 0.42) {
      const s = (CELL - ROAD) / 2;
      treeSlots.push({
        x: blockCenter(i) - s + 2.4, z: blockCenter(j) - s + 2.4,
        scale: 0.7 + rand(i * 3 + j * 7) * 0.35,
        species: rand(i * 11 + j * 29) > 0.78 ? 'pine' : 'broad',
      });
    }
  }
  const broad = treeSlots.filter((t) => t.species === 'broad');
  const pines = treeSlots.filter((t) => t.species === 'pine');

  // جذوع وأغصان الأشجار العريضة
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.48, 4.0, 7), trunkMat, Math.max(1, broad.length));
  trunks.castShadow = true;
  const branches = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.22, 2.4, 5), trunkMat, Math.max(1, broad.length * 3));
  const leafGeo = new THREE.IcosahedronGeometry(1, 1);
  const crowns = new THREE.InstancedMesh(leafGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, broad.length * 4));
  crowns.castShadow = true;
  let bIdx = 0, brIdx = 0, cIdx = 0;
  broad.forEach((t, idx) => {
    const sc = t.scale;
    dummy.position.set(t.x, 0.28 + 2 * sc, t.z);
    dummy.rotation.set(0, idx * 1.3, 0); dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix(); trunks.setMatrixAt(bIdx++, dummy.matrix);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + idx;
      dummy.position.set(t.x + Math.cos(a) * 0.65 * sc, 0.28 + (3.2 + k * 0.25) * sc, t.z + Math.sin(a) * 0.65 * sc);
      dummy.rotation.set(Math.sin(a) * 0.6, 0, Math.cos(a) * 0.6);
      dummy.scale.set(sc, sc, sc); dummy.updateMatrix(); branches.setMatrixAt(brIdx++, dummy.matrix);
    }
    // 4 كتل أوراق متداخلة بأحجام وألوان مختلفة
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + idx * 0.7;
      const r = k === 0 ? 0 : 1.35 * sc;
      dummy.position.set(t.x + Math.cos(a) * r, 0.28 + (5.3 + (k % 2) * 0.8) * sc, t.z + Math.sin(a) * r);
      dummy.rotation.set(rand(idx + k) * 3, rand(idx * 3 + k) * 3, 0);
      const s = (k === 0 ? 2.5 : 1.9) * sc;
      dummy.scale.set(s, s * 0.85, s); dummy.updateMatrix();
      crowns.setMatrixAt(cIdx, dummy.matrix);
      crowns.setColorAt(cIdx, color.setHex([0x3f8f3d, 0x2d6e34, 0x62a143, 0x4d943f][k]));
      cIdx++;
    }
  });
  trunks.count = bIdx; branches.count = brIdx; crowns.count = cIdx;
  trunks.instanceMatrix.needsUpdate = branches.instanceMatrix.needsUpdate = crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  scene.add(trunks, branches, crowns);

  // أشجار الصنوبر (3 طبقات مخروطية)
  const pineTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.36, 3.0, 6), trunkMat, Math.max(1, pines.length));
  const pineLeaves = new THREE.InstancedMesh(new THREE.ConeGeometry(2.2, 4.2, 7), new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, pines.length * 3));
  pineLeaves.castShadow = true;
  let pt = 0, pl = 0;
  pines.forEach((t, idx) => {
    const sc = t.scale;
    dummy.position.set(t.x, 0.28 + 1.5 * sc, t.z);
    dummy.rotation.set(0, 0, 0); dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix(); pineTrunks.setMatrixAt(pt++, dummy.matrix);
    for (let k = 0; k < 3; k++) {
      dummy.position.set(t.x, 0.28 + (3.4 + k * 1.9) * sc, t.z);
      dummy.rotation.set(0, idx + k, 0);
      const s = (1.15 - k * 0.24) * sc;
      dummy.scale.set(s, sc, s); dummy.updateMatrix();
      pineLeaves.setMatrixAt(pl, dummy.matrix);
      pineLeaves.setColorAt(pl, color.setHex([0x22552d, 0x2b6635, 0x34753c][k]));
      pl++;
    }
  });
  pineTrunks.instanceMatrix.needsUpdate = pineLeaves.instanceMatrix.needsUpdate = true;
  if (pineLeaves.instanceColor) pineLeaves.instanceColor.needsUpdate = true;
  scene.add(pineTrunks, pineLeaves);

  // ---------- أعمدة الإنارة ----------
  const lampPts = [];
  for (let i = 0; i <= GRID; i++) for (let j = 0; j <= GRID; j++) {
    lampPts.push({ x: roadPos(i) + ROAD / 2 + 0.8, z: roadPos(j) + ROAD / 2 + 0.8 });
    lampPts.push({ x: roadPos(i) - ROAD / 2 - 0.8, z: roadPos(j) - ROAD / 2 - 0.8 });
  }
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 7.4, 6),
    new THREE.MeshLambertMaterial({ color: 0x4a535d }), lampPts.length);
  const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.14, 0.14),
    new THREE.MeshLambertMaterial({ color: 0x4a535d }), lampPts.length);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x333a44, emissive: 0xffdf99, emissiveIntensity: 0 });
  const bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.16, 0.4), lampMat, lampPts.length);
  lampPts.forEach((p, idx) => {
    dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    const toward = idx % 2 === 0 ? -1 : 1;   // الذراع يتجه نحو الطريق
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

  // ---------- إشارات المرور ----------
  // لكل تقاطع رأسان: واحد للاتجاه شمال-جنوب وآخر لشرق-غرب
  const signalPoleMat = new THREE.MeshLambertMaterial({ color: 0x2f363e });
  const signalBox = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 1.5, 0.45), signalPoleMat, intersections.length * 2);
  const signalPoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 5.2, 5), signalPoleMat, intersections.length * 2);
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lenses = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.34, 0.08), lensMat, intersections.length * 2);
  const signalMeta = [];
  let sigIdx = 0;
  for (const it of intersections) {
    for (const axis of ['z', 'x']) {
      const px = it.x + (axis === 'z' ? ROAD / 2 + 1.5 : -ROAD / 2 - 1.5);
      const pz = it.z + (axis === 'x' ? ROAD / 2 + 1.5 : -ROAD / 2 - 1.5);
      dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(px, 2.6, pz); dummy.updateMatrix(); signalPoles.setMatrixAt(sigIdx, dummy.matrix);
      dummy.position.set(px, 5.3, pz); dummy.updateMatrix(); signalBox.setMatrixAt(sigIdx, dummy.matrix);
      dummy.position.set(px, 5.3, pz + (axis === 'z' ? 0.26 : 0));
      dummy.rotation.y = axis === 'x' ? Math.PI / 2 : 0;
      dummy.updateMatrix(); lenses.setMatrixAt(sigIdx, dummy.matrix);
      signalMeta.push({ it, axis, index: sigIdx });
      sigIdx++;
    }
  }
  signalBox.instanceMatrix.needsUpdate = signalPoles.instanceMatrix.needsUpdate = lenses.instanceMatrix.needsUpdate = true;
  scene.add(signalPoles, signalBox, lenses);

  // حالة الإشارة: دوران كل 12 ثانية (6 ثوانٍ لكل اتجاه + ثانية صفراء)
  const SIGNAL_CYCLE = 12;
  let signalTime = 0;
  function signalState(axis, i, j) {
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
    for (const s of signalMeta) {
      const st = signalState(s.axis, s.it.i, s.it.j);
      lenses.setColorAt(s.index, color.setHex(st === 'green' ? 0x22e05a : st === 'yellow' ? 0xffc107 : 0xff2b2b));
    }
    if (lenses.instanceColor) lenses.instanceColor.needsUpdate = true;
  }
  updateSignals(0);

  // ---------- الجبال والغيوم ----------
  const mountains = new THREE.InstancedMesh(new THREE.ConeGeometry(95, 155, 6),
    new THREE.MeshLambertMaterial({ color: 0x657b66, flatShading: true }), 36);
  const caps = new THREE.InstancedMesh(new THREE.ConeGeometry(34, 55, 6),
    new THREE.MeshLambertMaterial({ color: 0xe6edf2, flatShading: true }), 36);
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2;
    const r = HALF + 190 + rand(k * 7) * 150;
    const sc = 0.75 + rand(k * 17) * 1.1;
    dummy.position.set(Math.cos(a) * r, 60 * sc, Math.sin(a) * r);
    dummy.rotation.set(0, rand(k * 13) * 6, 0); dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix(); mountains.setMatrixAt(k, dummy.matrix);
    dummy.position.y = 118 * sc; dummy.scale.set(sc, sc, sc); dummy.updateMatrix();
    caps.setMatrixAt(k, dummy.matrix);
  }
  mountains.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true;
  scene.add(mountains, caps);

  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
  const clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), cloudMat, 60);
  for (let k = 0; k < 60; k++) {
    const a = rand(k * 5) * Math.PI * 2, r = rand(k * 9 + 3) * 800;
    dummy.position.set(Math.cos(a) * r, 170 + rand(k * 11) * 80, Math.sin(a) * r);
    dummy.rotation.set(0, rand(k * 13) * 3, 0);
    dummy.scale.set(24 + rand(k * 17) * 26, 6 + rand(k * 19) * 5, 14 + rand(k * 23) * 18);
    dummy.updateMatrix(); clouds.setMatrixAt(k, dummy.matrix);
  }
  clouds.instanceMatrix.needsUpdate = true;
  scene.add(clouds);

  // ---------- أوقات اليوم ----------
  const palettes = [
    { top: 0x2467ad, horizon: 0xbcdcf4, fog: 0xbcdcf4, sun: 0xfff3d8, sunI: 1.85, hemiI: 1.05,
      dir: [0.55, 0.72, 0.42], near: 170, far: 680, win: 0, lamp: 0, cloud: 0xffffff },
    { top: 0x3d4d8a, horizon: 0xf5a06a, fog: 0xe8a67c, sun: 0xff9d52, sunI: 1.45, hemiI: 0.8,
      dir: [0.9, 0.18, -0.3], near: 140, far: 560, win: 0.45, lamp: 0.9, cloud: 0xffd5b8 },
    { top: 0x050c20, horizon: 0x16294a, fog: 0x101d36, sun: 0x8fb4e8, sunI: 0.32, hemiI: 0.38,
      dir: [-0.4, 0.7, -0.45], near: 90, far: 430, win: 1.5, lamp: 2.6, cloud: 0x30405a },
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
    nightMats.forEach((m) => { m.emissiveIntensity = p.win; });
    lampMat.emissiveIntensity = p.lamp;
    cloudMat.color.setHex(p.cloud);
  }
  setTimeOfDay(0);

  function updateSun(px, pz) {
    const d = sun.userData.dir || [0.55, 0.72, 0.42];
    sun.position.set(px + d[0] * 160, d[1] * 200, pz + d[2] * 160);
    sun.target.position.set(px, 0, pz);
    sun.target.updateMatrixWorld();
  }

  return {
    colliders, intersections,
    setTimeOfDay, updateSun, signalState,
    update: updateSignals,
  };
}

export function spawnPoint() {
  return { x: roadPos(5), z: roadPos(3) + CELL * 0.32, yaw: 0 };
}
