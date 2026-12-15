// ==========================================================================
// FORMA Studio — Product Design Vector Stamp Library & Sample CAD Drawings
// ==========================================================================

import { uid } from './geometry.js';
import { createBlankDocument } from './state.js';

export const PRODUCT_STAMPS = [
  {
    id: 'center_mark',
    category: 'industrial',
    name: '中心マーク (十字)',
    iconSvg: `<svg width="32" height="28" viewBox="0 0 32 28" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="16" cy="14" r="6"/><line x1="6" y1="14" x2="26" y2="14"/><line x1="16" y1="4" x2="16" y2="24"/></svg>`,
    build(cx, cy, layerId) {
      const s = { stroke: '#111827', strokeWidth: 0.3, dash: 'solid', fill: 'none', opacity: 1 };
      const c = { stroke: '#2563EB', strokeWidth: 0.22, dash: 'center', fill: 'none', opacity: 1 };
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          { id: uid('el'), type: 'ellipse', layerId, cx, cy, rx: 4, ry: 4, rotation: 0, style: s },
          { id: uid('ln'), type: 'line', layerId, x1: cx - 7, y1: cy, x2: cx + 7, y2: cy, style: c },
          { id: uid('ln'), type: 'line', layerId, x1: cx, y1: cy - 7, x2: cx, y2: cy + 7, style: c }
        ]
      };
    }
  },
  {
    id: 'hex_bolt',
    category: 'industrial',
    name: '六角穴付ボルト',
    iconSvg: `<svg width="32" height="28" viewBox="0 0 32 28" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="16" cy="14" r="9"/><polygon points="16,8 21,11 21,17 16,20 11,17 11,11"/></svg>`,
    build(cx, cy, layerId) {
      const outer = { stroke: '#111827', strokeWidth: 0.45, dash: 'solid', fill: '#FFFFFF', hatch: 'solid', opacity: 1 };
      const inner = { stroke: '#111827', strokeWidth: 0.35, dash: 'solid', fill: '#E2E8F0', hatch: 'solid', opacity: 1 };
      const r = 3.2;
      const nodes = [];
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        nodes.push({ x, y, inX: x, inY: y, outX: x, outY: y, smooth: false });
      }
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          { id: uid('el'), type: 'ellipse', layerId, cx, cy, rx: 6, ry: 6, rotation: 0, style: outer },
          { id: uid('pt'), type: 'path', layerId, closed: true, nodes, style: inner }
        ]
      };
    }
  },
  {
    id: 'usbc_port',
    category: 'industrial',
    name: 'USB-C ポート開口',
    iconSvg: `<svg width="36" height="24" viewBox="0 0 36 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="7" width="28" height="10" rx="5"/><line x1="10" y1="12" x2="26" y2="12" stroke-width="2.2"/></svg>`,
    build(cx, cy, layerId) {
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          {
            id: uid('rc'),
            type: 'rect',
            layerId,
            x: cx - 6,
            y: cy - 2.2,
            w: 12,
            h: 4.4,
            rx: 2.2,
            rotation: 0,
            style: { stroke: '#111827', strokeWidth: 0.45, dash: 'solid', fill: '#E2E8F0', hatch: 'solid', opacity: 1 }
          },
          {
            id: uid('rc'),
            type: 'rect',
            layerId,
            x: cx - 4.1,
            y: cy - 0.55,
            w: 8.2,
            h: 1.1,
            rx: 0.4,
            rotation: 0,
            style: { stroke: '#111827', strokeWidth: 0.3, dash: 'solid', fill: '#111827', hatch: 'solid', opacity: 1 }
          }
        ]
      };
    }
  },
  {
    id: 'section_mark',
    category: 'industrial',
    name: '断面切断記号 A-A',
    iconSvg: `<svg width="34" height="26" viewBox="0 0 34 26" fill="none" stroke="currentColor" stroke-width="1.6"><line x1="6" y1="18" x2="28" y2="18" stroke-dasharray="5 2"/><path d="M8 18V9m0 0-2.5 3M8 9l2.5 3M26 18V9m0 0-2.5 3M26 9l2.5 3"/></svg>`,
    build(cx, cy, layerId) {
      const s = { stroke: '#DC2626', strokeWidth: 0.45, dash: 'center', fill: 'none', opacity: 1 };
      const a = { stroke: '#DC2626', strokeWidth: 0.45, dash: 'solid', fill: 'none', opacity: 1 };
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          { id: uid('ln'), type: 'line', layerId, x1: cx - 18, y1: cy, x2: cx + 18, y2: cy, style: s },
          { id: uid('ln'), type: 'line', layerId, x1: cx - 18, y1: cy, x2: cx - 18, y2: cy - 7, style: a },
          { id: uid('ln'), type: 'line', layerId, x1: cx + 18, y1: cy, x2: cx + 18, y2: cy - 7, style: a },
          { id: uid('tx'), type: 'text', layerId, x: cx - 20, y: cy - 8.5, text: 'A', fontSize: 3.6, style: a },
          { id: uid('tx'), type: 'text', layerId, x: cx + 16.5, y: cy - 8.5, text: 'A', fontSize: 3.6, style: a }
        ]
      };
    }
  },
  {
    id: 'button_4hole',
    category: 'apparel',
    name: '4つ穴ボタン',
    iconSvg: `<svg width="30" height="28" viewBox="0 0 30 28" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="15" cy="14" r="9"/><circle cx="12.5" cy="11.5" r="1.2"/><circle cx="17.5" cy="11.5" r="1.2"/><circle cx="12.5" cy="16.5" r="1.2"/><circle cx="17.5" cy="16.5" r="1.2"/></svg>`,
    build(cx, cy, layerId) {
      const rim = { stroke: '#111827', strokeWidth: 0.45, dash: 'solid', fill: '#FFFFFF', hatch: 'solid', opacity: 1 };
      const inner = { stroke: '#111827', strokeWidth: 0.22, dash: 'solid', fill: 'none', opacity: 1 };
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          { id: uid('el'), type: 'ellipse', layerId, cx, cy, rx: 4.5, ry: 4.5, rotation: 0, style: rim },
          { id: uid('el'), type: 'ellipse', layerId, cx, cy, rx: 3.5, ry: 3.5, rotation: 0, style: inner },
          { id: uid('el'), type: 'ellipse', layerId, cx: cx - 1.2, cy: cy - 1.2, rx: 0.55, ry: 0.55, rotation: 0, style: inner },
          { id: uid('el'), type: 'ellipse', layerId, cx: cx + 1.2, cy: cy - 1.2, rx: 0.55, ry: 0.55, rotation: 0, style: inner },
          { id: uid('el'), type: 'ellipse', layerId, cx: cx - 1.2, cy: cy + 1.2, rx: 0.55, ry: 0.55, rotation: 0, style: inner },
          { id: uid('el'), type: 'ellipse', layerId, cx: cx + 1.2, cy: cy + 1.2, rx: 0.55, ry: 0.55, rotation: 0, style: inner }
        ]
      };
    }
  },
  {
    id: 'zipper_pull',
    category: 'apparel',
    name: 'ファスナースライダー',
    iconSvg: `<svg width="30" height="28" viewBox="0 0 30 28" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="11" y="4" width="8" height="7" rx="1.5"/><rect x="12.5" y="11" width="5" height="12" rx="2"/></svg>`,
    build(cx, cy, layerId) {
      const s = { stroke: '#111827', strokeWidth: 0.38, dash: 'solid', fill: '#E2E8F0', hatch: 'solid', opacity: 1 };
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          { id: uid('rc'), type: 'rect', layerId, x: cx - 2.2, y: cy - 5, w: 4.4, h: 4.2, rx: 0.8, rotation: 0, style: s },
          { id: uid('rc'), type: 'rect', layerId, x: cx - 1.5, y: cy - 0.8, w: 3.0, h: 7.5, rx: 1.0, rotation: 0, style: s },
          { id: uid('rc'), type: 'rect', layerId, x: cx - 0.6, y: cy + 3.4, w: 1.2, h: 2.2, rx: 0.4, rotation: 0, style: { ...s, fill: '#FCFBF8' } }
        ]
      };
    }
  },
  {
    id: 'patch_pocket',
    category: 'apparel',
    name: 'パッチポケット',
    iconSvg: `<svg width="30" height="28" viewBox="0 0 30 28" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="7,5 23,5 23,18 15,23 7,18"/><line x1="9" y1="8" x2="21" y2="8" stroke-dasharray="2 1.5"/></svg>`,
    build(cx, cy, layerId) {
      const mkNodes = (w, h, tip) => [
        { x: cx - w, y: cy - h },
        { x: cx + w, y: cy - h },
        { x: cx + w, y: cy + h * 0.55 },
        { x: cx, y: cy + h + tip },
        { x: cx - w, y: cy + h * 0.55 }
      ].map((p) => ({ ...p, inX: p.x, inY: p.y, outX: p.x, outY: p.y, smooth: false }));
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          {
            id: uid('pt'),
            type: 'path',
            layerId,
            closed: true,
            nodes: mkNodes(9, 9, 3),
            style: { stroke: '#111827', strokeWidth: 0.5, dash: 'solid', fill: '#FFFFFF', hatch: 'solid', opacity: 1 }
          },
          {
            id: uid('pt'),
            type: 'path',
            layerId,
            closed: true,
            nodes: mkNodes(7.6, 7.7, 2.5),
            style: { stroke: '#111827', strokeWidth: 0.25, dash: 'stitch', fill: 'none', opacity: 1 }
          }
        ]
      };
    }
  },
  {
    id: 'door_swing',
    category: 'arch',
    name: '開き戸 90°記号',
    iconSvg: `<svg width="30" height="28" viewBox="0 0 30 28" fill="none" stroke="currentColor" stroke-width="1.6"><line x1="7" y1="22" x2="7" y2="6"/><line x1="7" y1="22" x2="23" y2="22" stroke-width="1"/><path d="M7 6 A 16 16 0 0 1 23 22" stroke-dasharray="2 2"/></svg>`,
    build(cx, cy, layerId) {
      const r = 18;
      const x0 = cx - r / 2;
      const y0 = cy + r / 2;
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          {
            id: uid('rc'),
            type: 'rect',
            layerId,
            x: x0,
            y: y0 - r,
            w: 1.4,
            h: r,
            rx: 0,
            rotation: 0,
            style: { stroke: '#111827', strokeWidth: 0.45, dash: 'solid', fill: '#FFFFFF', hatch: 'solid', opacity: 1 }
          },
          {
            id: uid('ar'),
            type: 'arc',
            layerId,
            x1: x0,
            y1: y0 - r,
            cx: x0 + r * 0.92,
            cy: y0 - r * 0.92,
            x2: x0 + r,
            y2: y0,
            style: { stroke: '#64748B', strokeWidth: 0.25, dash: 'dashed', fill: 'none', opacity: 1 }
          }
        ]
      };
    }
  },
  {
    id: 'human_1700',
    category: 'arch',
    name: '人体スケール 1700mm',
    iconSvg: `<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="14" cy="5.5" r="2.5"/><path d="M10 10h8l1 7h-2.5l-1 8h-3l-1-8H9l1-7z"/></svg>`,
    build(cx, cy, layerId, docScale = 10) {
      // Scaled accurately to 1700mm real-world height (clamped nicely if 1:1/1:2!)
      const rawH = 1700 / Math.max(1, docScale);
      const h = Math.min(115, Math.max(24, rawH));
      const headR = h * 0.068;
      const topY = cy - h / 2;
      const footY = cy + h / 2;
      const shY = topY + headR * 2.5;
      const hipY = topY + h * 0.52;
      const s = { stroke: '#0284C7', strokeWidth: 0.35, dash: 'solid', fill: '#DBEAFE', hatch: 'solid', opacity: 0.72 };

      const bodyNodes = [
        { x: cx - h * 0.11, y: shY },
        { x: cx + h * 0.11, y: shY },
        { x: cx + h * 0.13, y: hipY },
        { x: cx + h * 0.08, y: hipY },
        { x: cx + h * 0.06, y: footY },
        { x: cx + h * 0.01, y: footY },
        { x: cx, y: hipY + h * 0.06 },
        { x: cx - h * 0.01, y: footY },
        { x: cx - h * 0.06, y: footY },
        { x: cx - h * 0.08, y: hipY },
        { x: cx - h * 0.13, y: hipY }
      ].map((p) => ({ ...p, inX: p.x, inY: p.y, outX: p.x, outY: p.y, smooth: false }));

      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          { id: uid('el'), type: 'ellipse', layerId, cx, cy: topY + headR, rx: headR, ry: headR * 1.1, rotation: 0, style: s },
          { id: uid('pt'), type: 'path', layerId, closed: true, nodes: bodyNodes, style: s },
          { id: uid('tx'), type: 'text', layerId, x: cx - 7, y: footY + 4.2, text: 'H1700', fontSize: 2.6, style: { stroke: '#0284C7', strokeWidth: 0.25, opacity: 0.9 } }
        ]
      };
    }
  },
  {
    id: 'north_arrow',
    category: 'arch',
    name: '方位記号 (N)',
    iconSvg: `<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="14" cy="15" r="8"/><polygon points="14,5 18,19 14,16 10,19" fill="currentColor" fill-opacity="0.25"/></svg>`,
    build(cx, cy, layerId) {
      const s = { stroke: '#111827', strokeWidth: 0.38, dash: 'solid', fill: 'none', opacity: 1 };
      const arrowNodes = [
        { x: cx, y: cy - 7 },
        { x: cx + 3.2, y: cy + 5 },
        { x: cx, y: cy + 2.5 },
        { x: cx - 3.2, y: cy + 5 }
      ].map((p) => ({ ...p, inX: p.x, inY: p.y, outX: p.x, outY: p.y, smooth: false }));
      return {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: [
          { id: uid('el'), type: 'ellipse', layerId, cx, cy, rx: 6.5, ry: 6.5, rotation: 0, style: s },
          { id: uid('pt'), type: 'path', layerId, closed: true, nodes: arrowNodes, style: { ...s, fill: '#111827', hatch: 'solid' } },
          { id: uid('tx'), type: 'text', layerId, x: cx - 1.4, y: cy - 8.5, text: 'N', fontSize: 3.6, style: s }
        ]
      };
    }
  }
];

