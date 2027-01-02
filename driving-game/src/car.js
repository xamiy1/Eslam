import { createCarModel } from './carModel.js';
import { HALF, ROAD, roadPos, GRID } from './world.js';
import { surfaceHeightAt, slopeAt, heightAt } from './terrain.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// نصف قطر خريطة المدينة على المحور: نستخدم المسافة إلى أقرب حافة شبكة طرق
const GEAR_RATIOS = [3.5, 2.25, 1.55, 1.12, 0.85];


// ---------- فهرس شبكي للمصادمات ----------
function buildColliderGrid(colliders) {
  const CELL = 60;
  const map = new Map();
  const key = (ix, iz) => ix * 100003 + iz;
  for (const b of colliders) {
    const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL);
    const z0 = Math.floor(b.minZ / CELL), z1 = Math.floor(b.maxZ / CELL);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = key(ix, iz);
      let arr = map.get(k);
      if (!arr) { arr = []; map.set(k, arr); }
      arr.push(b);
    }
  }
  const seen = new Set();
  return {
    query(x, z, r) {
      const out = [];
      const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
      const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
      seen.clear();
      for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
        const arr = map.get(key(ix, iz));
        if (!arr) continue;
        for (const b of arr) {
          if (seen.has(b)) continue;
          seen.add(b);
          out.push(b);
        }
      }
      return out;
    },
  };
}

export class Car {
  constructor(scene, opts = {}) {
    this.isPlayer = !!opts.isPlayer;
    this.type = opts.type || 'sedan';
    this.parts = createCarModel(opts.color ?? 0xe63946, this.type);
    this.mesh = this.parts.group;
    scene.add(this.mesh);

    this.x = opts.x ?? 0;
    this.y = 0;
    this.z = opts.z ?? 0;
    this.yaw = opts.yaw ?? 0;
    this.vx = 0;
    this.vz = 0;
    this.steer = 0;
    this.wheelSpin = 0;
    this.distance = 0;
    this.speedKmh = 0;
    this.rpm = 0;
    this.gear = 1;
    this.slip = 0;
    this.offroad = false;
    this.paved = true;
    this.braking = false;
    this.impact = 0;
    this.signal = 0;
    this.signalPhase = 0;
    this.signalMat = this.parts.signalMat;
    this.roll = 0;
    this.pitch = 0;
    this.steerAngle = 0;
    this.yawRate = 0;
    this.world = opts.world || null;
    this.airTime = 0;
    this.vy = 0;
  }

  setPosition(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.y = surfaceHeightAt(x, z);
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.gear = 1; this.rpm = 0.15; this.steer = 0; this.steerAngle = 0; this.yawRate = 0;
    this.syncMesh(0, 0, 0, 0);
  }

  /** تغيير شكل/لون السيارة (من شاشة الاختيار) */
  changeModel(color, type) {
    if (type) this.type = type;
    const scene = this.mesh.parent;
    if (scene) scene.remove(this.mesh);
    const keepX = this.x, keepZ = this.z, keepYaw = this.yaw;
    // حرّر مواد الموديل القديم الفريدة (الأشكال مشتركة ومخزّنة فلا تُحرَّر)
    try {
      const old = this.parts;
      old.tailMat.dispose(); old.headMat.dispose();
      old.signalLMat.dispose(); old.signalRMat.dispose();
      old.bodyGroup.traverse((o) => {
        if (o.isMesh && o.material && o.material.userData?.perCar) o.material.dispose();
      });
    } catch (e) { /* ignore */ }
    this.parts = createCarModel(color, this.type);
    this.mesh = this.parts.group;
    this.signalMat = this.parts.signalMat;
    if (scene) scene.add(this.mesh);
    this.x = keepX; this.z = keepZ; this.yaw = keepYaw;
    this.syncMesh(0, 0, 0, 0);
  }

  setNight(on) {
    this.parts.beamGroup.visible = on;
    this.parts.headMat.emissiveIntensity = on ? 2.2 : 0.4;
  }

