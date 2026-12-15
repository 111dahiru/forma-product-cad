// ==========================================================================
// FORMA Studio — High-DPI Canvas2D CAD & Illustrator Vector Renderer
// ==========================================================================

import {
  computeDimensionGeometry,
  getCombinedBounds,
  getObjectBounds
} from './geometry.js';

// Pre-built offscreen hatch pattern cache
const patternCache = new Map();

function getHatchPattern(ctx, hatchType, color) {
  const key = `${hatchType}_${color}`;
  if (patternCache.has(key)) return patternCache.get(key);

  const size = 24;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');

  // Subtle background wash
  octx.fillStyle = hexToRgba(color, 0.14);
  octx.fillRect(0, 0, size, size);

  octx.strokeStyle = hexToRgba(color, 0.75);
  octx.fillStyle = hexToRgba(color, 0.75);
  octx.lineWidth = 1.4;

  if (hatchType === 'hatch45' || hatchType === 'cross') {
    octx.beginPath();
    octx.moveTo(-6, size + 6);
    octx.lineTo(size + 6, -6);
    octx.moveTo(-6, 6);
    octx.lineTo(6, -6);
    octx.moveTo(size - 6, size + 6);
    octx.lineTo(size + 6, size - 6);
    octx.stroke();
  }
  if (hatchType === 'cross') {
    octx.beginPath();
    octx.moveTo(-6, -6);
    octx.lineTo(size + 6, size + 6);
    octx.moveTo(size - 6, -6);
    octx.lineTo(size + 6, 6);
    octx.moveTo(-6, size - 6);
    octx.lineTo(6, size + 6);
    octx.stroke();
  }
  if (hatchType === 'dots') {
    const spots = [
      [6, 6],
      [18, 6],
      [12, 18],
      [0, 18],
      [24, 18]
    ];
    for (const [sx, sy] of spots) {
      octx.beginPath();
      octx.arc(sx, sy, 1.5, 0, Math.PI * 2);
      octx.fill();
    }
  }

  const pat = ctx.createPattern(off, 'repeat');
  if (pat && pat.setTransform) {
    // Scale pattern from pixel space into sheet mm space (1 pattern tile = 4mm)
    const m = new DOMMatrix().scale(4 / size, 4 / size);
    pat.setTransform(m);
  }
  patternCache.set(key, pat);
  return pat;
}

export function hexToRgba(hex, alpha = 1) {
  if (!hex || hex === 'none') return 'rgba(0,0,0,0)';
  if (hex.startsWith('rgba') || hex.startsWith('rgb')) return hex;
  let c = hex.replace('#', '');
  if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  const num = parseInt(c, 16);
  if (Number.isNaN(num)) return hex;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getDashArrayMm(dash, strokeWidth = 0.5) {
  const w = Math.max(0.2, strokeWidth);
  switch (dash) {
    case 'dashed':
      return [2.6, 1.5];
    case 'center':
      return [5.5, 1.4, 0.9, 1.4];
    case 'stitch':
      return [1.6, 1.25];
    case 'twinstitch':
      return [1.7, 1.25];
    case 'dotted':
      return [w * 0.8, 1.4];
    default:
      return [];
  }
}

// ==========================================================================
// Core Sheet Renderer (Used for both Live Interactive Canvas & 300-DPI Export)
// Assumes ctx current transform maps 1 unit = 1 sheet millimeter (mm)
// ==========================================================================

export function renderDocumentToContext(ctx, doc, opts = {}) {
  const {
    includePaper = true,
    includeGrid = true,
    includeUnderlay = true,
    includeSketch = true,
    includeTitleBlock = true,
    isExport = false
  } = opts;

  const W = doc.sheetWidth;
  const H = doc.sheetHeight;

  // 1. Paper Sheet Background
  if (includePaper) {
    ctx.fillStyle = '#FCFBF8'; // Warm precision drafting vellum white
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Reference Image Underlay
  if (includeUnderlay && doc.underlay && doc._underlayImg) {
    ctx.save();
    ctx.globalAlpha = doc.underlay.opacity ?? 0.38;
    const scale = doc.underlay.scale ?? 1.0;
    const iw = (doc.underlay.w || W * 0.7) * scale;
    const ih = (doc.underlay.h || H * 0.7) * scale;
    const ix = (W - iw) / 2 + (doc.underlay.offsetX || 0);
    const iy = (H - ih) / 2 + (doc.underlay.offsetY || 0);
    ctx.drawImage(doc._underlayImg, ix, iy, iw, ih);
    ctx.restore();
  }

  // 3. Technical Grids & Domain Guides
  if (includeGrid && doc.gridMode !== 'none') {
    drawSheetGrid(ctx, doc);
  }

  // 4. Layers (Bottom-to-Top: doc.layers is ordered Top-to-Bottom in UI)
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i];
    if (!layer.visible) continue;
    if (!includeSketch && layer.role === 'sketch') continue;

    ctx.save();
    ctx.globalAlpha = layer.opacity ?? 1.0;

    for (const obj of doc.objects) {
      if (obj.layerId !== layer.id) continue;
      if (!includeSketch && obj.type === 'sketch' && obj.brush === 'bluepencil') continue;
      drawVectorObject(ctx, obj, doc);
    }
    ctx.restore();
  }

  // 5. Title Block & Sheet Frame
  if (includeTitleBlock && doc.titleBlock?.style && doc.titleBlock.style !== 'none') {
    drawTitleBlock(ctx, doc);
  }

  // Crisp paper outline on screen
  if (!isExport) {
    ctx.save();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.lineWidth = 0.25;
    ctx.strokeRect(0, 0, W, H);
    ctx.restore();
  }
}

