// ==========================================================================
// FORMA Studio — Hybrid Vector PDF 1.4 Writer, Illustrator Layered SVG & PNG Exporter
// 100% Zero-Dependency, Offline PWA Compatible, Full Japanese Typography Support
// ==========================================================================

import {
  computeDimensionGeometry,
  convertToBezierPath,
  getObjectBounds
} from './geometry.js';
import {
  formatDimensionLabel,
  getDashArrayMm,
  renderDocumentToContext
} from './renderer.js';

const MM_TO_PT = 72 / 25.4; // 2.834645669291339

function parseHexRgb01(hex) {
  if (!hex || hex === 'none') return [0, 0, 0];
  let c = hex.replace('#', '');
  if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  const n = parseInt(c, 16);
  if (Number.isNaN(n)) return [0.07, 0.09, 0.15];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function isPureAscii(str) {
  return /^[\x20-\x7E]*$/.test(str);
}

function escapePdfLiteral(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function zlibCompress(uint8) {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate');
      const writer = cs.writable.getWriter();
      writer.write(uint8);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return { data: new Uint8Array(buf), compressed: true };
    } catch (_e) {
      return { data: uint8, compressed: false };
    }
  }
  return { data: uint8, compressed: false };
}

// Rasterize a single Unicode/Japanese text label into high-DPI RGB + Alpha SMask buffers
async function createTextStampImage(text, fontSizeMm, colorHex, bold = true) {
  const pxPerMm = 16; // ~406 DPI print clarity
  const fontPx = Math.max(14, Math.round(fontSizeMm * pxPerMm));
  const fontSpec = `${bold ? '700' : '600'} ${fontPx}px -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif`;

  const probe = document.createElement('canvas');
  const pctx = probe.getContext('2d');
  pctx.font = fontSpec;
  const metrics = pctx.measureText(text);
  const padPx = Math.ceil(fontPx * 0.25);
  const wPx = Math.max(8, Math.ceil(metrics.width) + padPx * 2);
  const hPx = Math.max(8, Math.ceil(fontPx * 1.38));

  const c = document.createElement('canvas');
  c.width = wPx;
  c.height = hPx;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, wPx, hPx);
  ctx.font = fontSpec;
  ctx.fillStyle = colorHex || '#0F172A';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, padPx, Math.round(fontPx * 1.04));

  const imgData = ctx.getImageData(0, 0, wPx, hPx).data;
  const pixelCount = wPx * hPx;
  const rgb = new Uint8Array(pixelCount * 3);
  const alpha = new Uint8Array(pixelCount);

  const [fr, fg, fb] = parseHexRgb01(colorHex || '#0F172A');
  const rByte = Math.round(fr * 255);
  const gByte = Math.round(fg * 255);
  const bByte = Math.round(fb * 255);

  for (let i = 0; i < pixelCount; i++) {
    const a = imgData[i * 4 + 3];
    alpha[i] = a;
    // Un-premultiply clean solid ink color so edges anti-alias without dark halos!
    rgb[i * 3] = a > 0 ? imgData[i * 4] : rByte;
    rgb[i * 3 + 1] = a > 0 ? imgData[i * 4 + 1] : gByte;
    rgb[i * 3 + 2] = a > 0 ? imgData[i * 4 + 2] : bByte;
  }

  return {
    wPx,
    hPx,
    wMm: wPx / pxPerMm,
    hMm: hPx / pxPerMm,
    padMm: padPx / pxPerMm,
    baselineOffsetMm: (hPx - Math.round(fontPx * 1.04)) / pxPerMm,
    rgbComp: await zlibCompress(rgb),
    alphaComp: await zlibCompress(alpha)
  };
}

// ==========================================================================
// 1. Hybrid True Vector PDF 1.4 Generator (Exact Physical Millimeter Scale!)
// ==========================================================================

