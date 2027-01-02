import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** نصف عرض المدينة (نفس قيمة HALF في world.js) — التضاريس مسطحة داخلها */
export let cityHalf = 2640;
export function setCityHalf(v) { cityHalf = v; }

// ---------------- النفق (يُعرَّف قبل حساب الارتفاعات) ----------------
let tunnel = null;
export function defineTunnel(ax, az, bx, bz) {
  const alongZ = Math.abs(bz - az) > Math.abs(bx - ax);
  tunnel = {
    ax, az, bx, bz, alongZ,
    halfWidth: 7.4,
    height: 7.4,
    colliders: [],
  };
  return tunnel;
}
export function tunnelInfo() { return tunnel; }

// ---------------- حساب الارتفاع الحقيقي ----------------
function baseHeight(x, z) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const m = smoothstep(cityHalf + 45, cityHalf + 330, edge);
  if (m <= 0) return 0;
  // طبقات ضوضاء جيبية متعددة الأطوال لتمنح أشكالاً جبلية متنوعة (قمم، أودية، سفوح)
  const a = Math.sin(x * 0.0031) * Math.cos(z * 0.0028);
  const b = Math.sin((x + z) * 0.0047) * 0.55;
  const c = Math.cos((x - z) * 0.0021) * 0.45;
  const d = Math.sin(x * 0.0087 + 1.3) * Math.cos(z * 0.0079 - 0.7) * 0.35;
  const f = Math.cos((x * 0.5 - z) * 0.0125) * 0.22;
  // سلسلة جبال بعيدة أعلى تدريجياً مع المسافة
  const far = smoothstep(cityHalf + 240, cityHalf + 1050, edge);
  // أودية منخفضة (ضجيج سالب) تُنشئ مسارات طبيعية
  const valley = Math.min(0, Math.sin(x * 0.0023 + z * 0.0019) * 0.5 - 0.16);
  let h = 44 + 30 * a + 17 * b + 13 * c + 12 * d + 8 * f + 14 * valley;
  h += far * 78;
  return Math.max(0, h * m);
}

/** ارتفاع التضاريس (متر) — مسطّح داخل المدينة، تلال وجبال حولها */
export function heightAt(x, z) {
  const h = baseHeight(x, z);
  if (tunnel) {
    // جبل فوق النفق: الأرض أعلى بكثير من سقف النفق في شريط يمتد بعرض المقطع
    if (tunnel.alongZ) {
      if (Math.abs(x - tunnel.ax) < 58) {
        const za = Math.min(tunnel.az, tunnel.bz), zb = Math.max(tunnel.az, tunnel.bz);
        if (z > za - 26 && z < zb + 26) return Math.max(h, 30);
      }
    } else if (Math.abs(z - tunnel.az) < 58) {
      const xa = Math.min(tunnel.ax, tunnel.bx), xb = Math.max(tunnel.ax, tunnel.bx);
      if (x > xa - 26 && x < xb + 26) return Math.max(h, 30);
    }
  }
  return h;
}

/** هل النقطة داخل مقطع النفق؟ */
function inTunnelCorridor(x, z) {
  if (!tunnel) return false;
  if (tunnel.alongZ) {
    const za = Math.min(tunnel.az, tunnel.bz), zb = Math.max(tunnel.az, tunnel.bz);
    return Math.abs(x - tunnel.ax) <= tunnel.halfWidth && z >= za - 1 && z <= zb + 1;
  }
  const xa = Math.min(tunnel.ax, tunnel.bx), xb = Math.max(tunnel.ax, tunnel.bx);
  return Math.abs(z - tunnel.az) <= tunnel.halfWidth && x >= xa - 1 && x <= xb + 1;
}