// ==========================================================================
// Drafting Grids (Ortho mm, Isometric 30°, 3-View Projection, Apparel Torso)
// ==========================================================================

function drawSheetGrid(ctx, doc) {
  const W = doc.sheetWidth;
  const H = doc.sheetHeight;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();

  if (doc.gridMode === 'iso') {
    const step = 5;
    const tan30 = Math.tan(Math.PI / 6);
    const dx = step * Math.cos(Math.PI / 6);

    // Vertical lines
    ctx.lineWidth = 0.12;
    ctx.strokeStyle = 'rgba(14, 165, 233, 0.22)';
    ctx.beginPath();
    for (let x = 0; x <= W; x += dx) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    ctx.stroke();

    // +30° & -30° isometric lines
    const span = W * tan30 + H;
    ctx.beginPath();
    for (let y = -W * tan30; y <= span; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y + W * tan30);
      ctx.moveTo(0, y);
      ctx.lineTo(W, y - W * tan30);
    }
    ctx.stroke();
  } else {
    // Orthogonal 5mm minor & 10mm major & 50mm bold lines
    ctx.lineWidth = 0.1;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.beginPath();
    for (let x = 5; x < W; x += 5) {
      if (x % 10 === 0) continue;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = 5; y < H; y += 5) {
      if (y % 10 === 0) continue;
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();

    ctx.lineWidth = 0.15;
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.28)';
    ctx.beginPath();
    for (let x = 10; x < W; x += 10) {
      if (x % 50 === 0) continue;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = 10; y < H; y += 10) {
      if (y % 50 === 0) continue;
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();

    ctx.lineWidth = 0.22;
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.36)';
    ctx.beginPath();
    for (let x = 50; x < W; x += 50) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = 50; y < H; y += 50) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();
  }

  // Third-Angle 3-View Orthographic Guides
  if (doc.gridMode === 'threeview') {
    const splitX = W * 0.56;
    const splitY = H * 0.44;
    ctx.save();
    ctx.strokeStyle = 'rgba(2, 132, 199, 0.48)';
    ctx.lineWidth = 0.28;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(splitX, 8);
    ctx.lineTo(splitX, H - 8);
    ctx.moveTo(8, splitY);
    ctx.lineTo(W - 8, splitY);
    // 45° Miter projection line in top-right quadrant
    const miterLen = Math.min(W - splitX - 10, splitY - 10);
    ctx.moveTo(splitX, splitY);
    ctx.lineTo(splitX + miterLen, splitY - miterLen);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(2, 132, 199, 0.65)';
    ctx.font = '600 2.8px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText('TOP VIEW (平面図)', 12, 14);
    ctx.fillText('FRONT VIEW (正面図)', 12, splitY + 6);
    ctx.fillText('RIGHT VIEW (右側面図)', splitX + 4, splitY + 6);
    ctx.fillText('45° 投影補助線', splitX + 6, 14);
    ctx.restore();
  }

  // Apparel Garment Centerline & Proportion Guide
  if (doc.gridMode === 'apparel') {
    const cx = W * 0.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(234, 88, 12, 0.45)';
    ctx.lineWidth = 0.28;
    ctx.setLineDash([4, 1.5, 1, 1.5]);
    ctx.beginPath();
    ctx.moveTo(cx, 10);
    ctx.lineTo(cx, H - 25);
    ctx.stroke();

    const guides = [
      { y: H * 0.20, lbl: 'SHOULDER / 肩線' },
      { y: H * 0.34, lbl: 'CHEST / 胸囲' },
      { y: H * 0.52, lbl: 'WAIST / 胴囲' },
      { y: H * 0.68, lbl: 'HIP / 裾・腰囲' }
    ];
    ctx.strokeStyle = 'rgba(14, 165, 233, 0.32)';
    ctx.setLineDash([2, 2]);
    ctx.fillStyle = 'rgba(14, 165, 233, 0.72)';
    ctx.font = '600 2.5px -apple-system, "Hiragino Sans", sans-serif';
    for (const g of guides) {
      ctx.beginPath();
      ctx.moveTo(cx - 58, g.y);
      ctx.lineTo(cx + 58, g.y);
      ctx.stroke();
      ctx.fillText(g.lbl, cx + 60, g.y + 0.8);
    }
    ctx.restore();
  }

  ctx.restore();
}

// ==========================================================================
// Vector Object Drawing
// ==========================================================================