export async function generatePdfBlob(doc, options = {}) {
  const {
    includeSketch = true,
    includeUnderlay = true,
    includeTitleBlock = true,
    includeGrid = false
  } = options;

  const H = doc.sheetHeight;
  const W = doc.sheetWidth;
  const pageW = (W * MM_TO_PT).toFixed(3);
  const pageH = (H * MM_TO_PT).toFixed(3);

  const px = (xMm) => (xMm * MM_TO_PT).toFixed(3);
  const py = (yMm) => ((H - yMm) * MM_TO_PT).toFixed(3);
  const ps = (sMm) => (sMm * MM_TO_PT).toFixed(3);

  const ops = [];
  const textStamps = []; // { name, stamp }
  let underlayJpegBytes = null;
  let underlayImgDim = null;

  // Register a text draw instruction (Vector Helvetica for pure ASCII, 400-DPI transparent SMask for Japanese/Unicode!)
  const emitText = async (str, xMm, yMm, fontSizeMm = 3.2, colorHex = '#0F172A', align = 'left', angleRad = 0, bold = true) => {
    const text = String(str ?? '');
    if (!text.trim()) return;

    if (isPureAscii(text)) {
      const [r, g, b] = parseHexRgb01(colorHex);
      const fontPt = fontSizeMm * MM_TO_PT;
      const approxWidthMm = text.length * fontSizeMm * 0.54;
      let drawX = xMm;
      if (align === 'center') drawX -= approxWidthMm / 2;
      else if (align === 'right') drawX -= approxWidthMm;

      ops.push('q');
      ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
      ops.push('BT');
      ops.push(`/${bold ? 'F2' : 'F1'} ${fontPt.toFixed(2)} Tf`);
      if (Math.abs(angleRad) > 0.001) {
        // Canvas angleRad is clockwise in Y-down; convert to PDF Y-up counter-clockwise (-angleRad)
        const a = -angleRad;
        const c = Math.cos(a).toFixed(4);
        const s = Math.sin(a).toFixed(4);
        const ms = (-Math.sin(a)).toFixed(4);
        ops.push(`${c} ${s} ${ms} ${c} ${px(drawX)} ${py(yMm)} Tm`);
      } else {
        ops.push(`${px(drawX)} ${py(yMm)} Td`);
      }
      ops.push(`(${escapePdfLiteral(text)}) Tj`);
      ops.push('ET');
      ops.push('Q');
      return;
    }

    // Japanese / Unicode label -> High-DPI transparent SMask stamp at exact physical mm coordinates
    const stamp = await createTextStampImage(text, fontSizeMm, colorHex, bold);
    const xName = `ImT${textStamps.length + 1}`;
    textStamps.push({ name: xName, stamp });

    let leftMm = xMm - stamp.padMm;
    if (align === 'center') leftMm = xMm - stamp.wMm / 2;
    else if (align === 'right') leftMm = xMm - stamp.wMm + stamp.padMm;
    const bottomMm = yMm + stamp.baselineOffsetMm;

    ops.push('q');
    if (Math.abs(angleRad) > 0.001) {
      const a = -angleRad;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const cxPt = xMm * MM_TO_PT;
      const cyPt = (H - yMm) * MM_TO_PT;
      // Translate to anchor, rotate, draw centered stamp
      const wPt = stamp.wMm * MM_TO_PT;
      const hPt = stamp.hMm * MM_TO_PT;
      const ox = align === 'center' ? -wPt / 2 : 0;
      const oy = -stamp.baselineOffsetMm * MM_TO_PT;
      ops.push(`1 0 0 1 ${cxPt.toFixed(3)} ${cyPt.toFixed(3)} cm`);
      ops.push(`${cos.toFixed(4)} ${sin.toFixed(4)} ${(-sin).toFixed(4)} ${cos.toFixed(4)} 0 0 cm`);
      ops.push(`${wPt.toFixed(3)} 0 0 ${hPt.toFixed(3)} ${ox.toFixed(3)} ${oy.toFixed(3)} cm`);
      ops.push(`/${xName} Do`);
    } else {
      ops.push(`${ps(stamp.wMm)} 0 0 ${ps(stamp.hMm)} ${px(leftMm)} ${py(bottomMm)} cm`);
      ops.push(`/${xName} Do`);
    }
    ops.push('Q');
  };

  // 1. Warm drafting paper background
  ops.push('q');
  ops.push('0.988 0.984 0.973 rg');
  ops.push(`0 0 ${pageW} ${pageH} re f`);
  ops.push('Q');

  // 2. Reference image underlay (if requested)
  if (includeUnderlay && doc.underlay && doc._underlayImg) {
    const img = doc._underlayImg;
    const uCanvas = document.createElement('canvas');
    uCanvas.width = Math.min(2000, img.naturalWidth || 1000);
    uCanvas.height = Math.min(2000, img.naturalHeight || 1000);
    const uctx = uCanvas.getContext('2d');
    uctx.fillStyle = '#FCFBF8';
    uctx.fillRect(0, 0, uCanvas.width, uCanvas.height);
    uctx.globalAlpha = doc.underlay.opacity ?? 0.38;
    uctx.drawImage(img, 0, 0, uCanvas.width, uCanvas.height);
    const jpegUrl = uCanvas.toDataURL('image/jpeg', 0.86);
    underlayJpegBytes = base64ToUint8Array(jpegUrl.split(',')[1]);
    underlayImgDim = { w: uCanvas.width, h: uCanvas.height };

    const sc = doc.underlay.scale ?? 1.0;
    const iw = (doc.underlay.w || W * 0.7) * sc;
    const ih = (doc.underlay.h || H * 0.7) * sc;
    const ix = (W - iw) / 2 + (doc.underlay.offsetX || 0);
    const iy = (H - ih) / 2 + (doc.underlay.offsetY || 0);
    ops.push('q');
    ops.push(`${ps(iw)} 0 0 ${ps(ih)} ${px(ix)} ${py(iy + ih)} cm`);
    ops.push('/ImUnderlay Do');
    ops.push('Q');
  }

  // 3. Optional background drafting grid
  if (includeGrid && doc.gridMode !== 'none') {
    ops.push('q');
    ops.push('0.82 0.85 0.89 RG 0.35 w');
    if (doc.gridMode === 'iso') {
      const step = 5;
      const tan30 = Math.tan(Math.PI / 6);
      const dx = step * Math.cos(Math.PI / 6);
      for (let x = 0; x <= W; x += dx) {
        ops.push(`${px(x)} ${py(0)} m ${px(x)} ${py(H)} l`);
      }
      ops.push('S');
      const span = W * tan30 + H;
      ops.push(`0 0 ${pageW} ${pageH} re W n`);
      for (let y = -W * tan30; y <= span; y += step) {
        ops.push(`${px(0)} ${py(y)} m ${px(W)} ${py(y + W * tan30)} l`);
        ops.push(`${px(0)} ${py(y)} m ${px(W)} ${py(y - W * tan30)} l`);
      }
      ops.push('S');
    } else {
      for (let x = 10; x < W; x += 10) {
        ops.push(`${px(x)} ${py(0)} m ${px(x)} ${py(H)} l`);
      }
      for (let y = 10; y < H; y += 10) {
        ops.push(`${px(0)} ${py(y)} m ${px(W)} ${py(y)} l`);
      }
      ops.push('S');
    }
    ops.push('Q');
  }

  // Helper to emit a single vector object as pure PDF operators
  const emitObject = async (obj) => {
    if (!obj) return;
    const style = obj.style || {};

    if (obj.type === 'group') {
      for (const ch of obj.children || []) await emitObject(ch);
      return;
    }

    if (obj.type === 'text') {
      const lines = String(obj.text || '').split('\n');
      const fs = obj.fontSize || 3.8;
      for (let i = 0; i < lines.length; i++) {
        await emitText(lines[i], obj.x, obj.y + i * fs * 1.3, fs, style.stroke || '#111827', obj.align || 'left', 0, true);
      }
      return;
    }

    if (obj.type === 'dimension') {
      const g = computeDimensionGeometry(obj);
      const [r, gr, b] = parseHexRgb01(style.stroke || '#DC2626');
      ops.push('q');
      ops.push(`${r.toFixed(3)} ${gr.toFixed(3)} ${b.toFixed(3)} RG`);
      ops.push(`${r.toFixed(3)} ${gr.toFixed(3)} ${b.toFixed(3)} rg`);
      ops.push(`${ps(0.25)} w [] 0 d 1 J 1 j`);
      ops.push(`${px(g.ext1Start.x)} ${py(g.ext1Start.y)} m ${px(g.ext1End.x)} ${py(g.ext1End.y)} l`);
      ops.push(`${px(g.ext2Start.x)} ${py(g.ext2Start.y)} m ${px(g.ext2End.x)} ${py(g.ext2End.y)} l`);
      ops.push(`${px(g.d1.x)} ${py(g.d1.y)} m ${px(g.d2.x)} ${py(g.d2.y)} l S`);

      if (g.len > 5) {
        emitPdfArrow(ops, px, py, g.d1.x, g.d1.y, -g.ux, -g.uy, 2.3, 0.75);
        emitPdfArrow(ops, px, py, g.d2.x, g.d2.y, g.ux, g.uy, 2.3, 0.75);
      }
      ops.push('Q');

      const label = formatDimensionLabel(obj, doc);
      // Offset slightly perpendicular above dimension midpoint
      const tx = g.mid.x - Math.sin(g.angle) * -1.1;
      const ty = g.mid.y - Math.cos(g.angle) * 1.1;
      await emitText(label, tx, ty, 3.1, style.stroke || '#DC2626', 'center', g.angle, true);
      return;
    }

    if (obj.type === 'callout') {
      const text = obj.text || '';
      const [r, gr, b] = parseHexRgb01(style.stroke || '#111827');
      const dir = obj.ex >= obj.tx ? 1 : -1;
      const estW = Math.max(18, text.length * 2.8 + 4);
      const shelfEndX = obj.ex + dir * estW;

      ops.push('q');
      ops.push(`${r.toFixed(3)} ${gr.toFixed(3)} ${b.toFixed(3)} RG`);
      ops.push(`${r.toFixed(3)} ${gr.toFixed(3)} ${b.toFixed(3)} rg`);
      ops.push(`${ps(0.28)} w [] 0 d 1 J 1 j`);
      ops.push(`${px(obj.tx)} ${py(obj.ty)} m ${px(obj.ex)} ${py(obj.ey)} l ${px(shelfEndX)} ${py(obj.ey)} l S`);
      if (obj.marker === 'dot') {
        const dotPath = convertToBezierPath({ type: 'ellipse', cx: obj.tx, cy: obj.ty, rx: 0.95, ry: 0.95 });
        ops.push(buildPdfBezierSubpath(dotPath, px, py));
        ops.push('f');
      } else {
        const dx = obj.tx - obj.ex;
        const dy = obj.ty - obj.ey;
        const l = Math.hypot(dx, dy) || 1;
        emitPdfArrow(ops, px, py, obj.tx, obj.ty, dx / l, dy / l, 2.4, 0.8);
      }
      ops.push('Q');

      await emitText(text, obj.ex + dir * 1.2, obj.ey - 1.1, 3.1, style.stroke || '#111827', dir > 0 ? 'left' : 'right', 0, true);
      return;
    }

    if (obj.type === 'sketch') {
      const pts = obj.points || [];
      if (pts.length < 2) return;
      const [r, gr, b] = parseHexRgb01(style.stroke || '#38BDF8');
      const baseW = style.strokeWidth ?? 0.5;
      ops.push('q');
      ops.push(`${r.toFixed(3)} ${gr.toFixed(3)} ${b.toFixed(3)} RG 1 J 1 j [] 0 d`);
      if (obj.brush === 'marker') {
        ops.push(`${ps(baseW)} w`);
        ops.push(`${px(pts[0].x)} ${py(pts[0].y)} m`);
        for (let i = 1; i < pts.length; i++) {
          ops.push(`${px(pts[i].x)} ${py(pts[i].y)} l`);
        }
        ops.push('S');
      } else {
        for (let i = 1; i < pts.length; i++) {
          const pAvg = ((pts[i - 1].p ?? 0.5) + (pts[i].p ?? 0.5)) * 0.5;
          const segW = Math.max(0.08, baseW * (0.35 + pAvg * 0.95));
          ops.push(`${ps(segW)} w ${px(pts[i - 1].x)} ${py(pts[i - 1].y)} m ${px(pts[i].x)} ${py(pts[i].y)} l S`);
        }
      }
      ops.push('Q');
      return;
    }

    // Standard Vector Geometry: rect, ellipse, line, arc, path -> convert uniformly to exact Cubic Bezier subpath!
    const asPath = obj.type === 'path' ? obj : convertToBezierPath(obj);
    if (!asPath || !asPath.nodes || asPath.nodes.length === 0) return;
    const subpath = buildPdfBezierSubpath(asPath, px, py);

    // Fill / Vector Section Hatch
    const hasFill = asPath.closed && style.fill && style.fill !== 'none';
    const hasStroke = style.stroke && style.stroke !== 'none' && (style.strokeWidth ?? 0.5) > 0;

    if (hasFill) {
      const [fr, fg, fb] = parseHexRgb01(style.fill);
      if (style.hatch && style.hatch !== 'solid') {
        // True vector section hatch clipped inside path!
        const b = getObjectBounds(asPath);
        ops.push('q');
        ops.push(subpath);
        ops.push('W n');
        // Soft tint background
        const tr = 1 - (1 - fr) * 0.22;
        const tg = 1 - (1 - fg) * 0.22;
        const tb = 1 - (1 - fb) * 0.22;
        ops.push(`${tr.toFixed(3)} ${tg.toFixed(3)} ${tb.toFixed(3)} rg`);
        ops.push(`${px(b.x - 2)} ${py(b.y + b.h + 2)} ${ps(b.w + 4)} ${ps(b.h + 4)} re f`);
        // Crisp 45° vector hatch lines every 2.2mm
        ops.push(`${fr.toFixed(3)} ${fg.toFixed(3)} ${fb.toFixed(3)} RG ${ps(0.2)} w [] 0 d`);
        const span = b.w + b.h + 8;
        for (let d = -b.h - 4; d <= span; d += 2.2) {
          ops.push(`${px(b.x + d)} ${py(b.y + b.h + 2)} m ${px(b.x + d + b.h + 4)} ${py(b.y - 2)} l`);
          if (style.hatch === 'cross') {
            ops.push(`${px(b.x + d)} ${py(b.y - 2)} m ${px(b.x + d + b.h + 4)} ${py(b.y + b.h + 2)} l`);
          }
        }
        ops.push('S');
        ops.push('Q');
      } else {
        ops.push('q');
        ops.push(`${fr.toFixed(3)} ${fg.toFixed(3)} ${fb.toFixed(3)} rg`);
        ops.push(subpath);
        ops.push('f');
        ops.push('Q');
      }
    }

    if (hasStroke) {
      const [sr, sg, sb] = parseHexRgb01(style.stroke);
      const sw = style.strokeWidth ?? 0.5;
      const dashArr = getDashArrayMm(style.dash, sw).map((v) => ps(v)).join(' ');
      ops.push('q');
      ops.push(`${sr.toFixed(3)} ${sg.toFixed(3)} ${sb.toFixed(3)} RG 1 J 1 j`);
      if (style.dash === 'twinstitch') {
        ops.push(`${ps(sw + 1.0)} w [${dashArr}] 0 d`);
        ops.push(subpath);
        ops.push('S');
        ops.push(`0.988 0.984 0.973 RG ${ps(0.62)} w [] 0 d`);
        ops.push(subpath);
        ops.push('S');
      } else {
        ops.push(`${ps(sw)} w [${dashArr}] 0 d`);
        ops.push(subpath);
        ops.push('S');
      }
      ops.push('Q');
    }
  };

  // 4. Emit all visible layers bottom-to-top
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i];
    if (!layer.visible) continue;
    if (!includeSketch && layer.role === 'sketch') continue;
    for (const obj of doc.objects) {
      if (obj.layerId !== layer.id) continue;
      if (!includeSketch && obj.type === 'sketch' && obj.brush === 'bluepencil') continue;
      await emitObject(obj);
    }
  }

  // 5. Emit Vector Title Block Frame & Labels
  if (includeTitleBlock && doc.titleBlock?.style && doc.titleBlock.style !== 'none') {
    await emitPdfTitleBlock(doc, ops, px, py, ps, emitText);
  }

  // Assemble valid binary PDF 1.4 file with byte-exact xref table!
  return assembleBinaryPdf({
    pageW,
    pageH,
    contentStream: ops.join('\n'),
    textStamps,
    underlayJpegBytes,
    underlayImgDim
  });
}

