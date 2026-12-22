import type { Game } from './game';
import type { Renderer } from './render';
import type { Thing } from './core/types';
import { toScreen } from './core/iso';

const LONG_PRESS_MS = 650;
const DRAG_PX = 10;
/** how far beside a small thing a press still counts, in screen pixels */
const REACH = { mouse: 6, touch: 14 };
/** a held thing this close to the edge of the screen slides the view */
const EDGE_PX = 40;

/**
 * Turns mouse, touch, keyboard and the on-screen pad into game actions.
 * Every device ends up calling the same few Game methods.
 */
export class Input {
  private pointers = new Map<number, { x: number; y: number }>();
  private down: { x: number; y: number; t: number; thing: Thing | null; button: number; dragged: boolean; longFired: boolean } | null = null;
  private longTimer: number | undefined;
  private pinch: { d: number; cx: number; cy: number } | null = null;
  private last: [number, number] | null = null;
  private cleaning: { thing: Thing; until: number } | null = null;
  onCleanProgress: (p: number | null, x: number, y: number) => void = () => {};
  /** off while another scene (the town) owns the screen */
  enabled = false;

  constructor(private game: Game, private r: Renderer, private canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointerdown', (e) => this.pointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.pointerMove(e));
    window.addEventListener('pointerup', (e) => this.pointerUp(e));
    window.addEventListener('pointercancel', (e) => this.pointerUp(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      this.r.zoomBy(e.deltaY < 0 ? 1 : -1, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
    r.onEdgePan = () => { if (this.last && game.held) game.aimAtScreen(...r.toWorld(...this.last)); };
    window.addEventListener('keydown', (e) => this.key(e));
    window.addEventListener('keyup', (e) => { if (this.enabled && e.code === 'KeyE') this.stopClean(); });
  }

  private local(e: PointerEvent): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  private under(e: PointerEvent, x: number, y: number, filter?: (t: Thing) => boolean) {
    return this.r.thingNear(x, y, e.pointerType === 'mouse' ? REACH.mouse : REACH.touch, filter);
  }

  /** Can this thing be taken in hand by dragging it? */
  private movable(t: Thing | null) {
    return !!t && !t.spec.shell && (!t.spec.fixed || this.game.editing);
  }

  private pointerDown(e: PointerEvent) {
    if (!this.enabled) return;
    const [x, y] = this.local(e);
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or already released pointer */ }
    this.pointers.set(e.pointerId, { x, y });
    if (this.pointers.size === 2) {
      // second finger: switch to pan + pinch, forget the tap
      this.cancelPress();
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      return;
    }
    if (e.button === 2) {
      this.game.cancel();
      return;
    }
    const thing = this.game.held ? null : this.under(e, x, y);
    this.down = { x, y, t: performance.now(), thing, button: e.button, dragged: false, longFired: false };
    if (thing?.def.clean && !this.game.editing) this.startClean(thing, x, y);
  }

  private pointerMove(e: PointerEvent) {
    if (!this.enabled) return;
    const [x, y] = this.local(e);
    const prev = this.pointers.get(e.pointerId);
    if (prev) this.pointers.set(e.pointerId, { x, y });
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      this.r.pan(cx - this.pinch.cx, cy - this.pinch.cy);
      if (this.pinch.d > 0) this.r.setZoom(this.r.world.scale.x * (d / this.pinch.d), cx, cy);
      this.pinch = { d, cx, cy };
      return;
    }
    const d = this.down;
    if (d && (e.buttons & 4 || d.button === 1)) {
      // middle mouse: pan
      if (prev) this.r.pan(x - prev.x, y - prev.y);
      return;
    }
    if (d && !d.dragged && Math.hypot(x - d.x, y - d.y) > DRAG_PX) {
      d.dragged = true;
      if (this.cleaning) this.stopClean();
      window.clearTimeout(this.longTimer);
      if (this.movable(d.thing) && !this.game.held) this.game.use(d.thing);
    }
    // dragging the empty floor (finger or mouse) slides the view
    if (d && d.dragged && !this.game.held && prev) {
      this.r.pan(x - prev.x, y - prev.y);
      return;
    }
    const [wx, wy] = this.r.toWorld(x, y);
    if (this.game.held) {
      this.game.aimAtScreen(wx, wy);
      this.r.setHover(null);
      this.last = [x, y];
      const W = this.canvas.clientWidth - this.r.insetRight, H = this.canvas.clientHeight;
      const ex = x < EDGE_PX ? -1 : x > W - EDGE_PX ? 1 : 0, ey = y < EDGE_PX ? -1 : y > H - EDGE_PX ? 1 : 0;
      this.r.edge = ex || ey ? { x: ex, y: ey } : null;
    } else if (e.pointerType === 'mouse') {
      if (this.game.mode === 'keys') this.game.mode = 'pointer';
      const t = this.under(e, x, y, (t) => this.movable(t) || !!t.spec.box || !!t.spec.merchant || t.def.clean);
      this.r.setHover(t?.uid ?? null);
      this.canvas.style.cursor = t ? 'pointer' : 'default';
    }
  }

  private pointerUp(e: PointerEvent, cancelled = false) {
    this.r.edge = null;
    if (!this.enabled) { this.pointers.delete(e.pointerId); return; }
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const d = this.down;
    if (!d || this.pointers.size > 0) return;
    this.down = null;
    window.clearTimeout(this.longTimer);
    const c = this.cleaning;
    if (c && !cancelled && performance.now() >= c.until) this.finishClean();
    const heldLong = !!c && performance.now() - (c.until - LONG_PRESS_MS) > 200;
    this.stopClean();
    if (cancelled || d.longFired || heldLong) return;
    const [x, y] = this.local(e);
    if (d.button !== 0 && e.pointerType === 'mouse') return;
    if (this.game.held) {
      const [wx, wy] = this.r.toWorld(x, y);
      this.game.aimAtScreen(wx, wy);
      this.game.place();
      return;
    }
    if (!d.dragged) this.game.use(this.under(e, x, y));
  }

  private cancelPress() {
    window.clearTimeout(this.longTimer);
    this.stopClean();
    this.down = null;
  }

  // ---------- cleaning (long press) ----------

  startClean(thing: Thing, x: number, y: number) {
    if (this.game.held) return;
    this.cleaning = { thing, until: performance.now() + LONG_PRESS_MS };
    // the ring is only a picture; the clean itself is decided by time, so it works
    // even when animation frames are throttled
    const step = () => {
      const c = this.cleaning;
      if (!c) return;
      this.onCleanProgress(Math.min(1, 1 - (c.until - performance.now()) / LONG_PRESS_MS), x, y);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    window.setTimeout(() => this.finishClean(), LONG_PRESS_MS + 10);
  }

  private finishClean() {
    const c = this.cleaning;
    if (!c || performance.now() < c.until) return;
    this.cleaning = null;
    if (this.down) this.down.longFired = true;
    this.onCleanProgress(null, 0, 0);
    this.game.clean(c.thing);
  }

  stopClean() {
    if (!this.cleaning) return;
    if (performance.now() >= this.cleaning.until) return this.finishClean();
    this.cleaning = null;
    this.onCleanProgress(null, 0, 0);
  }

  // ---------- keyboard and pad ----------

  /** Same actions the on-screen pad sends. */
  action(a: 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'rotate' | 'interact' | 'interactUp' | 'level') {
    const g = this.game;
    const move = (dx: number, dy: number) => { g.moveCursor(dx, dy); this.r.reveal(g.cursor.x, g.cursor.y, g.cursor.z); };
    switch (a) {
      case 'up': return move(0, -1);
      case 'down': return move(0, 1);
      case 'left': return move(-1, 0);
      case 'right': return move(1, 0);
      case 'rotate': g.mode = 'keys'; return g.rotate();
      case 'level': return g.cycleLevel();
      case 'b': return g.cancel();
      case 'a':
        g.mode = 'keys';
        if (g.held) { g.aimAtCursor(); g.place(); return; }
        return g.use(this.thingAtCursor());
      case 'interact': {
        g.mode = 'keys';
        if (g.editing) return;
        const t = this.thingAtCursor((t) => t.def.clean || !!t.spec.box || !!t.spec.merchant);
        if (!t) return;
        if (t.spec.box || t.spec.merchant) return g.use(t);
        const [sx, sy] = this.cursorScreen();
        return this.startClean(t, sx, sy);
      }
      case 'interactUp': return this.stopClean();
    }
  }

  private cursorScreen(): [number, number] {
    const { x, y, z } = this.game.cursor;
    const [wx, wy] = toScreen(x + 0.5, y + 0.5, z);
    const p = this.r.world.toGlobal({ x: wx, y: wy });
    return [p.x, p.y];
  }

  /** Thing under the keyboard cursor: the highest one covering that floor cell. */
  thingAtCursor(filter: (t: Thing) => boolean = () => true): Thing | null {
    const { x, y } = this.game.cursor;
    const hits = this.game.world.things.filter((t) => {
      if (t.spec.shell || !filter(t)) return false;
      const [sx, sy] = t.flip ? [t.def.size[1], t.def.size[0]] : [t.def.size[0], t.def.size[1]];
      return x >= t.x && x < t.x + sx && y >= t.y && y < t.y + sy;
    });
    hits.sort((a, b) => b.z - a.z || Number(a.spec.fixed ?? false) - Number(b.spec.fixed ?? false));
    return hits[0] ?? null;
  }

  private key(e: KeyboardEvent) {
    if (!this.enabled) return;
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes((e.target as HTMLElement)?.tagName)) return;
    const map: Record<string, Parameters<Input['action']>[0]> = {
      ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
      Space: 'a', Enter: 'a', Escape: 'b', KeyR: 'rotate', KeyF: 'level', PageUp: 'level',
    };
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); this.game.undo(); return; }
    if (this.game.editing && (e.code === 'Delete' || e.code === 'Backspace')) { e.preventDefault(); this.game.editRemove(); return; }
    if (e.code === 'KeyE') { if (!e.repeat) this.action('interact'); e.preventDefault(); return; }
    if (e.code === 'KeyW') return this.r.pan(0, 24);
    if (e.code === 'KeyS') return this.r.pan(0, -24);
    if (e.code === 'KeyA') return this.r.pan(24, 0);
    if (e.code === 'KeyD') return this.r.pan(-24, 0);
    if (e.key === '+' || e.key === '=') return this.r.zoomBy(1);
    if (e.key === '-') return this.r.zoomBy(-1);
    const a = map[e.code];
    if (a) { e.preventDefault(); this.action(a); }
  }
}
