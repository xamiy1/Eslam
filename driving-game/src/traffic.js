import * as THREE from 'three';
import { Car } from './car.js';
import { GRID, HALF, roadPos } from './world.js';

const COLORS = [0x2b8a3e, 0xf08c00, 0x3b5bdb, 0xf2b705, 0x868e96, 0xf06595, 0x15aabf, 0xfa5252];

export class Traffic {
  constructor(scene, count = 14) {
    this.cars = [];
    for (let i = 0; i < count; i++) {
      const lane = Math.floor(Math.random() * (GRID + 1));
      const axis = i % 2 === 0 ? 'z' : 'x';
      const dir = Math.random() > 0.5 ? 1 : -1;
      const speed = 10 + Math.random() * 9;
      const car = new Car(scene, { color: COLORS[i % COLORS.length], isPlayer: false });
      car.traffic = { axis, lane, dir, speed, pos: -HALF + Math.random() * HALF * 2, pause: 0 };
      this.place(car);
      this.cars.push(car);
    }
  }

  place(car) {
    const t = car.traffic;
    const offset = t.dir * 4.2;
    if (t.axis === 'z') {
      car.x = roadPos(t.lane) + offset;
      car.z = t.pos;
      car.yaw = t.dir > 0 ? 0 : Math.PI;
    } else {
      car.x = t.pos;
      car.z = roadPos(t.lane) - offset;
      car.yaw = t.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    car.syncMesh();
  }

  update(dt, player) {
    for (const car of this.cars) {
      const t = car.traffic;
      if (t.pause > 0) t.pause -= dt;
      else t.pos += t.dir * t.speed * dt;
      if (t.pos > HALF + 12) t.pos = -HALF - 12;
      if (t.pos < -HALF - 12) t.pos = HALF + 12;
      this.place(car);

      // تصادم مع اللاعب
      const dx = player.x - car.x, dz = player.z - car.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3.2 && dist > 0.001) {
        const push = (3.2 - dist);
        player.x += (dx / dist) * push;
        player.z += (dz / dist) * push;
        player.vx *= 0.55; player.vz *= 0.55;
        t.pause = 0.6;
        return true; // وقع تصادم
      }
    }
    return false;
  }

  setNight(on) { for (const c of this.cars) c.setNight(on); }
}
