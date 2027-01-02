import * as THREE from 'three';
import { HALF, ROAD, roadPos, GRID } from './world.js';

const ROADS = Array.from({ length: GRID + 1 }, (_, i) => roadPos(i));

function buildCarMesh(color = 0xe63946, isPlayer = true) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color });
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x1b2a3d });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x181c22 });
  const tireMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
  const rimMat = new THREE.MeshLambertMaterial({ color: 0xc9d2da });

  // الهيكل
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.62, 4.4), bodyMat);
  body.position.y = 0.68;
  group.add(body);

  // المقصورة
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.56, 2.05), glassMat);
  cabin.position.set(0, 1.24, -0.2);
  group.add(cabin);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.1, 1.95), bodyMat);
  roof.position.set(0, 1.55, -0.2);
  group.add(roof);

  // غطاء محرك وصدامات
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.12, 1.1), bodyMat);
  hood.position.set(0, 1.03, 1.35);
  group.add(hood);
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.22, 0.2), darkMat);
  bumperF.position.set(0, 0.45, 2.22);
  group.add(bumperF);
  const bumperB = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.22, 0.2), darkMat);
  bumperB.position.set(0, 0.45, -2.22);
  group.add(bumperB);

  // مصابيح أمامية / خلفية
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0x8b1010 });
  const headlights = [], taillights = [];
  for (const sx of [-0.68, 0.68]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.08), headMat);
    h.position.set(sx, 0.8, 2.21); group.add(h); headlights.push(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.2, 0.08), tailMat);
    t.position.set(sx, 0.8, -2.21); group.add(t); taillights.push(t);
  }

  // أشعة المصابيح (تُظهر ليلاً فقط)
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff1b8, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide,
  });
  const beams = new THREE.Group();
  for (const sx of [-0.68, 0.68]) {
    const beam = new THREE.Mesh(new THREE.ConeGeometry(2.4, 18, 10, 1, true), beamMat);
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(sx, 0.6, 11);
    beams.add(beam);
  }
  beams.visible = false;
  group.add(beams);

  // العجلات
  const wheels = [];
  const steerPivots = [];
  const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.32, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.34, 8);
  rimGeo.rotateZ(Math.PI / 2);
  for (const [x, z, front] of [[-1.02, 1.42, true], [1.02, 1.42, true], [-1.02, -1.42, false], [1.02, -1.42, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.45, z);
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    pivot.add(tire, rim);
    group.add(pivot);
    wheels.push(pivot);
    if (front) steerPivots.push(pivot);
  }

  // ظل ناعم تحت السيارة
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 5.0),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  if (isPlayer) {
    group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  }
  return { group, wheels, steerPivots, tailMat, beams };
}

export class Car {
  constructor(scene, opts = {}) {
    this.isPlayer = !!opts.isPlayer;
    const parts = buildCarMesh(opts.color ?? 0xe63946, this.isPlayer);
    this.mesh = parts.group;
    this.wheels = parts.wheels;
    this.steerPivots = parts.steerPivots;
    this.tailMat = parts.tailMat;
    this.beams = parts.beams;
    scene.add(this.mesh);

    this.x = opts.x ?? 0;
    this.z = opts.z ?? 0;
    this.yaw = opts.yaw ?? 0;
    this.vx = 0;
    this.vz = 0;
    this.steer = 0;
    this.wheelSpin = 0;
    this.distance = 0;
    this.speedKmh = 0;
    this.body = null;
  }

  setPosition(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = 0; this.vz = 0;
    this.syncMesh();
  }

  setNight(on) { this.beams.visible = on; }