export function drawVectorObject(ctx, obj, doc) {
  if (!obj) return;
  const style = obj.style || {};
  ctx.save();
  if (style.opacity !== undefined && style.opacity < 1) {
    ctx.globalAlpha *= style.opacity;
  }

  switch (obj.type) {
    case 'rect':
      drawRectObject(ctx, obj, style);
      break;
    case 'ellipse':
      drawEllipseObject(ctx, obj, style);
      break;
    case 'line':
      drawLineObject(ctx, obj, style);
      break;
    case 'arc':
      drawArcObject(ctx, obj, style);
      break;
    case 'path':
      drawBezierPathObject(ctx, obj, style);
      break;
    case 'sketch':
      drawSketchStroke(ctx, obj, style);
      break;
    case 'dimension':
      drawDimensionObject(ctx, obj, doc, style);
      break;
    case 'callout':
      drawCalloutObject(ctx, obj, style);
      break;
    case 'text':
      drawTextObject(ctx, obj, style);
      break;
    case 'group':
      for (const ch of obj.children || []) {
        drawVectorObject(ctx, ch, doc);
      }
      break;
  }

  ctx.restore();
}

function applyFillAndStroke(ctx, style, isClosed = true) {
  // Fill / Section Hatch
  if (isClosed && style.fill && style.fill !== 'none') {
    if (style.hatch && style.hatch !== 'solid') {
      const pat = getHatchPattern(ctx, style.hatch, style.fill);
      ctx.fillStyle = pat || style.fill;
    } else {
      ctx.fillStyle = style.fill;
    }
    ctx.fill();
  }

  // Stroke
  if (style.stroke && style.stroke !== 'none' && (style.strokeWidth ?? 0.5) > 0) {
    const sw = style.strokeWidth ?? 0.5;
    ctx.strokeStyle = style.stroke;
    ctx.lineCap = style.dash === 'stitch' || style.dash === 'twinstitch' ? 'round' : 'round';
    ctx.lineJoin = 'round';

    if (style.dash === 'twinstitch') {
      // Twin-needle apparel double stitch effect: draw wide outer dashed rail + inner knockout + crisp twin threads
      ctx.save();
      ctx.setLineDash(getDashArrayMm('twinstitch', sw));
      ctx.lineWidth = sw + 1.05;
      ctx.stroke();
      ctx.globalCompositeOperation = 'destination-out';
      // Instead of punching paper, overdraw paper warm white center channel
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = '#FCFBF8';
      ctx.lineWidth = 0.65;
      ctx.setLineDash([]);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.lineWidth = sw;
      ctx.setLineDash(getDashArrayMm(style.dash, sw));
      ctx.stroke();
    }
  }
}

function traceRoundedRect(ctx, x, y, w, h, r = 0) {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  if (rad <= 0.01) {
    ctx.rect(x, y, w, h);
  } else {
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x + rad, y + h);
    ctx.arcTo(x, y + h, x, y + h - rad, rad);
    ctx.lineTo(x, y + rad);
    ctx.arcTo(x, y, x + rad, y, rad);
    ctx.closePath();
  }
}

