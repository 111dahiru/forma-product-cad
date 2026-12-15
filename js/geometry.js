// ==========================================================================
// FORMA Studio — Vector Geometry, Bezier Math, Snapping & Smart Shape Engine
// Coordinates are stored in physical sheet millimeters (mm).
// ==========================================================================

export const KAPPA = 0.5522847498;

export function uid(prefix = 'obj') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function roundMm(v, precision = 2) {
  const f = Math.pow(10, precision);
  return Math.round(v * f) / f;
}

export function rotatePoint(px, py, cx, cy, angleDeg) {
  if (!angleDeg) return { x: px, y: py };
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos
  };
}

// Evaluate cubic Bezier at t in [0, 1]
export function cubicAt(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const a = mt2 * mt;
  const b = 3 * mt2 * t;
  const c = 3 * mt * t2;
  const d = t2 * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y
  };
}

// Distance from point P to line segment AB
export function distToSegment(p, a, b) {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-9) return dist(p, a);
  const t = clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / len2, 0, 1);
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

// Compute axis-aligned bounding box in sheet mm: { x, y, w, h, cx, cy }
export function getObjectBounds(obj) {
  if (!obj) return { x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0 };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  switch (obj.type) {
    case 'rect': {
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      const corners = [
        { x: obj.x, y: obj.y },
        { x: obj.x + obj.w, y: obj.y },
        { x: obj.x + obj.w, y: obj.y + obj.h },
        { x: obj.x, y: obj.y + obj.h }
      ];
      for (const c of corners) {
        const r = rotatePoint(c.x, c.y, cx, cy, obj.rotation || 0);
        expand(r.x, r.y);
      }
      break;
    }
    case 'ellipse': {
      const rx = Math.abs(obj.rx);
      const ry = Math.abs(obj.ry);
      if (!obj.rotation) {
        expand(obj.cx - rx, obj.cy - ry);
        expand(obj.cx + rx, obj.cy + ry);
      } else {
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2;
          const px = obj.cx + Math.cos(ang) * rx;
          const py = obj.cy + Math.sin(ang) * ry;
          const r = rotatePoint(px, py, obj.cx, obj.cy, obj.rotation);
          expand(r.x, r.y);
        }
      }
      break;
    }
    case 'line': {
      expand(obj.x1, obj.y1);
      expand(obj.x2, obj.y2);
      break;
    }
    case 'arc': {
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const mt = 1 - t;
        const x = mt * mt * obj.x1 + 2 * mt * t * obj.cx + t * t * obj.x2;
        const y = mt * mt * obj.y1 + 2 * mt * t * obj.cy + t * t * obj.y2;
        expand(x, y);
      }
      break;
    }
    case 'path': {
      const nodes = obj.nodes || [];
      if (nodes.length === 0) {
        minX = minY = maxX = maxY = 0;
      } else if (nodes.length === 1) {
        expand(nodes[0].x, nodes[0].y);
      } else {
        const segCount = obj.closed ? nodes.length : nodes.length - 1;
        for (let i = 0; i < segCount; i++) {
          const n0 = nodes[i];
          const n1 = nodes[(i + 1) % nodes.length];
          const p0 = { x: n0.x, y: n0.y };
          const p1 = { x: n0.outX ?? n0.x, y: n0.outY ?? n0.y };
          const p2 = { x: n1.inX ?? n1.x, y: n1.inY ?? n1.y };
          const p3 = { x: n1.x, y: n1.y };
          for (let s = 0; s <= 12; s++) {
            const pt = cubicAt(p0, p1, p2, p3, s / 12);
            expand(pt.x, pt.y);
          }
        }
      }
      break;
    }
    case 'sketch': {
      const pts = obj.points || [];
      for (const pt of pts) expand(pt.x, pt.y);
      break;
    }
    case 'dimension': {
      expand(obj.x1, obj.y1);
      expand(obj.x2, obj.y2);
      const geom = computeDimensionGeometry(obj);
      expand(geom.d1.x, geom.d1.y);
      expand(geom.d2.x, geom.d2.y);
      break;
    }
    case 'callout': {
      expand(obj.tx, obj.ty);
      expand(obj.ex, obj.ey);
      const shelfEnd = obj.ex + (obj.shelfLen || 28);
      expand(shelfEnd, obj.ey - 5);
      expand(shelfEnd, obj.ey + 3);
      break;
    }
    case 'text': {
      const fs = obj.fontSize || 3.8;
      const lines = String(obj.text || '').split('\n');
      const maxChars = Math.max(2, ...lines.map((l) => l.length));
      const estW = maxChars * fs * 0.78;
      const estH = lines.length * fs * 1.3;
      expand(obj.x, obj.y - fs);
      expand(obj.x + estW, obj.y - fs + estH);
      break;
    }
    case 'group': {
      for (const child of obj.children || []) {
        const b = getObjectBounds(child);
        expand(b.x, b.y);
        expand(b.x + b.w, b.y + b.h);
      }
      break;
    }
    default:
      minX = minY = 0;
      maxX = maxY = 1;
  }

  if (!isFinite(minX)) {
    return { x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0 };
  }
  const w = Math.max(0.01, maxX - minX);
  const h = Math.max(0.01, maxY - minY);
  return { x: minX, y: minY, w, h, cx: minX + w / 2, cy: minY + h / 2 };
}

