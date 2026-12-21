function validCoordinate(value, min, max) {
  if (value === null || value === undefined || String(value).trim() === '') return false;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max;
}

function pointOnSegment(x, y, x1, y1, x2, y2) {
  const cross = (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1);
  if (Math.abs(cross) > 1e-10) return false;
  const dot = (x - x1) * (x2 - x1) + (y - y1) * (y2 - y1);
  if (dot < -1e-10) return false;
  const lengthSquared = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  return dot <= lengthSquared + 1e-10;
}

// Ray-casting polygon check. Coordinates are stored as {lat, lng}.
export function isPointInPolygon(lat, lng, points) {
  if (!Array.isArray(points) || points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = Number(points[i].lng), yi = Number(points[i].lat);
    const xj = Number(points[j].lng), yj = Number(points[j].lat);
    if (pointOnSegment(lng, lat, xi, yi, xj, yj)) return true;
    const intersects = ((yi > lat) !== (yj > lat))
      && (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

// Approximate shortest distance to polygon edge in meters (local projection).
export function distanceToPolygonEdgeMeters(lat, lng, points) {
  const metersPerLat = 110540;
  const metersPerLng = 111320 * Math.cos(lat * Math.PI / 180);
  const project = (point) => ({
    x: (Number(point.lng) - lng) * metersPerLng,
    y: (Number(point.lat) - lat) * metersPerLat,
  });
  const origin = { x: 0, y: 0 };
  let minimum = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    const a = project(points[i]);
    const b = project(points[(i + 1) % points.length]);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / lengthSquared)) : 0;
    const nearestX = a.x + t * dx;
    const nearestY = a.y + t * dy;
    minimum = Math.min(minimum, Math.hypot(origin.x - nearestX, origin.y - nearestY));
  }
  return Number.isFinite(minimum) ? minimum : 0;
}

export function validateBoundaryPoints(points) {
  if (!Array.isArray(points)) return { ok: false, error: 'ข้อมูลขอบเขตต้องเป็นรายการจุด' };
  if (points.length === 0) return { ok: true, points: [] };
  if (points.length < 3) return { ok: false, error: 'ขอบเขตต้องมีอย่างน้อย 3 จุด (แนะนำ 4 จุดขึ้นไป)' };
  if (points.length > 100) return { ok: false, error: 'กำหนดจุดขอบเขตได้สูงสุด 100 จุด' };
  const normalized = [];
  for (const point of points) {
    if (!point || !validCoordinate(point.lat, -90, 90) || !validCoordinate(point.lng, -180, 180)) {
      return { ok: false, error: 'มีพิกัดจุดขอบเขตไม่ถูกต้อง' };
    }
    normalized.push({ lat: Number(point.lat), lng: Number(point.lng) });
  }
  const unique = new Set(normalized.map((point) => `${point.lat.toFixed(7)},${point.lng.toFixed(7)}`));
  if (unique.size < 3) return { ok: false, error: 'ต้องกำหนดจุดที่ไม่ซ้ำกันอย่างน้อย 3 จุด' };

  // Reject a near-zero-area polygon (shoelace area in a local meter projection).
  const avgLat = normalized.reduce((sum, point) => sum + point.lat, 0) / normalized.length;
  const avgLng = normalized.reduce((sum, point) => sum + point.lng, 0) / normalized.length;
  const coords = normalized.map((point) => ({
    x: (point.lng - avgLng) * 111320 * Math.cos(avgLat * Math.PI / 180),
    y: (point.lat - avgLat) * 110540,
  }));
  let twiceArea = 0;
  for (let i = 0; i < coords.length; i += 1) {
    const next = coords[(i + 1) % coords.length];
    twiceArea += coords[i].x * next.y - next.x * coords[i].y;
  }
  if (Math.abs(twiceArea) / 2 < 1) return { ok: false, error: 'พื้นที่ที่กำหนดเล็กเกินไปหรือจุดเรียงไม่เป็นรูปพื้นที่' };

  const orientation = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const properIntersection = (a, b, c, d) => {
    const o1 = orientation(a, b, c);
    const o2 = orientation(a, b, d);
    const o3 = orientation(c, d, a);
    const o4 = orientation(c, d, b);
    return ((o1 > 1e-7 && o2 < -1e-7) || (o1 < -1e-7 && o2 > 1e-7))
      && ((o3 > 1e-7 && o4 < -1e-7) || (o3 < -1e-7 && o4 > 1e-7));
  };
  for (let i = 0; i < coords.length; i += 1) {
    const a = coords[i];
    const b = coords[(i + 1) % coords.length];
    for (let j = i + 1; j < coords.length; j += 1) {
      if (j === i || j === (i + 1) % coords.length || i === (j + 1) % coords.length) continue;
      const c = coords[j];
      const d = coords[(j + 1) % coords.length];
      if (properIntersection(a, b, c, d)) {
        return { ok: false, error: 'เส้นขอบเขตตัดกัน กรุณาเรียงจุดไปรอบพื้นที่โดยไม่ให้เส้นไขว้กัน' };
      }
    }
  }
  return { ok: true, points: normalized };
}

