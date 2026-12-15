// ==========================================================================
// FORMA Studio — Apple Pencil, Multi-Touch & Vector Tool State Machine
// ==========================================================================

import {
  clamp,
  collectSnapCandidates,
  constrainLineEnd,
  createMirroredObject,
  dist,
  getCombinedBounds,
  hitTestObject,
  recognizeSmartShape,
  roundMm,
  scaleObject,
  snapPoint,
  translateObject,
  uid
} from './geometry.js';
import { BRUSH_PRESETS } from './state.js';

export class ToolController {
  constructor(canvas, store, renderer, callbacks = {}) {
    this.canvas = canvas;
    this.store = store;
    this.renderer = renderer;
    this.callbacks = callbacks; // { onToast, onRequestTextModal, onCursorMove, onContextChange }

    this.touchPointers = new Map();
    this.gesture = null;
    this.spacePressed = false;
    this.activeDrag = null;
    this.penDraft = null; // Active multi-node Bezier path while using Pen tool
    this.lastTapTime = 0;
    this.lastTapPos = { x: 0, y: 0 };
    this.holdTimer = null;

    this.bindEvents();
  }

  bindEvents() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    c.addEventListener('pointermove', (e) => this.onPointerMove(e));
    c.addEventListener('pointerup', (e) => this.onPointerUp(e));
    c.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    c.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !isInputFocused()) {
        this.spacePressed = true;
        c.style.cursor = 'grab';
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.spacePressed = false;
        this.updateCursor();
      }
    });
  }

  updateCursor() {
    const tool = this.store.activeTool;
    if (tool === 'pan') this.canvas.style.cursor = 'grab';
    else if (tool === 'select' || tool === 'node') this.canvas.style.cursor = 'default';
    else if (tool === 'text') this.canvas.style.cursor = 'text';
    else this.canvas.style.cursor = 'crosshair';
  }

  getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      sx: e.clientX - rect.left,
      sy: e.clientY - rect.top
    };
  }

  // Commit or cancel an in-progress Bezier Pen path when switching tools or tapping "確定"
  finishActivePath(closePath = false) {
    if (!this.penDraft) return false;
    const draft = this.penDraft;
    this.penDraft = null;
    this.renderer.overlay.draftObject = null;
    this.renderer.overlay.draftMirror = null;
    this.renderer.overlay.penPreviewPt = null;

    if (draft.nodes.length >= 2) {
      if (closePath && draft.nodes.length >= 3) {
        draft.closed = true;
      }
      this.commitCreatedObject(draft);
      this.callbacks.onContextChange?.();
      this.renderer.render();
      return true;
    }
    this.callbacks.onContextChange?.();
    this.renderer.render();
    return false;
  }

  cancelActiveDraft() {
    clearTimeout(this.holdTimer);
    this.penDraft = null;
    this.activeDrag = null;
    this.renderer.overlay.draftObject = null;
    this.renderer.overlay.draftMirror = null;
    this.renderer.overlay.penPreviewPt = null;
    this.renderer.overlay.marquee = null;
    this.renderer.overlay.hudBadge = null;
    this.callbacks.onContextChange?.();
    this.renderer.render();
  }

  commitCreatedObject(obj, toastMsg = '') {
    this.store.snapshot();
    this.store.doc.objects.push(obj);
    const ids = [obj.id];
    if (this.store.doc.symmetryEnabled && obj.type !== 'dimension' && obj.type !== 'callout' && obj.type !== 'text') {
      const mirror = createMirroredObject(obj, this.store.doc.sheetWidth / 2);
      this.store.doc.objects.push(mirror);
      ids.push(mirror.id);
    }
    if (obj.type !== 'sketch') {
      this.store.selectedIds = new Set([ids[0]]);
    }
    if (toastMsg) this.callbacks.onToast?.(toastMsg);
    this.store.notify('create');
  }

  // ==========================================================================
  // Multi-Touch Gesture & Apple Pencil Separation Router
  // ==========================================================================

  onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);

    const { sx, sy } = this.getCanvasCoords(e);

    // 1. Auto-detect Apple Pencil & activate Palm/Touch separation!
    if (e.pointerType === 'pen' && !this.store.pencilDetected) {
      this.store.pencilDetected = true;
      this.store.touchPanOnly = true;
      this.callbacks.onToast?.('Apple Pencilを検出 — 指タッチをキャンバス移動に分離しました');
      this.store.notify('pencil');
    }

    // 2. Track multi-touch pointers for 2-finger pinch-zoom / pan & 2/3-finger tap Undo/Redo
    if (e.pointerType === 'touch') {
      this.touchPointers.set(e.pointerId, { sx, sy, startX: sx, startY: sy });

      if (this.touchPointers.size === 1) {
        this.gesture = {
          startTime: performance.now(),
          maxCount: 1,
          maxMove: 0,
          lastMid: { x: sx, y: sy },
          lastSpan: 0
        };
      } else if (this.touchPointers.size >= 2) {
        if (this.gesture) {
          this.gesture.maxCount = Math.max(this.gesture.maxCount, this.touchPointers.size);
        }
        // Cancel accidental single-finger stroke that just started < 120ms ago
        if (this.activeDrag && this.activeDrag.pointerType === 'touch') {
          const elapsed = performance.now() - (this.activeDrag.startTime || 0);
          if (elapsed < 150 && (this.activeDrag.totalMovePx || 0) < 18) {
            clearTimeout(this.holdTimer);
            this.activeDrag = null;
            this.renderer.overlay.draftObject = null;
            this.renderer.overlay.draftMirror = null;
            this.renderer.overlay.marquee = null;
            this.renderer.overlay.hudBadge = null;
          }
        }
        const pts = [...this.touchPointers.values()];
        const mid = { x: (pts[0].sx + pts[1].sx) / 2, y: (pts[0].sy + pts[1].sy) / 2 };
        const span = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy);
        if (this.gesture) {
          this.gesture.lastMid = mid;
          this.gesture.lastSpan = span;
        }
        return;
      }

      // Single finger in Touch-Pan mode -> pan canvas instead of drawing!
      if (this.store.touchPanOnly && this.store.activeTool !== 'pan') {
        this.startPanDrag(e, sx, sy);
        return;
      }
    }

    // Middle mouse button or Spacebar + drag or Hand tool -> Pan
    if (e.button === 1 || this.spacePressed || this.store.activeTool === 'pan') {
      this.startPanDrag(e, sx, sy);
      return;
    }

    // Route to active vector / sketch / CAD tool
    const rawSheetPt = this.store.screenToSheet(sx, sy);
    this.handleToolDown(e, sx, sy, rawSheetPt);
  }

  onPointerMove(e) {
    const { sx, sy } = this.getCanvasCoords(e);
    const rawSheetPt = this.store.screenToSheet(sx, sy);
    this.callbacks.onCursorMove?.(rawSheetPt);

    // Handle multi-touch pinch-zoom & 2-finger pan
    if (e.pointerType === 'touch' && this.touchPointers.has(e.pointerId)) {
      const rec = this.touchPointers.get(e.pointerId);
      rec.sx = sx;
      rec.sy = sy;
      const moveFromStart = Math.hypot(sx - rec.startX, sy - rec.startY);
      if (this.gesture) {
        this.gesture.maxMove = Math.max(this.gesture.maxMove, moveFromStart);
      }

      if (this.touchPointers.size >= 2 && this.gesture) {
        const pts = [...this.touchPointers.values()];
        const mid = { x: (pts[0].sx + pts[1].sx) / 2, y: (pts[0].sy + pts[1].sy) / 2 };
        const span = Math.max(10, Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy));

        // Pan by midpoint delta
        const dx = mid.x - this.gesture.lastMid.x;
        const dy = mid.y - this.gesture.lastMid.y;
        this.store.view.panX += dx;
        this.store.view.panY += dy;

        // Pinch zoom anchored at midpoint
        if (this.gesture.lastSpan > 10) {
          const factor = span / this.gesture.lastSpan;
          const prevZoom = this.store.view.zoom;
          const nextZoom = clamp(prevZoom * factor, 0.35, 32);
          const worldX = (mid.x - this.store.view.panX) / prevZoom;
          const worldY = (mid.y - this.store.view.panY) / prevZoom;
          this.store.view.zoom = nextZoom;
          this.store.view.panX = mid.x - worldX * nextZoom;
          this.store.view.panY = mid.y - worldY * nextZoom;
        }

        this.gesture.lastMid = mid;
        this.gesture.lastSpan = span;
        this.store.notify('view');
        this.renderer.render();
        return;
      }
    }

    // Bezier Pen hover rubber-band preview
    if (this.store.activeTool === 'pen' && this.penDraft && !this.activeDrag) {
      const snapped = snapPoint(rawSheetPt, this.store.doc, this.penSnapCandidates || [], 2.4);
      this.renderer.overlay.penPreviewPt = snapped;
      this.renderer.overlay.snapIndicator = snapped.snapped ? snapped : null;
      this.renderer.render();
    }

    if (!this.activeDrag || this.activeDrag.pointerId !== e.pointerId) return;
    this.activeDrag.totalMovePx = Math.hypot(sx - this.activeDrag.startSx, sy - this.activeDrag.startSy);
    this.handleToolMove(e, sx, sy, rawSheetPt);
  }

  onPointerUp(e) {
    const { sx, sy } = this.getCanvasCoords(e);
    const rawSheetPt = this.store.screenToSheet(sx, sy);

    if (e.pointerType === 'touch' && this.touchPointers.has(e.pointerId)) {
      this.touchPointers.delete(e.pointerId);
      if (this.touchPointers.size === 0 && this.gesture) {
        const elapsed = performance.now() - this.gesture.startTime;
        // Procreate-style 2-finger tap Undo / 3-finger tap Redo!
        if (elapsed < 300 && this.gesture.maxMove < 16) {
          if (this.gesture.maxCount === 2) {
            if (this.store.undo()) this.callbacks.onToast?.('元に戻す (2本指タップ)');
            this.gesture = null;
            return;
          }
          if (this.gesture.maxCount === 3) {
            if (this.store.redo()) this.callbacks.onToast?.('やり直す (3本指タップ)');
            this.gesture = null;
            return;
          }
        }
        this.gesture = null;
      }
    }

    if (!this.activeDrag || this.activeDrag.pointerId !== e.pointerId) return;
    this.handleToolUp(e, sx, sy, rawSheetPt);
  }

  onWheel(e) {
    e.preventDefault();
    const { sx, sy } = this.getCanvasCoords(e);
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) < 0.5) {
      const factor = Math.exp(-e.deltaY * 0.0018);
      const prevZoom = this.store.view.zoom;
      const nextZoom = clamp(prevZoom * factor, 0.35, 32);
      const wx = (sx - this.store.view.panX) / prevZoom;
      const wy = (sy - this.store.view.panY) / prevZoom;
      this.store.view.zoom = nextZoom;
      this.store.view.panX = sx - wx * nextZoom;
      this.store.view.panY = sy - wy * nextZoom;
    } else {
      this.store.view.panX -= e.deltaX;
      this.store.view.panY -= e.deltaY;
    }
    this.store.notify('view');
    this.renderer.render();
  }

  startPanDrag(e, sx, sy) {
    this.activeDrag = {
      kind: 'pan',
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startTime: performance.now(),
      startSx: sx,
      startSy: sy,
      origPanX: this.store.view.panX,
      origPanY: this.store.view.panY
    };
  }

  // ==========================================================================
  // Tool PointerDown Logic
  // ==========================================================================

  handleToolDown(e, sx, sy, rawPt) {
    const tool = this.store.activeTool;
    const doc = this.store.doc;
    const scale = doc.scale || 1;
    const candidates = collectSnapCandidates(doc);
    const snapRadius = clamp(12 / this.store.view.zoom, 1.0, 4.0);
    const snapped = snapPoint(rawPt, doc, candidates, snapRadius);
    this.renderer.overlay.snapIndicator = snapped.snapped ? snapped : null;

    // Detect double-tap (for editing text/dimension/callout or entering Node Edit)
    const now = performance.now();
    const isDoubleTap = now - this.lastTapTime < 340 && Math.hypot(sx - this.lastTapPos.x, sy - this.lastTapPos.y) < 22;
    this.lastTapTime = now;
    this.lastTapPos = { x: sx, y: sy };

    // 1. SELECT & TRANSFORM TOOL
    if (tool === 'select') {
      const selected = this.store.getSelectedObjects();
      if (selected.length > 0) {
        const handleIdx = this.hitTestResizeHandles(sx, sy, selected);
        if (handleIdx !== -1) {
          const bounds = getCombinedBounds(selected);
          this.store.snapshot();
          this.activeDrag = {
            kind: 'resize',
            pointerId: e.pointerId,
            pointerType: e.pointerType,
            startTime: now,
            startSx: sx,
            startSy: sy,
            handleIdx,
            origBounds: bounds,
            origClones: selected.map((o) => structuredClone(o))
          };
          return;
        }
      }

      const hit = this.findTopObjectAt(rawPt);
      if (hit) {
        if (isDoubleTap) {
          if (hit.type === 'text' || hit.type === 'callout' || hit.type === 'dimension') {
            this.store.selectedIds = new Set([hit.id]);
            this.store.notify('selection');
            this.callbacks.onRequestTextModal?.(hit);
            return;
          }
          if (hit.type === 'path' || hit.type === 'arc') {
            this.store.selectedIds = new Set([hit.id]);
            this.store.activeTool = 'node';
            this.store.notify('tool');
            this.renderer.render();
            return;
          }
        }

        if (e.shiftKey) {
          if (this.store.selectedIds.has(hit.id)) this.store.selectedIds.delete(hit.id);
          else this.store.selectedIds.add(hit.id);
        } else if (!this.store.selectedIds.has(hit.id)) {
          this.store.selectedIds = new Set([hit.id]);
        }
        this.store.notify('selection');

        // Special drag handle: dragging a selected dimension adjusts its offset if near dimension line!
        this.activeDrag = {
          kind: 'move',
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          startTime: now,
          startSx: sx,
          startSy: sy,
          startPt: rawPt,
          lastPt: rawPt,
          moved: false,
          snapshotTaken: false
        };
        this.renderer.render();
        return;
      }

      // Empty space -> Marquee Selection
      if (!e.shiftKey) {
        this.store.selectedIds.clear();
        this.store.notify('selection');
      }
      this.activeDrag = {
        kind: 'marquee',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startTime: now,
        startSx: sx,
        startSy: sy,
        startPt: rawPt
      };
      this.renderer.overlay.marquee = { x1: rawPt.x, y1: rawPt.y, x2: rawPt.x, y2: rawPt.y };
      this.renderer.render();
      return;
    }

    // 2. DIRECT NODE / BEZIER HANDLE EDITOR
    if (tool === 'node') {
      const selected = this.store.getSelectedObjects();
      if (selected.length === 1 && selected[0].type === 'path') {
        const pathObj = selected[0];
        const hitNode = this.hitTestPathNodes(sx, sy, pathObj);
        if (hitNode) {
          this.store.activeNodeIndex = hitNode.nodeIdx;
          this.store.snapshot();
          this.activeDrag = {
            kind: 'node-drag',
            pointerId: e.pointerId,
            pointerType: e.pointerType,
            startTime: now,
            startSx: sx,
            startSy: sy,
            pathObj,
            nodeIdx: hitNode.nodeIdx,
            part: hitNode.part, // 'anchor' | 'in' | 'out'
            candidates: collectSnapCandidates(doc, new Set([pathObj.id]))
          };
          this.callbacks.onContextChange?.();
          this.renderer.render();
          return;
        }
      }

      if (selected.length === 1 && selected[0].type === 'arc') {
        const arcObj = selected[0];
        const arcPart = this.hitTestArcHandles(sx, sy, arcObj);
        if (arcPart) {
          this.store.snapshot();
          this.activeDrag = {
            kind: 'arc-drag',
            pointerId: e.pointerId,
            pointerType: e.pointerType,
            startTime: now,
            startSx: sx,
            startSy: sy,
            arcObj,
            part: arcPart,
            candidates: collectSnapCandidates(doc, new Set([arcObj.id]))
          };
          return;
        }
      }

      // Tap another object to edit its nodes
      const hit = this.findTopObjectAt(rawPt);
      if (hit) {
        this.store.selectedIds = new Set([hit.id]);
        this.store.activeNodeIndex = hit.type === 'path' ? 0 : -1;
        this.store.notify('selection');
      } else {
        this.store.selectedIds.clear();
        this.store.activeNodeIndex = -1;
        this.store.notify('selection');
      }
      this.renderer.render();
      return;
    }

    // 3. ILLUSTRATOR CUBIC BEZIER PEN TOOL
    if (tool === 'pen') {
      if (!this.penDraft) {
        this.penSnapCandidates = candidates;
        this.penDraft = {
          id: uid('path'),
          type: 'path',
          layerId: this.store.getTargetLayerIdForTool('pen'),
          closed: false,
          nodes: [],
          style: structuredClone(this.store.currentStyle)
        };
      }

      // Check if tapping first node to close path!
      if (this.penDraft.nodes.length >= 2) {
        const firstScreen = this.store.sheetToScreen(this.penDraft.nodes[0].x, this.penDraft.nodes[0].y);
        if (Math.hypot(sx - firstScreen.x, sy - firstScreen.y) < 18) {
          this.finishActivePath(true);
          return;
        }
      }

      const newNode = {
        x: snapped.x,
        y: snapped.y,
        inX: snapped.x,
        inY: snapped.y,
        outX: snapped.x,
        outY: snapped.y,
        smooth: true
      };
      this.penDraft.nodes.push(newNode);
      this.store.activeNodeIndex = this.penDraft.nodes.length - 1;
      this.renderer.overlay.draftObject = this.penDraft;
      if (doc.symmetryEnabled) {
        this.renderer.overlay.draftMirror = createMirroredObject(this.penDraft, doc.sheetWidth / 2);
      }

      this.activeDrag = {
        kind: 'pen-handle',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startTime: now,
        startSx: sx,
        startSy: sy,
        node: newNode
      };
      this.callbacks.onContextChange?.();
      this.renderer.render();
      return;
    }

    // 4. GEOMETRIC SHAPES (LINE, RECTANGLE/R, ELLIPSE, ARC)
    if (tool === 'line' || tool === 'rect' || tool === 'ellipse' || tool === 'arc') {
      const layerId = this.store.getTargetLayerIdForTool(tool);
      const style = structuredClone(this.store.currentStyle);
      let draft = null;
      if (tool === 'line') {
        draft = { id: uid('line'), type: 'line', layerId, x1: snapped.x, y1: snapped.y, x2: snapped.x, y2: snapped.y, style };
      } else if (tool === 'rect') {
        draft = { id: uid('rect'), type: 'rect', layerId, x: snapped.x, y: snapped.y, w: 0.1, h: 0.1, rx: 0, rotation: 0, style };
      } else if (tool === 'ellipse') {
        draft = { id: uid('ellipse'), type: 'ellipse', layerId, cx: snapped.x, cy: snapped.y, rx: 0.1, ry: 0.1, rotation: 0, style };
      } else if (tool === 'arc') {
        draft = { id: uid('arc'), type: 'arc', layerId, x1: snapped.x, y1: snapped.y, cx: snapped.x, cy: snapped.y, x2: snapped.x, y2: snapped.y, style };
      }

      this.renderer.overlay.draftObject = draft;
      this.activeDrag = {
        kind: 'shape',
        shapeTool: tool,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startTime: now,
        startSx: sx,
        startSy: sy,
        startPt: snapped,
        draft,
        candidates,
        scale
      };
      return;
    }

    // 5. APPLE PENCIL PRESSURE SKETCH & SMART-SHAPE PEN
    if (tool === 'sketch' || tool === 'smart') {
      const pressure = e.pointerType === 'pen' ? clamp(e.pressure || 0.5, 0.08, 1.0) : 0.55;
      const preset = BRUSH_PRESETS[this.store.brushPreset] || BRUSH_PRESETS.bluepencil;
      const style =
        tool === 'sketch'
          ? {
              stroke: preset.stroke,
              strokeWidth: preset.strokeWidth,
              dash: 'solid',
              fill: 'none',
              hatch: 'solid',
              opacity: preset.opacity
            }
          : structuredClone(this.store.currentStyle);

      const draft = {
        id: uid('sketch'),
        type: 'sketch',
        brush: tool === 'sketch' ? this.store.brushPreset : 'fineliner',
        layerId: this.store.getTargetLayerIdForTool(tool),
        points: [{ x: rawPt.x, y: rawPt.y, p: pressure }],
        style
      };

      this.renderer.overlay.draftObject = draft;
      if (doc.symmetryEnabled) {
        this.renderer.overlay.draftMirror = createMirroredObject(draft, doc.sheetWidth / 2);
      }

      this.activeDrag = {
        kind: tool === 'smart' ? 'smart-draw' : 'sketch-draw',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startTime: now,
        startSx: sx,
        startSy: sy,
        smoothPt: { x: rawPt.x, y: rawPt.y },
        draft,
        snappedByHold: null
      };
      this.renderer.render();
      return;
    }

    // 6. AUTO-DIMENSION TOOL (D)
    if (tool === 'dimension') {
      const draft = {
        id: uid('dim'),
        type: 'dimension',
        layerId: this.store.getTargetLayerIdForTool('dimension'),
        x1: snapped.x,
        y1: snapped.y,
        x2: snapped.x,
        y2: snapped.y,
        offset: -10,
        textOverride: '',
        style: {
          stroke: '#DC2626',
          strokeWidth: 0.25,
          dash: 'solid',
          fill: 'none',
          opacity: 1
        }
      };
      this.renderer.overlay.draftObject = draft;
      this.activeDrag = {
        kind: 'dimension',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startTime: now,
        startSx: sx,
        startSy: sy,
        draft,
        candidates
      };
      return;
    }

    // 7. LEADER CALLOUT TOOL (K)
    if (tool === 'callout') {
      const draft = {
        id: uid('call'),
        type: 'callout',
        layerId: this.store.getTargetLayerIdForTool('callout'),
        tx: snapped.x,
        ty: snapped.y,
        ex: snapped.x + 12,
        ey: snapped.y - 12,
        shelfLen: 30,
        marker: 'arrow',
        text: '材質・仕様指示',
        style: {
          stroke: '#111827',
          strokeWidth: 0.28,
          dash: 'solid',
          fill: 'none',
          opacity: 1
        }
      };
      this.renderer.overlay.draftObject = draft;
      this.activeDrag = {
        kind: 'callout',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startTime: now,
        startSx: sx,
        startSy: sy,
        draft
      };
      this.renderer.render();
      return;
    }

    // 8. SPEC TEXT TOOL (T)
    if (tool === 'text') {
      const textObj = {
        id: uid('txt'),
        type: 'text',
        layerId: this.store.getTargetLayerIdForTool('text'),
        x: roundMm(snapped.x, 1),
        y: roundMm(snapped.y, 1),
        text: 'FRONT VIEW',
        fontSize: 3.8,
        align: 'left',
        style: {
          stroke: this.store.currentStyle.stroke || '#111827',
          strokeWidth: 0.3,
          opacity: 1
        }
      };
      this.commitCreatedObject(textObj);
      this.callbacks.onRequestTextModal?.(textObj);
      this.renderer.render();
      return;
    }

    // 9. ERASER TOOL (E)
    if (tool === 'eraser') {
      this.activeDrag = {
        kind: 'eraser',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startTime: now,
        startSx: sx,
        startSy: sy,
        erasedAny: false
      };
      this.eraseAtPoint(rawPt);
    }
  }

  // ==========================================================================
  // Tool PointerMove Logic
  // ==========================================================================

  handleToolMove(e, sx, sy, rawPt) {
    const drag = this.activeDrag;
    const doc = this.store.doc;
    const scale = doc.scale || 1;
    const snapRadius = clamp(12 / this.store.view.zoom, 1.0, 4.0);

    if (drag.kind === 'pan') {
      this.store.view.panX = drag.origPanX + (sx - drag.startSx);
      this.store.view.panY = drag.origPanY + (sy - drag.startSy);
      this.store.notify('view');
      this.renderer.render();
      return;
    }

    if (drag.kind === 'move') {
      const dx = rawPt.x - drag.lastPt.x;
      const dy = rawPt.y - drag.lastPt.y;
      if (!drag.snapshotTaken && Math.hypot(sx - drag.startSx, sy - drag.startSy) > 3) {
        this.store.snapshot();
        drag.snapshotTaken = true;
      }
      if (drag.snapshotTaken) {
        const selected = this.store.getSelectedObjects();
        for (const obj of selected) {
          translateObject(obj, dx, dy);
        }
        drag.lastPt = rawPt;
        const totDx = (rawPt.x - drag.startPt.x) * scale;
        const totDy = (rawPt.y - drag.startPt.y) * scale;
        this.renderer.overlay.hudBadge = {
          x: rawPt.x,
          y: rawPt.y,
          text: `ΔX ${totDx >= 0 ? '+' : ''}${totDx.toFixed(1)}  ΔY ${totDy >= 0 ? '+' : ''}${totDy.toFixed(1)} mm`
        };
        this.store.notify('transform');
        this.renderer.render();
      }
      return;
    }

    if (drag.kind === 'resize') {
      const b = drag.origBounds;
      const h = drag.handleIdx; // 0:TL, 1:TC, 2:TR, 3:MR, 4:BR, 5:BC, 6:BL, 7:ML
      let x1 = b.x;
      let y1 = b.y;
      let x2 = b.x + b.w;
      let y2 = b.y + b.h;

      if (h === 0 || h === 6 || h === 7) x1 = Math.min(x2 - 1, rawPt.x);
      if (h === 2 || h === 3 || h === 4) x2 = Math.max(x1 + 1, rawPt.x);
      if (h === 0 || h === 1 || h === 2) y1 = Math.min(y2 - 1, rawPt.y);
      if (h === 4 || h === 5 || h === 6) y2 = Math.max(y1 + 1, rawPt.y);

      const sxFactor = (x2 - x1) / Math.max(0.1, b.w);
      const syFactor = (y2 - y1) / Math.max(0.1, b.h);
      const ox = (h === 0 || h === 6 || h === 7) ? b.x + b.w : b.x;
      const oy = (h === 0 || h === 1 || h === 2) ? b.y + b.h : b.y;

      const selected = this.store.getSelectedObjects();
      selected.forEach((target, idx) => {
        const fresh = structuredClone(drag.origClones[idx]);
        scaleObject(fresh, ox, oy, sxFactor, syFactor);
        Object.assign(target, fresh);
      });

      this.renderer.overlay.hudBadge = {
        x: rawPt.x,
        y: rawPt.y,
        text: `${((x2 - x1) * scale).toFixed(1)} × ${((y2 - y1) * scale).toFixed(1)} mm`
      };
      this.store.notify('transform');
      this.renderer.render();
      return;
    }

    if (drag.kind === 'marquee') {
      this.renderer.overlay.marquee = {
        x1: drag.startPt.x,
        y1: drag.startPt.y,
        x2: rawPt.x,
        y2: rawPt.y
      };
      this.renderer.render();
      return;
    }

    if (drag.kind === 'node-drag') {
      const node = drag.pathObj.nodes[drag.nodeIdx];
      if (!node) return;
      const snapped = snapPoint(rawPt, doc, drag.candidates, snapRadius);
      this.renderer.overlay.snapIndicator = snapped.snapped ? snapped : null;

      if (drag.part === 'anchor') {
        const dx = snapped.x - node.x;
        const dy = snapped.y - node.y;
        node.x = snapped.x;
        node.y = snapped.y;
        node.inX = (node.inX ?? node.x) + dx;
        node.inY = (node.inY ?? node.y) + dy;
        node.outX = (node.outX ?? node.x) + dx;
        node.outY = (node.outY ?? node.y) + dy;
      } else if (drag.part === 'out') {
        node.outX = rawPt.x;
        node.outY = rawPt.y;
        if (node.smooth) {
          const dx = node.outX - node.x;
          const dy = node.outY - node.y;
          node.inX = node.x - dx;
          node.inY = node.y - dy;
        }
      } else if (drag.part === 'in') {
        node.inX = rawPt.x;
        node.inY = rawPt.y;
        if (node.smooth) {
          const dx = node.inX - node.x;
          const dy = node.inY - node.y;
          node.outX = node.x - dx;
          node.outY = node.y - dy;
        }
      }
      this.store.notify('transform');
      this.renderer.render();
      return;
    }

    if (drag.kind === 'arc-drag') {
      const snapped = snapPoint(rawPt, doc, drag.candidates, snapRadius);
      if (drag.part === 'p1') {
        drag.arcObj.x1 = snapped.x;
        drag.arcObj.y1 = snapped.y;
      } else if (drag.part === 'p2') {
        drag.arcObj.x2 = snapped.x;
        drag.arcObj.y2 = snapped.y;
      } else {
        drag.arcObj.cx = rawPt.x;
        drag.arcObj.cy = rawPt.y;
      }
      this.store.notify('transform');
      this.renderer.render();
      return;
    }

    if (drag.kind === 'pen-handle') {
      if (Math.hypot(sx - drag.startSx, sy - drag.startSy) > 4) {
        const dx = rawPt.x - drag.node.x;
        const dy = rawPt.y - drag.node.y;
        drag.node.outX = drag.node.x + dx;
        drag.node.outY = drag.node.y + dy;
        drag.node.inX = drag.node.x - dx;
        drag.node.inY = drag.node.y - dy;
        drag.node.smooth = true;
        if (doc.symmetryEnabled && this.penDraft) {
          this.renderer.overlay.draftMirror = createMirroredObject(this.penDraft, doc.sheetWidth / 2);
        }
        this.renderer.render();
      }
      return;
    }

    if (drag.kind === 'shape') {
      let endPt = snapPoint(rawPt, doc, drag.candidates, snapRadius);
      this.renderer.overlay.snapIndicator = endPt.snapped ? endPt : null;
      const constrain = doc.constrainEnabled || e.shiftKey;
      const s = drag.startPt;
      const d = drag.draft;

      if (drag.shapeTool === 'line') {
        if (constrain) endPt = { ...endPt, ...constrainLineEnd(s, endPt, doc.gridMode) };
        d.x2 = endPt.x;
        d.y2 = endPt.y;
        const lenReal = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) * scale;
        const deg = Math.round((Math.atan2(d.y2 - d.y1, d.x2 - d.x1) * 180) / Math.PI);
        this.renderer.overlay.hudBadge = {
          x: endPt.x,
          y: endPt.y,
          text: `L ${lenReal.toFixed(1)} mm · ${deg}°`
        };
      } else if (drag.shapeTool === 'rect') {
        let w = endPt.x - s.x;
        let h = endPt.y - s.y;
        if (constrain) {
          const side = Math.max(Math.abs(w), Math.abs(h));
          w = Math.sign(w || 1) * side;
          h = Math.sign(h || 1) * side;
        }
        d.x = w >= 0 ? s.x : s.x + w;
        d.y = h >= 0 ? s.y : s.y + h;
        d.w = Math.max(0.2, Math.abs(w));
        d.h = Math.max(0.2, Math.abs(h));
        this.renderer.overlay.hudBadge = {
          x: endPt.x,
          y: endPt.y,
          text: `${(d.w * scale).toFixed(1)} × ${(d.h * scale).toFixed(1)} mm`
        };
      } else if (drag.shapeTool === 'ellipse') {
        let w = endPt.x - s.x;
        let h = endPt.y - s.y;
        if (constrain) {
          const side = Math.max(Math.abs(w), Math.abs(h));
          w = Math.sign(w || 1) * side;
          h = Math.sign(h || 1) * side;
        }
        d.cx = s.x + w / 2;
        d.cy = s.y + h / 2;
        d.rx = Math.max(0.2, Math.abs(w) / 2);
        d.ry = Math.max(0.2, Math.abs(h) / 2);
        const isCircle = Math.abs(d.rx - d.ry) < 0.05;
        this.renderer.overlay.hudBadge = {
          x: endPt.x,
          y: endPt.y,
          text: isCircle
            ? `Ø ${(d.rx * 2 * scale).toFixed(1)} mm`
            : `${(d.rx * 2 * scale).toFixed(1)} × ${(d.ry * 2 * scale).toFixed(1)} mm`
        };
      } else if (drag.shapeTool === 'arc') {
        d.x2 = endPt.x;
        d.y2 = endPt.y;
        const mx = (s.x + endPt.x) / 2;
        const my = (s.y + endPt.y) / 2;
        const dx = endPt.x - s.x;
        const dy = endPt.y - s.y;
        // Quarter-fillet camber control point
        d.cx = mx - dy * 0.38;
        d.cy = my + dx * 0.38;
        const chordReal = Math.hypot(dx, dy) * scale;
        this.renderer.overlay.hudBadge = {
          x: endPt.x,
          y: endPt.y,
          text: `弦長 ${chordReal.toFixed(1)} mm`
        };
      }

      if (doc.symmetryEnabled) {
        this.renderer.overlay.draftMirror = createMirroredObject(d, doc.sheetWidth / 2);
      }
      this.renderer.render();
      return;
    }

    if (drag.kind === 'sketch-draw' || drag.kind === 'smart-draw') {
      if (drag.snappedByHold) return; // Already morphed by hold-to-snap!

      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      const alpha = 1 - clamp(this.store.stabilizer, 0, 0.9);
      for (const ev of events) {
        const coords = this.getCanvasCoords(ev);
        const pt = this.store.screenToSheet(coords.sx, coords.sy);
        drag.smoothPt.x += (pt.x - drag.smoothPt.x) * alpha;
        drag.smoothPt.y += (pt.y - drag.smoothPt.y) * alpha;
        const pressure = ev.pointerType === 'pen' ? clamp(ev.pressure || 0.5, 0.08, 1.0) : 0.55;
        const pts = drag.draft.points;
        const last = pts[pts.length - 1];
        if (Math.hypot(drag.smoothPt.x - last.x, drag.smoothPt.y - last.y) >= 0.25) {
          pts.push({ x: roundMm(drag.smoothPt.x, 2), y: roundMm(drag.smoothPt.y, 2), p: roundMm(pressure, 2) });
        }
      }

      if (doc.symmetryEnabled) {
        this.renderer.overlay.draftMirror = createMirroredObject(drag.draft, doc.sheetWidth / 2);
      }

      // Apple Pencil Hold-to-Snap timer during freehand sketch!
      if (drag.kind === 'sketch-draw') {
        clearTimeout(this.holdTimer);
        this.holdTimer = setTimeout(() => {
          if (!this.activeDrag || this.activeDrag !== drag) return;
          if (drag.draft.points.length < 8) return;
          const recognized = recognizeSmartShape(drag.draft.points, doc);
          if (recognized) {
            const morphed = {
              id: uid(recognized.type),
              layerId: drag.draft.layerId,
              style: { ...drag.draft.style, opacity: 1.0 },
              ...recognized
            };
            delete morphed.label;
            drag.snappedByHold = { obj: morphed, label: recognized.label };
            this.renderer.overlay.draftObject = morphed;
            if (doc.symmetryEnabled) {
              this.renderer.overlay.draftMirror = createMirroredObject(morphed, doc.sheetWidth / 2);
            }
            this.callbacks.onToast?.(`ペン静止ホールド: ${recognized.label}`);
            this.renderer.render();
          }
        }, 430);
      }

      this.renderer.render();
      return;
    }

    if (drag.kind === 'dimension') {
      let endPt = snapPoint(rawPt, doc, drag.candidates, snapRadius);
      if (doc.constrainEnabled || e.shiftKey) {
        endPt = { ...endPt, ...constrainLineEnd({ x: drag.draft.x1, y: drag.draft.y1 }, endPt, 'ortho') };
      }
      this.renderer.overlay.snapIndicator = endPt.snapped ? endPt : null;
      drag.draft.x2 = endPt.x;
      drag.draft.y2 = endPt.y;
      const realMm = Math.hypot(endPt.x - drag.draft.x1, endPt.y - drag.draft.y1) * scale;
      this.renderer.overlay.hudBadge = {
        x: endPt.x,
        y: endPt.y,
        text: `寸法 ${realMm.toFixed(1)} mm`
      };
      this.renderer.render();
      return;
    }

    if (drag.kind === 'callout') {
      drag.draft.ex = roundMm(rawPt.x, 1);
      drag.draft.ey = roundMm(rawPt.y, 1);
      this.renderer.render();
      return;
    }

    if (drag.kind === 'eraser') {
      this.eraseAtPoint(rawPt);
    }
  }

  // ==========================================================================
  // Tool PointerUp Logic
  // ==========================================================================

  handleToolUp(_e, _sx, _sy, _rawPt) {
    clearTimeout(this.holdTimer);
    const drag = this.activeDrag;
    this.activeDrag = null;
    this.renderer.overlay.hudBadge = null;
    this.renderer.overlay.snapIndicator = null;

    if (!drag) return;

    if (drag.kind === 'marquee') {
      const m = this.renderer.overlay.marquee;
      this.renderer.overlay.marquee = null;
      if (m) {
        const minX = Math.min(m.x1, m.x2);
        const maxX = Math.max(m.x1, m.x2);
        const minY = Math.min(m.y1, m.y2);
        const maxY = Math.max(m.y1, m.y2);
        if (maxX - minX > 1 || maxY - minY > 1) {
          const unlockedLayers = new Set(
            this.store.doc.layers.filter((l) => l.visible && !l.locked).map((l) => l.id)
          );
          for (const obj of this.store.doc.objects) {
            if (!unlockedLayers.has(obj.layerId)) continue;
            const b = getCombinedBounds([obj]);
            if (b && b.x + b.w >= minX && b.x <= maxX && b.y + b.h >= minY && b.y <= maxY) {
              this.store.selectedIds.add(obj.id);
            }
          }
          this.store.notify('selection');
        }
      }
      this.renderer.render();
      return;
    }

    if (drag.kind === 'pen-handle') {
      this.renderer.render();
      return;
    }

    if (drag.kind === 'shape') {
      const d = drag.draft;
      this.renderer.overlay.draftObject = null;
      this.renderer.overlay.draftMirror = null;
      const valid =
        (d.type === 'line' && Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.8) ||
        (d.type === 'rect' && (d.w > 0.8 || d.h > 0.8)) ||
        (d.type === 'ellipse' && (d.rx > 0.4 || d.ry > 0.4)) ||
        (d.type === 'arc' && Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.8);
      if (valid) {
        this.commitCreatedObject(d);
      }
      this.renderer.render();
      return;
    }

    if (drag.kind === 'sketch-draw') {
      this.renderer.overlay.draftObject = null;
      this.renderer.overlay.draftMirror = null;
      if (drag.snappedByHold) {
        this.commitCreatedObject(drag.snappedByHold.obj);
      } else if (drag.draft.points.length >= 2) {
        this.commitCreatedObject(drag.draft);
      }
      this.renderer.render();
      return;
    }

    if (drag.kind === 'smart-draw') {
      this.renderer.overlay.draftObject = null;
      this.renderer.overlay.draftMirror = null;
      const recognized = recognizeSmartShape(drag.draft.points, this.store.doc);
      if (recognized) {
        const label = recognized.label;
        const vecObj = {
          id: uid(recognized.type),
          layerId: drag.draft.layerId,
          style: structuredClone(this.store.currentStyle),
          ...recognized
        };
        delete vecObj.label;
        this.commitCreatedObject(vecObj, label);
      } else if (drag.draft.points.length >= 2) {
        this.commitCreatedObject(drag.draft);
      }
      this.renderer.render();
      return;
    }

    if (drag.kind === 'dimension') {
      this.renderer.overlay.draftObject = null;
      if (Math.hypot(drag.draft.x2 - drag.draft.x1, drag.draft.y2 - drag.draft.y1) > 1.0) {
        this.commitCreatedObject(drag.draft);
      }
      this.renderer.render();
      return;
    }

    if (drag.kind === 'callout') {
      this.renderer.overlay.draftObject = null;
      this.commitCreatedObject(drag.draft);
      this.callbacks.onRequestTextModal?.(drag.draft);
      this.renderer.render();
      return;
    }

    this.renderer.render();
  }

  // ==========================================================================
  // Hit-Test Helpers for Selection, Resize Handles, Bezier Nodes & Eraser
  // ==========================================================================

  findTopObjectAt(sheetPt) {
    const doc = this.store.doc;
    const unlockedLayers = new Set(doc.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));
    const tolMm = clamp(10 / this.store.view.zoom, 1.4, 5.0);

    // Search top layer to bottom layer, last object to first
    for (const layer of doc.layers) {
      if (!unlockedLayers.has(layer.id)) continue;
      for (let i = doc.objects.length - 1; i >= 0; i--) {
        const obj = doc.objects[i];
        if (obj.layerId !== layer.id) continue;
        if (hitTestObject(obj, sheetPt, tolMm)) {
          return obj;
        }
      }
    }
    return null;
  }

  hitTestResizeHandles(sx, sy, selected) {
    const b = getCombinedBounds(selected);
    if (!b) return -1;
    const pMin = this.store.sheetToScreen(b.x, b.y);
    const pMax = this.store.sheetToScreen(b.x + b.w, b.y + b.h);
    const bx = pMin.x;
    const by = pMin.y;
    const bw = pMax.x - pMin.x;
    const bh = pMax.y - pMin.y;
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
    for (let i = 0; i < handles.length; i++) {
      if (Math.hypot(sx - handles[i][0], sy - handles[i][1]) <= 15) {
        return i;
      }
    }
    return -1;
  }

  hitTestPathNodes(sx, sy, pathObj) {
    const nodes = pathObj.nodes || [];
    // First check Bezier handles so overlapping short handles remain grab-able
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const p = this.store.sheetToScreen(n.x, n.y);
      const pin = this.store.sheetToScreen(n.inX ?? n.x, n.inY ?? n.y);
      const pout = this.store.sheetToScreen(n.outX ?? n.x, n.outY ?? n.y);
      if (Math.hypot(pin.x - p.x, pin.y - p.y) > 2 && Math.hypot(sx - pin.x, sy - pin.y) <= 14) {
        return { nodeIdx: i, part: 'in' };
      }
      if (Math.hypot(pout.x - p.x, pout.y - p.y) > 2 && Math.hypot(sx - pout.x, sy - pout.y) <= 14) {
        return { nodeIdx: i, part: 'out' };
      }
    }
    for (let i = 0; i < nodes.length; i++) {
      const p = this.store.sheetToScreen(nodes[i].x, nodes[i].y);
      if (Math.hypot(sx - p.x, sy - p.y) <= 15) {
        return { nodeIdx: i, part: 'anchor' };
      }
    }
    return null;
  }

  hitTestArcHandles(sx, sy, arcObj) {
    const pc = this.store.sheetToScreen(arcObj.cx, arcObj.cy);
    if (Math.hypot(sx - pc.x, sy - pc.y) <= 15) return 'c';
    const p1 = this.store.sheetToScreen(arcObj.x1, arcObj.y1);
    if (Math.hypot(sx - p1.x, sy - p1.y) <= 15) return 'p1';
    const p2 = this.store.sheetToScreen(arcObj.x2, arcObj.y2);
    if (Math.hypot(sx - p2.x, sy - p2.y) <= 15) return 'p2';
    return null;
  }

  eraseAtPoint(sheetPt) {
    const hit = this.findTopObjectAt(sheetPt);
    if (!hit) return;
    if (this.activeDrag && !this.activeDrag.erasedAny) {
      this.store.snapshot();
      this.activeDrag.erasedAny = true;
    }
    this.store.doc.objects = this.store.doc.objects.filter((o) => o.id !== hit.id);
    this.store.selectedIds.delete(hit.id);
    this.store.notify('erase');
    this.renderer.render();
  }
}

function isInputFocused() {
  const el = document.activeElement;
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
}