/** ارتفاع السطح الذي تسير عليه السيارة (تضاريس، أو أرضية النفق داخل المقطع) */
export function surfaceHeightAt(x, z) {
  if (inTunnelCorridor(x, z)) return 0.09;
  if (tunnel) {
    // المنحدرات حول مدخلي النفق: نُسوّي الأرض إلى 0 قرب المدخل
    if (tunnel.alongZ && Math.abs(x - tunnel.ax) < 80) {
      const za = Math.min(tunnel.az, tunnel.bz), zb = Math.max(tunnel.az, tunnel.bz);
      if (z > za - 60 && z < zb + 60) {
        const inside = z >= za && z <= zb;
        if (inside) return 0.09;
        const d = z < za ? za - z : z - zb;
        const f = smoothstep(0, 55, d);
        return Math.max(0, 30 * f * 0.98) + 0.09 * (1 - f);
      }
    }
  }
  return heightAt(x, z);
}

/** تدرّج الارتفاع (لميلان السيارة على التضاريس) */
export function slopeAt(x, z, e = 1.6) {
  const hx = surfaceHeightAt(x + e, z) - surfaceHeightAt(x - e, z);
  const hz = surfaceHeightAt(x, z + e) - surfaceHeightAt(x, z - e);
  return { dx: hx / (2 * e), dz: hz / (2 * e) };
}

// ---------------- خامة التضاريس ----------------
function terrainTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#9aa58a'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 128, y = Math.random() * 128;
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
    g.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(90, 90);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** شبكة تضاريس حقيقية بتلوين حسب الارتفاع والانحدار */
export function createTerrain(scene, isMobile = false) {
  const size = 7600;
  const seg = isMobile ? 96 : 150;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0x7fa066);
  const cDry = new THREE.Color(0x9d9f6c);
  const cRock = new THREE.Color(0x8b8a86);
  const cSnow = new THREE.Color(0xf2f6fa);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h - 0.12);
    const e = 6;
    const sl = Math.hypot(
      heightAt(x + e, z) - heightAt(x - e, z),
      heightAt(x, z + e) - heightAt(x, z - e)
    ) / (2 * e);
    tmp.copy(cGrass).lerp(cDry, smoothstep(4, 45, h) * 0.6);
    tmp.lerp(cRock, clamp(sl * 1.4 + smoothstep(50, 100, h), 0, 1) * 0.85);
    tmp.lerp(cSnow, smoothstep(95, 140, h) * 0.9);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
    vertexColors: true, map: terrainTexture(),
  }));
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// ---------------- خامة الطريق الجبلي ----------------
function mountainRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#3c4149'; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
    g.fillRect(Math.random() * 128, Math.random() * 256, 3, 3);
  }
  g.fillStyle = '#e8eef4';
  g.fillRect(3, 0, 3, 256); g.fillRect(122, 0, 3, 256);
  g.fillStyle = '#f2c53d';
  for (let y = 0; y < 256; y += 64) g.fillRect(62, y, 4, 34);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const LANE = 4.4;          // إزاحة المسار عن المركز
const ROAD_HALF = 5.2;     // نصف عرض الرصيف الإسفلتي

/** الطريق الجبلي الملتوي: يخرج من الحافة الشرقية، يعبر نفقاً، يتلوّى بين القمم،
 *  ثم يعود بمحاذاة الحافة الشمالية للمدينة. مع حواجز وعلامات طريق. */
