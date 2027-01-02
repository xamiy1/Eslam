// خريطة المدينة (60×60) + خريطة تضاريس حقيقية مرسومة من بيانات الارتفاع
import { GRID, CELL, ROAD, HALF, roadPos } from './world.js';

const canvasCache = { small: null, full: null };

function drawTerrain(ctx, size, terrainCanvas, toX, toY, cx, cz, scale) {
  // نرسم خريطة التضاريس المُنشأة من بيانات الارتفاع الحقيقية
  const span = 7600;
  const worldPerPx = span / terrainCanvas.width;
  const pxPerWorld = 1 / (worldPerPx * scale);
  const sx = (cx - (-span / 2)) / worldPerPx - size / 2 / pxPerWorld * 0.5;
  void sx;
  // نرسب الصورة كاملةً بحجمها الصحيح
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(
    terrainCanvas,
    0, 0, terrainCanvas.width, terrainCanvas.height,
    toX(-span / 2), toY(-span / 2),
    span * scale, span * scale
  );
}

function buildCityLayer(size, scale, cx, cz, canalX, terrainCanvas, withGrid) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const toX = (x) => size / 2 + (x - cx) * scale;
  const toY = (z) => size / 2 + (z - cz) * scale;
  if (terrainCanvas) drawTerrain(g, size, terrainCanvas, toX, toY, cx, cz, scale);
  else { g.fillStyle = '#16301f'; g.fillRect(0, 0, size, size); }

  const citySize = HALF * 2 * scale;
  const cityX0 = toX(-HALF), cityZ0 = toY(-HALF);

  if (withGrid) {
    g.fillStyle = 'rgba(30,58,82,.9)';
    g.fillRect(cityX0, cityZ0, citySize, citySize);
    g.fillStyle = '#5b6673';
    for (let i = 0; i <= GRID; i++) {
      const p = roadPos(i);
      const w6 = Math.max(1, ROAD * scale);
      g.fillRect(toX(p - ROAD / 2), cityZ0, w6, citySize);
      g.fillRect(cityX0, toY(p - ROAD / 2), citySize, w6);
    }
    if (canalX !== undefined) {
      g.fillStyle = '#1f74ad';
      g.fillRect(toX(canalX - 17), cityZ0, 34 * scale, citySize);
    }
  }
  return { canvas: c, toX, toY };
}

export function drawMinimap(canvas, player, traffic, checkpoint, terrainCanvas) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const scale = size / 340;
  const { canvas: base, toX, toY } = buildCityLayer(
    size, scale, player.x, player.z, traffic.meta?.world?.canalX, terrainCanvas, true
  );
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(base, 0, 0);

  // حدود المدينة
  ctx.strokeStyle = 'rgba(255,255,255,.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(toX(-HALF), toY(-HALF), HALF * 2 * scale, HALF * 2 * scale);

  // الطريق الجبلي
  const mr = traffic.meta?.world?.mountainRoad;
  if (mr) {
    ctx.strokeStyle = 'rgba(245,158,11,.9)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    let started = false;
    for (const p of mr.samples) {
      const x = toX(p.x), y = toY(p.z);
      if (x < -20 || y < -20 || x > size + 20 || y > size + 20) { started = false; continue; }
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // السيارات
  ctx.fillStyle = '#f8f9fa';
  for (const c of traffic.cars) {
    const x = toX(c.x), y = toY(c.z);
    if (x < -3 || y < -3 || x > size + 3 || y > size + 3) continue;
    ctx.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
  }
  if (checkpoint) {
    const x = toX(checkpoint.x), y = toY(checkpoint.z);
    const cxp = Math.max(8, Math.min(size - 8, x));
    const cyp = Math.max(8, Math.min(size - 8, y));
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cxp, cyp, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(cxp, cyp, 3, 0, Math.PI * 2); ctx.fill();
    if (x !== cxp || y !== cyp) {
      ctx.strokeStyle = 'rgba(251,191,36,.55)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(size / 2, size / 2); ctx.lineTo(cxp, cyp); ctx.stroke();
    }
  }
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

export function drawFullMap(canvas, player, traffic, checkpoint, terrainCanvas) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const span = 7600;
  const scale = size / span;
  const { canvas: base, toX, toY } = buildCityLayer(
    size, scale, 0, 0, traffic.meta?.world?.canalX, terrainCanvas, false
  );
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(base, 0, 0);

  // شبكة شوارع شفّافة فوق الخريطة
  ctx.strokeStyle = 'rgba(180,200,220,.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= GRID; i++) {
    const p = roadPos(i);
    const a = toX(p), b = toY(p);
    ctx.beginPath(); ctx.moveTo(toX(-HALF), b); ctx.lineTo(toX(HALF), b); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(a, toY(-HALF)); ctx.lineTo(a, toY(HALF)); ctx.stroke();
  }
  // مسار الطريق الجبلي
  const mr = traffic.meta?.world?.mountainRoad;
  if (mr) {
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
    ctx.beginPath();
    mr.samples.forEach((p, i) => {
      const x = toX(p.x), y = toY(p.z);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  ctx.fillStyle = '#f8f9fa';
  for (const c of traffic.cars) ctx.fillRect(toX(c.x) - 1.5, toY(c.z) - 1.5, 3, 3);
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