  update(dt, input, colliders) {
    const throttle = input.throttle || 0;
    const brake = input.brake || 0;
    const steerIn = input.steer || 0;
    const handbrake = !!input.handbrake;

    // هل نحن على الطريق؟
    let nearestRoadX = 1e9, nearestRoadZ = 1e9;
    for (let i = 0; i < ROADS.length; i++) {
      const dx = Math.abs(this.x - ROADS[i]);
      const dz = Math.abs(this.z - ROADS[i]);
      if (dx < nearestRoadX) nearestRoadX = dx;
      if (dz < nearestRoadZ) nearestRoadZ = dz;
    }
    const offroad = Math.min(nearestRoadX, nearestRoadZ) > ROAD / 2 + 1.5;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // الاتجاه الأمامي = (sin, cos)، اليمين = (cos, -sin)
    let vf = this.vx * sin + this.vz * cos;
    let vl = this.vx * cos - this.vz * sin;

    const maxSpeed = offroad ? 28 : 62;
    const accel = (offroad ? 15 : 25) * throttle;
    vf += accel * dt;
    if (brake > 0) {
      if (vf > 0.6) vf = Math.max(0, vf - 40 * brake * dt);
      else vf -= 16 * brake * dt; // رجوع للخلف
    }
    if (handbrake) vf *= Math.exp(-3.5 * dt);

    // سحب الهواء والاحتكاك
    vf -= (0.55 * vf + 0.012 * vf * Math.abs(vf)) * dt;
    vf = Math.max(-18, Math.min(maxSpeed, vf));
    if (Math.abs(vf) < 0.05 && throttle === 0 && brake === 0) vf = 0;

    // التوجيه
    this.steer += (steerIn - this.steer) * Math.min(1, dt * 10);
    const speedFactor = Math.min(1, Math.abs(vf) / 9);
    const turnRate = 2.15 * speedFactor * (vf >= 0 ? 1 : -1) * (offroad ? 0.85 : 1);
    this.yaw += this.steer * turnRate * dt;

    // انزلاق جانبي ( drift )
    const grip = handbrake ? 2.0 : (offroad ? 5.0 : 9.0);
    vl *= Math.exp(-grip * dt);
    vl = Math.max(-20, Math.min(20, vl));

    const nsin = Math.sin(this.yaw), ncos = Math.cos(this.yaw);
    this.vx = nsin * vf + ncos * vl;
    this.vz = ncos * vf - nsin * vl;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.distance += Math.hypot(this.vx, this.vz) * dt;

    // حدود العالم
    const lim = HALF - 3;
    if (this.x < -lim) { this.x = -lim; this.vx = Math.abs(this.vx) * 0.2; }
    if (this.x > lim) { this.x = lim; this.vx = -Math.abs(this.vx) * 0.2; }
    if (this.z < -lim) { this.z = -lim; this.vz = Math.abs(this.vz) * 0.2; }
    if (this.z > lim) { this.z = lim; this.vz = -Math.abs(this.vz) * 0.2; }

    // تصادم مع المباني
    if (colliders) this.resolveCollisions(colliders);

    // تحديث الشكل
    this.syncMesh(dt, throttle, brake, vf);
    this.speedKmh = Math.round(Math.abs(vf) * 3.6);
    return { speedKmh: this.speedKmh, offroad, vf };
  }

  resolveCollisions(colliders) {
    const r = 1.55;
    for (let k = 0; k < colliders.length; k++) {
      const b = colliders[k];
      if (this.x < b.minX - r || this.x > b.maxX + r || this.z < b.minZ - r || this.z > b.maxZ + r) continue;
      const cx = Math.max(b.minX, Math.min(b.maxX, this.x));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, this.z));
      let dx = this.x - cx, dz = this.z - cz;
      let dist = Math.hypot(dx, dz);
      if (dist >= r) continue;
      if (dist < 0.0001) {
        // داخل الصندوق: ادفع نحو أقرب وجه
        const left = this.x - b.minX, right = b.maxX - this.x;
        const back = this.z - b.minZ, front = b.maxZ - this.z;
        const m = Math.min(left, right, back, front);
        if (m === left) { dx = -1; dz = 0; } else if (m === right) { dx = 1; dz = 0; }
        else if (m === back) { dx = 0; dz = -1; } else { dx = 0; dz = 1; }
        dist = 0;
      } else { dx /= dist; dz /= dist; }
      const push = r - dist;
      this.x += dx * push;
      this.z += dz * push;
      const vn = this.vx * dx + this.vz * dz;
      if (vn < 0) {
        this.vx -= vn * dx * 1.25;
        this.vz -= vn * dz * 1.25;
        this.vx *= 0.75; this.vz *= 0.75;
      }
    }
  }

  syncMesh(dt = 0, throttle = 0, brake = 0, vf = 0) {
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = this.yaw;
    // ميلان بسيط عند التسارع/الانعطاف
    this.mesh.rotation.z = -this.steer * Math.min(0.09, Math.abs(vf) * 0.002);
    this.mesh.rotation.x = (brake ? 0.025 : -throttle * 0.02);
    this.wheelSpin += vf * dt / 0.45;
    for (const w of this.wheels) w.rotation.x = this.wheelSpin;
    for (const p of this.steerPivots) p.rotation.y = this.steer * 0.48;
    this.tailMat.color.setHex(brake > 0 ? 0xff2222 : 0x8b1010);
  }
}