// ==========================================================================
// Rich Pre-Built Editable Sample Product Drawings
// ==========================================================================

export function createSampleDocument(sampleId) {
  if (sampleId === 'sample-jacket') return buildApparelJacketSample();
  if (sampleId === 'sample-chair') return buildFurnitureChairSample();
  return buildIndustrialSpeakerSample();
}

function buildIndustrialSpeakerSample() {
  const doc = createBlankDocument('industrial');
  doc.title = 'ポータブルスピーカー Klang-01 三面図';
  doc.scale = 2; // 1:2 on A4 Landscape (297 x 210 mm)
  doc.gridMode = 'ortho';
  doc.titleBlock = {
    style: 'jis',
    partNo: 'SPK-2026-A1',
    material: 'A6063 アルミ削り出し / マットスペースグレーアルマイト',
    designer: 'FORMA Industrial Lab',
    notes: '指示なき角RはR1.0・防塵防水 IP67 ガスケット構造',
    date: new Date().toISOString().slice(0, 10)
  };

  const blueSketch = { stroke: '#38BDF8', strokeWidth: 0.35, dash: 'solid', fill: 'none', opacity: 0.7 };
  const bodyLine = { stroke: '#111827', strokeWidth: 0.6, dash: 'solid', fill: '#FFFFFF', hatch: 'solid', opacity: 1 };
  const innerLine = { stroke: '#111827', strokeWidth: 0.35, dash: 'solid', fill: '#E2E8F0', hatch: 'solid', opacity: 1 };
  const detailLine = { stroke: '#111827', strokeWidth: 0.28, dash: 'solid', fill: 'none', opacity: 1 };
  const centerLine = { stroke: '#2563EB', strokeWidth: 0.2, dash: 'center', fill: 'none', opacity: 0.85 };
  const dimStyle = { stroke: '#DC2626', strokeWidth: 0.25, dash: 'solid', fill: 'none', opacity: 1 };
  const callStyle = { stroke: '#0F172A', strokeWidth: 0.28, dash: 'solid', fill: 'none', opacity: 1 };

  doc.objects = [
    // --- SKETCH LAYER (Apple Pencil Non-Photo Blue construction guides!) ---
    {
      id: uid('skt'),
      type: 'sketch',
      brush: 'bluepencil',
      layerId: 'layer_skt',
      points: [
        { x: 29, y: 108, p: 0.4 },
        { x: 131, y: 108, p: 0.55 },
        { x: 131, y: 142, p: 0.5 },
        { x: 29, y: 142, p: 0.4 }
      ],
      style: blueSketch
    },
    {
      id: uid('skt'),
      type: 'sketch',
      brush: 'bluepencil',
      layerId: 'layer_skt',
      points: [
        { x: 35, y: 28, p: 0.35 },
        { x: 35, y: 152, p: 0.5 },
        { x: 125, y: 152, p: 0.35 },
        { x: 125, y: 28, p: 0.45 }
      ],
      style: blueSketch
    },
    {
      id: uid('skt'),
      type: 'sketch',
      brush: 'bluepencil',
      layerId: 'layer_skt',
      points: [
        { x: 154, y: 105, p: 0.4 },
        { x: 188, y: 105, p: 0.5 },
        { x: 188, y: 145, p: 0.45 },
        { x: 154, y: 145, p: 0.35 }
      ],
      style: blueSketch
    },

    // --- TOP VIEW (平面図) ---
    { id: uid('tx'), type: 'text', layerId: 'layer_vec', x: 35, y: 33, text: 'TOP VIEW (平面図)', fontSize: 3.0, style: detailLine },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 35, y: 38, w: 90, h: 26, rx: 8, rotation: 0, style: bodyLine },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 56, y: 47, w: 48, h: 8, rx: 4, rotation: 0, style: innerLine },
    { id: uid('el'), type: 'ellipse', layerId: 'layer_vec', cx: 64, cy: 51, rx: 2.2, ry: 2.2, rotation: 0, style: detailLine },
    { id: uid('el'), type: 'ellipse', layerId: 'layer_vec', cx: 74.5, cy: 51, rx: 2.2, ry: 2.2, rotation: 0, style: detailLine },
    { id: uid('el'), type: 'ellipse', layerId: 'layer_vec', cx: 85.5, cy: 51, rx: 2.2, ry: 2.2, rotation: 0, style: detailLine },
    { id: uid('el'), type: 'ellipse', layerId: 'layer_vec', cx: 96, cy: 51, rx: 2.2, ry: 2.2, rotation: 0, style: detailLine },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: 30, y1: 51, x2: 130, y2: 51, style: centerLine },

    // --- FRONT VIEW (正面図) ---
    { id: uid('tx'), type: 'text', layerId: 'layer_vec', x: 35, y: 98, text: 'FRONT VIEW (正面図)', fontSize: 3.0, style: detailLine },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 48, y: 141.5, w: 12, h: 2.0, rx: 0.6, rotation: 0, style: { ...innerLine, fill: '#94A3B8' } },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 100, y: 141.5, w: 12, h: 2.0, rx: 0.6, rotation: 0, style: { ...innerLine, fill: '#94A3B8' } },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 35, y: 108, w: 90, h: 34, rx: 10, rotation: 0, style: bodyLine },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 39, y: 112, w: 82, h: 26, rx: 7.5, rotation: 0, style: { ...innerLine, hatch: 'dots' } },
    { id: uid('el'), type: 'ellipse', layerId: 'layer_vec', cx: 56, cy: 125, rx: 11, ry: 11, rotation: 0, style: bodyLine },
    { id: uid('el'), type: 'ellipse', layerId: 'layer_vec', cx: 56, cy: 125, rx: 4.5, ry: 4.5, rotation: 0, style: innerLine },
    { id: uid('el'), type: 'ellipse', layerId: 'layer_vec', cx: 104, cy: 125, rx: 11, ry: 11, rotation: 0, style: bodyLine },
    { id: uid('el'), type: 'ellipse', layerId: 'layer_vec', cx: 104, cy: 125, rx: 4.5, ry: 4.5, rotation: 0, style: innerLine },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 72, y: 116, w: 16, h: 18, rx: 5, rotation: 0, style: bodyLine },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: 80, y1: 34, x2: 80, y2: 148, style: centerLine },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: 30, y1: 125, x2: 190, y2: 125, style: centerLine },

    // --- RIGHT SIDE VIEW (右側面図 — Sculpted Bezier Profile!) ---
    { id: uid('tx'), type: 'text', layerId: 'layer_vec', x: 156, y: 98, text: 'SIDE VIEW (側面)', fontSize: 3.0, style: detailLine },
    {
      id: uid('pt'),
      type: 'path',
      layerId: 'layer_vec',
      closed: true,
      nodes: [
        { x: 164, y: 108, inX: 159, inY: 108, outX: 170, outY: 108, smooth: false },
        { x: 178, y: 108, inX: 174, inY: 108, outX: 183, outY: 108, smooth: false },
        { x: 184, y: 125, inX: 184, inY: 114, outX: 184, outY: 136, smooth: true },
        { x: 178, y: 142, inX: 183, inY: 142, outX: 174, outY: 142, smooth: false },
        { x: 164, y: 142, inX: 170, inY: 142, outX: 159, outY: 142, smooth: false },
        { x: 158, y: 125, inX: 158, inY: 136, outX: 158, outY: 114, smooth: true }
      ],
      style: bodyLine
    },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 168, y: 131, w: 6, h: 2.4, rx: 1.2, rotation: 0, style: innerLine },

    // --- DIMENSIONS & CALLOUTS LAYER (Clean exterior offsets!) ---
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 35, y1: 142, x2: 125, y2: 142, offset: 14, textOverride: '', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 35, y1: 108, x2: 35, y2: 142, offset: 13, textOverride: '', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 35, y1: 38, x2: 35, y2: 64, offset: 13, textOverride: '', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 158, y1: 142, x2: 184, y2: 142, offset: 14, textOverride: '', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 93, y1: 125, x2: 115, y2: 125, offset: -23, textOverride: 'Ø44 フルレンジ', style: dimStyle },

    {
      id: uid('cal'),
      type: 'callout',
      layerId: 'layer_dim',
      tx: 118,
      ty: 111,
      ex: 135,
      ey: 76,
      shelfLen: 55,
      marker: 'arrow',
      text: 'A6063 アルミ削り出し R20面取り',
      style: callStyle
    },
    {
      id: uid('cal'),
      type: 'callout',
      layerId: 'layer_dim',
      tx: 86,
      ty: 118,
      ex: 135,
      ey: 86,
      shelfLen: 55,
      marker: 'dot',
      text: 'パンチンググリル Ø1.2 P2.0',
      style: callStyle
    },
    {
      id: uid('cal'),
      type: 'callout',
      layerId: 'layer_dim',
      tx: 96,
      ty: 50,
      ex: 135,
      ey: 44,
      shelfLen: 55,
      marker: 'arrow',
      text: 'シリコン成形タクトスイッチ (IP67)',
      style: callStyle
    },
    {
      id: uid('cal'),
      type: 'callout',
      layerId: 'layer_dim',
      tx: 174,
      ty: 132,
      ex: 196,
      ey: 118,
      shelfLen: 48,
      marker: 'arrow',
      text: 'USB-C 防水キャップ部',
      style: callStyle
    }
  ];

  return doc;
}