export function createMountainRoad(scene, isMobile = false) {
  // المسار حول شمال/شرق المدينة (z سالب = شمال): يبدأ من شرق المدينة (x≈2680, z≈-520)
  // ويعود عند الزاوية الشمالية الغربية (x≈-2700, z≈-2690)
  const ctrl = [
    [2680, -520], [2770, -480], [2850, -420], [2910, -350],
    // مقطع النفق المستقيم (على المحور Z عند x=2930)
    [2930, -300], [2930, -230], [2930, -160], [2930, -110],
    [2895, -45], [2835, 25], [2760, 90], [2722, 200],
    [2755, 330], [2845, 440], [2975, 495], [3110, 455],
    [3185, 335], [3175, 185], [3095, 55], [3110, -75],
    [3205, -185], [3345, -265], [3465, -385], [3555, -550],
    [3565, -750], [3475, -925], [3315, -1035], [3115, -1085],
    [2930, -1090], [2800, -1180], [2760, -1350], [2800, -1550],
    [2900, -1720], [3050, -1850], [3180, -2010], [3200, -2200],
    [3100, -2380], [2930, -2480], [2760, -2500], [2650, -2600],
    [2400, -2760], [2100, -2700], [1800, -2820], [1500, -2940],
    [1200, -2850], [900, -2760], [600, -2880], [300, -2960],
    [0, -2880], [-300, -2790], [-600, -2860], [-900, -2950],
    [-1200, -2870], [-1500, -2790], [-1800, -2870], [-2100, -2950],
    [-2400, -2890], [-2650, -2800], [-2700, -2690],
  ];
  const curve = new THREE.CatmullRomCurve3(
    ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'catmullrom', 0.32
  );

  // النفق: يقطع الجبل من (2930,-292) إلى (2930,-118)
  const tun = defineTunnel(2930, -292, 2930, -118);

  // عيّنات المسار
  const N = isMobile ? 340 : 520;
  const samples = [];
  let total = 0;
  for (let i = 0; i <= N; i++) {
    const p = curve.getPoint(i / N);
    const y = surfaceHeightAt(p.x, p.z);
    if (samples.length) {
      const q = samples[samples.length - 1];
      total += Math.hypot(p.x - q.x, p.z - q.z, y - q.y);
    }
    samples.push({ x: p.x, y, z: p.z, s: total });
  }
  const L = total;

  // شبكة الشريط (Ribbon)
  const verts = [], uvs = [], idx = [];
  for (let i = 0; i < samples.length; i++) {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len, nz = tx / len;
    const p = samples[i];
    // داخل النفق: سطح مستوٍ (أرضية النفق)، خارجه: ارتفاع التضاريس على كل حافة
    const edgeL = { x: p.x + nx * ROAD_HALF, z: p.z + nz * ROAD_HALF };
    const edgeR = { x: p.x - nx * ROAD_HALF, z: p.z - nz * ROAD_HALF };
    const yBase = inTunnelCorridor(p.x, p.z) ? 0.1 : p.y;
    const yl = inTunnelCorridor(edgeL.x, edgeL.z) ? 0.1 : Math.max(yBase, surfaceHeightAt(edgeL.x, edgeL.z)) + 0.06;
    const yr = inTunnelCorridor(edgeR.x, edgeR.z) ? 0.1 : Math.max(yBase, surfaceHeightAt(edgeR.x, edgeR.z)) + 0.06;
    verts.push(edgeL.x, yl, edgeL.z);
    verts.push(edgeR.x, yr, edgeR.z);
    // حافة عمودية (لتثبيت الطريق في المنحدرات)
    verts.push(edgeL.x, yl - 1.8, edgeL.z);
    verts.push(edgeR.x, yr - 1.8, edgeR.z);
    const v = p.s / 14;
    uvs.push(0, v, 1, v, 0, v, 1, v);
    if (i < samples.length - 1) {
      const o = i * 4, n = o + 4;
      idx.push(o, n, o + 1, o + 1, n, n + 1);
      idx.push(o + 2, o + 3, n + 2, o + 3, n + 3, n + 2);
    }
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  roadGeo.setIndex(idx);
  roadGeo.computeVertexNormals();
  const roadMesh = new THREE.Mesh(roadGeo, new THREE.MeshLambertMaterial({
    map: mountainRoadTexture(), side: THREE.DoubleSide,
  }));
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // ---------- حواجز الحماية ----------
  const step = Math.max(2, Math.round(samples.length / 170));
  const postList = [];
  for (let i = 0; i < samples.length; i += step) {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len, nz = tx / len;
    const p = samples[i];
    if (inTunnelCorridor(p.x, p.z)) continue;
    const far = Math.max(Math.abs(p.x), Math.abs(p.z)) > cityHalf + 40;
    if (!far) continue;
    for (const side of [1, -1]) {
      const px = p.x + nx * (ROAD_HALF + 0.45) * side;
      const pz = p.z + nz * (ROAD_HALF + 0.45) * side;
      postList.push({ x: px, z: pz, y: surfaceHeightAt(px, pz), yaw: Math.atan2(tx, tz), segLen: L / samples.length * step });
    }
  }
  const posts = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.16, 1.0, 0.16),
    new THREE.MeshLambertMaterial({ color: 0xd7dde3 }), Math.max(1, postList.length));
  const rails = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.12, 0.24, 1),
    new THREE.MeshLambertMaterial({ color: 0xc3cbd3 }), Math.max(1, postList.length));
  const dm = new THREE.Object3D();
  postList.forEach((q, i) => {
    dm.position.set(q.x, q.y + 0.5, q.z);
    dm.rotation.set(0, q.yaw, 0); dm.scale.set(1, 1, 1);
    dm.updateMatrix(); posts.setMatrixAt(i, dm.matrix);
    dm.position.set(q.x, q.y + 0.82, q.z);
    dm.scale.set(1, 1, q.segLen * 1.02);
    dm.updateMatrix(); rails.setMatrixAt(i, dm.matrix);
  });
  posts.count = rails.count = postList.length;
  posts.instanceMatrix.needsUpdate = rails.instanceMatrix.needsUpdate = true;
  scene.add(posts, rails);

  // ---------- بناء النفق ----------
  {
    const A = new THREE.Vector3(tun.ax, 0, tun.az);
    const B = new THREE.Vector3(tun.bx, 0, tun.bz);
    const dir = new THREE.Vector3().subVectors(B, A);
    const len = dir.length();
    const g = new THREE.Group();
    g.position.copy(A);
    g.lookAt(B);
    scene.add(g);
    const concrete = new THREE.MeshLambertMaterial({ color: 0x9aa0a6 });
    const darkConcrete = new THREE.MeshLambertMaterial({ color: 0x6c7176 });
    const W = tun.halfWidth, H = tun.height;
    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.9, H, len), darkConcrete);
      wall.position.set(sx * W, H / 2, len / 2);
      wall.receiveShadow = true;
      g.add(wall);
    }
    const ceil = new THREE.Mesh(new THREE.BoxGeometry(W * 2 + 1.8, 0.9, len), concrete);
    ceil.position.set(0, H + 0.35, len / 2);
    g.add(ceil);
    for (const zz of [0, len]) {
      for (const sx of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.8, H + 1.4, 1.8), concrete);
        pillar.position.set(sx * (W + 0.9), (H + 1.4) / 2, zz);
        g.add(pillar);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(W * 2 + 3.6, 1.8, 2.2), concrete);
      lintel.position.set(0, H + 1.5, zz);
      g.add(lintel);
    }
    // مصابيح داخل النفق
    const lampN = Math.max(3, Math.floor(len / 12));
    const lights = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.4, 0.18, 2.4), new THREE.MeshBasicMaterial({ color: 0xffe9b0 }), lampN);
    for (let i = 0; i < lampN; i++) {
      dm.position.set(0, H - 0.25, (i + 0.5) * (len / lampN));
      dm.rotation.set(0, 0, 0); dm.scale.set(1, 1, 1);
      dm.updateMatrix(); lights.setMatrixAt(i, dm.matrix);
    }
    lights.instanceMatrix.needsUpdate = true;
    g.add(lights);

    // مصادمات جدران النفق
    const Wc = tun.halfWidth + 0.45;
    if (tun.alongZ) {
      const z0 = Math.min(tun.az, tun.bz), z1 = Math.max(tun.az, tun.bz);
      tun.colliders.push(
        { minX: tun.ax - Wc - 1, maxX: tun.ax - Wc + 0.2, minZ: z0 - 1, maxZ: z1 + 1 },
        { minX: tun.ax + Wc - 0.2, maxX: tun.ax + Wc + 1, minZ: z0 - 1, maxZ: z1 + 1 }
      );
    } else {
      const x0 = Math.min(tun.ax, tun.bx), x1 = Math.max(tun.ax, tun.bx);
      tun.colliders.push(
        { minX: x0 - 1, maxX: x1 + 1, minZ: tun.az - Wc - 1, maxZ: tun.az - Wc + 0.2 },
        { minX: x0 - 1, maxX: x1 + 1, minZ: tun.az + Wc - 0.2, maxZ: tun.az + Wc + 1 }
      );
    }
  }

  // ---------- فهرس سريع للمسار ----------
  const isMountain = (x, z) => Math.max(Math.abs(x), Math.abs(z)) > cityHalf + 35;
  const BUCKET = 40;
  const buckets = new Map();
  const key = (bx, bz) => bx * 100003 + bz;
  samples.forEach((p, i) => {
    const bx = Math.floor(p.x / BUCKET), bz = Math.floor(p.z / BUCKET);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const k = key(bx + dx, bz + dz);
      let arr = buckets.get(k);
      if (!arr) { arr = []; buckets.set(k, arr); }
      arr.push(i);
    }
  });

  /** المسافة إلى مركز مسار الطريق الجبلي (لتفعيل القيادة فوق الإسفلت خارج المدينة) */
  function roadDistance(x, z) {
    if (!isMountain(x, z)) return Infinity;
    const arr = buckets.get(key(Math.floor(x / BUCKET), Math.floor(z / BUCKET)));
    if (!arr) return Infinity;
    let best = Infinity;
    for (let k = 0; k < arr.length; k++) {
      const p = samples[arr[k]];
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < best) best = d;
    }
    return best;
  }

  /** موضع سيارة NPC على الطريق الجبلي حسب الفهرس (بالحارة اليمنى) */
  function drivePos(i) {
    const idx = Math.round(clamp(i, 0, samples.length - 1));
    const p = samples[idx];
    if (!p) return { x: 0, y: 0, z: 0, yaw: 0 };
    const a = samples[Math.max(0, idx - 1)], b = samples[Math.min(samples.length - 1, idx + 1)];
    const tx = b.x - a.x, tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    const fx = tx / len, fz = tz / len;
    const rx = -fz, rz = fx;                    // يمين اتجاه السير
    const off = LANE - 0.8;
    const x = p.x + rx * off, z = p.z + rz * off;
    const y = inTunnelCorridor(x, z) ? 0.1 : surfaceHeightAt(x, z);
    return { x, y, z, yaw: Math.atan2(fx, fz) };
  }

  return { mesh: roadMesh, samples, length: L, roadDistance, drivePos, isMountain, tunnel: tun, roadHalf: ROAD_HALF };
}