  /** هل نحن فوق سطح مبلّط (طرق المدينة، الجسر، أو الطريق الجبلي)؟ */
  checkPaved() {
    // داخل المدينة: قريب من أي خط طريق (شبكة CELL ثابتة 88م)
    if (Math.abs(this.x) < HALF + 16 && Math.abs(this.z) < HALF + 16) {
      const cell = 88;
      const rx = Math.abs(this.x - (Math.round((this.x + HALF) / cell) * cell - HALF));
      const rz = Math.abs(this.z - (Math.round((this.z + HALF) / cell) * cell - HALF));
      if (rx < ROAD / 2 + 1.5 || rz < ROAD / 2 + 1.5) return true;
    }
    // الطريق الجبلي (خارج المدينة)
    const mr = this.world?.mountainRoad;
    if (mr && mr.roadDistance(this.x, this.z) < (mr.roadHalf ?? 5.4)) return true;
    return false;
  }

  /** تحديث الفيزياء + العجلات + التعليق */
  update(dt, input, colliders) {
    const throttle = input.throttle || 0;
    const brake = input.brake || 0;
    const steerIn = input.steer || 0;
    const handbrake = !!input.handbrake;

    this.paved = this.checkPaved();
    this.offroad = !this.paved;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let vf = this.vx * sin + this.vz * cos;
    let vl = this.vx * cos - this.vz * sin;
    const prevVf = vf;

    // ناقل حركة أوتوماتيكي بـ 5 سرعات
    const wheelR = this.parts.wheelRadius;
    const wheelRps = Math.abs(vf) / (2 * Math.PI * wheelR);
    if (vf >= -0.5) {
      if (this.gear < GEAR_RATIOS.length && wheelRps * GEAR_RATIOS[this.gear - 1] > 13.5) this.gear++;
      else if (this.gear > 1 && wheelRps * GEAR_RATIOS[this.gear - 2] < 5.5) this.gear--;
    } else this.gear = 0;
    const ratio = this.gear > 0 ? GEAR_RATIOS[this.gear - 1] : 3.2;
    this.rpm = Math.min(1, 0.12 + wheelRps * ratio / 22 + throttle * 0.14);

    const torque = 0.65 + 0.55 * Math.sin(Math.min(1, this.rpm) * Math.PI * 0.85);
    const engineAccel = (this.offroad ? 10 : 20) * torque * ratio / 2.0;
    vf += throttle * engineAccel * dt;

    this.braking = false;
    if (brake > 0) {
      if (vf > 0.7) { vf = Math.max(0, vf - 38 * brake * dt); this.braking = true; }
      else if (vf > -0.3) {
        this.reverseHold = (this.reverseHold || 0) + dt;
        if (this.reverseHold > 0.6) vf -= 9 * brake * dt;
        this.braking = true;
      } else vf -= 9 * brake * dt;
    } else this.reverseHold = 0;
    if (handbrake) { vf *= Math.exp(-4.0 * dt); this.braking = true; }

    // مقاومة الهواء + احتكاك التدحرج (يزيد على العشب/التراب)
    const roll = this.offroad ? 0.9 : 0.45;
    vf -= (roll * vf + 0.0095 * vf * Math.abs(vf)) * dt;
    const maxSpeed = this.offroad ? 27 : (this.type === 'sports' ? 76 : 62);
    vf = Math.max(-11, Math.min(maxSpeed, vf));
    if (Math.abs(vf) < 0.04 && throttle === 0 && brake === 0) vf = 0;

    // التوجيه
    const steerRate = 8.5;
    this.steer += (steerIn - this.steer) * Math.min(1, dt * steerRate);
    const speedKmhNow = Math.abs(vf) * 3.6;
    this.steerAngle = this.steer * 0.52 / (1 + speedKmhNow * 0.042);
    const speedFactor = Math.min(1, Math.abs(vf) / 5);
    let yawRate = (vf * Math.tan(this.steerAngle) / 2.84) * speedFactor * (this.offroad ? 0.82 : 1);
    const gripMax = this.offroad ? 6.5 : (handbrake ? 13 : 9.5);
    const yawCap = Math.abs(vf) > 1.2 ? gripMax / Math.abs(vf) : 99;
    const excess = Math.max(0, Math.abs(yawRate) - yawCap);
    if (excess > 0) yawRate = Math.sign(yawRate) * yawCap;
    const understeer = excess / 0.6;
    this.yaw += yawRate * dt;
    this.yawRate = yawRate;

    // تماسك الإطارات + انزلاق
    const grip = handbrake ? 1.8 : (this.offroad ? 4.2 : 8.5);
    vl *= Math.exp(-grip * dt);
    vl = Math.max(-22, Math.min(22, vl));
    this.slip = Math.min(1, Math.max(understeer, Math.abs(vl) / 9));

    const nsin = Math.sin(this.yaw), ncos = Math.cos(this.yaw);
    this.vx = nsin * vf + ncos * vl;
    this.vz = ncos * vf - nsin * vl;

    // ---------- التضاريس: ارتفاع وميلان السيارة ----------
    const nx = this.x + this.vx * dt;
    const nz = this.z + this.vz * dt;
    const groundNow = surfaceHeightAt(this.x, this.z);
    const groundNext = surfaceHeightAt(nx, nz);
    const climb = (groundNext - groundNow) / Math.max(dt, 0.001);
    // صعود حاد يبطئ السيارة (الجاذبية على المنحدر)
    if (climb > 1.5) vf *= Math.max(0.55, 1 - (climb - 1.5) * 0.03 * dt * 60);
    const stepLimit = 1.2;
    if (groundNext - groundNow > stepLimit && Math.hypot(this.vx, this.vz) > 1) {
      // جدار/صخرة: توقف
      this.vx *= 0.25; this.vz *= 0.25;
      this.impact = Math.min(1, this.impact + 0.35);
      this.x -= this.vx * dt * 0.5;
    }
    this.x = nx;
    this.z = nz;
    this.distance += Math.hypot(this.vx, this.vz) * dt;

    // حدود العالم
    const lim = 3800;
    if (this.x < -lim) { this.x = -lim; this.vx = Math.abs(this.vx) * 0.2; }
    if (this.x > lim) { this.x = lim; this.vx = -Math.abs(this.vx) * 0.2; }
    if (this.z < -lim) { this.z = -lim; this.vz = Math.abs(this.vz) * 0.2; }
    if (this.z > lim) { this.z = lim; this.vz = -Math.abs(this.vz) * 0.2; }

    // الجاذبية: نسقط السيارة نحو سطح الأرض (مع قفزة بسيطة)
    const ground = surfaceHeightAt(this.x, this.z);
    if (this.y > ground + 0.05) {
      this.vy -= 22 * dt;
      this.y += this.vy * dt;
      this.airTime += dt;
      if (this.y <= ground) { this.y = ground; this.vy = 0; if (this.airTime > 0.5) this.impact = Math.min(1, this.impact + 0.2); this.airTime = 0; }
    } else {
      this.y = ground;
      this.vy = 0;
      this.airTime = 0;
    }

    if (colliders) this.resolveCollisions(colliders);

    const slope = slopeAt(this.x, this.z, 2.2);
    this.syncMesh(dt, throttle, brake, vf, (vf - prevVf) / Math.max(dt, 0.001), slope);
    this.speedKmh = Math.round(Math.abs(vf) * 3.6);
    this.impact *= Math.exp(-8 * dt);
    return { speedKmh: this.speedKmh, offroad: this.offroad, vf, slip: this.slip, rpm: this.rpm, gear: this.gear };
  }