function buildApparelJacketSample() {
  const doc = createBlankDocument('apparel');
  doc.title = '3L アルパインシェルジャケット 縫製仕様書';
  doc.scale = 8; // 1:8 scale (10mm on sheet = 80mm garment)
  doc.gridMode = 'apparel';
  doc.symmetryEnabled = false;

  const seam = { stroke: '#111827', strokeWidth: 0.55, dash: 'solid', fill: '#FFFFFF', hatch: 'solid', opacity: 1 };
  const panelLine = { stroke: '#111827', strokeWidth: 0.35, dash: 'solid', fill: 'none', opacity: 1 };
  const stitch = { stroke: '#334155', strokeWidth: 0.25, dash: 'stitch', fill: 'none', opacity: 1 };
  const zipLine = { stroke: '#0F172A', strokeWidth: 0.55, dash: 'twinstitch', fill: 'none', opacity: 1 };
  const dimStyle = { stroke: '#DC2626', strokeWidth: 0.25, dash: 'solid', fill: 'none', opacity: 1 };
  const callStyle = { stroke: '#0F172A', strokeWidth: 0.28, dash: 'solid', fill: 'none', opacity: 1 };

  const cx = 112;
  doc.objects = [
    {
      id: uid('pt'),
      type: 'path',
      layerId: 'layer_vec',
      closed: true,
      nodes: [
        { x: cx - 14, y: 55, inX: cx - 16, inY: 55, outX: cx - 18, outY: 36, smooth: false },
        { x: cx, y: 31, inX: cx - 11, inY: 31, outX: cx + 11, outY: 31, smooth: true },
        { x: cx + 14, y: 55, inX: cx + 18, inY: 36, outX: cx + 12, outY: 57, smooth: false },
        { x: cx, y: 59, inX: cx + 6, inY: 59, outX: cx - 6, outY: 59, smooth: true }
      ],
      style: { ...seam, fill: '#F1F5F9' }
    },
    {
      id: uid('pt'),
      type: 'path',
      layerId: 'layer_vec',
      closed: true,
      nodes: [
        { x: cx - 13, y: 55, inX: cx - 13, inY: 55, outX: cx - 26, outY: 57, smooth: false },
        { x: cx - 35, y: 63, inX: cx - 30, inY: 59, outX: cx - 44, outY: 74, smooth: false },
        { x: cx - 64, y: 126, inX: cx - 56, inY: 104, outX: cx - 64, outY: 126, smooth: false },
        { x: cx - 53, y: 130, inX: cx - 53, inY: 130, outX: cx - 44, outY: 108, smooth: false },
        { x: cx - 34, y: 86, inX: cx - 38, inY: 95, outX: cx - 34, outY: 98, smooth: false },
        { x: cx - 35, y: 146, inX: cx - 34, inY: 125, outX: cx - 35, outY: 146, smooth: false },
        { x: cx + 35, y: 146, inX: cx + 35, inY: 146, outX: cx + 34, outY: 125, smooth: false },
        { x: cx + 34, y: 86, inX: cx + 34, inY: 98, outX: cx + 38, outY: 95, smooth: false },
        { x: cx + 53, y: 130, inX: cx + 44, inY: 108, outX: cx + 53, outY: 130, smooth: false },
        { x: cx + 64, y: 126, inX: cx + 64, inY: 126, outX: cx + 56, outY: 104, smooth: false },
        { x: cx + 35, y: 63, inX: cx + 44, inY: 74, outX: cx + 30, outY: 59, smooth: false },
        { x: cx + 13, y: 55, inX: cx + 26, inY: 57, outX: cx + 13, outY: 55, smooth: false },
        { x: cx, y: 59, inX: cx + 6, inY: 59, outX: cx - 6, outY: 59, smooth: true }
      ],
      style: seam
    },
    { id: uid('ar'), type: 'arc', layerId: 'layer_vec', x1: cx - 13, y1: 55, cx: cx - 26, cy: 70, x2: cx - 34, y2: 86, style: panelLine },
    { id: uid('ar'), type: 'arc', layerId: 'layer_vec', x1: cx + 13, y1: 55, cx: cx + 26, cy: 70, x2: cx + 34, y2: 86, style: panelLine },
    { id: uid('ar'), type: 'arc', layerId: 'layer_vec', x1: cx - 14.5, y1: 56, cx: cx - 27.5, cy: 70.5, x2: cx - 35, y2: 85.5, style: stitch },
    { id: uid('ar'), type: 'arc', layerId: 'layer_vec', x1: cx + 14.5, y1: 56, cx: cx + 27.5, cy: 70.5, x2: cx + 35, y2: 85.5, style: stitch },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: cx, y1: 59, x2: cx, y2: 146, style: zipLine },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: cx + 9, y1: 76, x2: cx + 11, y2: 96, style: zipLine },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: cx - 24, y1: 108, x2: cx - 20, y2: 132, style: zipLine },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: cx + 24, y1: 108, x2: cx + 20, y2: 132, style: zipLine },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: cx - 34.5, y1: 142.5, x2: cx + 34.5, y2: 142.5, style: stitch },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: cx - 63, y: 123, w: 7, h: 3.2, rx: 0.8, rotation: 20, style: seam },

    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: cx - 35, y1: 146, x2: cx + 35, y2: 146, offset: 14, textOverride: '身幅 560', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: cx - 35, y1: 56, x2: cx - 35, y2: 146, offset: 38, textOverride: '着丈 720', style: dimStyle },

    { id: uid('cal'), type: 'callout', layerId: 'layer_dim', tx: cx + 12, ty: 38, ex: cx + 56, ey: 36, shelfLen: 60, marker: 'arrow', text: '一体型ストームフード (ドローコード付)', style: callStyle },
    { id: uid('cal'), type: 'callout', layerId: 'layer_dim', tx: cx + 10, ty: 84, ex: cx + 56, ey: 64, shelfLen: 60, marker: 'arrow', text: 'YKK #5 AquaGuard 止水ファスナー', style: callStyle },
    { id: uid('cal'), type: 'callout', layerId: 'layer_dim', tx: cx + 26, ty: 72, ex: cx + 56, ey: 82, shelfLen: 60, marker: 'dot', text: 'ラグラン切替 裏面シームテープ圧着', style: callStyle },
    { id: uid('cal'), type: 'callout', layerId: 'layer_dim', tx: cx + 22, ty: 143, ex: cx + 56, ey: 155, shelfLen: 60, marker: 'arrow', text: '裾シングルステッチ + 内蔵スピンドル', style: callStyle }
  ];

  return doc;
}

