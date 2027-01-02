import { GRID, CELL, ROAD, HALF, roadPos } from './world.js';

function drawBase(ctx, size, scale, cx, cz) {
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#183a26';
  ctx.fillRect(0, 0, size, size);

  const toX = (x) => size / 2 + (x - cx) * scale;
  const toY = (z) => size / 2 + (z - cz) * scale;

  // كتل المباني
  ctx.fillStyle = '#2c3d4f';
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      const bx = roadPos(i) + ROAD / 2, bz = roadPos(j) + ROAD / 2;
      const w = CELL - ROAD;
      const x = toX(bx), y = toY(bz), s = w * scale;
      if (x + s < 0 || y + s < 0 || x > size || y > size) continue;
      ctx.fillRect(x, y, s, s);
    }
  }
  // الطرق
  ctx.fillStyle = '#5b6673';
  for (let i = 0; i <= GRID; i++) {
    const p = roadPos(i);
    const a = toX(p - ROAD / 2), b = toY(p - ROAD / 2), w = ROAD * scale;
    ctx.fillRect(a, 0, w, size);
    ctx.fillRect(0, b, size, w);
  }
  return { toX, toY };
}

export function drawMinimap(canvas, player, traffic, checkpoint) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const scale = size / 260; // نطاق ~260 متراً حول السيارة
  const { toX, toY } = drawBase(ctx, size, scale, player.x, player.z);

  // السيارات الأخرى
  ctx.fillStyle = '#f8f9fa';
  for (const c of traffic.cars) {
    const x = toX(c.x), y = toY(c.z);
    if (x < 0 || y < 0 || x > size || y > size) continue;
    ctx.fillRect(x - 2, y - 2, 4, 4);
  }

  // نقطة التفتيش
  if (checkpoint) {
    const x = toX(checkpoint.x), y = toY(checkpoint.z);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
  }

  // اللاعب (سهم)
  const px = size / 2, py = size / 2;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(Math.PI - player.yaw);
  ctx.fillStyle = '#38bdf8';
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 4); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

export function drawFullMap(canvas, player, traffic, checkpoint) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const scale = size / (HALF * 2 + 60);
  const { toX, toY } = drawBase(ctx, size, scale, 0, 0);

  ctx.fillStyle = '#f8f9fa';
  for (const c of traffic.cars) {
    ctx.fillRect(toX(c.x) - 2, toY(c.z) - 2, 4, 4);
  }
  if (checkpoint) {
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(toX(checkpoint.x), toY(checkpoint.z), 8, 0, Math.PI * 2); ctx.fill();
  }
  const px = toX(player.x), py = toY(player.z);
  ctx.save();
  ctx.translate(px, py); ctx.rotate(Math.PI - player.yaw);
  ctx.fillStyle = '#38bdf8'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(0, 5); ctx.lineTo(-8, 9);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}
