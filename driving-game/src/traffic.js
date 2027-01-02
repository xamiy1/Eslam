import { Car } from './car.js';
import { GRID, ROAD, HALF, roadPos } from './world.js';

const COLORS = [0x2b8a3e, 0xf08c00, 0x3b5bdb, 0xf2b705, 0x868e96, 0xf06595, 0x15aabf, 0xfa5252, 0xe9ecef, 0x495057];
const TYPES = ['sedan', 'sedan', 'suv', 'sedan', 'van', 'sedan', 'sports', 'suv'];
const LANE = 4.4;     // إزاحة مركز المسار عن منتصف الطريق (السير من اليمين)
const TURN_R = 4.4;   // نصف قطر قوس الانعطاف
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// اتجاهات: 0 = +z, 1 = +x, 2 = -z, 3 = -x
const FWD = [{ x: 0, z: 1 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 0 }];
const RIGHT = [{ x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 0 }, { x: 0, z: 1 }];
const YAW = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const headingOf = (axis, dir) => (axis === 'z' ? (dir > 0 ? 0 : 2) : (dir > 0 ? 1 : 3));
const axisOf = (h) => (h % 2 === 0 ? 'z' : 'x');
const dirOf = (h) => (h === 0 || h === 1 ? 1 : -1);
const dot = (a, b) => a.x * b.x + a.z * b.z;