  resolveCollisions(colliders) {
    const r = this.parts.width * 0.72;
    // فهرس شبكي للمصادمات (مرة واحدة) — يقلّل الفحص من آلاف إلى عدد قليل لكل إطار
    let grid = Car._colliderGrid;
    if (!grid) grid = Car._colliderGrid = buildColliderGrid(colliders);
    const nearby = grid.query(this.x, this.z, r + 2);
    for (let k = 0; k < nearby.length; k++) {
      const b = nearby[k];
      if (this.x < b.minX - r || this.x > b.maxX + r || this.z < b.minZ - r || this.z > b.maxZ + r) continue;
      // المصادمات المنخفضة (حواجز) تتجاهلها السيارة إذا كانت تحلّق فوقها
      if (b.low && this.y > 1.6) continue;
      const cx = Math.max(b.minX, Math.min(b.maxX, this.x));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, this.z));
      let dx = this.x - cx, dz = this.z - cz;
      let dist = Math.hypot(dx, dz);
      if (dist >= r) continue;
      if (dist < 0.0001) {
        const m = Math.min(this.x - b.minX, b.maxX - this.x, this.z - b.minZ, b.maxZ - this.z);
        if (m === this.x - b.minX) { dx = -1; dz = 0; }
        else if (m === b.maxX - this.x) { dx = 1; dz = 0; }
        else if (m === this.z - b.minZ) { dx = 0; dz = -1; }
        else { dx = 0; dz = 1; }
        dist = 0;
      } else { dx /= dist; dz /= dist; }
      const push = r - dist;
      this.x += dx * push;
      this.z += dz * push;
      const vn = this.vx * dx + this.vz * dz;
      if (vn < 0) {
        this.impact = Math.min(1, this.impact + Math.abs(vn) / 20);
        this.vx -= vn * dx * 1.2;
        this.vz -= vn * dz * 1.2;
        this.vx *= 0.7; this.vz *= 0.7;
        this.yaw += (Math.random() - 0.5) * Math.abs(vn) * 0.012;
      }
    }
  }

  syncMesh(dt, throttle = 0, brake = 0, vf = 0, accel = 0, slope = null) {
    const P = this.parts;
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.order = 'YXZ';
    // محاذاة السيارة لميلان الأرض (pitch/roll من التضاريس)
    let terrPitch = 0, terrRoll = 0;
    if (slope) {
      const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
      // الميل على المحور الأمامي/الخلفي للمركبة
      const alongF = slope.dx * sinY + slope.dz * cosY;
      const alongR = slope.dx * cosY - slope.dz * sinY;
      terrPitch = -Math.atan(alongF);
      terrRoll = Math.atan(alongR);
    }
    this.mesh.rotation.set(terrPitch, this.yaw, terrRoll);

    // ميلان الهيكل (Roll / Pitch) حسب التسارع الجانبي والطولي
    const latG = clamp(this.yawRate * vf / 9.81, -1.1, 1.1);
    const targetRoll = clamp(latG * 0.075, -0.085, 0.085);
    const targetPitch = clamp(-accel * 0.0022, -0.05, 0.05);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 8);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 8);
    P.bodyGroup.rotation.z = this.roll;
    P.bodyGroup.rotation.x = this.pitch;

    // دوران العجلات + توجيه Ackermann
    this.wheelSpin += vf * dt / P.wheelRadius;
    const baseSteer = this.steerAngle;
    for (const w of P.wheels) {
      w.wheel.rotation.x = this.wheelSpin;
      if (w.front) {
        const ack = w.side * this.steer > 0 ? 1.18 : 0.86;
        w.pivot.rotation.y = baseSteer * ack;
      }
      w.pivot.position.y = w.baseY + (w.front ? -this.pitch : this.pitch) * 1.2
        + (w.side * this.roll * 0.8);
    }

    P.tailMat.emissiveIntensity = this.braking ? 2.6 : 0.5;
    P.tailMat.color.setHex(this.braking ? 0xff2020 : 0xaa1111);

    if (this.signal !== 0) {
      this.signalPhase += dt * 6.5;
      const on = Math.sin(this.signalPhase) > 0 ? 2.6 : 0;
      // إشارة اليسار واليمين منفصلتان الآن
      P.signalLMat.emissiveIntensity = this.signal < 0 ? on : 0;
      P.signalRMat.emissiveIntensity = this.signal > 0 ? on : 0;
    } else {
      P.signalLMat.emissiveIntensity = 0;
      P.signalRMat.emissiveIntensity = 0;
    }
  }
}