// ---------- خريطة التضاريس الحقيقية (للخريطة المصغّرة/الكاملة) ----------
/** تُرسم مرة واحدة إلى Canvas وتُعرض في الخريطة: تلوين ارتفاع/انحدار/ماء */
export function createTerrainMapTexture(span = 7600, res = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const g = c.getContext('2d');
  const half = span / 2;
  const step = span / res;
  const img = g.createImageData(res, res);
  const d = img.data;
  const h0 = heightAt(0, 0);
  void h0;
  for (let py = 0; py < res; py++) {
    for (let px = 0; px < res; px++) {
      const x = -half + px * step;
      const z = -half + py * step;
      const h = heightAt(x, z);
      const e = 12;
      const sl = Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
      // تدرّج طبيعي: أخضر منخفض → أصفر → بني → رمادي صخري → أبيض ثلجي
      let r = 60, gg = 110, b = 52;
      const t1 = Math.min(1, h / 60);
      r = 60 + t1 * 40; gg = 110 - t1 * 20; b = 52 + t1 * 10;
      if (h > 45) {
        const t2 = Math.min(1, (h - 45) / 45);
        r = 100 - t2 * 10; gg = 90 + t2 * 8; b = 62 + t2 * 26;
      }
      if (h > 90) {
        const t3 = Math.min(1, (h - 90) / 45);
        r = 90 + t3 * 140; gg = 98 + t3 * 130; b = 88 + t3 * 125;
      }
      // انحدار → رمادي صخري أغمق
      const shade = 1 - Math.min(0.45, sl * 0.7);
      r *= shade; gg *= shade; b *= shade;
      // داخل المدينة: إسفلت/مبانٍ رمادي مزرق
      if (Math.max(Math.abs(x), Math.abs(z)) < cityHalf + 10) {
        r = 34; gg = 46; b = 60;
      }
      const i = (py * res + px) * 4;
      d[i] = Math.max(0, Math.min(255, r));
      d[i + 1] = Math.max(0, Math.min(255, gg));
      d[i + 2] = Math.max(0, Math.min(255, b));
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