function angleLerp(cur, target, k) {
  const d = ((target - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return cur + d * k;
}

/**
 * حركة سيارات المدينة بشكل واقعي:
 * - التزام بالمسار الأيمن ودوران العجلات طبقاً للسرعة الفعلية
 * - احترام إشارات المرور (توقف عند الأحمر، تسارع عند الأخضر)
 * - انعطاف يمين/يسار بقوس دائري مع إشارة انعطاف
 * - الفرملة خلف السيارات الأبطأ، وتفادي اللاعب
 * - لا تخرج عن الخريطة: تنعطف عند الحواف
 */
export class Traffic {
  constructor(scene, count = 14, world = null) {
    this.scene = scene;
    this.world = world;
    this.cars = [];
    this.meta = { world };
    for (let i = 0; i < count; i++) this.spawn(i);
    this.spawnMountainCars(world);
  }

  /** سيارات تعبر الطريق الجبلي والملتوي (مع إمكانية المرور داخل النفق) */
  spawnMountainCars(world) {
    const mr = world?.mountainRoad;
    if (!mr || !mr.samples?.length) return;
    const n = 4;
    for (let k = 0; k < n; k++) {
      const car = new Car(this.scene, {
        color: COLORS[(k * 3) % COLORS.length],
        type: TYPES[(k * 2) % TYPES.length],
        isPlayer: false,
      });
      car.traffic = {
        mountain: true,
        idx: Math.floor((k + 0.5) / n * mr.samples.length),
        dir: k % 2 === 0 ? 1 : -1,
        cur: 9, cruise: 11 + k,
        braking: false, signal: 0,
        axis: 'x', line: 0, pos: 0, path: null, pathIdx: 0, pending: null, decided: -1, pause: 0, stuck: 0,
      };
      this.cars.push(car);
    }
  }

  spawn(i) {
    const axis = i % 2 === 0 ? 'z' : 'x';
    const line = 1 + Math.floor(Math.random() * (GRID - 1));
    const dir = Math.random() > 0.5 ? 1 : -1;
    let pos = -HALF + 40 + Math.random() * (HALF * 2 - 80);
    // تجنّب البدء متراكبين مع سيارة أخرى في نفس المسار
    for (let tries = 0; tries < 12; tries++) {
      let clash = false;
      for (const o of this.cars) {
        if (o.traffic.axis === axis && o.traffic.line === line && o.traffic.dir === dir
          && Math.abs(o.traffic.pos - pos) < 16) { clash = true; break; }
      }
      if (!clash) break;
      pos = -HALF + 40 + Math.random() * (HALF * 2 - 80);
    }
    const car = new Car(this.scene, {
      color: COLORS[i % COLORS.length],
      type: TYPES[i % TYPES.length],
      isPlayer: false,
    });
    car.traffic = {
      axis, line, dir, pos,
      cruise: 9 + Math.random() * 7,
      cur: 8 + Math.random() * 4,
      path: null,
      pathIdx: 0,
      pending: null,
      decided: -1,
      braking: false,
      pause: 0,
      stuck: 0,
      signal: 0,
    };
    const w = this.laneToWorld(car.traffic);
    car.x = w.x; car.z = w.z;
    car.yaw = YAW[headingOf(axis, dir)];
    car.syncMesh(0, 0, 0, 0, 0);
    this.cars.push(car);
  }

  laneToWorld(t) {
    const rp = roadPos(t.line);
    if (t.axis === 'z') return { x: rp + t.dir * LANE, z: t.pos };
    return { x: t.pos, z: rp - t.dir * LANE };
  }

  /** أقرب تقاطع أمام السيارة على طريقها الحالي */
  nextIntersection(t) {
    let bestG = null, bestD = 1e9;
    for (let g = 0; g <= GRID; g++) {
      const d = (roadPos(g) - t.pos) * t.dir;
      if (d > -ROAD / 2 - 1 && d < bestD) { bestD = d; bestG = g; }
    }
    return { g: bestG, d: bestD };
  }

  signalFor(t, g) {
    if (!this.world) return 'green';
    const gi = t.axis === 'z' ? t.line : g;
    const gj = t.axis === 'z' ? g : t.line;
    return this.world.signalState(t.axis, gi, gj);
  }

  /** بدء الانعطاف بقوس ربع دائرة نحو الاتجاه الجديد */
  startTurn(t, g, newHeading) {
    const C = {
      x: roadPos(t.axis === 'z' ? t.line : g),
      z: roadPos(t.axis === 'z' ? g : t.line),
    };
    const h0 = headingOf(t.axis, t.dir);
    const f0 = FWD[h0], r0 = RIGHT[h0];
    const f1 = FWD[newHeading], r1 = RIGHT[newHeading];
    const rightTurn = ((newHeading - h0 + 4) % 4) === 1;
    const s = rightTurn ? 1 : -1;
    const R = TURN_R;
    const coef = LANE + s * R;
    const O = { x: C.x + coef * (r0.x + r1.x), z: C.z + coef * (r0.z + r1.z) };
    const T0 = {
      x: C.x + r0.x * LANE + f0.x * coef * dot(r1, f0),
      z: C.z + r0.z * LANE + f0.z * coef * dot(r1, f0),
    };
    const T1 = {
      x: C.x + r1.x * LANE + f1.x * coef * dot(r0, f1),
      z: C.z + r1.z * LANE + f1.z * coef * dot(r0, f1),
    };
    const a0 = Math.atan2(T0.z - O.z, T0.x - O.x);
    const a1 = Math.atan2(T1.z - O.z, T1.x - O.x);
    const delta = ((a1 - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const steps = 8;
    const pts = [{ x: T0.x, z: T0.z }];
    for (let i = 1; i <= steps; i++) {
      const a = a0 + delta * (i / steps);
      pts.push({ x: O.x + Math.cos(a) * R, z: O.z + Math.sin(a) * R });
    }
    const EXT = 12;
    pts.push({ x: T1.x + f1.x * EXT, z: T1.z + f1.z * EXT });
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      pts[i].yaw = Math.atan2(b.x - a.x, b.z - a.z);
    }
    t.path = pts;
    t.pathIdx = 0;
    t.pending = {
      axis: axisOf(newHeading), dir: dirOf(newHeading), line: g,
      pos: axisOf(newHeading) === 'z' ? T1.z + f1.z * EXT : T1.x + f1.x * EXT,
    };
    t.signal = rightTurn ? 1 : -1;
    t.decided = g;
  }

  /** قرار الانعطاف عند تقاطع: مباشرة أو يمين/يسار */
  chooseTurn(t, g, force = false) {
    const h0 = headingOf(t.axis, t.dir);
    const atEdge = (g === 0 && t.dir < 0) || (g === GRID && t.dir > 0);
    const r = Math.random();
    if (atEdge || force || r < 0.36) {
      const rightFirst = Math.random() < 0.62;
      const opts = rightFirst ? [1, 3] : [3, 1];
      for (const turn of opts) {
        const nh = (h0 + turn) % 4;
        this.startTurn(t, g, nh);
        return;
      }
    }
    t.decided = g; // المتابعة مباشرة
  }

  setNight(on) { for (const c of this.cars) c.setNight(on); }

  /** المسافة إلى السيارة التالية في نفس المسار */
  gapAhead(car) {
    const t = car.traffic;
    let best = 1e9;
    for (const o of this.cars) {
      if (o === car) continue;
      const ot = o.traffic;
      if (ot.path || ot.axis !== t.axis || ot.line !== t.line || ot.dir !== t.dir) continue;
      const d = (ot.pos - t.pos) * t.dir;
      if (d > 0.5 && d < best) best = d;
    }
    return best;
  }

  update(dt, player) {
    for (const car of this.cars) {
      if (car.traffic.mountain) this.updateMountainCar(car, dt, player);
      else this.updateCar(car, dt, player);
    }
    // تصادم اللاعب مع سيارات المرور
    for (const car of this.cars) {
      const dx = player.x - car.x, dz = player.z - car.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.8 && dist > 0.001) {
        const push = 2.8 - dist;
        player.x += (dx / dist) * push;
        player.z += (dz / dist) * push;
        const rel = Math.hypot(player.vx, player.vz);
        if (rel > 1.0) {
          player.vx *= 0.55; player.vz *= 0.55;
          player.impact = Math.min(1, player.impact + rel / 22);
        }
        car.traffic.pause = Math.max(car.traffic.pause, 0.8);
      }
    }
  }

  updateCar(car, dt, player) {
    const t = car.traffic;
    let desired = t.cruise;
    t.braking = false;
    let steerTarget = 0;
    const prevYaw = car.yaw;
    const prevX = car.x, prevZ = car.z;

    if (t.path) {
      // ---- السير على مسار الانعطاف ----
      const p = t.path[t.pathIdx];
      const dx = p.x - car.x, dz = p.z - car.z;
      const d = Math.hypot(dx, dz);
      const target = 4.6;
      t.braking = t.cur > target + 2.5;
      t.cur += (target - t.cur) * Math.min(1, dt * 2.5);
      const step = t.cur * dt;
      if (d <= step + 0.15) {
        t.pathIdx++;
        if (t.pathIdx >= t.path.length) {
          const n = t.pending;
          t.path = null; t.pending = null;
          t.axis = n.axis; t.dir = n.dir; t.line = n.line; t.pos = n.pos;
          t.signal = 0;
          t.decided = -5;
        }
      } else {
        car.x += (dx / d) * step;
        car.z += (dz / d) * step;
        car.yaw = angleLerp(car.yaw, p.yaw, Math.min(1, dt * 8));
      }
    } else {
      // ---- السير المستقيم على المسار ----
      const { g, d } = this.nextIntersection(t);
      let redHold = false;
      if (g !== null) {
        const state = this.signalFor(t, g);
        const distToStop = d - (ROAD / 2 + 2.6);
        if (distToStop > -1) {
          if (state === 'red' && distToStop < 30) { desired = 0; redHold = true; }
          else if (state === 'yellow' && distToStop < 16) { desired = 0; redHold = true; }
        }
        // قرار الانعطاف قبل بداية القوس الأمامي
        if (t.decided !== g && d < ROAD / 2 + 4.5 && d > 0) this.chooseTurn(t, g);
        if (t.decided === g && d < -ROAD / 2 - 2) t.decided = -1;
        // انعطاف إجباري عند الحافة إذا كانت السيارة على وشك الخروج
        const atEdgeAhead = (t.pos > HALF - 40 && t.dir > 0) || (t.pos < -HALF + 40 && t.dir < 0);
        if (atEdgeAhead && t.axis === 'z') this.chooseTurn(t, g, true);
        if (t.axis === 'x' && Math.abs(t.pos) > HALF - 40 && t.decided !== g) this.chooseTurn(t, g, true);
      }

      // فرملة خلف سيارة أمامنا في نفس المسار
      const gap = this.gapAhead(car);
      if (gap < 24) {
        desired = Math.min(desired, gap < 8 ? 0 : (gap - 6.5) * 0.95);
        if (gap < 15) t.braking = true;
      }
      // تفادي اللاعب أمامنا
      const dpx = player.x - car.x, dpz = player.z - car.z;
      const pd = Math.hypot(dpx, dpz);
      const ax = Math.sin(car.yaw), az = Math.cos(car.yaw);
      const ahead = dpx * ax + dpz * az;
      const lateral = Math.abs(dpx * az - dpz * ax);
      if (pd < 14 && ahead > 0 && lateral < 3.4) {
        desired = Math.min(desired, pd < 6.5 ? 0 : (pd - 5) * 1.1);
        t.braking = true;
      }
      if (t.pause > 0) { t.pause -= dt; desired = 0; t.braking = true; }
      // عند الإشارة الحمراء: إن كان الطريق أمامنا خالياً تماماً نزحف خطوة صغيرة
      // حتى لا نبقى واقفين إلى الأبد (ونُطلق قراءة الإشارة من جديد كل ثانية)
      if (redHold && gap > 12) {
        t.redTimer = (t.redTimer || 0) + dt;
        if (t.redTimer > 0.9) { desired = 2.4; t.braking = false; }
      } else t.redTimer = 0;
      desired = Math.max(0, desired);

      t.cur += (desired - t.cur) * Math.min(1, dt * 1.5);
      if (t.cur < 0.05) t.cur = 0;
      t.pos += t.dir * t.cur * dt;
      const w = this.laneToWorld(t);
      car.x = w.x; car.z = w.z;
      car.yaw = angleLerp(car.yaw, YAW[headingOf(t.axis, t.dir)], Math.min(1, dt * 6));

      // فك الاختناقات
      if (t.cur < 0.3 && desired > 1) {
        t.stuck += dt;
        if (t.stuck > 7) { t.stuck = 0; t.pause = 0; t.cur = 6; }
      } else t.stuck = 0;
    }

    if (Math.abs(car.x) > HALF + 30 || Math.abs(car.z) > HALF + 30) this.resetCar(car);

    // زاوية توجيه العجلات: من معدل الدوران الفعلي
    const yawRate = (car.yaw - prevYaw) / Math.max(dt, 0.001);
    steerTarget = clamp(yawRate * 0.55, -1, 1);

    // مزامنة الشكل: دوران العجلات، الفرامل، الإشارات
    car.braking = t.braking;
    car.signal = t.signal;
    car.steer += (steerTarget - car.steer) * Math.min(1, dt * 10);
    car.speedKmh = Math.round(t.cur * 3.6);
    car.vx = Math.sin(car.yaw) * t.cur;
    car.vz = Math.cos(car.yaw) * t.cur;
    car.syncMesh(dt, 0, 0, t.cur, 0);
  }

  /** حركة سيارة على الطريق الجبلي الملتوي (ذهاباً وإياباً) */
  updateMountainCar(car, dt, player) {
    const t = car.traffic;
    const mr = this.world?.mountainRoad;
    if (!mr) return;
    const S = mr.samples.length;
    t.idx = Math.max(1, Math.min(S - 2, Number.isFinite(t.idx) ? t.idx : 1));
    let desired = t.cruise;
    t.braking = false;
    // فرملة خلف سيارة جبلية أخرى قريبة في نفس الاتجاه
    for (const o of this.cars) {
      if (o === car || !o.traffic.mountain || o.traffic.dir !== t.dir) continue;
      const gap = (o.traffic.idx - t.idx) * t.dir * (mr.length / S);
      if (gap > 0 && gap < 20) { desired = Math.min(desired, gap < 7 ? 0 : (gap - 6) * 0.9); t.braking = true; }
    }
    // تفادي اللاعب
    const pd = Math.hypot(player.x - car.x, player.z - car.z);
    if (pd < 12) { desired = Math.min(desired, pd < 6 ? 0 : (pd - 5) * 1.1); t.braking = true; }
    // إبطاء داخل النفق والمنعطفات الحادة
    const cur = mr.drivePos(t.idx + t.dir * 3);
    let turn = Math.abs(((cur.yaw - car.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (turn > 0.35) desired = Math.min(desired, 6.5);
    const inTun = this.world.mountainRoad.tunnel &&
      Math.abs(car.x - this.world.mountainRoad.tunnel.ax) < 9 &&
      car.z > Math.min(this.world.mountainRoad.tunnel.az, this.world.mountainRoad.tunnel.bz) &&
      car.z < Math.max(this.world.mountainRoad.tunnel.az, this.world.mountainRoad.tunnel.bz);
    if (inTun) desired = Math.min(desired, 9);
    t.cur += (desired - t.cur) * Math.min(1, dt * 1.6);
    if (t.cur < 0.05) t.cur = 0;

    // التقدّم على المسار
    const spacing = mr.length / S;
    let ds = (t.cur * dt / spacing) * t.dir;
    t.idx += ds;
    if (t.idx >= S - 2) { t.idx = S - 2; t.dir = -1; }
    if (t.idx <= 1) { t.idx = 1; t.dir = 1; }

    const pos = mr.drivePos(Math.round(t.idx));
    car.x = pos.x; car.z = pos.z; car.y = pos.y;
    const targetYaw = t.dir > 0 ? pos.yaw : pos.yaw + Math.PI;
    car.yaw = angleLerp(car.yaw, targetYaw, Math.min(1, dt * 6));

    car.braking = t.braking;
    car.steer = clamp(((targetYaw - car.yaw + Math.PI * 3) % (Math.PI * 2) - Math.PI) * 1.5, -1, 1);
    car.speedKmh = Math.round(t.cur * 3.6);
    car.vx = Math.sin(car.yaw) * t.cur;
    car.vz = Math.cos(car.yaw) * t.cur;
    car.syncMesh(dt, 0, 0, t.cur, 0, null);
    if (pos.y > 0) car.mesh.position.y = pos.y;
  }

  /** إعادة كل السيارات إلى مواقع عشوائية (عند إعادة اللعبة) */
  resetCars() {
    for (const car of this.cars) {
      if (car.traffic.mountain) {
        const mr = this.world?.mountainRoad;
        if (mr) car.traffic.idx = 2 + Math.random() * (mr.samples.length - 4);
        continue;
      }
      this.resetCar(car);
    }
  }

  resetCar(car) {
    const t = car.traffic;
    t.axis = Math.random() > 0.5 ? 'z' : 'x';
    t.line = 1 + Math.floor(Math.random() * (GRID - 1));
    t.dir = Math.random() > 0.5 ? 1 : -1;
    t.pos = -HALF + 60 + Math.random() * (HALF * 2 - 120);
    t.path = null; t.pending = null; t.decided = -1; t.cur = 7; t.pause = 0;
    t.signal = 0;
    const w = this.laneToWorld(t);
    car.x = w.x; car.z = w.z; car.yaw = YAW[headingOf(t.axis, t.dir)];
  }
}