export function getCombinedBounds(objects) {
  if (!objects || objects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const obj of objects) {
    const b = getObjectBounds(obj);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return {
    x: minX,
    y: minY,
    w: Math.max(0.01, maxX - minX),
    h: Math.max(0.01, maxY - minY),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2
  };
}

// Compute dimension extension & arrow endpoints in sheet mm
export function computeDimensionGeometry(obj) {
  const dx = obj.x2 - obj.x1;
  const dy = obj.y2 - obj.y1;
  const len = Math.hypot(dx, dy) || 0.001;
  const ux = dx / len;
  const uy = dy / len;
  // Normal vector
  const nx = -uy;
  const ny = ux;
  const off = obj.offset ?? -10;
  const d1 = { x: obj.x1 + nx * off, y: obj.y1 + ny * off };
  const d2 = { x: obj.x2 + nx * off, y: obj.y2 + ny * off };
  const mid = { x: (d1.x + d2.x) / 2, y: (d1.y + d2.y) / 2 };
  const sign = off >= 0 ? 1 : -1;
  const ext1Start = { x: obj.x1 + nx * sign * 1.2, y: obj.y1 + ny * sign * 1.2 };
  const ext1End = { x: d1.x + nx * sign * 2.0, y: d1.y + ny * sign * 2.0 };
  const ext2Start = { x: obj.x2 + nx * sign * 1.2, y: obj.y2 + ny * sign * 1.2 };
  const ext2End = { x: d2.x + nx * sign * 2.0, y: d2.y + ny * sign * 2.0 };
  let angle = Math.atan2(dy, dx);
  if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
    angle += Math.PI;
  }
  return { len, ux, uy, nx, ny, d1, d2, mid, ext1Start, ext1End, ext2Start, ext2End, angle };
}

