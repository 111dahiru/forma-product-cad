// ==========================================================================
// FORMA Studio — Document State, Layers, Undo/Redo History & Persistence
// ==========================================================================

import { uid } from './geometry.js';

export const SHEET_SIZES = {
  A4L: { width: 297, height: 210, label: 'A4横 (297×210mm)' },
  A3L: { width: 420, height: 297, label: 'A3横 (420×297mm)' },
  A4P: { width: 210, height: 297, label: 'A4縦 (210×297mm)' },
  SQ: { width: 300, height: 300, label: 'スクエア (300×300mm)' }
};

export const GRID_MODES = ['ortho', 'iso', 'threeview', 'apparel', 'none'];
export const GRID_LABELS = {
  ortho: '方眼グリッド',
  iso: 'アイソメ30°',
  threeview: '三面図ガイド',
  apparel: 'トルソー中心',
  none: 'グリッドなし'
};

export const BRUSH_PRESETS = {
  bluepencil: { stroke: '#38BDF8', strokeWidth: 0.45, opacity: 0.78, label: '下描き青鉛筆' },
  fineliner: { stroke: '#111827', strokeWidth: 0.45, opacity: 1.0, label: '製図ミリペン' },
  marker: { stroke: '#94A3B8', strokeWidth: 3.4, opacity: 0.36, label: 'コピックマーカー' },
  graphite: { stroke: '#475569', strokeWidth: 0.6, opacity: 0.72, label: '2Bグラファイト' }
};

export function createDefaultLayers() {
  return [
    { id: 'layer_dim', name: '寸法・引き出し注釈', color: '#DC2626', visible: true, locked: false, opacity: 1.0, role: 'dim' },
    { id: 'layer_vec', name: '本図面・ベクター線', color: '#0EA5E9', visible: true, locked: false, opacity: 1.0, role: 'vector' },
    { id: 'layer_skt', name: 'ラフスケッチ (下描き)', color: '#38BDF8', visible: true, locked: false, opacity: 0.85, role: 'sketch' }
  ];
}

export function createBlankDocument(preset = 'industrial') {
  const layers = createDefaultLayers();
  const base = {
    version: 1,
    title: '新規プロダクト図面',
    domain: 'industrial',
    sheetSize: 'A4L',
    sheetWidth: 297,
    sheetHeight: 210,
    scale: 2, // 1:2
    gridMode: 'ortho',
    snapEnabled: true,
    constrainEnabled: false,
    symmetryEnabled: false,
    titleBlock: {
      style: 'jis',
      partNo: 'PRD-2026-01',
      material: 'A6063 アルミ削り出し / マットアルマイト',
      designer: 'FORMA Design Studio',
      notes: '指示なき角RはR0.5・一般公差 JIS B 0405-m',
      date: new Date().toISOString().slice(0, 10)
    },
    layers,
    activeLayerId: 'layer_vec',
    objects: [],
    underlay: null // { dataUrl, opacity: 0.38, scale: 1.0, x: 0, y: 0, w: 120, h: 90 }
  };

  if (preset === 'blank-iso') {
    base.title = 'アイソメトリック コンセプト図';
    base.gridMode = 'iso';
    base.scale = 2;
  } else if (preset === 'blank-apparel' || preset === 'apparel') {
    base.title = 'アパレル製品仕様書 (Tech Pack)';
    base.domain = 'apparel';
    base.scale = 8;
    base.gridMode = 'apparel';
    base.symmetryEnabled = true;
    base.titleBlock = {
      style: 'apparel',
      partNo: 'FW26-JKT-004',
      material: '表地: 3L防水ナイロン100% / 裏地: メッシュ',
      designer: 'FORMA Apparel Lab',
      notes: '基準サイズ: L / ステッチピッチ: 3cm間13針',
      date: new Date().toISOString().slice(0, 10)
    };
  } else if (preset === 'blank-arch' || preset === 'arch') {
    base.title = '造作什器・空間レイアウト図';
    base.domain = 'arch';
    base.sheetSize = 'A3L';
    base.sheetWidth = 420;
    base.sheetHeight = 297;
    base.scale = 20;
    base.gridMode = 'ortho';
    base.titleBlock = {
      style: 'arch',
      partNo: 'A-101',
      material: 'ホワイトオーク無垢材 t=28 + スチール黒皮仕上',
      designer: 'FORMA Spatial & Millwork',
      notes: '寸法単位: mm / 現場実測確認の上製作のこと',
      date: new Date().toISOString().slice(0, 10)
    };
  } else if (preset === 'blank-industrial') {
    base.gridMode = 'threeview';
  }

  return base;
}

