import * as THREE from 'three';
import { createCarModel } from './carModel.js';
import { HALF, ROAD, roadPos, GRID } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const ROADS = Array.from({ length: GRID + 1 }, (_, i) => roadPos(i));
const GEAR_RATIOS = [3.5, 2.25, 1.55, 1.12, 0.85];

export class Car {
  constructor(scene, opts = {}) {
    this.isPlayer = !!opts.isPlayer;
    this.type = opts.type || 'sedan';
    this.parts = createCarModel(opts.color ?? 0xe63946, this.type);
    this.mesh = this.parts.group;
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
    this.rpm = 0;
    this.gear = 1;
    this.slip = 0;
    this.offroad = false;
    this.braking = false;
    this.impact = 0; // للاهتزاز عند التصادم
    this.signal = 0; // -1 يسار، +1 يمين، 0 لا شيء
    this.signalPhase = 0;
    this.signalMat = this.parts.signalMat;
    this.roll = 0;
    this.pitch = 0;
    this.steerAngle = 0;
    this.yawRate = 0;
  }

  setPosition(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = 0; this.vz = 0;
    this.gear = 1; this.rpm = 0.15; this.steer = 0; this.steerAngle = 0; this.yawRate = 0;
    this.syncMesh(0, 0, 0, 0);
  }

  setNight(on) {
    this.parts.beamGroup.visible = on;
    this.parts.headMat.emissiveIntensity = on ? 2.2 : 0.4;
  }

  /** تحديث الفيزياء + العجلات + التعليق */
  update(dt, input, colliders) {
    const throttle = input.throttle || 0;
    const brake = input.brake || 0;
    const steerIn = input.steer || 0;
    const handbrake = !!input.handbrake;

    // الكشف عن الطريق
    let nearestRoadX = 1e9, nearestRoadZ = 1e9;
    for (let i = 0; i < ROADS.length; i++) {
      const dx = Math.abs(this.x - ROADS[i]);
      const dz = Math.abs(this.z - ROADS[i]);
      if (dx < nearestRoadX) nearestRoadX = dx;
      if (dz < nearestRoadZ) nearestRoadZ = dz;
    }
    this.offroad = Math.min(nearestRoadX, nearestRoadZ) > ROAD / 2 + 1.2;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let vf = this.vx * sin + this.vz * cos;   // سرعة أمامية
    let vl = this.vx * cos - this.vz * sin;   // سرعة جانبية (انزلاق)
    const prevVf = vf;

    // ناقل حركة أوتوماتيكي بـ 5 سرعات
    const wheelR = this.parts.wheelRadius;
    const wheelRps = Math.abs(vf) / (2 * Math.PI * wheelR);
    if (vf >= -0.5) {
      if (this.gear < GEAR_RATIOS.length && wheelRps * GEAR_RATIOS[this.gear - 1] > 13.5) this.gear++;
      else if (this.gear > 1 && wheelRps * GEAR_RATIOS[this.gear - 2] < 5.5) this.gear--;
    } else this.gear = 0; // R
    const ratio = this.gear > 0 ? GEAR_RATIOS[this.gear - 1] : 3.2;
    this.rpm = Math.min(1, 0.12 + wheelRps * ratio / 22 + throttle * 0.14);

    // عزم المحرك: أفضل في المدى المتوسط، يتراجع عند أعلى دوران
    const torque = 0.65 + 0.55 * Math.sin(Math.min(1, this.rpm) * Math.PI * 0.85);
    const engineAccel = (this.offroad ? 10 : 20) * torque * ratio / 2.0;
    vf += throttle * engineAccel * dt;

    // الفرامل والرجوع
    this.braking = false;
    if (brake > 0) {
      if (vf > 0.7) { vf = Math.max(0, vf - 38 * brake * dt); this.braking = true; }
      else if (vf > -0.3) { this.reverseHold = (this.reverseHold || 0) + dt; if (this.reverseHold > 0.6) vf -= 9 * brake * dt; this.braking = true; }
      else vf -= 9 * brake * dt;
    } else this.reverseHold = 0;
    if (handbrake) { vf *= Math.exp(-4.0 * dt); this.braking = true; }

    // مقاومة الهواء + احتكاك التدحرج
    vf -= (0.45 * vf + 0.0095 * vf * Math.abs(vf)) * dt;
    const maxSpeed = this.offroad ? 26 : (this.type === 'sports' ? 70 : 58);
    vf = Math.max(-11, Math.min(maxSpeed, vf));
    if (Math.abs(vf) < 0.04 && throttle === 0 && brake === 0) vf = 0;

    // التوجيه: في السرعات العالية تقل زاوية الإطارات وتصبح الاستجابة أكثر هدوءاً
    const steerRate = 8.5;
    this.steer += (steerIn - this.steer) * Math.min(1, dt * steerRate);
    const speedKmhNow = Math.abs(vf) * 3.6;
    this.steerAngle = this.steer * 0.52 / (1 + speedKmhNow * 0.042);
    // نموذج دراجة: معدل الدوران = السرعة × tan(زاوية التوجيه) ÷ قاعدة العجلات (2.84م)
    const speedFactor = Math.min(1, Math.abs(vf) / 5);
    let yawRate = (vf * Math.tan(this.steerAngle) / 2.84) * speedFactor
      * (this.offroad ? 0.82 : 1);
    // حدّ التماسك: لا يمكن تجاوز تسارع جانبي ~9.5 م/ث² على الإسفلت (تظهر كـ understeer)
    const gripMax = this.offroad ? 6.0 : (handbrake ? 13 : 9.5);
    const yawCap = Math.abs(vf) > 1.2 ? gripMax / Math.abs(vf) : 99;
    const excess = Math.max(0, Math.abs(yawRate) - yawCap);
    if (excess > 0) yawRate = Math.sign(yawRate) * yawCap;
    const understeer = excess / 0.6;
    this.yaw += yawRate * dt;
    this.yawRate = yawRate;

    // تماسك الإطارات + انزلاق
    const grip = handbrake ? 1.8 : (this.offroad ? 4.5 : 8.5);
    vl *= Math.exp(-grip * dt);
    vl = Math.max(-22, Math.min(22, vl));
    this.slip = Math.min(1, Math.max(understeer, Math.abs(vl) / 9));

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

    if (colliders) this.resolveCollisions(colliders);

    this.syncMesh(dt, throttle, brake, vf, (vf - prevVf) / Math.max(dt, 0.001));
    this.speedKmh = Math.round(Math.abs(vf) * 3.6);
    this.impact *= Math.exp(-8 * dt);
    return { speedKmh: this.speedKmh, offroad: this.offroad, vf, slip: this.slip, rpm: this.rpm, gear: this.gear };
  }