function buildFurnitureChairSample() {
  const doc = createBlankDocument('arch');
  doc.sheetSize = 'A4L';
  doc.sheetWidth = 297;
  doc.sheetHeight = 210;
  doc.title = 'オーク＆スチール ラウンジチェア＆テーブル姿図';
  doc.scale = 10; // 1:10 scale (10mm on sheet = 100mm real!)
  doc.gridMode = 'ortho';
  doc.titleBlock.partNo = 'FUR-104';

  const floorLine = { stroke: '#0F172A', strokeWidth: 0.7, dash: 'solid', fill: 'none', opacity: 1 };
  const steelStyle = { stroke: '#111827', strokeWidth: 0.65, dash: 'solid', fill: 'none', opacity: 1 };
  const oakStyle = { stroke: '#111827', strokeWidth: 0.5, dash: 'solid', fill: '#FDE68A', hatch: 'hatch45', opacity: 1 };
  const tableStyle = { stroke: '#111827', strokeWidth: 0.5, dash: 'solid', fill: '#E2E8F0', hatch: 'solid', opacity: 1 };
  const dimStyle = { stroke: '#DC2626', strokeWidth: 0.25, dash: 'solid', fill: 'none', opacity: 1 };
  const callStyle = { stroke: '#0F172A', strokeWidth: 0.28, dash: 'solid', fill: 'none', opacity: 1 };

  const fy = 154;
  const humanStamp = PRODUCT_STAMPS.find((s) => s.id === 'human_1700').build(242, fy - 85, 'layer_vec', 10);

  doc.objects = [
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: 20, y1: fy, x2: 270, y2: fy, style: floorLine },
    { id: uid('tx'), type: 'text', layerId: 'layer_vec', x: 21, y: fy - 2, text: 'FL ±0', fontSize: 2.8, style: callStyle },

    {
      id: uid('pt'),
      type: 'path',
      layerId: 'layer_vec',
      closed: false,
      nodes: [
        { x: 52, y: fy, inX: 52, inY: fy, outX: 52, outY: fy, smooth: false },
        { x: 60, y: fy - 38, inX: 60, inY: fy - 38, outX: 60, outY: fy - 38, smooth: false },
        { x: 106, y: fy - 33, inX: 106, inY: fy - 33, outX: 106, outY: fy - 33, smooth: false },
        { x: 115, y: fy, inX: 115, inY: fy, outX: 115, outY: fy, smooth: false }
      ],
      style: steelStyle
    },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: 101, y1: fy - 33.5, x2: 114, y2: fy - 72, style: steelStyle },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 55, y: fy - 41, w: 52, h: 4.2, rx: 1.8, rotation: 6, style: oakStyle },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 107, y: fy - 75, w: 4.5, h: 26, rx: 2.0, rotation: 15, style: oakStyle },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 64, y: fy - 54, w: 40, h: 3.2, rx: 1.5, rotation: 0, style: oakStyle },
    { id: uid('ln'), type: 'line', layerId: 'layer_vec', x1: 69, y1: fy - 51, x2: 69, y2: fy - 37, style: steelStyle },

    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 148, y: fy - 52, w: 45, h: 2.8, rx: 1.0, rotation: 0, style: oakStyle },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 168.5, y: fy - 49.2, w: 4, h: 46.2, rx: 0, rotation: 0, style: tableStyle },
    { id: uid('rc'), type: 'rect', layerId: 'layer_vec', x: 155, y: fy - 3, w: 31, h: 3, rx: 0.8, rotation: 0, style: tableStyle },

    humanStamp,

    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 52, y1: fy, x2: 115, y2: fy, offset: 12, textOverride: '', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 52, y1: fy - 74, x2: 52, y2: fy, offset: 22, textOverride: 'H 740', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 55, y1: fy - 40, x2: 55, y2: fy, offset: 12, textOverride: 'SH 400', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 148, y1: fy - 52, x2: 193, y2: fy - 52, offset: -9, textOverride: 'Ø450', style: dimStyle },
    { id: uid('dim'), type: 'dimension', layerId: 'layer_dim', x1: 193, y1: fy - 52, x2: 193, y2: fy, offset: -11, textOverride: '', style: dimStyle },

    { id: uid('cal'), type: 'callout', layerId: 'layer_dim', tx: 112, ty: fy - 68, ex: 125, ey: fy - 86, shelfLen: 55, marker: 'arrow', text: 'ホワイトオーク成形合板 t=18 クリア塗装', style: callStyle },
    { id: uid('cal'), type: 'callout', layerId: 'layer_dim', tx: 86, ty: fy - 35, ex: 122, ey: fy - 24, shelfLen: 55, marker: 'arrow', text: 'スチール丸パイプ Ø22 マット黒粉体塗装', style: callStyle }
  ];

  return doc;
}
