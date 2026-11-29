// Tumbleworks — mouse and keyboard input.
// Pointer coordinates are converted from the page into world coordinates
// (the canvas is 1280x800 inside, whatever size it shows at).

import { TOOL_MAP } from './parts.js';

const DRAG_TOOLS = new Set(['plank', 'rope', 'spring']);

export class Input {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.game = game;
    this.dragging = null; // {tool, x1, y1}
    this.moveHandle = null;
    this.erasing = false;
    this.attach(canvas);
  }

  toWorld(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 1280;
    const y = ((event.clientY - rect.top) / rect.height) * 800;
    return this.game.snap ? { x: Math.round(x / 20) * 20, y: Math.round(y / 20) * 20 } : { x, y };
  }

  attach(canvas) {
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('pointercancel', () => this.cancelDrag());
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  onDown(e) {
    this.game.onGesture();
    const p = this.toWorld(e);
    this.canvas.setPointerCapture(e.pointerId);
    const tool = this.game.tool;
    if (this.game.mode === 'run' && tool !== 'eraser') return;
    if (tool === 'eraser') {
      this.erasing = true;
      this.game.eraseAt(p.x, p.y);
      return;
    }
    if (tool === 'move') {
      this.moveHandle = this.game.grabBody(p.x, p.y);
      return;
    }
    if (DRAG_TOOLS.has(tool)) {
      this.dragging = { tool, x1: p.x, y1: p.y };
      this.game.ghost = { kind: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y };
      return;
    }
    // Click-to-place tools act on press.
    this.game.placeClick(tool, p.x, p.y);
  }

  onMove(e) {
    const p = this.toWorld(e);
    if (this.moveHandle) {
      this.game.dragBody(this.moveHandle, p.x, p.y);
      return;
    }
    if (this.erasing) {
      this.game.eraseAt(p.x, p.y);
      return;
    }
    if (this.dragging) {
      const g = this.game.ghost;
      g.x2 = p.x; g.y2 = p.y;
      const snap = this.game.snapTarget(p.x, p.y);
      g.snap = snap;
      return;
    }
    // Hover preview for click tools.
    const tool = this.game.tool;
    if (this.game.mode === 'build' && !DRAG_TOOLS.has(tool) && tool !== 'move' && tool !== 'eraser') {
      const r = tool === 'block' ? 23 : tool === 'heavy' ? 26 : tool === 'wheel' || tool === 'motor' ? 22 : 18;
      this.game.ghost = { kind: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, r };
    } else if (!this.dragging) {
      this.game.ghost = null;
    }
  }

  onUp(e) {
    const p = this.toWorld(e);
    if (this.moveHandle) {
      this.game.releaseBody(this.moveHandle);
      this.moveHandle = null;
      return;
    }
    if (this.erasing) {
      this.erasing = false;
      return;
    }
    if (this.dragging) {
      const d = this.dragging;
      this.dragging = null;
      this.game.ghost = null;
      this.game.placeDrag(d.tool, d.x1, d.y1, p.x, p.y);
    }
  }

  cancelDrag() {
    this.dragging = null;
    this.moveHandle = null;
    this.erasing = false;
    this.game.ghost = null;
  }

  onKey(e) {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === ' ') {
      e.preventDefault();
      this.game.toggleRun();
      return;
    }
    if (k === 'r') { this.game.resetChallenge(); return; }
    if (k === 'g') { this.game.toggleSnap(); return; }
    if (k === 'm') { this.game.toggleMute(); return; }
    if (k === 'escape') {
      if (this.game.mode === 'run') this.game.toBuild();
      return;
    }
    for (const tool of Object.values(TOOL_MAP)) {
      if (tool.key.toLowerCase() === k) {
        this.game.setTool(tool.id);
        return;
      }
    }
  }
}