  resolveCollisions(colliders) {
    const r = this.parts.width * 0.72;
    for (let k = 0; k < colliders.length; k++) {
      const b = colliders[k];
      if (this.x < b.minX - r || this.x > b.maxX + r || this.z < b.minZ - r || this.z > b.maxZ + r) continue;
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

  syncMesh(dt, throttle = 0, brake = 0, vf = 0, accel = 0) {
    const P = this.parts;
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = this.yaw;

    // ميلان الهيكل (Roll / Pitch) حسب التسارع الجانبي والطولي
    const latG = clamp(this.yawRate * vf / 9.81, -1.1, 1.1);
    const targetRoll = clamp(latG * 0.075, -0.085, 0.085);
    const targetPitch = clamp(-accel * 0.0022, -0.05, 0.05);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 8);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 8);
    P.bodyGroup.rotation.z = this.roll;
    P.bodyGroup.rotation.x = this.pitch;

    // دوران العجلات بمعدل السرعة الحقيقية + زاوية توجيه Ackermann
    this.wheelSpin += vf * dt / P.wheelRadius;
    const baseSteer = this.steerAngle;
    for (const w of P.wheels) {
      w.wheel.rotation.x = this.wheelSpin;
      if (w.front) {
        // العجلة الداخلية في المنعطف تدور أكثر قليلاً
        const ack = w.side * this.steer > 0 ? 1.18 : 0.86;
        w.pivot.rotation.y = baseSteer * ack;
      }
      // تعليق: العجلات تبقى ملامسة للأرض بينما يميل الهيكل
      w.pivot.position.y = w.baseY + (w.front ? -this.pitch : this.pitch) * 1.2
        + (w.side * this.roll * 0.8);
    }

    // أضواء الفرامل
    P.tailMat.emissiveIntensity = this.braking ? 2.6 : 0.5;
    P.tailMat.color.setHex(this.braking ? 0xff2020 : 0xaa1111);

    // إشارات الانعطاف (لامضة): اليسار أو اليمين حسب الاتجاه
    if (this.signal !== 0) {
      this.signalPhase += dt * 6.5;
      const on = Math.sin(this.signalPhase) > 0 ? 2.6 : 0;
      P.signalMat.emissiveIntensity = on;
    } else {
      P.signalMat.emissiveIntensity = 0;
    }
  }
}
