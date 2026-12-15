// ==========================================================================
// FORMA Studio — Main Application Controller & iPad UI Orchestrator
// ==========================================================================

import {
  clamp,
  convertToBezierPath,
  createMirroredObject,
  getCombinedBounds,
  getObjectBounds,
  roundMm,
  scaleObject,
  translateObject,
  uid
} from './geometry.js';
import {
  BRUSH_PRESETS,
  createBlankDocument,
  GRID_LABELS,
  GRID_MODES,
  SHEET_SIZES,
  StudioStore
} from './state.js';
import { CanvasRenderer } from './renderer.js';
import { ToolController } from './tools.js';
import { createSampleDocument, PRODUCT_STAMPS } from './symbols.js';
import {
  generatePdfBlob,
  generatePngBlob,
  generateProjectJsonBlob,
  generateSvgBlob,
  openVectorPrintSheet,
  sanitizeFilename,
  shareBlobOnIPad,
  triggerBlobDownload
} from './exporter.js';

const TYPE_LABELS = {
  rect: '矩形・角丸R',
  ellipse: '正円・楕円',
  line: '直線',
  arc: '円弧・アーク',
  path: 'ベジェパス',
  sketch: 'スケッチ線',
  dimension: '実寸寸法線',
  callout: '引出注釈',
  text: 'テキスト',
  group: 'グループ部品'
};

class FormaStudioApp {
  constructor() {
    this.store = new StudioStore();
    this.canvas = document.getElementById('cad-canvas');
    this.stage = document.getElementById('canvas-stage');
    this.renderer = new CanvasRenderer(this.canvas, this.store);

    this.selectedExportFormat = 'pdf';
    this.editingTextTarget = null;

    this.tools = new ToolController(this.canvas, this.store, this.renderer, {
      onToast: (msg) => this.showToast(msg),
      onRequestTextModal: (obj) => this.openTextEditorModal(obj),
      onCursorMove: (pt) => this.updateCoordsHud(pt),
      onContextChange: () => this.renderContextActions()
    });

    this.init();
  }