// Hit testing in sheet mm with touch-friendly toleranceMm
export function hitTestObject(obj, pt, toleranceMm = 2.5) {
  if (!obj) return false;
  const b = getObjectBounds(obj);
  if (
    pt.x < b.x - toleranceMm - 2 ||
    pt.x > b.x + b.w + toleranceMm + 2 ||
    pt.y < b.y - toleranceMm - 2 ||
    pt.y > b.y + b.h + toleranceMm + 2
  ) {
    return false;
  }

  const hasFill = obj.style?.fill && obj.style.fill !== 'none';

  switch (obj.type) {
    case 'rect': {
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      const local = rotatePoint(pt.x, pt.y, cx, cy, -(obj.rotation || 0));
      const inside =
        local.x >= obj.x - toleranceMm &&
        local.x <= obj.x + obj.w + toleranceMm &&
        local.y >= obj.y - toleranceMm &&
        local.y <= obj.y + obj.h + toleranceMm;
      if (!inside) return false;
      if (hasFill) return true;
      const inner =
        local.x > obj.x + toleranceMm &&
        local.x < obj.x + obj.w - toleranceMm &&
        local.y > obj.y + toleranceMm &&
        local.y < obj.y + obj.h - toleranceMm;
      return !inner;
    }
    case 'ellipse': {
      const local = rotatePoint(pt.x, pt.y, obj.cx, obj.cy, -(obj.rotation || 0));
      const rx = Math.max(0.5, Math.abs(obj.rx));
      const ry = Math.max(0.5, Math.abs(obj.ry));
      const outer = Math.hypot((local.x - obj.cx) / (rx + toleranceMm), (local.y - obj.cy) / (ry + toleranceMm));
      if (outer > 1) return false;
      if (hasFill) return true;
      const irx = Math.max(0.1, rx - toleranceMm);
      const iry = Math.max(0.1, ry - toleranceMm);
      const inner = Math.hypot((local.x - obj.cx) / irx, (local.y - obj.cy) / iry);
      return inner >= 1 || rx <= toleranceMm * 1.5 || ry <= toleranceMm * 1.5;
    }
    case 'line': {
      return distToSegment(pt, { x: obj.x1, y: obj.y1 }, { x: obj.x2, y: obj.y2 }) <= toleranceMm;
    }
    case 'arc': {
      let prev = { x: obj.x1, y: obj.y1 };
      for (let i = 1; i <= 18; i++) {
        const t = i / 18;
        const mt = 1 - t;
        const cur = {
          x: mt * mt * obj.x1 + 2 * mt * t * obj.cx + t * t * obj.x2,
          y: mt * mt * obj.y1 + 2 * mt * t * obj.cy + t * t * obj.y2
        };
        if (distToSegment(pt, prev, cur) <= toleranceMm) return true;
        prev = cur;
      }
      return false;
    }
    case 'path': {
      const nodes = obj.nodes || [];
      if (nodes.length === 1) return dist(pt, nodes[0]) <= toleranceMm;
      const samplePts = [];
      const segCount = obj.closed ? nodes.length : nodes.length - 1;
      for (let i = 0; i < segCount; i++) {
        const n0 = nodes[i];
        const n1 = nodes[(i + 1) % nodes.length];
        const p0 = { x: n0.x, y: n0.y };
        const p1 = { x: n0.outX ?? n0.x, y: n0.outY ?? n0.y };
        const p2 = { x: n1.inX ?? n1.x, y: n1.inY ?? n1.y };
        const p3 = { x: n1.x, y: n1.y };
        let prev = p0;
        samplePts.push(p0);
        for (let s = 1; s <= 12; s++) {
          const cur = cubicAt(p0, p1, p2, p3, s / 12);
          if (distToSegment(pt, prev, cur) <= toleranceMm) return true;
          if (s < 12) samplePts.push(cur);
          prev = cur;
        }
      }
      if (obj.closed && hasFill && samplePts.length >= 3) {
        return pointInPolygon(pt, samplePts);
      }
      return false;
    }
    case 'sketch': {
      const pts = obj.points || [];
      if (pts.length === 1) return dist(pt, pts[0]) <= toleranceMm;
      for (let i = 1; i < pts.length; i++) {
        if (distToSegment(pt, pts[i - 1], pts[i]) <= toleranceMm + (obj.style?.strokeWidth || 0.5) * 0.5) {
          return true;
        }
      }
      return false;
    }
    case 'dimension': {
      const g = computeDimensionGeometry(obj);
      return (
        distToSegment(pt, g.d1, g.d2) <= toleranceMm * 1.4 ||
        distToSegment(pt, g.ext1Start, g.ext1End) <= toleranceMm ||
        distToSegment(pt, g.ext2Start, g.ext2End) <= toleranceMm ||
        dist(pt, g.mid) <= toleranceMm * 2.2
      );
    }
    case 'callout': {
      const shelfEnd = { x: obj.ex + (obj.shelfLen || 28), y: obj.ey };
      return (
        distToSegment(pt, { x: obj.tx, y: obj.ty }, { x: obj.ex, y: obj.ey }) <= toleranceMm * 1.2 ||
        distToSegment(pt, { x: obj.ex, y: obj.ey }, shelfEnd) <= toleranceMm * 2.2
      );
    }
    case 'text': {
      return (
        pt.x >= b.x - toleranceMm &&
        pt.x <= b.x + b.w + toleranceMm &&
        pt.y >= b.y - toleranceMm &&
        pt.y <= b.y + b.h + toleranceMm
      );
    }
    case 'group': {
      return (obj.children || []).some((ch) => hitTestObject(ch, pt, toleranceMm));
    }
    default:
      return false;
  }
}

export function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Translate any vector object by (dx, dy) in sheet mm
export function translateObject(obj, dx, dy) {
  switch (obj.type) {
    case 'rect':
    case 'text':
      obj.x += dx;
      obj.y += dy;
      break;
    case 'ellipse':
      obj.cx += dx;
      obj.cy += dy;
      break;
    case 'line':
    case 'dimension':
      obj.x1 += dx;
      obj.y1 += dy;
      obj.x2 += dx;
      obj.y2 += dy;
      break;
    case 'arc':
      obj.x1 += dx;
      obj.y1 += dy;
      obj.cx += dx;
      obj.cy += dy;
      obj.x2 += dx;
      obj.y2 += dy;
      break;
    case 'path':
      for (const n of obj.nodes || []) {
        n.x += dx;
        n.y += dy;
        if (n.inX !== undefined) n.inX += dx;
        if (n.inY !== undefined) n.inY += dy;
        if (n.outX !== undefined) n.outX += dx;
        if (n.outY !== undefined) n.outY += dy;
      }
      break;
    case 'sketch':
      for (const p of obj.points || []) {
        p.x += dx;
        p.y += dy;
      }
      break;
    case 'callout':
      obj.tx += dx;
      obj.ty += dy;
      obj.ex += dx;
      obj.ey += dy;
      break;
    case 'group':
      for (const ch of obj.children || []) translateObject(ch, dx, dy);
      break;
  }
}