export class StudioStore {
  constructor() {
    this.doc = createBlankDocument('industrial');
    this.selectedIds = new Set();
    this.activeTool = 'select';
    this.activeNodeIndex = -1; // For Direct Node Editor

    // Current drawing style defaults
    this.currentStyle = {
      stroke: '#111827',
      strokeWidth: 0.55,
      dash: 'solid', // solid | dashed | center | stitch | twinstitch | dotted
      fill: 'none',
      hatch: 'solid', // solid | hatch45 | cross | dots
      opacity: 1.0
    };

    // Apple Pencil & touch state
    this.brushPreset = 'bluepencil';
    this.stabilizer = 0.45; // 0..0.88
    this.touchPanOnly = false; // Auto-activates when Apple Pencil touches screen, or toggled manually
    this.pencilDetected = false;

    // Viewport transform: screenPx = sheetMm * zoom + panX
    this.view = {
      zoom: 2.8,
      panX: 60,
      panY: 45
    };

    // Undo / Redo snapshots
    this.undoStack = [];
    this.redoStack = [];
    this.maxHistory = 60;

    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(reason = 'update') {
    for (const fn of this.listeners) fn(reason);
    if (reason !== 'view' && reason !== 'hover') {
      this.scheduleAutosave();
    }
  }

  snapshot() {
    const snap = JSON.stringify({
      doc: {
        ...this.doc,
        // Avoid duplicating huge base64 underlay string on every stroke snapshot
        underlay: this.doc.underlay ? { ...this.doc.underlay, dataUrl: '__KEEP__' } : null
      },
      underlayRef: this.doc.underlay?.dataUrl || null
    });
    this.undoStack.push(snap);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  restoreSnapshot(raw) {
    const parsed = JSON.parse(raw);
    if (parsed.doc.underlay && parsed.doc.underlay.dataUrl === '__KEEP__') {
      parsed.doc.underlay.dataUrl = parsed.underlayRef;
    }
    const prevUnderlayImg = this.doc._underlayImg;
    this.doc = parsed.doc;
    if (this.doc.underlay?.dataUrl && prevUnderlayImg && prevUnderlayImg.src === this.doc.underlay.dataUrl) {
      this.doc._underlayImg = prevUnderlayImg;
    } else if (this.doc.underlay?.dataUrl) {
      this.hydrateUnderlayImage();
    }
    // Keep only valid selection
    const validIds = new Set(this.doc.objects.map((o) => o.id));
    this.selectedIds = new Set([...this.selectedIds].filter((id) => validIds.has(id)));
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const current = JSON.stringify({
      doc: {
        ...this.doc,
        underlay: this.doc.underlay ? { ...this.doc.underlay, dataUrl: '__KEEP__' } : null
      },
      underlayRef: this.doc.underlay?.dataUrl || null
    });
    this.redoStack.push(current);
    const prev = this.undoStack.pop();
    this.restoreSnapshot(prev);
    this.notify('history');
    return true;
  }

  redo() {
    if (this.redoStack.length === 0) return false;
    const current = JSON.stringify({
      doc: {
        ...this.doc,
        underlay: this.doc.underlay ? { ...this.doc.underlay, dataUrl: '__KEEP__' } : null
      },
      underlayRef: this.doc.underlay?.dataUrl || null
    });
    this.undoStack.push(current);
    const next = this.redoStack.pop();
    this.restoreSnapshot(next);
    this.notify('history');
    return true;
  }

  loadDocument(newDoc, recordHistory = false) {
    if (recordHistory) this.snapshot();
    else {
      this.undoStack = [];
      this.redoStack = [];
    }
    this.doc = structuredClone(newDoc);
    this.selectedIds.clear();
    this.activeNodeIndex = -1;
    if (this.doc.underlay?.dataUrl) {
      this.hydrateUnderlayImage();
    }
    this.notify('document');
  }

  hydrateUnderlayImage() {
    if (!this.doc.underlay?.dataUrl) {
      this.doc._underlayImg = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      this.doc._underlayImg = img;
      this.notify('underlay');
    };
    img.src = this.doc.underlay.dataUrl;
  }

  getActiveLayer() {
    let layer = this.doc.layers.find((l) => l.id === this.doc.activeLayerId);
    if (!layer) {
      layer = this.doc.layers[0];
      if (layer) this.doc.activeLayerId = layer.id;
    }
    return layer;
  }

  // Pick smart target layer based on tool role unless user locked/hid it
  getTargetLayerIdForTool(tool) {
    const active = this.getActiveLayer();
    if (tool === 'dimension' || tool === 'callout') {
      const dimLayer = this.doc.layers.find((l) => l.role === 'dim' && l.visible && !l.locked);
      if (dimLayer) return dimLayer.id;
    }
    if (tool === 'sketch' && this.brushPreset === 'bluepencil') {
      const sktLayer = this.doc.layers.find((l) => l.role === 'sketch' && l.visible && !l.locked);
      if (sktLayer) return sktLayer.id;
    }
    if (active && active.visible && !active.locked) return active.id;
    const fallback = this.doc.layers.find((l) => l.visible && !l.locked);
    return fallback ? fallback.id : this.doc.layers[0].id;
  }

  getSelectedObjects() {
    return this.doc.objects.filter((o) => this.selectedIds.has(o.id));
  }

  addLayer(name) {
    this.snapshot();
    const id = uid('layer');
    const palette = ['#10B981', '#F59E0B', '#EC4899', '#06B6D4', '#84CC16'];
    const color = palette[this.doc.layers.length % palette.length];
    this.doc.layers.unshift({
      id,
      name: name || `新規レイヤー ${this.doc.layers.length + 1}`,
      color,
      visible: true,
      locked: false,
      opacity: 1.0,
      role: 'vector'
    });
    this.doc.activeLayerId = id;
    this.notify('layers');
  }

  screenToSheet(sx, sy) {
    return {
      x: (sx - this.view.panX) / this.view.zoom,
      y: (sy - this.view.panY) / this.view.zoom
    };
  }

  sheetToScreen(mx, my) {
    return {
      x: mx * this.view.zoom + this.view.panX,
      y: my * this.view.zoom + this.view.panY
    };
  }

  fitSheetToStage(stageWidth, stageHeight) {
    if (!stageWidth || !stageHeight) return;
    const padX = 48;
    const padY = 64;
    const availW = Math.max(120, stageWidth - padX * 2);
    const availH = Math.max(120, stageHeight - padY * 2);
    const zoom = Math.min(availW / this.doc.sheetWidth, availH / this.doc.sheetHeight);
    this.view.zoom = zoom;
    this.view.panX = (stageWidth - this.doc.sheetWidth * zoom) / 2;
    this.view.panY = (stageHeight - this.doc.sheetHeight * zoom) / 2 - 8;
    this.notify('view');
  }

  scheduleAutosave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      try {
        const cleanDoc = { ...this.doc };
        delete cleanDoc._underlayImg;
        localStorage.setItem('forma_studio_autosave_v1', JSON.stringify(cleanDoc));
      } catch (_e) {
        // Ignore storage quota overflow if large base64 underlay is attached
      }
    }, 500);
  }

  tryLoadAutosave() {
    try {
      const raw = localStorage.getItem('forma_studio_autosave_v1');
      if (!raw) return false;
      const saved = JSON.parse(raw);
      if (saved && saved.sheetWidth && Array.isArray(saved.layers) && Array.isArray(saved.objects)) {
        this.loadDocument(saved, false);
        return true;
      }
    } catch (_e) {
      return false;
    }
    return false;
  }
}