  init() {
    // Load autosaved drawing or rich Industrial Speaker 3-view starter drawing on first visit
    if (!this.store.tryLoadAutosave()) {
      this.store.loadDocument(createSampleDocument('sample-speaker'), false);
    }

    this.bindTopbar();
    this.bindToolRail();
    this.bindFloatingPills();
    this.bindInspectorTabs();
    this.bindTransformInputs();
    this.bindStyleControls();
    this.bindAlignmentAndVectorOps();
    this.bindLayersAndUnderlay();
    this.bindStampsAndTitleBlock();
    this.bindModals();
    this.bindKeyboardShortcuts();

    // Responsive stage observer (handles iPad orientation flip & split-view multitasking!)
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          const firstLayout = !this._didInitialFit;
          this.renderer.resize(width, height);
          if (firstLayout) {
            this._didInitialFit = true;
            this.store.fitSheetToStage(width, height);
          }
        }
      }
    });
    ro.observe(this.stage);

    this.store.subscribe((reason) => {
      this.syncUiFromState(reason);
      this.renderer.render();
    });

    this.renderStampLibrary();
    this.syncUiFromState('init');
    this.registerServiceWorker();
  }

  registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  showToast(message) {
    const el = document.getElementById('toast-banner');
    if (!el) return;
    el.textContent = message;
    el.classList.add('visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('visible'), 2300);
  }

  updateCoordsHud(pt) {
    const el = document.getElementById('hud-coords');
    if (!el) return;
    const sc = this.store.doc.scale || 1;
    el.textContent = `X: ${(pt.x * sc).toFixed(1)}  Y: ${(pt.y * sc).toFixed(1)} mm`;
  }

  // ==========================================================================
  // Top Command Bar
  // ==========================================================================

  bindTopbar() {
    const titleInput = document.getElementById('doc-title-input');
    titleInput.addEventListener('change', () => {
      this.store.snapshot();
      this.store.doc.title = titleInput.value.trim() || '無題の図面';
      this.store.notify('title');
    });

    const domainSelect = document.getElementById('domain-select');
    domainSelect.addEventListener('change', () => {
      this.store.snapshot();
      const dom = domainSelect.value;
      this.store.doc.domain = dom;
      if (dom === 'industrial') {
        this.store.doc.titleBlock.style = 'jis';
        this.store.doc.gridMode = 'ortho';
      } else if (dom === 'apparel') {
        this.store.doc.titleBlock.style = 'apparel';
        this.store.doc.gridMode = 'apparel';
      } else if (dom === 'arch') {
        this.store.doc.titleBlock.style = 'arch';
        this.store.doc.gridMode = 'ortho';
      }
      this.renderStampLibrary();
      this.store.notify('domain');
      this.showToast(`モード切替: ${domainSelect.options[domainSelect.selectedIndex].text}`);
    });

    document.getElementById('btn-open-templates').addEventListener('click', () => {
      this.openModal('modal-templates');
    });

    document.getElementById('btn-undo').addEventListener('click', () => {
      if (this.store.undo()) this.showToast('元に戻しました');
    });

    document.getElementById('btn-redo').addEventListener('click', () => {
      if (this.store.redo()) this.showToast('やり直しました');
    });

    document.getElementById('btn-touch-mode').addEventListener('click', () => {
      this.store.touchPanOnly = !this.store.touchPanOnly;
      this.store.notify('touchmode');
      this.showToast(
        this.store.touchPanOnly
          ? 'ペン専用描画ON：指タッチはキャンバス移動になります'
          : '指でも描画モードON：Apple Pencilなしでも指で描画できます'
      );
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => this.zoomBy(1.25));
    document.getElementById('btn-zoom-out').addEventListener('click', () => this.zoomBy(0.8));
    document.getElementById('btn-zoom-fit').addEventListener('click', () => {
      const r = this.stage.getBoundingClientRect();
      this.store.fitSheetToStage(r.width, r.height);
    });

    document.getElementById('btn-handed').addEventListener('click', () => {
      const root = document.documentElement;
      const next = root.getAttribute('data-handed') === 'left' ? 'right' : 'left';
      root.setAttribute('data-handed', next);
      this.showToast(next === 'left' ? '左手用レイアウト（右ツールバー）に切替' : '右手用レイアウト（左ツールバー）に切替');
    });

    document.getElementById('btn-theme').addEventListener('click', () => {
      const root = document.documentElement;
      const next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      root.setAttribute('data-theme', next);
      this.renderer.render();
    });

    document.getElementById('btn-open-export').addEventListener('click', () => {
      this.openModal('modal-export');
    });

    document.getElementById('btn-toggle-drawer').addEventListener('click', () => {
      const drawer = document.getElementById('inspector-drawer');
      drawer.classList.toggle('collapsed');
      setTimeout(() => {
        const r = this.stage.getBoundingClientRect();
        this.renderer.resize(r.width, r.height);
      }, 30);
    });
  }

  zoomBy(factor) {
    const r = this.stage.getBoundingClientRect();
    const cx = r.width / 2;
    const cy = r.height / 2;
    const prev = this.store.view.zoom;
    const next = clamp(prev * factor, 0.35, 32);
    const wx = (cx - this.store.view.panX) / prev;
    const wy = (cy - this.store.view.panY) / prev;
    this.store.view.zoom = next;
    this.store.view.panX = cx - wx * next;
    this.store.view.panY = cy - wy * next;
    this.store.notify('view');
    this.renderer.render();
  }

  // ==========================================================================
  // Tool Rail & Floating iPad Context Pill Bar
  // ==========================================================================

  bindToolRail() {
    document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTool = btn.dataset.tool;
        if (this.store.activeTool === 'pen' && nextTool !== 'pen') {
          this.tools.finishActivePath(false);
        }
        // Auto-convert selected primitive to Bezier path if user taps Node tool on a primitive? Keep optional via button, or select node 0 on paths
        this.store.activeTool = nextTool;
        this.tools.updateCursor();
        this.store.notify('tool');
      });
    });
  }

  bindFloatingPills() {
    document.getElementById('pill-snap').addEventListener('click', () => {
      this.store.doc.snapEnabled = !this.store.doc.snapEnabled;
      this.store.notify('modifiers');
      this.showToast(this.store.doc.snapEnabled ? '磁石スナップ ON' : '磁石スナップ OFF');
    });

    document.getElementById('pill-constrain').addEventListener('click', () => {
      this.store.doc.constrainEnabled = !this.store.doc.constrainEnabled;
      this.store.notify('modifiers');
      this.showToast(this.store.doc.constrainEnabled ? '比率1:1・15°/30°角度固定 ON' : '比率・角度固定 OFF');
    });

    document.getElementById('pill-symmetry').addEventListener('click', () => {
      this.store.doc.symmetryEnabled = !this.store.doc.symmetryEnabled;
      this.store.notify('modifiers');
      this.showToast(this.store.doc.symmetryEnabled ? '左右対称リアルタイムミラー描画 ON' : '対称ミラー OFF');
    });

    document.getElementById('pill-grid').addEventListener('click', () => {
      const idx = GRID_MODES.indexOf(this.store.doc.gridMode);
      const next = GRID_MODES[(idx + 1) % GRID_MODES.length];
      this.store.doc.gridMode = next;
      this.store.notify('modifiers');
      this.showToast(`グリッド表示: ${GRID_LABELS[next]}`);
    });
  }

  renderContextActions() {
    const container = document.getElementById('context-actions');
    if (!container) return;
    container.innerHTML = '';

    const addPill = (label, cls, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pill-btn ${cls || ''}`.trim();
      b.textContent = label;
      b.addEventListener('click', onClick);
      container.appendChild(b);
    };

    // 1. Active Bezier Pen Draft Actions (Essential on iPad with no Enter/Esc key!)
    if (this.store.activeTool === 'pen' && this.tools.penDraft) {
      if (this.tools.penDraft.nodes.length >= 3) {
        addPill('閉じて完了', 'on', () => this.tools.finishActivePath(true));
      }
      addPill('パス確定', 'action-accent', () => this.tools.finishActivePath(false));
      addPill('取消', 'action-danger', () => this.tools.cancelActiveDraft());
      return;
    }

    const selected = this.store.getSelectedObjects();
    if (selected.length === 0) return;

    // 2. Direct Node Editor Context Actions
    if (this.store.activeTool === 'node' && selected.length === 1) {
      const obj = selected[0];
      if (obj.type !== 'path' && obj.type !== 'dimension' && obj.type !== 'callout' && obj.type !== 'text' && obj.type !== 'group') {
        addPill('ベジェ頂点に変換', 'action-accent', () => this.convertSelectionToPath());
      } else if (obj.type === 'path') {
        addPill('スムーズ⇄角', 'on', () => this.toggleSelectedNodeSmooth(obj));
        addPill(obj.closed ? '開曲線にする' : 'パスを閉じる', '', () => {
          this.store.snapshot();
          obj.closed = !obj.closed;
          this.store.notify('transform');
        });
        if (obj.nodes.length > 2 && this.store.activeNodeIndex >= 0) {
          addPill('頂点削除', 'action-danger', () => {
            this.store.snapshot();
            obj.nodes.splice(this.store.activeNodeIndex, 1);
            this.store.activeNodeIndex = Math.max(0, this.store.activeNodeIndex - 1);
            this.store.notify('transform');
          });
        }
      }
      return;
    }

    // 3. Selection Quick Actions for iPad Touch
    addPill('複製', '', () => this.duplicateSelection());
    addPill('反転複製', '', () => this.mirrorCopySelection());
    if (selected.length === 1 && (selected[0].type === 'text' || selected[0].type === 'callout' || selected[0].type === 'dimension')) {
      addPill('文字編集', 'on', () => this.openTextEditorModal(selected[0]));
    }
    addPill('前面へ', '', () => this.reorderSelection('front'));
    addPill('削除', 'action-danger', () => this.deleteSelection());
  }

  // ==========================================================================
  // Right Inspector Tabs, Numeric CAD Inputs & Style Controls
  // ==========================================================================

  bindInspectorTabs() {
    document.querySelectorAll('.drawer-tab[data-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.dataset.tab;
        document.querySelectorAll('.drawer-tab').forEach((t) => t.classList.toggle('active', t === tab));
        document.querySelectorAll('.drawer-pane').forEach((p) => p.classList.toggle('active', p.id === `pane-${target}`));
      });
    });
  }

  bindTransformInputs() {
    const inpX = document.getElementById('inp-x');
    const inpY = document.getElementById('inp-y');
    const inpW = document.getElementById('inp-w');
    const inpH = document.getElementById('inp-h');
    const inpRot = document.getElementById('inp-rot');
    const inpRad = document.getElementById('inp-radius');

    const applyNumericTransform = () => {
      const selected = this.store.getSelectedObjects();
      if (selected.length === 0) return;
      const sc = this.store.doc.scale || 1;
      const b = getCombinedBounds(selected);
      if (!b) return;

      this.store.snapshot();
      const targetX = parseFloat(inpX.value) / sc;
      const targetY = parseFloat(inpY.value) / sc;
      const targetW = Math.max(0.5, parseFloat(inpW.value) / sc);
      const targetH = Math.max(0.5, parseFloat(inpH.value) / sc);

      if (isFinite(targetX) && isFinite(targetY)) {
        const dx = targetX - b.x;
        const dy = targetY - b.y;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          for (const obj of selected) translateObject(obj, dx, dy);
        }
      }

      const nb = getCombinedBounds(selected);
      if (nb && isFinite(targetW) && isFinite(targetH)) {
        const sx = nb.w > 0.05 ? targetW / nb.w : 1;
        const sy = nb.h > 0.05 ? targetH / nb.h : 1;
        if (Math.abs(sx - 1) > 0.005 || Math.abs(sy - 1) > 0.005) {
          for (const obj of selected) scaleObject(obj, nb.x, nb.y, sx, sy);
        }
      }

      if (selected.length === 1) {
        const single = selected[0];
        const rot = parseFloat(inpRot.value);
        if (isFinite(rot) && (single.type === 'rect' || single.type === 'ellipse')) {
          single.rotation = rot;
        }
        const radMm = Math.max(0, parseFloat(inpRad.value) / sc);
        if (isFinite(radMm) && single.type === 'rect') {
          single.rx = Math.min(radMm, Math.min(single.w, single.h) / 2);
        }
      }

      this.store.notify('transform');
    };

    [inpX, inpY, inpW, inpH, inpRot, inpRad].forEach((el) => {
      el.addEventListener('change', applyNumericTransform);
    });
  }

  bindStyleControls() {
    const applyStyleProp = (mutator) => {
      mutator(this.store.currentStyle);
      const selected = this.store.getSelectedObjects();
      if (selected.length > 0) {
        this.store.snapshot();
        const applyRec = (obj) => {
          obj.style = obj.style || {};
          mutator(obj.style);
          if (obj.type === 'group') (obj.children || []).forEach(applyRec);
        };
        selected.forEach(applyRec);
      }
      this.store.notify('style');
    };

    // Stroke Color Swatches
    document.querySelectorAll('#stroke-swatches .color-swatch[data-stroke]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const col = btn.dataset.stroke;
        applyStyleProp((s) => {
          s.stroke = col;
        });
      });
    });

    document.getElementById('inp-stroke-custom').addEventListener('input', (e) => {
      applyStyleProp((s) => {
        s.stroke = e.target.value;
      });
    });

    // Physical Line Weights (mm)
    document.querySelectorAll('#weight-chips .opt-chip[data-weight]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = parseFloat(btn.dataset.weight);
        applyStyleProp((s) => {
          s.strokeWidth = w;
        });
      });
    });

    // CAD / Apparel Line Dash Styles
    document.querySelectorAll('#dash-chips .opt-chip[data-dash]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dash = btn.dataset.dash;
        applyStyleProp((s) => {
          s.dash = dash;
        });
      });
    });

    // Fill Swatches
    document.querySelectorAll('#fill-swatches .color-swatch[data-fill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fill = btn.dataset.fill;
        applyStyleProp((s) => {
          s.fill = fill;
        });
      });
    });

    document.getElementById('inp-fill-custom').addEventListener('input', (e) => {
      applyStyleProp((s) => {
        s.fill = e.target.value;
      });
    });

    // Section Hatch Styles
    document.querySelectorAll('#hatch-chips .opt-chip[data-hatch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hatch = btn.dataset.hatch;
        applyStyleProp((s) => {
          s.hatch = hatch;
          if (!s.fill || s.fill === 'none') s.fill = '#94A3B8';
        });
      });
    });

    // Object Opacity
    const inpOp = document.getElementById('inp-opacity');
    inpOp.addEventListener('input', () => {
      const op = clamp(parseInt(inpOp.value, 10) / 100, 0.1, 1);
      document.getElementById('val-opacity').textContent = `${Math.round(op * 100)}%`;
      applyStyleProp((s) => {
        s.opacity = op;
      });
    });

    // Apple Pencil Brush Presets & Stabilizer
    document.querySelectorAll('#brush-presets .opt-chip[data-brush]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.store.brushPreset = btn.dataset.brush;
        if (this.store.activeTool !== 'sketch') {
          this.store.activeTool = 'sketch';
        }
        const preset = BRUSH_PRESETS[this.store.brushPreset];
        this.showToast(`スケッチブラシ: ${preset.label}`);
        this.store.notify('brush');
      });
    });

    const inpStab = document.getElementById('inp-stabilizer');
    inpStab.addEventListener('input', () => {
      const val = parseInt(inpStab.value, 10);
      this.store.stabilizer = val / 100;
      document.getElementById('val-stabilizer').textContent = `${val}%`;
    });
  }

  // ==========================================================================
  // Illustrator Vector Operations (Align, Convert to Bezier, Mirror, Group)
  // ==========================================================================

  bindAlignmentAndVectorOps() {
    document.querySelectorAll('.align-btn[data-align]').forEach((btn) => {
      btn.addEventListener('click', () => this.alignSelection(btn.dataset.align));
    });

    document.getElementById('btn-convert-path').addEventListener('click', () => this.convertSelectionToPath());
    document.getElementById('btn-mirror-copy').addEventListener('click', () => this.mirrorCopySelection());
    document.getElementById('btn-flip-h').addEventListener('click', () => this.flipSelection(-1, 1));
    document.getElementById('btn-flip-v').addEventListener('click', () => this.flipSelection(1, -1));
    document.getElementById('btn-group').addEventListener('click', () => this.toggleGroupSelection());
    document.getElementById('btn-edit-label').addEventListener('click', () => {
      const sel = this.store.getSelectedObjects();
      if (sel.length === 1 && (sel[0].type === 'text' || sel[0].type === 'callout' || sel[0].type === 'dimension')) {
        this.openTextEditorModal(sel[0]);
      } else {
        this.showToast('テキスト・引出注釈・寸法線を選択してください');
      }
    });
  }

  alignSelection(mode) {
    const selected = this.store.getSelectedObjects();
    if (selected.length === 0) return;
    this.store.snapshot();

    const ref =
      selected.length === 1
        ? { x: 0, y: 0, w: this.store.doc.sheetWidth, h: this.store.doc.sheetHeight, cx: this.store.doc.sheetWidth / 2, cy: this.store.doc.sheetHeight / 2 }
        : getCombinedBounds(selected);

    for (const obj of selected) {
      const b = getObjectBounds(obj);
      let dx = 0;
      let dy = 0;
      if (mode === 'left') dx = ref.x - b.x;
      if (mode === 'center') dx = ref.cx - b.cx;
      if (mode === 'right') dx = ref.x + ref.w - (b.x + b.w);
      if (mode === 'top') dy = ref.y - b.y;
      if (mode === 'middle') dy = ref.cy - b.cy;
      if (mode === 'bottom') dy = ref.y + ref.h - (b.y + b.h);
      translateObject(obj, dx, dy);
    }
    this.store.notify('align');
  }

  convertSelectionToPath() {
    const selected = this.store.getSelectedObjects();
    if (selected.length === 0) {
      this.showToast('ベジェパス化する図形を選択してください');
      return;
    }
    this.store.snapshot();
    let converted = 0;
    this.store.doc.objects = this.store.doc.objects.map((obj) => {
      if (!this.store.selectedIds.has(obj.id)) return obj;
      const p = convertToBezierPath(obj);
      if (p) {
        converted++;
        return p;
      }
      return obj;
    });
    if (converted > 0) {
      this.store.activeTool = 'node';
      this.store.activeNodeIndex = 0;
      this.showToast('ベジェ曲線パスに変換しました（ノードツールでハンドル編集可能）');
      this.store.notify('tool');
    }
  }

  toggleSelectedNodeSmooth(pathObj) {
    const idx = this.store.activeNodeIndex;
    if (!pathObj.nodes || idx < 0 || idx >= pathObj.nodes.length) return;
    this.store.snapshot();
    const n = pathObj.nodes[idx];
    n.smooth = !n.smooth;
    if (!n.smooth) {
      n.inX = n.x;
      n.inY = n.y;
      n.outX = n.x;
      n.outY = n.y;
    } else {
      const prev = pathObj.nodes[(idx - 1 + pathObj.nodes.length) % pathObj.nodes.length];
      const next = pathObj.nodes[(idx + 1) % pathObj.nodes.length];
      const tx = (next.x - prev.x) * 0.24;
      const ty = (next.y - prev.y) * 0.24;
      n.inX = n.x - tx;
      n.inY = n.y - ty;
      n.outX = n.x + tx;
      n.outY = n.y + ty;
    }
    this.store.notify('transform');
  }

  duplicateSelection() {
    const selected = this.store.getSelectedObjects();
    if (selected.length === 0) return;
    this.store.snapshot();
    const newIds = new Set();
    for (const obj of selected) {
      const clone = structuredClone(obj);
      clone.id = uid(obj.type);
      translateObject(clone, 6, 6);
      this.store.doc.objects.push(clone);
      newIds.add(clone.id);
    }
    this.store.selectedIds = newIds;
    this.store.notify('duplicate');
    this.showToast('オブジェクトを複製しました');
  }

  mirrorCopySelection() {
    const selected = this.store.getSelectedObjects();
    if (selected.length === 0) return;
    this.store.snapshot();
    const axisX = this.store.doc.sheetWidth / 2;
    const newIds = new Set();
    for (const obj of selected) {
      const twin = createMirroredObject(obj, axisX);
      this.store.doc.objects.push(twin);
      newIds.add(twin.id);
    }
    this.store.selectedIds = newIds;
    this.store.notify('mirror');
    this.showToast('図面中心線で左右対称コピーを作成しました');
  }

  flipSelection(sx, sy) {
    const selected = this.store.getSelectedObjects();
    if (selected.length === 0) return;
    const b = getCombinedBounds(selected);
    if (!b) return;
    this.store.snapshot();
    for (const obj of selected) scaleObject(obj, b.cx, b.cy, sx, sy);
    this.store.notify('transform');
  }

  toggleGroupSelection() {
    const selected = this.store.getSelectedObjects();
    if (selected.length === 1 && selected[0].type === 'group') {
      // Ungroup!
      this.store.snapshot();
      const grp = selected[0];
      const children = (grp.children || []).map((c) => ({ ...c, id: uid(c.type), layerId: grp.layerId }));
      const idx = this.store.doc.objects.findIndex((o) => o.id === grp.id);
      this.store.doc.objects.splice(idx, 1, ...children);
      this.store.selectedIds = new Set(children.map((c) => c.id));
      this.store.notify('group');
      this.showToast('グループを解除しました');
      return;
    }
    if (selected.length >= 2) {
      this.store.snapshot();
      const layerId = selected[0].layerId;
      const grp = {
        id: uid('grp'),
        type: 'group',
        layerId,
        children: selected.map((o) => structuredClone(o))
      };
      this.store.doc.objects = this.store.doc.objects.filter((o) => !this.store.selectedIds.has(o.id));
      this.store.doc.objects.push(grp);
      this.store.selectedIds = new Set([grp.id]);
      this.store.notify('group');
      this.showToast('グループ化しました');
    }
  }

  reorderSelection(dir) {
    const ids = this.store.selectedIds;
    if (ids.size === 0) return;
    this.store.snapshot();
    const picked = this.store.doc.objects.filter((o) => ids.has(o.id));
    const rest = this.store.doc.objects.filter((o) => !ids.has(o.id));
    this.store.doc.objects = dir === 'front' ? [...rest, ...picked] : [...picked, ...rest];
    this.store.notify('reorder');
  }

  deleteSelection() {
    if (this.store.selectedIds.size === 0) return;
    this.store.snapshot();
    this.store.doc.objects = this.store.doc.objects.filter((o) => !this.store.selectedIds.has(o.id));
    this.store.selectedIds.clear();
    this.store.notify('delete');
    this.showToast('削除しました');
  }

  // ==========================================================================
  // Layers & Reference Photo Trace Underlay
  // ==========================================================================

  bindLayersAndUnderlay() {
    document.getElementById('btn-add-layer').addEventListener('click', () => {
      this.store.addLayer();
    });

    const inpLayerOp = document.getElementById('inp-layer-opacity');
    inpLayerOp.addEventListener('input', () => {
      const layer = this.store.getActiveLayer();
      if (!layer) return;
      const val = parseInt(inpLayerOp.value, 10);
      layer.opacity = val / 100;
      document.getElementById('val-layer-opacity').textContent = `${val}%`;
      this.renderer.render();
      this.store.scheduleAutosave();
    });

    document.getElementById('btn-clear-layer').addEventListener('click', () => {
      const layer = this.store.getActiveLayer();
      if (!layer) return;
      this.store.snapshot();
      this.store.doc.objects = this.store.doc.objects.filter((o) => o.layerId !== layer.id);
      this.store.selectedIds.clear();
      this.store.notify('layers');
      this.showToast(`「${layer.name}」をクリアしました`);
    });

    document.getElementById('btn-delete-layer').addEventListener('click', () => {
      if (this.store.doc.layers.length <= 1) {
        this.showToast('最低1つのレイヤーが必要です');
        return;
      }
      this.store.snapshot();
      const id = this.store.doc.activeLayerId;
      this.store.doc.objects = this.store.doc.objects.filter((o) => o.layerId !== id);
      this.store.doc.layers = this.store.doc.layers.filter((l) => l.id !== id);
      this.store.doc.activeLayerId = this.store.doc.layers[0].id;
      this.store.notify('layers');
    });

    // Reference Underlay Image File Input
    document.getElementById('input-underlay-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          this.store.snapshot();
          const aspect = (img.naturalWidth || 1) / (img.naturalHeight || 1);
          let w = this.store.doc.sheetWidth * 0.68;
          let h = w / aspect;
          if (h > this.store.doc.sheetHeight * 0.72) {
            h = this.store.doc.sheetHeight * 0.72;
            w = h * aspect;
          }
          this.store.doc.underlay = {
            dataUrl: reader.result,
            opacity: 0.38,
            scale: 1.0,
            w: roundMm(w, 1),
            h: roundMm(h, 1),
            offsetX: 0,
            offsetY: 0
          };
          this.store.doc._underlayImg = img;
          this.store.notify('underlay');
          this.showToast('下絵画像を読み込みました（レイヤータブで濃度・サイズ調整可能）');
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });

    document.getElementById('btn-clear-underlay').addEventListener('click', () => {
      if (!this.store.doc.underlay) return;
      this.store.snapshot();
      this.store.doc.underlay = null;
      this.store.doc._underlayImg = null;
      this.store.notify('underlay');
      this.showToast('下絵画像を削除しました');
    });

    document.getElementById('inp-underlay-opacity').addEventListener('input', (e) => {
      const v = parseInt(e.target.value, 10);
      document.getElementById('val-underlay-opacity').textContent = `${v}%`;
      if (this.store.doc.underlay) {
        this.store.doc.underlay.opacity = v / 100;
        this.renderer.render();
        this.store.scheduleAutosave();
      }
    });

    document.getElementById('inp-underlay-scale').addEventListener('input', (e) => {
      const v = parseInt(e.target.value, 10);
      document.getElementById('val-underlay-scale').textContent = `${v}%`;
      if (this.store.doc.underlay) {
        this.store.doc.underlay.scale = v / 100;
        this.renderer.render();
        this.store.scheduleAutosave();
      }
    });
  }

  renderLayerList() {
    const list = document.getElementById('layer-list');
    if (!list) return;
    list.innerHTML = '';

    for (const layer of this.store.doc.layers) {
      const count = this.store.doc.objects.filter((o) => o.layerId === layer.id).length;
      const item = document.createElement('div');
      item.className = `layer-item ${layer.id === this.store.doc.activeLayerId ? 'active' : ''}`;
      item.innerHTML = `
        <span class="layer-color-dot" style="background:${layer.color};"></span>
        <span class="layer-name">${layer.name}</span>
        <span class="layer-count">${count}</span>
        <button class="layer-icon-btn ${layer.visible ? '' : 'off'}" data-act="vis" type="button" title="表示/非表示">
          ${layer.visible ? '👁' : '─'}
        </button>
        <button class="layer-icon-btn ${layer.locked ? '' : 'off'}" data-act="lock" type="button" title="ロック切替">
          ${layer.locked ? '🔒' : '🔓'}
        </button>
      `;

      item.addEventListener('click', (e) => {
        const actBtn = e.target.closest('[data-act]');
        if (actBtn) {
          e.stopPropagation();
          if (actBtn.dataset.act === 'vis') layer.visible = !layer.visible;
          if (actBtn.dataset.act === 'lock') layer.locked = !layer.locked;
          this.store.notify('layers');
          return;
        }
        this.store.doc.activeLayerId = layer.id;
        this.store.notify('layers');
      });

      list.appendChild(item);
    }
  }

  // ==========================================================================
  // Product Stamps & Sheet / Title Block Controls
  // ==========================================================================

  bindStampsAndTitleBlock() {
    const selSize = document.getElementById('sel-sheet-size');
    selSize.addEventListener('change', () => {
      const info = SHEET_SIZES[selSize.value];
      if (!info) return;
      this.store.snapshot();
      this.store.doc.sheetSize = selSize.value;
      this.store.doc.sheetWidth = info.width;
      this.store.doc.sheetHeight = info.height;
      const r = this.stage.getBoundingClientRect();
      this.store.fitSheetToStage(r.width, r.height);
      this.store.notify('sheet');
    });

    const selScale = document.getElementById('sel-sheet-scale');
    selScale.addEventListener('change', () => {
      this.store.snapshot();
      this.store.doc.scale = parseFloat(selScale.value) || 1;
      this.store.notify('sheet');
      this.showToast(`図面縮尺を 1:${this.store.doc.scale} に更新しました（寸法値も自動再計算）`);
    });

    const selTb = document.getElementById('sel-titleblock');
    selTb.addEventListener('change', () => {
      this.store.snapshot();
      this.store.doc.titleBlock.style = selTb.value;
      this.store.notify('sheet');
    });

    const bindTbField = (id, key) => {
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        this.store.doc.titleBlock[key] = el.value;
        this.renderer.render();
        this.store.scheduleAutosave();
      });
    };
    bindTbField('tb-part-no', 'partNo');
    bindTbField('tb-material', 'material');
    bindTbField('tb-designer', 'designer');
    bindTbField('tb-notes', 'notes');
  }

  renderStampLibrary() {
    const grid = document.getElementById('stamp-grid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const stamp of PRODUCT_STAMPS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'stamp-card';
      card.innerHTML = `
        <div class="stamp-preview">${stamp.iconSvg}</div>
        <span class="stamp-label">${stamp.name}</span>
      `;
      card.addEventListener('click', () => {
        const layerId = this.store.getTargetLayerIdForTool('select');
        const cx = roundMm(this.store.doc.sheetWidth / 2, 1);
        const cy = roundMm(this.store.doc.sheetHeight / 2 - 10, 1);
        const grp = stamp.build(cx, cy, layerId, this.store.doc.scale);
        this.store.snapshot();
        this.store.doc.objects.push(grp);
        this.store.selectedIds = new Set([grp.id]);
        this.store.activeTool = 'select';
        this.store.notify('stamp');
        this.showToast(`部品スタンプ「${stamp.name}」を配置しました`);
      });
      grid.appendChild(card);
    }
  }

  // ==========================================================================
  // Modals (Templates, PDF/SVG Export, Text & Spec Chip Editor)
  // ==========================================================================

  openModal(id) {
    document.getElementById(id)?.classList.add('open');
  }

  closeModal(id) {
    document.getElementById(id)?.classList.remove('open');
  }

  bindModals() {
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => this.closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.remove('open');
      });
    });

    // Template & Preset Cards
    document.querySelectorAll('.tpl-card[data-preset]').forEach((card) => {
      card.addEventListener('click', () => {
        const preset = card.dataset.preset;
        const newDoc = preset.startsWith('sample-')
          ? createSampleDocument(preset)
          : createBlankDocument(preset);
        this.tools.cancelActiveDraft();
        this.store.loadDocument(newDoc, true);
        const r = this.stage.getBoundingClientRect();
        this.store.fitSheetToStage(r.width, r.height);
        this.closeModal('modal-templates');
        this.showToast(`「${newDoc.title}」を読み込みました`);
      });
    });

    // Load .forma.json Project
    document.getElementById('input-project-json').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (parsed && parsed.sheetWidth && Array.isArray(parsed.layers)) {
            this.store.loadDocument(parsed, true);
            const r = this.stage.getBoundingClientRect();
            this.store.fitSheetToStage(r.width, r.height);
            this.closeModal('modal-templates');
            this.showToast('プロジェクトデータを復元しました');
          }
        } catch (_err) {
          this.showToast('JSONファイルの形式が正しくありません');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Export Modal Format Selector
    document.querySelectorAll('#export-format-cards .export-card[data-format]').forEach((card) => {
      card.addEventListener('click', () => {
        this.selectedExportFormat = card.dataset.format;
        document
          .querySelectorAll('#export-format-cards .export-card')
          .forEach((c) => c.classList.toggle('selected', c === card));
      });
    });

    const getExportOpts = () => ({
      includeSketch: document.getElementById('exp-include-sketch').checked,
      includeUnderlay: document.getElementById('exp-include-underlay').checked,
      includeTitleBlock: document.getElementById('exp-include-titleblock').checked,
      includeGrid: document.getElementById('exp-include-grid').checked
    });

    const buildSelectedBlob = async () => {
      const opts = getExportOpts();
      const fmt = this.selectedExportFormat;
      if (fmt === 'pdf') {
        return {
          blob: await generatePdfBlob(this.store.doc, opts),
          filename: sanitizeFilename(this.store.doc.title, 'pdf')
        };
      }
      if (fmt === 'svg') {
        return {
          blob: generateSvgBlob(this.store.doc, opts),
          filename: sanitizeFilename(this.store.doc.title, 'svg')
        };
      }
      if (fmt === 'png') {
        return {
          blob: await generatePngBlob(this.store.doc, opts),
          filename: sanitizeFilename(this.store.doc.title, 'png')
        };
      }
      return {
        blob: generateProjectJsonBlob(this.store.doc),
        filename: sanitizeFilename(this.store.doc.title, 'forma.json')
      };
    };

    document.getElementById('btn-export-download').addEventListener('click', async () => {
      this.showToast('書き出しデータを生成中...');
      const { blob, filename } = await buildSelectedBlob();
      triggerBlobDownload(blob, filename);
      this.closeModal('modal-export');
      this.showToast(`${filename} を書き出しました`);
    });

    document.getElementById('btn-export-share').addEventListener('click', async () => {
      const { blob, filename } = await buildSelectedBlob();
      try {
        const shared = await shareBlobOnIPad(blob, filename, this.store.doc.title);
        this.closeModal('modal-export');
        this.showToast(shared ? 'iPad共有シートを開きました' : `${filename} をダウンロードしました`);
      } catch (_e) {
        // User cancelled native share sheet
      }
    });

    document.getElementById('btn-export-print').addEventListener('click', async () => {
      const ok = await openVectorPrintSheet(this.store.doc, getExportOpts());
      if (!ok) this.showToast('ポップアップがブロックされました。「ダウンロード保存」をご利用ください');
    });

    // Text / Spec Callout Modal
    document.querySelectorAll('#quick-spec-chips .spec-chip[data-chip]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const inp = document.getElementById('inp-modal-text');
        inp.value = inp.value ? `${inp.value} / ${chip.dataset.chip}` : chip.dataset.chip;
        inp.focus();
      });
    });

    document.getElementById('btn-modal-text-ok').addEventListener('click', () => {
      this.commitTextEditorModal();
    });

    document.getElementById('inp-modal-text').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.commitTextEditorModal();
      }
    });
  }

  openTextEditorModal(obj) {
    this.editingTextTarget = obj;
    const inp = document.getElementById('inp-modal-text');
    if (obj.type === 'dimension') {
      inp.value = obj.textOverride || '';
      inp.placeholder = '空欄で実寸mmを自動表示（例: Ø44 ±0.1 や R12 など上書き可）';
    } else {
      inp.value = obj.text || '';
      inp.placeholder = '例: A6063 アルミ削り出し t=2.0 / アルマイト仕上';
    }
    this.openModal('modal-text-input');
    setTimeout(() => inp.focus(), 60);
  }

  commitTextEditorModal() {
    const obj = this.editingTextTarget;
    if (!obj) {
      this.closeModal('modal-text-input');
      return;
    }
    const val = document.getElementById('inp-modal-text').value.trim();
    this.store.snapshot();
    if (obj.type === 'dimension') {
      obj.textOverride = val;
    } else {
      obj.text = val || '注記';
    }
    this.editingTextTarget = null;
    this.closeModal('modal-text-input');
    this.store.notify('text');
  }

  // ==========================================================================
  // Keyboard Shortcuts (For iPad Magic Keyboard & Desktop)
  // ==========================================================================

  bindKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.store.redo();
        else this.store.undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        this.duplicateSelection();
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        this.deleteSelection();
        return;
      }
      if (e.key === 'Enter' && this.store.activeTool === 'pen') {
        e.preventDefault();
        this.tools.finishActivePath(false);
        return;
      }
      if (e.key === 'Escape') {
        if (this.tools.penDraft) this.tools.finishActivePath(false);
        else {
          this.store.selectedIds.clear();
          this.store.notify('selection');
        }
        return;
      }

      const keyMap = {
        v: 'select',
        a: 'node',
        p: 'pen',
        l: 'line',
        r: 'rect',
        o: 'ellipse',
        c: 'arc',
        b: 'sketch',
        s: 'smart',
        d: 'dimension',
        k: 'callout',
        t: 'text',
        e: 'eraser',
        h: 'pan'
      };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped && !e.metaKey && !e.ctrlKey) {
        if (this.store.activeTool === 'pen' && mapped !== 'pen') {
          this.tools.finishActivePath(false);
        }
        this.store.activeTool = mapped;
        this.tools.updateCursor();
        this.store.notify('tool');
      }
    });
  }

  // ==========================================================================
  // Synchronize All UI Controls From Store State
  // ==========================================================================

  syncUiFromState(_reason) {
    const { doc, view } = this.store;

    // Topbar & HUD
    const titleEl = document.getElementById('doc-title-input');
    if (document.activeElement !== titleEl) titleEl.value = doc.title;

    document.getElementById('domain-select').value = doc.domain || 'industrial';
    document.getElementById('btn-undo').disabled = this.store.undoStack.length === 0;
    document.getElementById('btn-redo').disabled = this.store.redoStack.length === 0;

    const touchBtn = document.getElementById('btn-touch-mode');
    const touchLbl = document.getElementById('touch-mode-label');
    touchBtn.classList.toggle('active-mode', this.store.touchPanOnly);
    touchLbl.textContent = this.store.touchPanOnly ? 'ペン専用 (指で移動)' : '指でも描画';

    document.getElementById('hud-pencil-badge').style.display = this.store.pencilDetected ? 'inline-flex' : 'none';

    const sheetInfo = SHEET_SIZES[doc.sheetSize] || SHEET_SIZES.A4L;
    document.getElementById('hud-sheet-info').textContent = sheetInfo.label;
    document.getElementById('hud-scale-info').textContent = `SCALE 1:${doc.scale}`;
    document.getElementById('btn-zoom-fit').textContent = `${Math.round((view.zoom / 3.0) * 100)}%`;

    // Active Tool Rail
    document.querySelectorAll('.tool-btn[data-tool]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === this.store.activeTool);
    });

    // Floating Modifiers
    document.getElementById('pill-snap').classList.toggle('on', Boolean(doc.snapEnabled));
    document.getElementById('pill-constrain').classList.toggle('on', Boolean(doc.constrainEnabled));
    document.getElementById('pill-symmetry').classList.toggle('symmetry-on', Boolean(doc.symmetryEnabled));
    document.getElementById('pill-grid').classList.toggle('on', doc.gridMode !== 'none');
    document.getElementById('pill-grid-label').textContent = GRID_LABELS[doc.gridMode] || '方眼';

    this.renderContextActions();

    // Selection & Real-World mm Transform Inspector
    const selected = this.store.getSelectedObjects();
    const sc = doc.scale || 1;
    const badge = document.getElementById('sel-type-badge');

    if (selected.length === 0) {
      badge.textContent = '未選択';
    } else if (selected.length === 1) {
      badge.textContent = TYPE_LABELS[selected[0].type] || selected[0].type;
    } else {
      badge.textContent = `${selected.length}個 選択中`;
    }

    const bounds = getCombinedBounds(selected);
    const setNum = (id, val, disabled = false) => {
      const el = document.getElementById(id);
      el.disabled = disabled;
      if (document.activeElement !== el) {
        el.value = isFinite(val) ? roundMm(val, 1) : 0;
      }
    };

    if (bounds) {
      setNum('inp-x', bounds.x * sc, false);
      setNum('inp-y', bounds.y * sc, false);
      setNum('inp-w', bounds.w * sc, false);
      setNum('inp-h', bounds.h * sc, false);
      const single = selected.length === 1 ? selected[0] : null;
      setNum('inp-rot', single?.rotation || 0, !(single && (single.type === 'rect' || single.type === 'ellipse')));
      setNum('inp-radius', (single?.rx || 0) * sc, !(single && single.type === 'rect'));
    } else {
      setNum('inp-x', 0, true);
      setNum('inp-y', 0, true);
      setNum('inp-w', 0, true);
      setNum('inp-h', 0, true);
      setNum('inp-rot', 0, true);
      setNum('inp-radius', 0, true);
    }

    // Sync active style display
    const refStyle = (selected.length === 1 && selected[0].style) ? selected[0].style : this.store.currentStyle;
    document.getElementById('stroke-weight-readout').textContent = `${(refStyle.strokeWidth ?? 0.55).toFixed(2)} mm`;

    document.querySelectorAll('#stroke-swatches .color-swatch[data-stroke]').forEach((b) => {
      b.classList.toggle('active', (refStyle.stroke || '').toLowerCase() === b.dataset.stroke.toLowerCase());
    });
    document.querySelectorAll('#weight-chips .opt-chip[data-weight]').forEach((b) => {
      b.classList.toggle('active', Math.abs(parseFloat(b.dataset.weight) - (refStyle.strokeWidth ?? 0.55)) < 0.03);
    });
    document.querySelectorAll('#dash-chips .opt-chip[data-dash]').forEach((b) => {
      b.classList.toggle('active', (refStyle.dash || 'solid') === b.dataset.dash);
    });
    document.querySelectorAll('#fill-swatches .color-swatch[data-fill]').forEach((b) => {
      b.classList.toggle('active', (refStyle.fill || 'none').toLowerCase() === b.dataset.fill.toLowerCase());
    });
    document.querySelectorAll('#hatch-chips .opt-chip[data-hatch]').forEach((b) => {
      b.classList.toggle('active', (refStyle.hatch || 'solid') === b.dataset.hatch);
    });
    document.getElementById('fill-mode-readout').textContent =
      !refStyle.fill || refStyle.fill === 'none' ? 'なし' : refStyle.hatch && refStyle.hatch !== 'solid' ? 'ハッチング' : '塗りあり';

    document.querySelectorAll('#brush-presets .opt-chip[data-brush]').forEach((b) => {
      b.classList.toggle('active', b.dataset.brush === this.store.brushPreset);
    });

    // Layers & Sheet Settings
    this.renderLayerList();
    const activeLayer = this.store.getActiveLayer();
    if (activeLayer) {
      const lop = Math.round((activeLayer.opacity ?? 1) * 100);
      document.getElementById('inp-layer-opacity').value = lop;
      document.getElementById('val-layer-opacity').textContent = `${lop}%`;
    }

    document.getElementById('sel-sheet-size').value = doc.sheetSize || 'A4L';
    document.getElementById('sel-sheet-scale').value = String(doc.scale || 2);
    document.getElementById('sel-titleblock').value = doc.titleBlock?.style || 'jis';

    const syncInput = (id, val) => {
      const el = document.getElementById(id);
      if (document.activeElement !== el) el.value = val || '';
    };
    syncInput('tb-part-no', doc.titleBlock?.partNo);
    syncInput('tb-material', doc.titleBlock?.material);
    syncInput('tb-designer', doc.titleBlock?.designer);
    syncInput('tb-notes', doc.titleBlock?.notes);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.formaApp = new FormaStudioApp();
});