// Scale object relative to anchor (ox, oy) by (sx, sy) — supports negative sx/sy for Mirror/Flip!
export function scaleObject(obj, ox, oy, sx, sy) {
  const mapX = (x) => ox + (x - ox) * sx;
  const mapY = (y) => oy + (y - oy) * sy;

  switch (obj.type) {
    case 'rect': {
      const x1 = mapX(obj.x);
      const y1 = mapY(obj.y);
      const x2 = mapX(obj.x + obj.w);
      const y2 = mapY(obj.y + obj.h);
      obj.x = Math.min(x1, x2);
      obj.y = Math.min(y1, y2);
      obj.w = Math.max(0.5, Math.abs(x2 - x1));
      obj.h = Math.max(0.5, Math.abs(y2 - y1));
      if (obj.rx) obj.rx = Math.min(obj.rx * ((Math.abs(sx) + Math.abs(sy)) / 2), Math.min(obj.w, obj.h) / 2);
      if (sx * sy < 0 && obj.rotation) obj.rotation = -obj.rotation;
      break;
    }
    case 'ellipse': {
      obj.cx = mapX(obj.cx);
      obj.cy = mapY(obj.cy);
      obj.rx = Math.max(0.25, Math.abs(obj.rx * sx));
      obj.ry = Math.max(0.25, Math.abs(obj.ry * sy));
      if (sx * sy < 0 && obj.rotation) obj.rotation = -obj.rotation;
      break;
    }
    case 'line':
    case 'dimension': {
      obj.x1 = mapX(obj.x1);
      obj.y1 = mapY(obj.y1);
      obj.x2 = mapX(obj.x2);
      obj.y2 = mapY(obj.y2);
      if (obj.type === 'dimension' && sx * sy < 0) {
        obj.offset = -(obj.offset ?? -10);
      }
      break;
    }
    case 'arc': {
      obj.x1 = mapX(obj.x1);
      obj.y1 = mapY(obj.y1);
      obj.cx = mapX(obj.cx);
      obj.cy = mapY(obj.cy);
      obj.x2 = mapX(obj.x2);
      obj.y2 = mapY(obj.y2);
      break;
    }
    case 'path': {
      for (const n of obj.nodes || []) {
        n.x = mapX(n.x);
        n.y = mapY(n.y);
        if (n.inX !== undefined) n.inX = mapX(n.inX);
        if (n.inY !== undefined) n.inY = mapY(n.inY);
        if (n.outX !== undefined) n.outX = mapX(n.outX);
        if (n.outY !== undefined) n.outY = mapY(n.outY);
      }
      break;
    }
    case 'sketch': {
      for (const p of obj.points || []) {
        p.x = mapX(p.x);
        p.y = mapY(p.y);
      }
      break;
    }
    case 'callout': {
      obj.tx = mapX(obj.tx);
      obj.ty = mapY(obj.ty);
      obj.ex = mapX(obj.ex);
      obj.ey = mapY(obj.ey);
      obj.shelfLen = (obj.shelfLen || 28) * sx;
      break;
    }
    case 'text': {
      obj.x = mapX(obj.x);
      obj.y = mapY(obj.y);
      obj.fontSize = Math.max(1.8, (obj.fontSize || 3.8) * ((Math.abs(sx) + Math.abs(sy)) / 2));
      break;
    }
    case 'group': {
      for (const ch of obj.children || []) scaleObject(ch, ox, oy, sx, sy);
      break;
    }
  }
}