function buildPdfBezierSubpath(pathObj, px, py) {
  const nodes = pathObj.nodes || [];
  if (nodes.length === 0) return '';
  const parts = [`${px(nodes[0].x)} ${py(nodes[0].y)} m`];
  const segCount = pathObj.closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < segCount; i++) {
    const n0 = nodes[i];
    const n1 = nodes[(i + 1) % nodes.length];
    parts.push(
      `${px(n0.outX ?? n0.x)} ${py(n0.outY ?? n0.y)} ${px(n1.inX ?? n1.x)} ${py(n1.inY ?? n1.y)} ${px(n1.x)} ${py(n1.y)} c`
    );
  }
  if (pathObj.closed) parts.push('h');
  return parts.join(' ');
}

function emitPdfArrow(ops, px, py, tipX, tipY, dirX, dirY, len = 2.3, halfW = 0.75) {
  const bx = tipX - dirX * len;
  const by = tipY - dirY * len;
  const nx = -dirY;
  const ny = dirX;
  ops.push(
    `${px(tipX)} ${py(tipY)} m ${px(bx + nx * halfW)} ${py(by + ny * halfW)} l ${px(bx - nx * halfW)} ${py(by - ny * halfW)} l h f`
  );
}

function truncPdf(s, maxLen) {
  const str = String(s || '');
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
}

