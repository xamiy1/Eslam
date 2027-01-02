// خريطة المدينة (60×60) — تُعاد كتابتها بالكامل لتناسب الحجم الجديد
import { GRID, CELL, ROAD, HALF, roadPos } from './world.js';
import { heightAt } from './terrain.js';

// مخزن مؤقت للرسم الموسّع (يُعاد استخدامه لتخفيف الضغط على المعالج)
const baseCache = { key: '', canvas: null };

function buildBase(size, scale, cx, cz, canalX, showCity = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  // خلفية خضراء داكنة للتضاريس
  g.fillStyle = '#16301f';
  g.fillRect(0, 0, size, size);
  const toX = (x) => size / 2 + (x - cx) * scale;
  const toY = (z) => size / 2 + (z - cz) * scale;

  // مدينة
  const citySize = HALF * 2 * scale;
  if (showCity) {
    g.fillStyle = '#1f3a52';
    const cityX0 = toX(-HALF), cityZ0 = toY(-HALF);
    g.fillRect(cityX0, cityZ0, citySize, citySize);
    // طرق
    g.fillStyle = '#5b6673';
    for (let i = 0; i <= GRID; i++) {
      const p = roadPos(i);
      const a = toX(p - ROAD / 2), b = toY(p - ROAD / 2), w = Math.max(1, ROAD * scale);
      g.fillRect(a, toY(-HALF), w, citySize);
      g.fillRect(toX(-HALF), b, citySize, w);
    }
    // القناة
    if (canalX !== undefined) {
      g.fillStyle = '#1f74ad';
      const x = toX(canalX - 17), w = 34 * scale;
      g.fillRect(x, toY(-HALF), w, citySize);
    }
  }
  return { canvas: c, toX, toY };
}

export function drawMinimap(canvas, player, traffic, checkpoint) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const zoom = player.zoomMap ? size / 700 : size / 320;  // نطاق 320م أو 700م
  const scale = zoom;
  const cx = player.x, cz = player.z;
  const { canvas: base, toX, toY } = buildBase(size, scale, cx, cz, traffic.meta?.world?.canalX, false);

  // قصّ الجزء المرئي فقط (performance): نرسم القاعدة كصورة مصغّرة
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(base, 0, 0);

  // محيط المدينة (حدود)
  ctx.strokeStyle = 'rgba(255,255,255,.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(toX(-HALF), toY(-HALF), HALF * 2 * scale, HALF * 2 * scale);

  // السيارات
  ctx.fillStyle = '#f8f9fa';
  for (const c of traffic.cars) {
    const x = toX(c.x), y = toY(c.z);
    if (x < -3 || y < -3 || x > size + 3 || y > size + 3) continue;
    ctx.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
  }
  // نقطة التفتيش + سهم
  if (checkpoint) {
    const x = toX(checkpoint.x), y = toY(checkpoint.z);
    const clampedX = Math.max(8, Math.min(size - 8, x));
    const clampedY = Math.max(8, Math.min(size - 8, y));
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(clampedX, clampedY, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(clampedX, clampedY, 3, 0, Math.PI * 2); ctx.fill();
    if (x !== clampedX || y !== clampedY) {
      // خط اتجاه عندما يكون الهدف خارج النطاق
      ctx.strokeStyle = 'rgba(251,191,36,.55)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(size / 2, size / 2); ctx.lineTo(clampedX, clampedY); ctx.stroke();
    }
  }
  // اللاعب
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(Math.PI - player.yaw);
  ctx.fillStyle = '#38bdf8';
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 4); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

export function drawFullMap(canvas, player, traffic, checkpoint) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const scale = size / (HALF * 2 + 120);
  const { canvas: base, toX, toY } = buildBase(size, scale, 0, 0, traffic.meta?.world?.canalX, true);
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(base, 0, 0);

  // مسار الطريق الجبلي
  const mr = traffic.meta?.world?.mountainRoad;
  if (mr) {
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    mr.samples.forEach((p, i) => {
      const x = toX(p.x), y = toY(p.z);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  ctx.fillStyle = '#f8f9fa';
  for (const c of traffic.cars) {
    ctx.fillRect(toX(c.x) - 1.5, toY(c.z) - 1.5, 3, 3);
  }
  if (checkpoint) {
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(toX(checkpoint.x), toY(checkpoint.z), 7, 0, Math.PI * 2); ctx.fill();
  }
  const px = toX(player.x), py = toY(player.z);
  ctx.save();
  ctx.translate(px, py); ctx.rotate(Math.PI - player.yaw);
  ctx.fillStyle = '#38bdf8'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4.5); ctx.lineTo(-7, 8);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

/** تدرّج ارتفاع بسيط يُستخدم لتلوين الخلفية (احتياطي) */
export function terrainShade(x, z) {
  return Math.min(1, heightAt(x, z) / 120);
}