// Convert any shape primitive (rect, ellipse, line, arc, sketch) into an editable Illustrator cubic Bezier path!
export function convertToBezierPath(obj) {
  if (!obj) return null;
  if (obj.type === 'path') return structuredClone(obj);

  const base = {
    id: obj.id || uid('path'),
    type: 'path',
    layerId: obj.layerId,
    closed: false,
    nodes: [],
    style: structuredClone(obj.style || {})
  };

  if (obj.type === 'line') {
    base.nodes = [
      { x: obj.x1, y: obj.y1, inX: obj.x1, inY: obj.y1, outX: obj.x1, outY: obj.y1, smooth: false },
      { x: obj.x2, y: obj.y2, inX: obj.x2, inY: obj.y2, outX: obj.x2, outY: obj.y2, smooth: false }
    ];
    return base;
  }

  if (obj.type === 'arc') {
    // Quadratic (p0, c, p2) -> exact Cubic Bezier
    const c1x = obj.x1 + (2 / 3) * (obj.cx - obj.x1);
    const c1y = obj.y1 + (2 / 3) * (obj.cy - obj.y1);
    const c2x = obj.x2 + (2 / 3) * (obj.cx - obj.x2);
    const c2y = obj.y2 + (2 / 3) * (obj.cy - obj.y2);
    base.nodes = [
      { x: obj.x1, y: obj.y1, inX: obj.x1, inY: obj.y1, outX: c1x, outY: c1y, smooth: false },
      { x: obj.x2, y: obj.y2, inX: c2x, inY: c2y, outX: obj.x2, outY: obj.y2, smooth: false }
    ];
    return base;
  }

  if (obj.type === 'ellipse') {
    const { cx, cy, rx, ry, rotation = 0 } = obj;
    const ox = rx * KAPPA;
    const oy = ry * KAPPA;
    const rawNodes = [
      { x: cx, y: cy - ry, inX: cx - ox, inY: cy - ry, outX: cx + ox, outY: cy - ry, smooth: true },
      { x: cx + rx, y: cy, inX: cx + rx, inY: cy - oy, outX: cx + rx, outY: cy + oy, smooth: true },
      { x: cx, y: cy + ry, inX: cx + ox, inY: cy + ry, outX: cx - ox, outY: cy + ry, smooth: true },
      { x: cx - rx, y: cy, inX: cx - rx, inY: cy + oy, outX: cx - rx, outY: cy - oy, smooth: true }
    ];
    base.closed = true;
    base.nodes = rawNodes.map((n) => {
      const p = rotatePoint(n.x, n.y, cx, cy, rotation);
      const pin = rotatePoint(n.inX, n.inY, cx, cy, rotation);
      const pout = rotatePoint(n.outX, n.outY, cx, cy, rotation);
      return { x: p.x, y: p.y, inX: pin.x, inY: pin.y, outX: pout.x, outY: pout.y, smooth: true };
    });
    return base;
  }

  if (obj.type === 'rect') {
    const { x, y, w, h, rotation = 0 } = obj;
    const r = clamp(obj.rx || 0, 0, Math.min(w, h) / 2);
    const cx = x + w / 2;
    const cy = y + h / 2;
    let raw = [];
    if (r <= 0.05) {
      raw = [
        { x, y, inX: x, inY: y, outX: x, outY: y, smooth: false },
        { x: x + w, y, inX: x + w, inY: y, outX: x + w, outY: y, smooth: false },
        { x: x + w, y: y + h, inX: x + w, inY: y + h, outX: x + w, outY: y + h, smooth: false },
        { x, y: y + h, inX: x, inY: y + h, outX: x, outY: y + h, smooth: false }
      ];
    } else {
      const k = r * KAPPA;
      raw = [
        { x: x + r, y, inX: x + r - k, inY: y, outX: x + r, outY: y, smooth: false },
        { x: x + w - r, y, inX: x + w - r, inY: y, outX: x + w - r + k, outY: y, smooth: false },
        { x: x + w, y: y + r, inX: x + w, inY: y + r - k, outX: x + w, outY: y + r, smooth: false },
        { x: x + w, y: y + h - r, inX: x + w, inY: y + h - r, outX: x + w, outY: y + h - r + k, smooth: false },
        { x: x + w - r, y: y + h, inX: x + w - r + k, inY: y + h, outX: x + w - r, outY: y + h, smooth: false },
        { x: x + r, y: y + h, inX: x + r, inY: y + h, outX: x + r - k, outY: y + h, smooth: false },
        { x, y: y + h - r, inX: x, inY: y + h - r + k, outX: x, outY: y + h - r, smooth: false },
        { x, y: y + r, inX: x, inY: y + r, outX: x, outY: y + r - k, smooth: false }
      ];
    }
    base.closed = true;
    base.nodes = raw.map((n) => {
      const p = rotatePoint(n.x, n.y, cx, cy, rotation);
      const pin = rotatePoint(n.inX, n.inY, cx, cy, rotation);
      const pout = rotatePoint(n.outX, n.outY, cx, cy, rotation);
      return { x: p.x, y: p.y, inX: pin.x, inY: pin.y, outX: pout.x, outY: pout.y, smooth: n.smooth };
    });
    return base;
  }

  if (obj.type === 'sketch' && (obj.points || []).length >= 2) {
    const simplified = rdpSimplify(obj.points, 0.7);
    return {
      ...base,
      ...fitSmoothBezierPath(simplified, false)
    };
  }

  return null;
}