function drawRectObject(ctx, obj, style) {
  const cx = obj.x + obj.w / 2;
  const cy = obj.y + obj.h / 2;
  ctx.save();
  if (obj.rotation) {
    ctx.translate(cx, cy);
    ctx.rotate((obj.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  traceRoundedRect(ctx, obj.x, obj.y, obj.w, obj.h, obj.rx || 0);
  applyFillAndStroke(ctx, style, true);
  ctx.restore();
}

function drawEllipseObject(ctx, obj, style) {
  ctx.save();
  ctx.translate(obj.cx, obj.cy);
  if (obj.rotation) ctx.rotate((obj.rotation * Math.PI) / 180);
  ctx.beginPath();
  ctx.ellipse(0, 0, Math.max(0.1, Math.abs(obj.rx)), Math.max(0.1, Math.abs(obj.ry)), 0, 0, Math.PI * 2);
  applyFillAndStroke(ctx, style, true);
  ctx.restore();
}

function drawLineObject(ctx, obj, style) {
  ctx.beginPath();
  ctx.moveTo(obj.x1, obj.y1);
  ctx.lineTo(obj.x2, obj.y2);
  applyFillAndStroke(ctx, style, false);
}

function drawArcObject(ctx, obj, style) {
  ctx.beginPath();
  ctx.moveTo(obj.x1, obj.y1);
  ctx.quadraticCurveTo(obj.cx, obj.cy, obj.x2, obj.y2);
  applyFillAndStroke(ctx, style, false);
}

function drawBezierPathObject(ctx, obj, style) {
  const nodes = obj.nodes || [];
  if (nodes.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y);
  const segCount = obj.closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < segCount; i++) {
    const n0 = nodes[i];
    const n1 = nodes[(i + 1) % nodes.length];
    ctx.bezierCurveTo(
      n0.outX ?? n0.x,
      n0.outY ?? n0.y,
      n1.inX ?? n1.x,
      n1.inY ?? n1.y,
      n1.x,
      n1.y
    );
  }
  if (obj.closed) ctx.closePath();
  applyFillAndStroke(ctx, style, Boolean(obj.closed));
}

function drawSketchStroke(ctx, obj, style) {
  const pts = obj.points || [];
  if (pts.length === 0) return;
  const baseW = style.strokeWidth ?? 0.5;
  const color = style.stroke || '#38BDF8';
  const isMarker = obj.brush === 'marker';

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = isMarker ? 'butt' : 'round';
  ctx.lineJoin = 'round';

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, (baseW * (pts[0].p || 0.5)) / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (isMarker) {
    // Smooth continuous marker ribbon so translucent overlap doesn't band at joints
    ctx.lineWidth = baseW;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Variable-width pressure-sensitive Apple Pencil spline
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const pressure = ((p0.p ?? 0.6) + (p1.p ?? 0.6)) * 0.5;
    ctx.lineWidth = Math.max(0.08, baseW * (0.35 + pressure * 0.95));
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
  ctx.restore();
}

export function formatDimensionLabel(obj, doc) {
  if (obj.textOverride && String(obj.textOverride).trim().length > 0) {
    return String(obj.textOverride).trim();
  }
  const sheetLen = Math.hypot(obj.x2 - obj.x1, obj.y2 - obj.y1);
  const realMm = sheetLen * (doc?.scale || 1);
  const rounded = Math.round(realMm * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : `${rounded.toFixed(1)}`;
}

function drawArrowhead(ctx, tipX, tipY, dirX, dirY, len = 2.4, halfW = 0.85) {
  const bx = tipX - dirX * len;
  const by = tipY - dirY * len;
  const nx = -dirY;
  const ny = dirX;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(bx + nx * halfW, by + ny * halfW);
  ctx.lineTo(bx - nx * halfW, by - ny * halfW);
  ctx.closePath();
  ctx.fill();
}

function drawDimensionObject(ctx, obj, doc, style) {
  const g = computeDimensionGeometry(obj);
  const color = style.stroke || '#DC2626';
  const lw = Math.min(0.35, style.strokeWidth || 0.25);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.setLineDash([]);

  // Extension lines
  ctx.beginPath();
  ctx.moveTo(g.ext1Start.x, g.ext1Start.y);
  ctx.lineTo(g.ext1End.x, g.ext1End.y);
  ctx.moveTo(g.ext2Start.x, g.ext2Start.y);
  ctx.lineTo(g.ext2End.x, g.ext2End.y);
  // Main dimension line
  ctx.moveTo(g.d1.x, g.d1.y);
  ctx.lineTo(g.d2.x, g.d2.y);
  ctx.stroke();

  // JIS crisp arrowheads
  if (g.len > 5) {
    drawArrowhead(ctx, g.d1.x, g.d1.y, -g.ux, -g.uy, 2.3, 0.75);
    drawArrowhead(ctx, g.d2.x, g.d2.y, g.ux, g.uy, 2.3, 0.75);
  }

  // Real-world mm text pill above dimension line
  const label = formatDimensionLabel(obj, doc);
  ctx.translate(g.mid.x, g.mid.y);
  ctx.rotate(g.angle);
  ctx.font = '600 3.2px -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = '#FCFBF8';
  ctx.fillRect(-tw / 2 - 0.9, -3.5, tw + 1.8, 3.3);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(label, 0, -0.8);
  ctx.restore();
}

function drawCalloutObject(ctx, obj, style) {
  const color = style.stroke || '#111827';
  const text = obj.text || '材質・仕様指示';
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 0.28;
  ctx.setLineDash([]);

  ctx.font = '600 3.2px -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
  const textW = Math.max(18, ctx.measureText(text).width + 3);
  const dir = obj.ex >= obj.tx ? 1 : -1;
  const shelfEndX = obj.ex + dir * textW;

  // Leader line + horizontal shelf
  ctx.beginPath();
  ctx.moveTo(obj.tx, obj.ty);
  ctx.lineTo(obj.ex, obj.ey);
  ctx.lineTo(shelfEndX, obj.ey);
  ctx.stroke();

  // Target dot or arrow
  if (obj.marker === 'dot') {
    ctx.beginPath();
    ctx.arc(obj.tx, obj.ty, 0.95, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const dx = obj.tx - obj.ex;
    const dy = obj.ty - obj.ey;
    const l = Math.hypot(dx, dy) || 1;
    drawArrowhead(ctx, obj.tx, obj.ty, dx / l, dy / l, 2.4, 0.8);
  }

  ctx.textAlign = dir > 0 ? 'left' : 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, obj.ex + dir * 1.2, obj.ey - 1.1);
  ctx.restore();
}

function drawTextObject(ctx, obj, style) {
  const color = style.stroke || '#111827';
  const fs = obj.fontSize || 3.8;
  const lines = String(obj.text || '').split('\n');
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `600 ${fs}px -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif`;
  ctx.textAlign = obj.align || 'left';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((line, idx) => {
    ctx.fillText(line, obj.x, obj.y + idx * fs * 1.3);
  });
  ctx.restore();
}

// ==========================================================================
// Specialized Title Blocks (JIS Industrial, Apparel Tech Pack, Architectural)
// ==========================================================================

function drawTitleBlock(ctx, doc) {
  const W = doc.sheetWidth;
  const H = doc.sheetHeight;
  const tb = doc.titleBlock || {};
  const m = 6; // 6mm sheet margin

  ctx.save();
  ctx.strokeStyle = '#1E293B';
  ctx.fillStyle = '#0F172A';
  ctx.setLineDash([]);

  // Outer perimeter frame
  ctx.lineWidth = 0.45;
  ctx.strokeRect(m, m, W - m * 2, H - m * 2);

  if (tb.style === 'jis') {
    // Centering tick marks on 4 sides (JIS B 0001)
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    ctx.moveTo(W / 2, m - 2.5);
    ctx.lineTo(W / 2, m + 2.5);
    ctx.moveTo(W / 2, H - m - 2.5);
    ctx.lineTo(W / 2, H - m + 2.5);
    ctx.moveTo(m - 2.5, H / 2);
    ctx.lineTo(m + 2.5, H / 2);
    ctx.moveTo(W - m - 2.5, H / 2);
    ctx.lineTo(W - m + 2.5, H / 2);
    ctx.stroke();

    // Bottom-Right JIS Title Block Box (132 x 28 mm)
    const bw = Math.min(132, W - m * 2 - 8);
    const bh = 28;
    const bx = W - m - bw;
    const by = H - m - bh;

    ctx.fillStyle = '#FCFBF8';
    ctx.fillRect(bx, by, bw, bh);
    ctx.lineWidth = 0.4;
    ctx.strokeRect(bx, by, bw, bh);

    // Internal grid lines
    ctx.lineWidth = 0.22;
    ctx.beginPath();
    ctx.moveTo(bx, by + 9);
    ctx.lineTo(bx + bw, by + 9);
    ctx.moveTo(bx, by + 18.5);
    ctx.lineTo(bx + bw, by + 18.5);
    ctx.moveTo(bx + 26, by);
    ctx.lineTo(bx + 26, by + bh);
    ctx.moveTo(bx + bw - 34, by);
    ctx.lineTo(bx + bw - 34, by + bh);
    ctx.stroke();

    // Third-Angle Projection Symbol (第三角法記号) inside top-left cell!
    drawThirdAngleSymbol(ctx, bx + 13, by + 4.5);

    // Labels & values
    ctx.fillStyle = '#64748B';
    ctx.font = '500 2.0px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText('図面名称 / TITLE', bx + 28, by + 2.7);
    ctx.fillText('品番 / DWG NO.', bx + bw - 32, by + 2.7);
    ctx.fillText('尺度 / SCALE', bx + 2, by + 11.7);
    ctx.fillText('材質・仕上 / MATERIAL & FINISH', bx + 28, by + 11.7);
    ctx.fillText('日付 / DATE', bx + bw - 32, by + 11.7);
    ctx.fillText('単位', bx + 2, by + 21.2);
    ctx.fillText('備考 / NOTES', bx + 28, by + 21.2);
    ctx.fillText('設計 / DESIGN', bx + bw - 32, by + 21.2);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 3.3px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText(truncateStr(doc.title, 22), bx + 28, by + 7.2);
    ctx.font = '700 2.8px ui-monospace, "SF Mono", sans-serif';
    ctx.fillText(truncateStr(tb.partNo || 'PRD-01', 13), bx + bw - 32, by + 7.2);
    ctx.fillText(`1 : ${doc.scale}`, bx + 3, by + 16.5);
    ctx.fillText('mm', bx + 8, by + 25.8);
    ctx.fillText(tb.date || '', bx + bw - 32, by + 16.5);

    ctx.font = '600 2.5px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText(truncateStr(tb.material || '', 28), bx + 28, by + 16.5);
    ctx.fillText(truncateStr(tb.notes || '', 28), bx + 28, by + 25.8);
    ctx.fillText(truncateStr(tb.designer || '', 13), bx + bw - 32, by + 25.8);
  } else if (tb.style === 'apparel') {
    // Apparel Tech Pack Top Header Strip & Bottom Material Table
    const hh = 15;
    ctx.fillStyle = '#FCFBF8';
    ctx.fillRect(m, m, W - m * 2, hh);
    ctx.lineWidth = 0.35;
    ctx.strokeRect(m, m, W - m * 2, hh);

    const c1 = m + 56;
    const c2 = m + 148;
    const c3 = W - m - 52;
    const c4 = W - m - 26;
    ctx.lineWidth = 0.22;
    ctx.beginPath();
    for (const cx of [c1, c2, c3, c4]) {
      ctx.moveTo(cx, m);
      ctx.lineTo(cx, m + hh);
    }
    ctx.stroke();

    ctx.fillStyle = '#64748B';
    ctx.font = '600 2.0px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText('BRAND / LINE', m + 3, m + 3.5);
    ctx.fillText('ITEM / SPECIFICATION TITLE', c1 + 3, m + 3.5);
    ctx.fillText('STYLE NO.', c2 + 3, m + 3.5);
    ctx.fillText('SCALE', c3 + 3, m + 3.5);
    ctx.fillText('DATE', c4 + 3, m + 3.5);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 3.0px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText(truncateStr(tb.designer || 'FORMA APPAREL', 18), m + 3, m + 10.5);
    ctx.fillText(truncateStr(doc.title, 26), c1 + 3, m + 10.5);
    ctx.font = '700 2.9px ui-monospace, sans-serif';
    ctx.fillText(truncateStr(tb.partNo || 'ST-001', 14), c2 + 3, m + 10.5);
    ctx.fillText(`1:${doc.scale}`, c3 + 3, m + 10.5);
    ctx.font = '600 2.4px ui-monospace, sans-serif';
    ctx.fillText(tb.date || '', c4 + 2, m + 10.5);

    // Bottom spec bar
    const fh = 13;
    const fy = H - m - fh;
    ctx.fillStyle = '#FCFBF8';
    ctx.fillRect(m, fy, W - m * 2, fh);
    ctx.strokeRect(m, fy, W - m * 2, fh);
    ctx.beginPath();
    ctx.moveTo(W / 2, fy);
    ctx.lineTo(W / 2, fy + fh);
    ctx.stroke();

    ctx.fillStyle = '#64748B';
    ctx.font = '600 2.0px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText('FABRIC & TRIMS (素材・混率・付属)', m + 3, fy + 3.4);
    ctx.fillText('CONSTRUCTION & STITCHING NOTES (縫製・仕様指示)', W / 2 + 3, fy + 3.4);
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 2.6px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText(truncateStr(tb.material || '', 42), m + 3, fy + 9.4);
    ctx.fillText(truncateStr(tb.notes || '', 42), W / 2 + 3, fy + 9.4);
  } else if (tb.style === 'arch') {
    // Architectural / Millwork Bottom Strip + Graphic Scale Bar
    const fh = 16;
    const fy = H - m - fh;
    ctx.fillStyle = '#FCFBF8';
    ctx.fillRect(m, fy, W - m * 2, fh);
    ctx.lineWidth = 0.35;
    ctx.strokeRect(m, fy, W - m * 2, fh);

    // Graphic scale bar (50mm on sheet = 50 * doc.scale mm real world!)
    const barX = m + 6;
    const barY = fy + 9;
    const segMm = 10; // 5 segments of 10mm = 50mm
    ctx.lineWidth = 0.22;
    for (let s = 0; s < 5; s++) {
      ctx.fillStyle = s % 2 === 0 ? '#0F172A' : '#FCFBF8';
      ctx.fillRect(barX + s * segMm, barY, segMm, 2.2);
      ctx.strokeRect(barX + s * segMm, barY, segMm, 2.2);
    }
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 2.2px ui-monospace, sans-serif';
    ctx.fillText(`SCALE 1:${doc.scale}`, barX, fy + 5.2);
    ctx.fillText('0', barX, barY + 5.2);
    ctx.fillText(`${25 * doc.scale}`, barX + 22, barY + 5.2);
    ctx.fillText(`${50 * doc.scale} mm`, barX + 46, barY + 5.2);

    const d1 = m + 72;
    const d2 = W - m - 110;
    const d3 = W - m - 36;
    ctx.beginPath();
    for (const dx of [d1, d2, d3]) {
      ctx.moveTo(dx, fy);
      ctx.lineTo(dx, fy + fh);
    }
    ctx.stroke();

    ctx.fillStyle = '#64748B';
    ctx.font = '600 2.0px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText('DRAWING TITLE / 図面名称', d1 + 3, fy + 3.6);
    ctx.fillText('SPECIFICATION / 仕上・備考', d2 + 3, fy + 3.6);
    ctx.fillText('DWG NO. / STUDIO', d3 + 3, fy + 3.6);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 3.2px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText(truncateStr(doc.title, 28), d1 + 3, fy + 10.5);
    ctx.font = '600 2.4px -apple-system, "Hiragino Sans", sans-serif';
    ctx.fillText(truncateStr(`${tb.material || ''} / ${tb.notes || ''}`, 34), d2 + 3, fy + 10.5);
    ctx.font = '700 2.8px ui-monospace, sans-serif';
    ctx.fillText(truncateStr(tb.partNo || 'A-101', 12), d3 + 3, fy + 8.6);
    ctx.font = '500 2.1px -apple-system, sans-serif';
    ctx.fillText(truncateStr(tb.designer || '', 14), d3 + 3, fy + 13.4);
  }

  ctx.restore();
}

function drawThirdAngleSymbol(ctx, cx, cy) {
  ctx.save();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 0.25;
  // Concentric circles on left
  ctx.beginPath();
  ctx.arc(cx - 4.5, cy, 1.3, 0, Math.PI * 2);
  ctx.moveTo(cx - 2.1, cy);
  ctx.arc(cx - 4.5, cy, 2.4, 0, Math.PI * 2);
  // Truncated cone on right
  ctx.moveTo(cx + 0.5, cy - 1.3);
  ctx.lineTo(cx + 6.5, cy - 2.4);
  ctx.lineTo(cx + 6.5, cy + 2.4);
  ctx.lineTo(cx + 0.5, cy + 1.3);
  ctx.closePath();
  ctx.stroke();

  // Centerline through symbol
  ctx.lineWidth = 0.16;
  ctx.setLineDash([2.2, 0.8, 0.5, 0.8]);
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy);
  ctx.lineTo(cx + 8, cy);
  ctx.stroke();
  ctx.restore();
}

function truncateStr(s, maxLen) {
  const str = String(s || '');
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
}

// ==========================================================================
// Interactive Viewport Renderer (Selection Handles, Bezier Nodes, Live HUD)
// ==========================================================================

export class CanvasRenderer {
  constructor(canvas, store) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.store = store;
    this.dpr = window.devicePixelRatio || 1;
    this.overlay = {
      draftObject: null,
      draftMirror: null,
      penPreviewPt: null,
      marquee: null,
      snapIndicator: null,
      hudBadge: null // { x, y, text } in sheet mm
    };
  }

  resize(width, height) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = Math.max(1, Math.floor(width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(height * this.dpr));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.render();
  }

  render() {
    const ctx = this.ctx;
    const { doc, view } = this.store;
    const wPx = this.canvas.width / this.dpr;
    const hPx = this.canvas.height / this.dpr;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, wPx, hPx);

    // Subtle paper drop shadow in screen pixels
    const sTopLeft = this.store.sheetToScreen(0, 0);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fillRect(
      sTopLeft.x + 6,
      sTopLeft.y + 10,
      doc.sheetWidth * view.zoom,
      doc.sheetHeight * view.zoom
    );
    ctx.restore();

    // Enter Sheet Millimeter Space!
    ctx.save();
    ctx.translate(view.panX, view.panY);
    ctx.scale(view.zoom, view.zoom);

    renderDocumentToContext(ctx, doc, {
      includePaper: true,
      includeGrid: true,
      includeUnderlay: true,
      includeSketch: true,
      includeTitleBlock: true,
      isExport: false
    });

    // Live Symmetry Axis Overlay
    if (doc.symmetryEnabled) {
      const axisX = doc.sheetWidth / 2;
      ctx.save();
      ctx.strokeStyle = 'rgba(240, 90, 36, 0.72)';
      ctx.lineWidth = 1.4 / view.zoom;
      ctx.setLineDash([5 / view.zoom, 3 / view.zoom]);
      ctx.beginPath();
      ctx.moveTo(axisX, -6);
      ctx.lineTo(axisX, doc.sheetHeight + 6);
      ctx.stroke();
      ctx.restore();
    }

    // Active Tool Draft Preview & Symmetry Twin
    if (this.overlay.draftObject) {
      drawVectorObject(ctx, this.overlay.draftObject, doc);
    }
    if (this.overlay.draftMirror) {
      drawVectorObject(ctx, this.overlay.draftMirror, doc);
    }

    ctx.restore(); // Exit sheet mm space back to crisp screen pixel space for UI handles!

    // Screen-space precision UI overlays (constant pixel size regardless of zoom!)
    this.drawRulerTicks(ctx, wPx, hPx);
    this.drawSelectionAndHandles(ctx);
    this.drawBezierPenRubberband(ctx);
    this.drawSnapMagnet(ctx);
    this.drawMarquee(ctx);
    this.drawLivePencilHud(ctx);

    ctx.restore();
  }

  drawRulerTicks(ctx, _wPx, _hPx) {
    const { doc, view } = this.store;
    if (view.zoom < 1.1) return;
    const tl = this.store.sheetToScreen(0, 0);
    const stepMm = view.zoom > 3.5 ? 10 : 50;
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.font = '500 9.5px ui-monospace, "SF Mono", monospace';
    ctx.textAlign = 'center';
    for (let mm = 0; mm <= doc.sheetWidth; mm += stepMm) {
      const sx = tl.x + mm * view.zoom;
      if (tl.y > 16) {
        ctx.fillText(`${mm}`, sx, tl.y - 5);
      }
    }
    ctx.restore();
  }

  drawSelectionAndHandles(ctx) {
    const selected = this.store.getSelectedObjects();
    if (selected.length === 0) return;

    // Direct Node / Bezier Handle Editor Mode
    if (this.store.activeTool === 'node' && selected.length === 1 && selected[0].type === 'path') {
      this.drawPathNodeHandles(ctx, selected[0]);
      return;
    }

    // Arc control handle in Node mode
    if (this.store.activeTool === 'node' && selected.length === 1 && selected[0].type === 'arc') {
      const obj = selected[0];
      const p1 = this.store.sheetToScreen(obj.x1, obj.y1);
      const pc = this.store.sheetToScreen(obj.cx, obj.cy);
      const p2 = this.store.sheetToScreen(obj.x2, obj.y2);
      ctx.save();
      ctx.strokeStyle = '#0EA5E9';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(pc.x, pc.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const p of [p1, pc, p2]) {
        ctx.fillStyle = p === pc ? '#F05A24' : '#FFFFFF';
        ctx.strokeStyle = '#0EA5E9';
        ctx.lineWidth = 2;
        ctx.fillRect(p.x - 5, p.y - 5, 10, 10);
        ctx.strokeRect(p.x - 5, p.y - 5, 10, 10);
      }
      ctx.restore();
      return;
    }

    // Standard Illustrator Bounding Box + 8 Resize Handles
    const b = getCombinedBounds(selected);
    if (!b) return;
    const pMin = this.store.sheetToScreen(b.x, b.y);
    const pMax = this.store.sheetToScreen(b.x + b.w, b.y + b.h);
    const bx = pMin.x;
    const by = pMin.y;
    const bw = pMax.x - pMin.x;
    const bh = pMax.y - pMin.y;

    ctx.save();
    ctx.strokeStyle = '#0EA5E9';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, by, bw, bh);

    // 8 Touch-friendly resize handles
    const handles = [
      [bx, by],
      [bx + bw / 2, by],
      [bx + bw, by],
      [bx + bw, by + bh / 2],
      [bx + bw, by + bh],
      [bx + bw / 2, by + bh],
      [bx, by + bh],
      [bx, by + bh / 2]
    ];
    for (const [hx, hy] of handles) {
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#0EA5E9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.rect(hx - 5, hy - 5, 10, 10);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawPathNodeHandles(ctx, pathObj) {
    const nodes = pathObj.nodes || [];
    ctx.save();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const p = this.store.sheetToScreen(n.x, n.y);
      const pin = this.store.sheetToScreen(n.inX ?? n.x, n.inY ?? n.y);
      const pout = this.store.sheetToScreen(n.outX ?? n.x, n.outY ?? n.y);
      const isSelected = i === this.store.activeNodeIndex;

      // Tangent handle arms
      ctx.strokeStyle = '#0EA5E9';
      ctx.lineWidth = 1.4;
      if (Math.hypot(pin.x - p.x, pin.y - p.y) > 1.5) {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(pin.x, pin.y);
        ctx.stroke();
        ctx.fillStyle = '#181A1F';
        ctx.beginPath();
        ctx.arc(pin.x, pin.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (Math.hypot(pout.x - p.x, pout.y - p.y) > 1.5) {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(pout.x, pout.y);
        ctx.stroke();
        ctx.fillStyle = '#181A1F';
        ctx.beginPath();
        ctx.arc(pout.x, pout.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Anchor square
      const sz = isSelected ? 6 : 4.8;
      ctx.fillStyle = isSelected ? '#F05A24' : '#FFFFFF';
      ctx.strokeStyle = isSelected ? '#FFFFFF' : '#0EA5E9';
      ctx.lineWidth = 2;
      ctx.fillRect(p.x - sz, p.y - sz, sz * 2, sz * 2);
      ctx.strokeRect(p.x - sz, p.y - sz, sz * 2, sz * 2);
    }
    ctx.restore();
  }

  drawBezierPenRubberband(ctx) {
    const draft = this.overlay.draftObject;
    if (this.store.activeTool !== 'pen' || !draft || draft.type !== 'path') return;
    this.drawPathNodeHandles(ctx, draft);

    const nodes = draft.nodes || [];
    if (nodes.length > 0 && this.overlay.penPreviewPt) {
      const last = nodes[nodes.length - 1];
      const p0 = this.store.sheetToScreen(last.x, last.y);
      const p1 = this.store.sheetToScreen(last.outX ?? last.x, last.outY ?? last.y);
      const pEnd = this.store.sheetToScreen(this.overlay.penPreviewPt.x, this.overlay.penPreviewPt.y);

      ctx.save();
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.bezierCurveTo(p1.x, p1.y, pEnd.x, pEnd.y, pEnd.x, pEnd.y);
      ctx.stroke();

      // Highlight first node close-ring if hovering near start
      const first = this.store.sheetToScreen(nodes[0].x, nodes[0].y);
      if (nodes.length >= 2 && Math.hypot(pEnd.x - first.x, pEnd.y - first.y) < 18) {
        ctx.setLineDash([]);
        ctx.strokeStyle = '#F05A24';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(first.x, first.y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawSnapMagnet(ctx) {
    const snap = this.overlay.snapIndicator;
    if (!snap || !snap.snapped) return;
    const p = this.store.sheetToScreen(snap.x, snap.y);
    ctx.save();
    ctx.strokeStyle = '#F05A24';
    ctx.lineWidth = 1.8;
    if (snap.snapKind === 'midpoint') {
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 6);
      ctx.lineTo(p.x + 6, p.y + 5);
      ctx.lineTo(p.x - 6, p.y + 5);
      ctx.closePath();
      ctx.stroke();
    } else if (snap.snapKind === 'center' || snap.snapKind === 'axis') {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.moveTo(p.x - 9, p.y);
      ctx.lineTo(p.x + 9, p.y);
      ctx.moveTo(p.x, p.y - 9);
      ctx.lineTo(p.x, p.y + 9);
      ctx.stroke();
    } else {
      ctx.strokeRect(p.x - 5.5, p.y - 5.5, 11, 11);
    }
    ctx.restore();
  }

  drawMarquee(ctx) {
    const m = this.overlay.marquee;
    if (!m) return;
    const p1 = this.store.sheetToScreen(m.x1, m.y1);
    const p2 = this.store.sheetToScreen(m.x2, m.y2);
    const x = Math.min(p1.x, p2.x);
    const y = Math.min(p1.y, p2.y);
    const w = Math.abs(p2.x - p1.x);
    const h = Math.abs(p2.y - p1.y);
    ctx.save();
    ctx.fillStyle = 'rgba(14, 165, 233, 0.12)';
    ctx.strokeStyle = '#0EA5E9';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  drawLivePencilHud(ctx) {
    const badge = this.overlay.hudBadge;
    if (!badge || !badge.text) return;
    const p = this.store.sheetToScreen(badge.x, badge.y);
    ctx.save();
    ctx.font = '600 11.5px ui-monospace, "SF Mono", Menlo, sans-serif';
    const tw = ctx.measureText(badge.text).width;
    const bx = p.x + 16;
    const by = p.y - 28;
    ctx.fillStyle = 'rgba(24, 26, 31, 0.92)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, tw + 16, 23, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge.text, bx + 8, by + 11.5);
    ctx.restore();
  }
}