async function emitPdfTitleBlock(doc, ops, px, py, ps, emitText) {
  const W = doc.sheetWidth;
  const H = doc.sheetHeight;
  const tb = doc.titleBlock || {};
  const m = 6;

  ops.push('q');
  ops.push(`0.118 0.161 0.231 RG ${ps(0.45)} w [] 0 d`);
  ops.push(`${px(m)} ${py(H - m)} ${ps(W - m * 2)} ${ps(H - m * 2)} re S`);

  if (tb.style === 'jis') {
    const bw = Math.min(132, W - m * 2 - 8);
    const bh = 28;
    const bx = W - m - bw;
    const by = H - m - bh;
    ops.push('0.988 0.984 0.973 rg');
    ops.push(`${px(bx)} ${py(by + bh)} ${ps(bw)} ${ps(bh)} re B`);
    ops.push(`${ps(0.22)} w`);
    ops.push(`${px(bx)} ${py(by + 9)} m ${px(bx + bw)} ${py(by + 9)} l`);
    ops.push(`${px(bx)} ${py(by + 18.5)} m ${px(bx + bw)} ${py(by + 18.5)} l`);
    ops.push(`${px(bx + 26)} ${py(by)} m ${px(bx + 26)} ${py(by + bh)} l`);
    ops.push(`${px(bx + bw - 34)} ${py(by)} m ${px(bx + bw - 34)} ${py(by + bh)} l S`);

    const cx = bx + 13;
    const cy = by + 4.5;
    const cSmall = convertToBezierPath({ type: 'ellipse', cx: cx - 4.5, cy, rx: 1.3, ry: 1.3 });
    const cLarge = convertToBezierPath({ type: 'ellipse', cx: cx - 4.5, cy, rx: 2.4, ry: 2.4 });
    ops.push(`${ps(0.25)} w`);
    ops.push(buildPdfBezierSubpath(cSmall, px, py) + ' S');
    ops.push(buildPdfBezierSubpath(cLarge, px, py) + ' S');
    ops.push(`${px(cx + 0.5)} ${py(cy - 1.3)} m ${px(cx + 6.5)} ${py(cy - 2.4)} l ${px(cx + 6.5)} ${py(cy + 2.4)} l ${px(cx + 0.5)} ${py(cy + 1.3)} l h S`);
    ops.push('Q');

    await emitText('TITLE', bx + 28, by + 2.7, 1.9, '#64748B', 'left', 0, false);
    await emitText('DWG NO.', bx + bw - 32, by + 2.7, 1.9, '#64748B', 'left', 0, false);
    await emitText('SCALE', bx + 2, by + 11.7, 1.9, '#64748B', 'left', 0, false);
    await emitText('MATERIAL & FINISH', bx + 28, by + 11.7, 1.9, '#64748B', 'left', 0, false);
    await emitText('DATE', bx + bw - 32, by + 11.7, 1.9, '#64748B', 'left', 0, false);
    await emitText('UNIT', bx + 2, by + 21.2, 1.9, '#64748B', 'left', 0, false);
    await emitText('NOTES', bx + 28, by + 21.2, 1.9, '#64748B', 'left', 0, false);
    await emitText('DESIGN', bx + bw - 32, by + 21.2, 1.9, '#64748B', 'left', 0, false);

    await emitText(truncPdf(doc.title, 22), bx + 28, by + 7.2, 3.2, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.partNo || 'PRD-01', 13), bx + bw - 32, by + 7.2, 2.8, '#0F172A', 'left', 0, true);
    await emitText(`1 : ${doc.scale}`, bx + 3, by + 16.5, 2.8, '#0F172A', 'left', 0, true);
    await emitText('mm', bx + 8, by + 25.8, 2.6, '#0F172A', 'left', 0, true);
    await emitText(tb.date || '', bx + bw - 32, by + 16.5, 2.6, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.material || '', 27), bx + 28, by + 16.5, 2.4, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.notes || '', 27), bx + 28, by + 25.8, 2.3, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.designer || '', 13), bx + bw - 32, by + 25.8, 2.3, '#0F172A', 'left', 0, true);
  } else if (tb.style === 'apparel') {
    const hh = 15;
    const fh = 13;
    const fy = H - m - fh;
    const c1 = m + 56;
    const c2 = m + 148;
    const c3 = W - m - 52;
    const c4 = W - m - 26;
    ops.push('0.988 0.984 0.973 rg');
    ops.push(`${px(m)} ${py(m + hh)} ${ps(W - m * 2)} ${ps(hh)} re B`);
    ops.push(`${px(m)} ${py(fy + fh)} ${ps(W - m * 2)} ${ps(fh)} re B`);
    ops.push(`${ps(0.22)} w`);
    for (const cx of [c1, c2, c3, c4]) {
      ops.push(`${px(cx)} ${py(m)} m ${px(cx)} ${py(m + hh)} l`);
    }
    ops.push(`${px(W / 2)} ${py(fy)} m ${px(W / 2)} ${py(fy + fh)} l S`);
    ops.push('Q');

    await emitText('BRAND', m + 3, m + 3.5, 1.8, '#64748B', 'left', 0, false);
    await emitText('SPECIFICATION TITLE', c1 + 3, m + 3.5, 1.8, '#64748B', 'left', 0, false);
    await emitText('STYLE NO.', c2 + 3, m + 3.5, 1.8, '#64748B', 'left', 0, false);
    await emitText('SCALE', c3 + 3, m + 3.5, 1.8, '#64748B', 'left', 0, false);
    await emitText('DATE', c4 + 2, m + 3.5, 1.8, '#64748B', 'left', 0, false);

    await emitText(truncPdf(tb.designer || 'FORMA APPAREL', 18), m + 3, m + 10.5, 2.8, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(doc.title, 26), c1 + 3, m + 10.5, 2.9, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.partNo || 'ST-001', 14), c2 + 3, m + 10.5, 2.7, '#0F172A', 'left', 0, true);
    await emitText(`1:${doc.scale}`, c3 + 3, m + 10.5, 2.6, '#0F172A', 'left', 0, true);
    await emitText(tb.date || '', c4 + 2, m + 10.5, 2.2, '#0F172A', 'left', 0, false);
    await emitText('FABRIC & TRIMS', m + 3, fy + 3.4, 1.8, '#64748B', 'left', 0, false);
    await emitText('SEWING & CONSTRUCTION', W / 2 + 3, fy + 3.4, 1.8, '#64748B', 'left', 0, false);
    await emitText(truncPdf(tb.material || '', 40), m + 3, fy + 9.4, 2.4, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.notes || '', 40), W / 2 + 3, fy + 9.4, 2.4, '#0F172A', 'left', 0, true);
  } else if (tb.style === 'arch') {
    const fh = 16;
    const fy = H - m - fh;
    const d1 = m + 72;
    const d2 = W - m - 110;
    const d3 = W - m - 36;
    ops.push('0.988 0.984 0.973 rg');
    ops.push(`${px(m)} ${py(fy + fh)} ${ps(W - m * 2)} ${ps(fh)} re B`);
    const barX = m + 6;
    const barY = fy + 9;
    ops.push(`${ps(0.22)} w`);
    for (let s = 0; s < 5; s++) {
      ops.push(s % 2 === 0 ? '0.06 0.09 0.16 rg' : '0.988 0.984 0.973 rg');
      ops.push(`${px(barX + s * 10)} ${py(barY + 2.2)} ${ps(10)} ${ps(2.2)} re B`);
    }
    for (const dx of [d1, d2, d3]) {
      ops.push(`${px(dx)} ${py(fy)} m ${px(dx)} ${py(fy + fh)} l`);
    }
    ops.push('S');
    ops.push('Q');

    await emitText(`SCALE 1:${doc.scale}`, barX, fy + 5.2, 2.2, '#0F172A', 'left', 0, true);
    await emitText('0', barX, barY + 5.2, 1.9, '#0F172A', 'left', 0, false);
    await emitText(`${50 * doc.scale} mm`, barX + 44, barY + 5.2, 1.9, '#0F172A', 'left', 0, false);
    await emitText('DRAWING TITLE', d1 + 3, fy + 3.6, 1.8, '#64748B', 'left', 0, false);
    await emitText('SPECIFICATION', d2 + 3, fy + 3.6, 1.8, '#64748B', 'left', 0, false);
    await emitText('DWG NO.', d3 + 3, fy + 3.6, 1.8, '#64748B', 'left', 0, false);
    await emitText(truncPdf(doc.title, 26), d1 + 3, fy + 10.5, 3.0, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.material || '', 26), d2 + 3, fy + 10.5, 2.3, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.partNo || 'A-101', 11), d3 + 3, fy + 9.2, 2.6, '#0F172A', 'left', 0, true);
    await emitText(truncPdf(tb.designer || '', 13), d3 + 3, fy + 13.4, 2.0, '#0F172A', 'left', 0, false);
  } else {
    ops.push('Q');
  }
}