// ==========================================================================
// Magnetic Snapping (Grid, Isometric 30° Grid, Object Endpoints/Midpoints/Centers, Sheet Axis)
// ==========================================================================

export function collectSnapCandidates(doc, excludeIds = new Set()) {
  const pts = [];
  // Sheet center symmetry axis point
  pts.push({ x: doc.sheetWidth / 2, y: doc.sheetHeight / 2, kind: 'center' });

  const visibleLayerIds = new Set(doc.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));
  for (const obj of doc.objects) {
    if (excludeIds.has(obj.id) || !visibleLayerIds.has(obj.layerId)) continue;
    addObjectSnapPoints(obj, pts);
  }
  return pts;
}

function addObjectSnapPoints(obj, pts) {
  switch (obj.type) {
    case 'line':
      pts.push({ x: obj.x1, y: obj.y1, kind: 'endpoint' });
      pts.push({ x: obj.x2, y: obj.y2, kind: 'endpoint' });
      pts.push({ x: (obj.x1 + obj.x2) / 2, y: (obj.y1 + obj.y2) / 2, kind: 'midpoint' });
      break;
    case 'rect': {
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      const raw = [
        { x: obj.x, y: obj.y, kind: 'endpoint' },
        { x: obj.x + obj.w, y: obj.y, kind: 'endpoint' },
        { x: obj.x + obj.w, y: obj.y + obj.h, kind: 'endpoint' },
        { x: obj.x, y: obj.y + obj.h, kind: 'endpoint' },
        { x: cx, y: obj.y, kind: 'midpoint' },
        { x: cx, y: obj.y + obj.h, kind: 'midpoint' },
        { x: obj.x, y: cy, kind: 'midpoint' },
        { x: obj.x + obj.w, y: cy, kind: 'midpoint' },
        { x: cx, y: cy, kind: 'center' }
      ];
      for (const p of raw) {
        const r = rotatePoint(p.x, p.y, cx, cy, obj.rotation || 0);
        pts.push({ x: r.x, y: r.y, kind: p.kind });
      }
      break;
    }
    case 'ellipse':
      pts.push({ x: obj.cx, y: obj.cy, kind: 'center' });
      pts.push({ x: obj.cx - obj.rx, y: obj.cy, kind: 'quadrant' });
      pts.push({ x: obj.cx + obj.rx, y: obj.cy, kind: 'quadrant' });
      pts.push({ x: obj.cx, y: obj.cy - obj.ry, kind: 'quadrant' });
      pts.push({ x: obj.cx, y: obj.cy + obj.ry, kind: 'quadrant' });
      break;
    case 'arc':
      pts.push({ x: obj.x1, y: obj.y1, kind: 'endpoint' });
      pts.push({ x: obj.x2, y: obj.y2, kind: 'endpoint' });
      break;
    case 'path':
      for (const n of obj.nodes || []) {
        pts.push({ x: n.x, y: n.y, kind: 'endpoint' });
      }
      break;
    case 'group':
      for (const ch of obj.children || []) addObjectSnapPoints(ch, pts);
      break;
  }
}

export function snapPoint(pt, doc, candidates = [], snapRadiusMm = 2.6) {
  if (!doc.snapEnabled) {
    return { x: pt.x, y: pt.y, snapped: false, guideX: null, guideY: null, snapKind: null };
  }

  // 1. Priority: Object Endpoints / Midpoints / Centers
  let best = null;
  let bestD = snapRadiusMm;
  for (const c of candidates) {
    const d = Math.hypot(c.x - pt.x, c.y - pt.y);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  if (best) {
    return { x: best.x, y: best.y, snapped: true, guideX: best.x, guideY: best.y, snapKind: best.kind };
  }

  // 2. Symmetry centerline snap
  const centerX = doc.sheetWidth / 2;
  if ((doc.symmetryEnabled || doc.gridMode === 'apparel') && Math.abs(pt.x - centerX) < snapRadiusMm * 0.85) {
    return {
      x: centerX,
      y: Math.round(pt.y * 2) / 2,
      snapped: true,
      guideX: centerX,
      guideY: null,
      snapKind: 'axis'
    };
  }

  // 3. Isometric 30° lattice snap
  if (doc.gridMode === 'iso') {
    const step = 5; // 5mm isometric spacing
    const dx = step * Math.cos(Math.PI / 6); // 4.330127
    const dy = step * 0.5; // 2.5
    const col = Math.round(pt.x / dx);
    const parityOffset = (Math.abs(col) % 2) * dy;
    const row = Math.round((pt.y - parityOffset) / step);
    const sx = col * dx;
    const sy = row * step + parityOffset;
    if (Math.hypot(sx - pt.x, sy - pt.y) < snapRadiusMm) {
      return { x: sx, y: sy, snapped: true, guideX: null, guideY: null, snapKind: 'grid' };
    }
  }

  // 4. Orthogonal mm grid snap (2.5mm fine snap on sheet)
  if (doc.gridMode === 'ortho' || doc.gridMode === 'threeview' || doc.gridMode === 'apparel') {
    const step = 2.5;
    const sx = Math.round(pt.x / step) * step;
    const sy = Math.round(pt.y / step) * step;
    if (Math.hypot(sx - pt.x, sy - pt.y) < snapRadiusMm * 0.9) {
      return { x: sx, y: sy, snapped: true, guideX: null, guideY: null, snapKind: 'grid' };
    }
  }

  return { x: pt.x, y: pt.y, snapped: false, guideX: null, guideY: null, snapKind: null };
}

// Constrain angle to 15° increments (or 30° isometric increments)
export function constrainLineEnd(start, end, gridMode = 'ortho') {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) return end;
  const stepRad = gridMode === 'iso' ? Math.PI / 6 : Math.PI / 12; // 30° for iso, 15° general
  const snappedAngle = Math.round(Math.atan2(dy, dx) / stepRad) * stepRad;
  return {
    x: start.x + Math.cos(snappedAngle) * len,
    y: start.y + Math.sin(snappedAngle) * len
  };
}