async function assembleBinaryPdf({ pageW, pageH, contentStream, textStamps, underlayJpegBytes, underlayImgDim }) {
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const offsets = [0]; // index 0 is free object

  const pushStr = (s) => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.byteLength;
  };
  const pushBytes = (b) => {
    chunks.push(b);
    offset += b.byteLength;
  };

  // Header with high-bit binary comment per PDF 1.4 spec
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Pre-assign object IDs:
  // 1: Catalog, 2: Pages, 3: Page, 4: Font F1 (Helvetica), 5: Font F2 (Helvetica-Bold), 6: Content Stream
  let nextObjId = 7;
  let underlayObjId = null;
  if (underlayJpegBytes && underlayImgDim) {
    underlayObjId = nextObjId++;
  }
  const stampRecords = textStamps.map((ts) => {
    const imgId = nextObjId++;
    const maskId = nextObjId++;
    return { ...ts, imgId, maskId };
  });

  const startObj = (id) => {
    offsets[id] = offset;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  // 2: Pages
  startObj(2);
  pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  endObj();

  // Build XObject dictionary entries
  const xObjEntries = [];
  if (underlayObjId) xObjEntries.push(`/ImUnderlay ${underlayObjId} 0 R`);
  for (const sr of stampRecords) {
    xObjEntries.push(`/${sr.name} ${sr.imgId} 0 R`);
  }
  const xObjDict = xObjEntries.length > 0 ? `/XObject << ${xObjEntries.join(' ')} >>` : '';

  // 3: Page
  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> ${xObjDict} >> /Contents 6 0 R >>`
  );
  endObj();

  // 4 & 5: Standard Type1 Fonts
  startObj(4);
  pushStr('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  endObj();

  startObj(5);
  pushStr('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  endObj();

  // 6: Vector Content Stream (Flate compressed when supported)
  const contentComp = await zlibCompress(enc.encode(contentStream));
  startObj(6);
  pushStr(
    `<< /Length ${contentComp.data.byteLength}${contentComp.compressed ? ' /Filter /FlateDecode' : ''} >>\nstream\n`
  );
  pushBytes(contentComp.data);
  pushStr('\nendstream');
  endObj();

  // Optional Underlay JPEG XObject
  if (underlayObjId) {
    startObj(underlayObjId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${underlayImgDim.w} /Height ${underlayImgDim.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${underlayJpegBytes.byteLength} >>\nstream\n`
    );
    pushBytes(underlayJpegBytes);
    pushStr('\nendstream');
    endObj();
  }

  // High-DPI Transparent Japanese Label Stamp XObjects + Alpha SMasks
  for (const sr of stampRecords) {
    const { stamp, imgId, maskId } = sr;
    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${stamp.wPx} /Height ${stamp.hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ${maskId} 0 R${
        stamp.rgbComp.compressed ? ' /Filter /FlateDecode' : ''
      } /Length ${stamp.rgbComp.data.byteLength} >>\nstream\n`
    );
    pushBytes(stamp.rgbComp.data);
    pushStr('\nendstream');
    endObj();

    startObj(maskId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${stamp.wPx} /Height ${stamp.hPx} /ColorSpace /DeviceGray /BitsPerComponent 8${
        stamp.alphaComp.compressed ? ' /Filter /FlateDecode' : ''
      } /Length ${stamp.alphaComp.data.byteLength} >>\nstream\n`
    );
    pushBytes(stamp.alphaComp.data);
    pushStr('\nendstream');
    endObj();
  }

  // Byte-exact XREF table
  const xrefOffset = offset;
  const totalObjs = nextObjId;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < totalObjs; i++) {
    const offStr = String(offsets[i] || 0).padStart(10, '0');
    pushStr(`${offStr} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return new Blob(chunks, { type: 'application/pdf' });
}

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

// ==========================================================================
// 2. Adobe Illustrator-Compatible Layered Vector SVG Exporter (.svg)
// ==========================================================================

export function generateSvgBlob(doc, options = {}) {
  const {
    includeSketch = true,
    includeUnderlay = true,
    includeTitleBlock = true,
    includeGrid = false
  } = options;

  const W = doc.sheetWidth;
  const H = doc.sheetHeight;
  const lines = [];

  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">`
  );
  lines.push(`  <title>${escapeXml(doc.title)}</title>`);
  lines.push(`  <defs>`);
  lines.push(
    `    <pattern id="hatch45" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
      `<line x1="0" y1="0" x2="0" y2="3" stroke="#334155" stroke-width="0.35"/></pattern>`
  );
  lines.push(
    `    <pattern id="cross" width="3" height="3" patternUnits="userSpaceOnUse">` +
      `<path d="M0,0 L3,3 M3,0 L0,3" stroke="#334155" stroke-width="0.28"/></pattern>`
  );
  lines.push(
    `    <pattern id="dots" width="2.5" height="2.5" patternUnits="userSpaceOnUse">` +
      `<circle cx="1.2" cy="1.2" r="0.32" fill="#475569"/></pattern>`
  );
  lines.push(`  </defs>`);

  // Paper Sheet Layer
  lines.push(`  <rect id="Sheet_Paper" x="0" y="0" width="${W}" height="${H}" fill="#FCFBF8"/>`);

  if (includeUnderlay && doc.underlay?.dataUrl) {
    const sc = doc.underlay.scale ?? 1.0;
    const iw = (doc.underlay.w || W * 0.7) * sc;
    const ih = (doc.underlay.h || H * 0.7) * sc;
    const ix = (W - iw) / 2 + (doc.underlay.offsetX || 0);
    const iy = (H - ih) / 2 + (doc.underlay.offsetY || 0);
    lines.push(
      `  <g id="Layer_Underlay" data-name="下絵トレース" opacity="${doc.underlay.opacity ?? 0.38}">` +
        `<image href="${doc.underlay.dataUrl}" x="${ix}" y="${iy}" width="${iw}" height="${ih}"/></g>`
    );
  }

  if (includeGrid && doc.gridMode !== 'none') {
    lines.push(`  <g id="Layer_Grid" data-name="方眼グリッド" stroke="#CBD5E1" stroke-width="0.12">`);
    for (let x = 10; x < W; x += 10) lines.push(`    <line x1="${x}" y1="0" x2="${x}" y2="${H}"/>`);
    for (let y = 10; y < H; y += 10) lines.push(`    <line x1="0" y1="${y}" x2="${W}" y2="${y}"/>`);
    lines.push(`  </g>`);
  }

  // Named Illustrator Vector Layers
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i];
    if (!layer.visible) continue;
    if (!includeSketch && layer.role === 'sketch') continue;
    lines.push(
      `  <g id="${escapeXml(layer.id)}" data-name="${escapeXml(layer.name)}" opacity="${layer.opacity ?? 1}">`
    );
    for (const obj of doc.objects) {
      if (obj.layerId !== layer.id) continue;
      if (!includeSketch && obj.type === 'sketch' && obj.brush === 'bluepencil') continue;
      lines.push(objectToSvgMarkup(obj, doc, '    '));
    }
    lines.push(`  </g>`);
  }

  // Title Block Group
  if (includeTitleBlock && doc.titleBlock?.style && doc.titleBlock.style !== 'none') {
    lines.push(titleBlockToSvgMarkup(doc));
  }

  lines.push(`</svg>`);
  return new Blob([lines.join('\n')], { type: 'image/svg+xml;charset=utf-8' });
}

function svgStyleAttrs(style = {}, closed = true) {
  let fill = 'none';
  if (closed && style.fill && style.fill !== 'none') {
    fill = style.hatch && style.hatch !== 'solid' ? `url(#${style.hatch})` : style.fill;
  }
  const stroke = style.stroke && style.stroke !== 'none' ? style.stroke : 'none';
  const sw = style.strokeWidth ?? 0.5;
  const dashArr = getDashArrayMm(style.dash, sw);
  const dashAttr = dashArr.length ? ` stroke-dasharray="${dashArr.join(' ')}"` : '';
  const opAttr = style.opacity !== undefined && style.opacity < 1 ? ` opacity="${style.opacity}"` : '';
  return `fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}${opAttr}`;
}

function objectToSvgMarkup(obj, doc, indent = '  ') {
  const s = obj.style || {};
  switch (obj.type) {
    case 'rect': {
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      const rot = obj.rotation ? ` transform="rotate(${obj.rotation} ${cx} ${cy})"` : '';
      const rx = obj.rx ? ` rx="${obj.rx}" ry="${obj.rx}"` : '';
      return `${indent}<rect x="${obj.x}" y="${obj.y}" width="${obj.w}" height="${obj.h}"${rx}${rot} ${svgStyleAttrs(s, true)}/>`;
    }
    case 'ellipse': {
      const rot = obj.rotation ? ` transform="rotate(${obj.rotation} ${obj.cx} ${obj.cy})"` : '';
      return `${indent}<ellipse cx="${obj.cx}" cy="${obj.cy}" rx="${obj.rx}" ry="${obj.ry}"${rot} ${svgStyleAttrs(s, true)}/>`;
    }
    case 'line':
      return `${indent}<line x1="${obj.x1}" y1="${obj.y1}" x2="${obj.x2}" y2="${obj.y2}" ${svgStyleAttrs(s, false)}/>`;
    case 'arc':
      return `${indent}<path d="M ${obj.x1} ${obj.y1} Q ${obj.cx} ${obj.cy} ${obj.x2} ${obj.y2}" ${svgStyleAttrs(s, false)}/>`;
    case 'path': {
      const nodes = obj.nodes || [];
      if (!nodes.length) return '';
      const d = [`M ${nodes[0].x} ${nodes[0].y}`];
      const segs = obj.closed ? nodes.length : nodes.length - 1;
      for (let i = 0; i < segs; i++) {
        const n0 = nodes[i];
        const n1 = nodes[(i + 1) % nodes.length];
        d.push(`C ${n0.outX ?? n0.x} ${n0.outY ?? n0.y}, ${n1.inX ?? n1.x} ${n1.inY ?? n1.y}, ${n1.x} ${n1.y}`);
      }
      if (obj.closed) d.push('Z');
      return `${indent}<path d="${d.join(' ')}" ${svgStyleAttrs(s, Boolean(obj.closed))}/>`;
    }
    case 'sketch': {
      const pts = obj.points || [];
      if (pts.length < 2) return '';
      const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
      return `${indent}<path d="${d}" fill="none" stroke="${s.stroke || '#38BDF8'}" stroke-width="${s.strokeWidth || 0.45}" stroke-linecap="round" stroke-linejoin="round" opacity="${s.opacity ?? 0.85}"/>`;
    }
    case 'dimension': {
      const g = computeDimensionGeometry(obj);
      const col = s.stroke || '#DC2626';
      const lbl = escapeXml(formatDimensionLabel(obj, doc));
      const deg = (g.angle * 180) / Math.PI;
      return [
        `${indent}<g data-type="dimension" stroke="${col}" fill="${col}">`,
        `${indent}  <line x1="${g.ext1Start.x}" y1="${g.ext1Start.y}" x2="${g.ext1End.x}" y2="${g.ext1End.y}" stroke-width="0.25"/>`,
        `${indent}  <line x1="${g.ext2Start.x}" y1="${g.ext2Start.y}" x2="${g.ext2End.x}" y2="${g.ext2End.y}" stroke-width="0.25"/>`,
        `${indent}  <line x1="${g.d1.x}" y1="${g.d1.y}" x2="${g.d2.x}" y2="${g.d2.y}" stroke-width="0.25"/>`,
        `${indent}  <text x="${g.mid.x}" y="${g.mid.y - 0.9}" transform="rotate(${deg.toFixed(2)} ${g.mid.x} ${g.mid.y})" text-anchor="middle" stroke="none" font-family="'Hiragino Sans','Noto Sans JP',sans-serif" font-size="3.2" font-weight="600">${lbl}</text>`,
        `${indent}</g>`
      ].join('\n');
    }
    case 'callout': {
      const col = s.stroke || '#111827';
      const dir = obj.ex >= obj.tx ? 1 : -1;
      const shelfEnd = obj.ex + dir * Math.max(22, String(obj.text || '').length * 2.9 + 4);
      const anchor = dir > 0 ? 'start' : 'end';
      return [
        `${indent}<g data-type="callout" stroke="${col}" fill="${col}">`,
        `${indent}  <polyline points="${obj.tx},${obj.ty} ${obj.ex},${obj.ey} ${shelfEnd},${obj.ey}" fill="none" stroke-width="0.28"/>`,
        `${indent}  <circle cx="${obj.tx}" cy="${obj.ty}" r="0.9" stroke="none"/>`,
        `${indent}  <text x="${obj.ex + dir * 1.2}" y="${obj.ey - 1.1}" text-anchor="${anchor}" stroke="none" font-family="'Hiragino Sans','Noto Sans JP',sans-serif" font-size="3.2" font-weight="600">${escapeXml(obj.text)}</text>`,
        `${indent}</g>`
      ].join('\n');
    }
    case 'text': {
      const col = s.stroke || '#111827';
      const fs = obj.fontSize || 3.8;
      return `${indent}<text x="${obj.x}" y="${obj.y}" fill="${col}" font-family="'Hiragino Sans','Noto Sans JP',sans-serif" font-size="${fs}" font-weight="600">${escapeXml(obj.text)}</text>`;
    }
    case 'group':
      return [
        `${indent}<g>`,
        ...(obj.children || []).map((ch) => objectToSvgMarkup(ch, doc, `${indent}  `)),
        `${indent}</g>`
      ].join('\n');
    default:
      return '';
  }
}

function titleBlockToSvgMarkup(doc) {
  const W = doc.sheetWidth;
  const H = doc.sheetHeight;
  const tb = doc.titleBlock || {};
  const m = 6;
  const bx = W - m - 132;
  const by = H - m - 28;
  return [
    `  <g id="Layer_TitleBlock" data-name="図面枠">`,
    `    <rect x="${m}" y="${m}" width="${W - m * 2}" height="${H - m * 2}" fill="none" stroke="#1E293B" stroke-width="0.45"/>`,
    tb.style === 'jis'
      ? `    <rect x="${bx}" y="${by}" width="132" height="28" fill="#FCFBF8" stroke="#1E293B" stroke-width="0.4"/>` +
        `<text x="${bx + 28}" y="${by + 7.2}" fill="#0F172A" font-family="'Hiragino Sans','Noto Sans JP',sans-serif" font-size="3.3" font-weight="700">${escapeXml(doc.title)}</text>` +
        `<text x="${bx + 100}" y="${by + 7.2}" fill="#0F172A" font-family="monospace" font-size="2.8" font-weight="700">${escapeXml(tb.partNo)}</text>` +
        `<text x="${bx + 3}" y="${by + 16.5}" fill="#0F172A" font-family="monospace" font-size="2.8" font-weight="700">1:${doc.scale}</text>` +
        `<text x="${bx + 28}" y="${by + 16.5}" fill="#0F172A" font-family="'Hiragino Sans','Noto Sans JP',sans-serif" font-size="2.5">${escapeXml(tb.material)}</text>` +
        `<text x="${bx + 28}" y="${by + 25.8}" fill="#0F172A" font-family="'Hiragino Sans','Noto Sans JP',sans-serif" font-size="2.4">${escapeXml(tb.notes)}</text>`
      : '',
    `  </g>`
  ].join('\n');
}

// ==========================================================================
// 3. High-Resolution 300-DPI PNG Exporter & JSON Project Exporter
// ==========================================================================

export async function generatePngBlob(doc, options = {}) {
  const pxPerMm = 11.811; // 300 DPI (300 / 25.4)
  const c = document.createElement('canvas');
  c.width = Math.round(doc.sheetWidth * pxPerMm);
  c.height = Math.round(doc.sheetHeight * pxPerMm);
  const ctx = c.getContext('2d');
  ctx.scale(pxPerMm, pxPerMm);

  renderDocumentToContext(ctx, doc, {
    includePaper: true,
    includeGrid: Boolean(options.includeGrid),
    includeUnderlay: options.includeUnderlay !== false,
    includeSketch: options.includeSketch !== false,
    includeTitleBlock: options.includeTitleBlock !== false,
    isExport: true
  });

  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/png'));
}

export function generateProjectJsonBlob(doc) {
  const clean = { ...doc };
  delete clean._underlayImg;
  return new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' });
}

// ==========================================================================
// 4. Download, iPadOS Share Sheet (AirDrop / Files / GoodNotes) & Native Print
// ==========================================================================

export function sanitizeFilename(title, ext) {
  const base = String(title || 'forma-drawing')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 60);
  return `${base || 'forma-drawing'}.${ext}`;
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function shareBlobOnIPad(blob, filename, title) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({
      title: title || filename,
      files: [file]
    });
    return true;
  }
  triggerBlobDownload(blob, filename);
  return false;
}

export async function openVectorPrintSheet(doc, options = {}) {
  const pngBlob = await generatePngBlob(doc, options);
  const dataUrl = await new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.readAsDataURL(pngBlob);
  });

  const w = window.open('', '_blank');
  if (!w) return false;
  const pageCss = `${doc.sheetWidth}mm ${doc.sheetHeight}mm`;
  w.document.write(`<!DOCTYPE html><html><head><title>${escapeXml(doc.title)}</title>
    <style>
      @page { size: ${pageCss}; margin: 0; }
      html, body { margin: 0; padding: 0; background: #fff; }
      img { width: ${doc.sheetWidth}mm; height: ${doc.sheetHeight}mm; display: block; }
    </style></head><body>
    <img src="${dataUrl}" onload="setTimeout(() => { window.print(); }, 150);" />
    </body></html>`);
  w.document.close();
  return true;
}