// ==========================================================================
// Apple Pencil Smart-Shape Recognition & Curve Fitting
// ==========================================================================

export function rdpSimplify(points, epsilon = 0.8) {
  if (points.length <= 2) return points.slice();
  let maxDist = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, index + 1), epsilon);
    const right = rdpSimplify(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

export function fitSmoothBezierPath(pts, closed = false) {
  if (pts.length < 2) {
    return { closed: false, nodes: pts.map((p) => ({ x: p.x, y: p.y, inX: p.x, inY: p.y, outX: p.x, outY: p.y, smooth: true })) };
  }
  const tension = 0.22;
  const n = pts.length;
  const nodes = pts.map((p, i) => {
    const prev = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const tx = (next.x - prev.x) * tension;
    const ty = (next.y - prev.y) * tension;
    return {
      x: p.x,
      y: p.y,
      inX: (!closed && i === 0) ? p.x : p.x - tx,
      inY: (!closed && i === 0) ? p.y : p.y - ty,
      outX: (!closed && i === n - 1) ? p.x : p.x + tx,
      outY: (!closed && i === n - 1) ? p.y : p.y + ty,
      smooth: true
    };
  });
  return { closed, nodes };
}

export function recognizeSmartShape(rawPoints, doc) {
  if (!rawPoints || rawPoints.length < 3) return null;

  let arcLen = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
    if (i > 0) arcLen += dist(rawPoints[i - 1], p);
  }
  if (arcLen < 2.0) return null;

  const first = rawPoints[0];
  const last = rawPoints[rawPoints.length - 1];
  const chord = dist(first, last);
  const w = Math.max(0.5, maxX - minX);
  const h = Math.max(0.5, maxY - minY);
  const diag = Math.hypot(w, h);

  // 1. Straight Line Detection
  let maxLineDev = 0;
  for (const p of rawPoints) {
    maxLineDev = Math.max(maxLineDev, distToSegment(p, first, last));
  }
  if (chord / arcLen > 0.91 || maxLineDev < Math.max(1.6, chord * 0.045)) {
    let p1 = { x: first.x, y: first.y };
    let p2 = { x: last.x, y: last.y };
    // Auto-snap near cardinal & 30°/45° CAD angles
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    const cadAngles = [0, 30, 45, 60, 90, 120, 135, 150, 180, -30, -45, -60, -90, -120, -135, -150, -180];
    for (const deg of cadAngles) {
      const rad = (deg * Math.PI) / 180;
      if (Math.abs(ang - rad) < (5.5 * Math.PI) / 180) {
        p2 = { x: p1.x + Math.cos(rad) * chord, y: p1.y + Math.sin(rad) * chord };
        break;
      }
    }
    return { type: 'line', x1: roundMm(p1.x, 1), y1: roundMm(p1.y, 1), x2: roundMm(p2.x, 1), y2: roundMm(p2.y, 1), label: '直線に自動補正' };
  }

  // 2. Closed Shape Detection (Circle/Ellipse vs Rectangle vs Polygon)
  const isClosed = chord < Math.max(9.0, arcLen * 0.23);
  if (isClosed && w > 3 && h > 3) {
    const cx = minX + w / 2;
    const cy = minY + h / 2;
    let rx = w / 2;
    let ry = h / 2;

    let ellipseErr = 0;
    let rectErr = 0;
    for (const p of rawPoints) {
      const rNorm = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
      ellipseErr += Math.abs(rNorm - 1);

      const dEdge = Math.min(
        Math.abs(p.x - minX),
        Math.abs(p.x - maxX),
        Math.abs(p.y - minY),
        Math.abs(p.y - maxY)
      );
      rectErr += dEdge / Math.max(w, h);
    }
    ellipseErr /= rawPoints.length;
    rectErr /= rawPoints.length;

    if (ellipseErr < 0.22 && ellipseErr < rectErr * 2.1) {
      let label = '楕円に自動補正';
      if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.17 || doc?.constrainEnabled) {
        const rAvg = (rx + ry) / 2;
        rx = rAvg;
        ry = rAvg;
        label = '正円に自動補正';
      }
      return {
        type: 'ellipse',
        cx: roundMm(cx, 1),
        cy: roundMm(cy, 1),
        rx: roundMm(rx, 1),
        ry: roundMm(ry, 1),
        rotation: 0,
        label
      };
    }

    if (rectErr < 0.115) {
      let rw = w;
      let rh = h;
      let label = '長方形に自動補正';
      if (Math.abs(w - h) / Math.max(w, h) < 0.11 || doc?.constrainEnabled) {
        const avg = (w + h) / 2;
        rw = avg;
        rh = avg;
        label = '正方形に自動補正';
      }
      return {
        type: 'rect',
        x: roundMm(minX, 1),
        y: roundMm(minY, 1),
        w: roundMm(rw, 1),
        h: roundMm(rh, 1),
        rx: 0,
        rotation: 0,
        label
      };
    }

    // Closed Polygon (Triangle / Diamond / Trapezoid)
    const polyPts = rdpSimplify(rawPoints, Math.max(1.8, diag * 0.045));
    if (polyPts.length >= 4 && polyPts.length <= 8) {
      const verts = polyPts.slice(0, -1);
      return {
        type: 'path',
        closed: true,
        nodes: verts.map((v) => ({
          x: roundMm(v.x, 1),
          y: roundMm(v.y, 1),
          inX: roundMm(v.x, 1),
          inY: roundMm(v.y, 1),
          outX: roundMm(v.x, 1),
          outY: roundMm(v.y, 1),
          smooth: false
        })),
        label: `${verts.length}角形パスに自動補正`
      };
    }
  }

  // 3. Open Curve or Sharp Corner Polyline -> Clean Cubic Bezier Vector Path!
  const sharpVerts = rdpSimplify(rawPoints, Math.max(1.6, diag * 0.05));
  if (sharpVerts.length === 3) {
    // Check turning angle: if sharp corner (~60°-130°), make crisp corner path; if gentle arc, make smooth Arc!
    const v1x = sharpVerts[1].x - sharpVerts[0].x;
    const v1y = sharpVerts[1].y - sharpVerts[0].y;
    const v2x = sharpVerts[2].x - sharpVerts[1].x;
    const v2y = sharpVerts[2].y - sharpVerts[1].y;
    const l1 = Math.hypot(v1x, v1y) || 1;
    const l2 = Math.hypot(v2x, v2y) || 1;
    const cosA = (v1x * v2x + v1y * v2y) / (l1 * l2);
    // Test midpoint deviation for smooth arc vs L-corner
    const midIdx = Math.floor(rawPoints.length / 2);
    const midPt = rawPoints[midIdx];
    const cornerDist = dist(midPt, sharpVerts[1]);
    if (cornerDist < Math.max(2.2, diag * 0.04) && cosA < 0.65) {
      return {
        type: 'path',
        closed: false,
        nodes: sharpVerts.map((v) => ({
          x: roundMm(v.x, 1),
          y: roundMm(v.y, 1),
          inX: roundMm(v.x, 1),
          inY: roundMm(v.y, 1),
          outX: roundMm(v.x, 1),
          outY: roundMm(v.y, 1),
          smooth: false
        })),
        label: '折れ線パスに自動補正'
      };
    }
  }

  const smoothSample = rdpSimplify(rawPoints, Math.max(1.1, diag * 0.025));
  const fitted = fitSmoothBezierPath(smoothSample, isClosed);
  return {
    type: 'path',
    closed: fitted.closed,
    nodes: fitted.nodes,
    label: '滑らかなベジェ曲線に補正'
  };
}

// Create mirrored twin of a vector object across vertical axis x = axisX
export function createMirroredObject(obj, axisX) {
  const clone = structuredClone(obj);
  clone.id = uid(obj.type);
  scaleObject(clone, axisX, 0, -1, 1);
  return clone;
}
