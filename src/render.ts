import { Application, Assets, ColorMatrixFilter, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { CELL_H, CELL_W, CELL_Z, toScreen } from './core/iso';
import { carriedPoses, planeOf, sizeOf } from './core/world';
import type { ItemDef, Thing } from './core/types';
import type { Game } from './game';

interface Art {
  tex: Texture;
  w: number;
  h: number;
  alpha: Uint8ClampedArray;
  ax: number;
  ay: number;
}

interface Box3 { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }

const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6];
const DEBUG_GRID = new URLSearchParams(location.search).has('grid');

export class Renderer {
  app!: Application;
  world = new Container();
  things = new Container();
  overlay = new Container();
  private art = new Map<string, Art>();
  private sprites = new Map<number, Sprite>();
  private ghost = new Sprite();
  private riderGhosts = new Container();
  /** front parts (posts, legs) of shelves and desks, drawn again over what is inside them */
  private fronts = new Map<number, { sprite: Sprite; mask: Graphics }>();
  private cursor = new Graphics();
  private hover: number | null = null;
  private blink = new Map<number, number>();
  private glow = new Map<number, number>();
  private bright = new ColorMatrixFilter();
  private ghostBad = new ColorMatrixFilter();
  zoomIndex = 5;
  /** page pixels on the right covered by a panel */
  insetRight = 0;
  /** every frame while a room is shown */
  onFrame: () => void = () => {};
  /** which way the view slides while a held thing is near the edge of the screen */
  edge: { x: number; y: number } | null = null;
  onEdgePan: () => void = () => {};
  /** every frame: where the held thing is drawn on the page, or null when nothing is shown */
  onHeldMoved: (r: { x: number; y: number; w: number; h: number } | null) => void = () => {};

  constructor(private game: Game) {}

  private defs: Record<string, ItemDef> = {};
  private base = '';
  private loading = new Set<string>();

  async init(app: Application, defs: Record<string, ItemDef>, base: string) {
    this.app = app;
    this.defs = defs;
    this.base = base;
    this.bright.brightness(1.35, false);
    this.ghostBad.matrix = [1, 0.2, 0.2, 0, 0.25, 0, 0.4, 0, 0, 0, 0, 0, 0.4, 0, 0, 0, 0, 0, 0.75, 0];
    this.app.stage.addChild(this.world);
    this.world.addChild(this.things, this.overlay);
    this.overlay.addChild(this.cursor, this.ghost, this.riderGhosts);
    this.things.sortableChildren = true;
    this.world.visible = false;

    await this.useRoom();
    this.app.ticker.add(() => this.tick());
    window.addEventListener('resize', () => requestAnimationFrame(() => this.world.visible && this.fit()));
  }

  /** The game moved to another room: forget the old room's sprites and load the new one's art. */
  async useRoom() {
    for (const sp of this.sprites.values()) sp.destroy();
    this.sprites.clear();
    for (const f of this.fronts.values()) { f.sprite.destroy(); f.mask.destroy(); }
    this.fronts.clear();
    this.blink.clear();
    this.glow.clear();
    this.hover = null;
    const ids = [...new Set(this.game.room.specs.map((s) => s.def))];
    await Promise.all(ids.map((id) => this.loadArt(id)));
  }

  /** Load one item's art (purchased items arrive after start-up). */
  async loadArt(id: string) {
    if (this.art.has(id) || this.loading.has(id)) return;
    this.loading.add(id);
    const def = this.defs[id];
    let tex: Texture;
    try {
      tex = await Assets.load<Texture>(`${this.base}${def.at ? `pack/atlas-${def.at[0]}` : `sprites/${id}`}.png`);
    } catch {
      return; // stays in `loading`, so a missing picture is not asked for every frame
    }
    tex.source.scaleMode = 'nearest';
    if (def.at) tex = new Texture({ source: tex.source, frame: new Rectangle(...(def.at.slice(1) as [number, number, number, number])) });
    const w = tex.width, h = tex.height;
    this.art.set(id, { tex, w, h, alpha: readAlpha(tex), ax: (w / 2 + def.ori[0]) / w, ay: (h / 2 + def.ori[1]) / h });
    this.loading.delete(id);
  }

  get visible() { return this.world.visible; }
  set visible(v: boolean) {
    this.world.visible = v;
    // a hidden room draws no more frames: let what follows it on the page (the talk button) go away now
    if (!v) this.onFrame();
  }

  // ---------- camera ----------

  fit() {
    const floor = this.game.world.things.find((t) => t.spec.shell && t.def.size[0] === 0);
    const b = floor ? this.boundsOf(floor) : { x: -200, y: -50, w: 400, h: 300 };
    // on a phone held upright the pad and the held-item card fill the lower part
    const upright = document.body.classList.contains('pad-on') && this.app.screen.width <= 640;
    const W = this.app.screen.width - this.insetRight, H = this.app.screen.height - (upright ? 240 : 0);
    const want = Math.max(0.5, Math.min(6, (W - 30) / b.w, (H - 140) / (b.h + 120)));
    // whole or half steps keep the pixel art crisp
    const z = want >= 2 ? Math.floor(want * 2) / 2 : Math.floor(want * 4) / 4;
    this.zoomIndex = nearestZoom(z);
    this.world.scale.set(z);
    this.world.position.set(Math.round(W / 2 - (b.x + b.w / 2) * z), Math.round(H / 2 + 30 - (b.y + b.h / 2 - 60) * z));
  }

  zoomBy(step: number, cx = this.app.screen.width / 2, cy = this.app.screen.height / 2) {
    // from wherever a pinch or "맞춤" left it to the next step that way
    const now = this.world.scale.x;
    const next = step > 0 ? ZOOMS.find((v) => v > now + 0.01) : [...ZOOMS].reverse().find((v) => v < now - 0.01);
    if (next) this.setZoom(next, cx, cy);
  }

  setZoom(z: number, cx: number, cy: number) {
    const old = this.world.scale.x;
    z = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], z));
    this.world.scale.set(z);
    this.world.x = cx - (cx - this.world.x) * (z / old);
    this.world.y = cy - (cy - this.world.y) * (z / old);
    this.zoomIndex = nearestZoom(z);
  }

  /** Slide the view so that a grid cell is well inside the screen (keyboard and pad play). */
  reveal(x: number, y: number, z: number) {
    const [wx, wy] = toScreen(x + 0.5, y + 0.5, z);
    const p = this.world.toGlobal({ x: wx, y: wy });
    const W = this.app.screen.width - this.insetRight, H = this.app.screen.height;
    const mx = Math.min(90, W / 4), top = Math.min(130, H / 4), bottom = Math.min(190, H / 3);
    this.pan(p.x < mx ? mx - p.x : p.x > W - mx ? W - mx - p.x : 0, p.y < top ? top - p.y : p.y > H - bottom ? H - bottom - p.y : 0);
  }

  /** Where a thing is drawn on the page. */
  pageBox(t: Thing) {
    const b = this.boundsOf(t);
    const p = this.world.toGlobal({ x: b.x, y: b.y });
    const c = this.app.canvas.getBoundingClientRect();
    const s = this.world.scale.x;
    return { x: c.left + p.x, y: c.top + p.y, w: b.w * s, h: b.h * s };
  }

  /** Slide the view while a held thing is at the edge, until the room's own edge shows. */
  private edgePan() {
    const e = this.edge;
    const floor = e && this.game.held && this.game.world.things.find((t) => t.spec.shell && t.def.size[0] === 0);
    if (!e || !floor) return;
    const b = this.pageBox(floor);
    const W = this.app.screen.width - this.insetRight, H = this.app.screen.height;
    const wall = 130 * this.world.scale.x;
    const dx = e.x < 0 && b.x < 40 ? 9 : e.x > 0 && b.x + b.w > W - 40 ? -9 : 0;
    const dy = e.y < 0 && b.y - wall < 80 ? 9 : e.y > 0 && b.y + b.h > H - 100 ? -9 : 0;
    if (!dx && !dy) return;
    this.pan(dx, dy);
    this.onEdgePan();
  }

  pan(dx: number, dy: number) {
    this.world.x += dx;
    this.world.y += dy;
  }

  /** screen pixel → world pixel */
  toWorld(px: number, py: number): [number, number] {
    const p = this.world.toLocal({ x: px, y: py });
    return [p.x, p.y];
  }

  // ---------- effects ----------

  flashHint(uids: number[]) {
    const until = performance.now() + 3000;
    for (const u of uids) this.blink.set(u, until);
  }

  flashGood(uid: number) {
    this.glow.set(uid, performance.now() + 900);
  }

  setHover(uid: number | null) {
    this.hover = uid;
  }

  // ---------- hit testing ----------

  /** The thing under the point, or right beside it: small things are hard to press exactly. */
  thingNear(px: number, py: number, reach: number, filter?: (t: Thing) => boolean): Thing | null {
    const hit = this.thingAt(px, py, filter);
    if (hit) return hit;
    for (const r of [reach / 2, reach]) {
      for (let a = 0; a < 8; a++) {
        const near = this.thingAt(px + r * Math.cos((a * Math.PI) / 4), py + r * Math.sin((a * Math.PI) / 4), filter);
        if (near) return near;
      }
    }
    return null;
  }

  /** Topmost non-shell thing whose sprite has a solid pixel under the screen point. */
  thingAt(px: number, py: number, filter: (t: Thing) => boolean = () => true): Thing | null {
    const order = [...this.things.children].sort((a, b) => b.zIndex - a.zIndex);
    for (const sp of order) {
      const uid = (sp as Sprite & { uid?: number }).uid;
      const t = uid != null ? this.game.world.get(uid) : undefined;
      if (!t || t.spec.shell || !filter(t)) continue;
      const art = this.art.get(t.def.id);
      if (!art) continue;
      const local = sp.toLocal({ x: px, y: py });
      const tx = Math.floor(local.x + art.ax * art.w);
      const ty = Math.floor(local.y + art.ay * art.h);
      if (tx < 0 || ty < 0 || tx >= art.w || ty >= art.h) continue;
      if (art.alpha[ty * art.w + tx] > 40) return t;
    }
    return null;
  }

  // ---------- drawing ----------

  private boundsOf(t: Thing) {
    const art = this.art.get(t.def.id) ?? { w: 16, h: 16, ax: 0.5, ay: 0.5 };
    const [sx, sy] = toScreen(t.x, t.y, t.z);
    const left = t.flip ? sx - (1 - art.ax) * art.w : sx - art.ax * art.w;
    return { x: left, y: sy - art.ay * art.h, w: art.w, h: art.h };
  }

  private sync() {
    const w = this.game.world;
    const alive = new Set(w.things.map((t) => t.uid));
    for (const [uid, sp] of this.sprites) if (!alive.has(uid)) { sp.destroy(); this.sprites.delete(uid); }
    const drawn = w.things.filter((t) => this.art.has(t.def.id));
    for (const t of w.things) if (!this.art.has(t.def.id)) void this.loadArt(t.def.id);
    for (const t of drawn) {
      let sp = this.sprites.get(t.uid);
      const art = this.art.get(t.def.id)!;
      if (!sp) {
        sp = new Sprite(art.tex);
        (sp as Sprite & { uid?: number }).uid = t.uid;
        this.sprites.set(t.uid, sp);
        this.things.addChild(sp);
      }
      sp.anchor.set(art.ax, art.ay);
      sp.scale.x = t.flip ? -1 : 1;
      const [x, y] = toScreen(t.x, t.y, t.z);
      sp.position.set(x, y);
    }
    const order = depthOrder(drawn, (t) => this.boundsOf(t));
    order.forEach((t, i) => { this.sprites.get(t.uid)!.zIndex = i; });
    this.syncFronts(order);
  }

  /**
   * A bookcase's books are drawn after the bookcase, so they would cover its front posts.
   * Like the original's masks, draw the bookcase once more on top of its contents with
   * its open inner spaces cut out, so only the posts and frame come back in front.
   */
  private syncFronts(order: Thing[]) {
    const index = new Map(order.map((t, i) => [t.uid, i]));
    const seen = new Set<number>();
    for (const t of order) {
      const holes = innerBoxes(t);
      if (!holes.length) continue;
      const box = boxOf(t);
      const inside = order.filter((o) => o !== t && !o.spec.shell && within(boxOf(o), box));
      if (!inside.length) continue;
      seen.add(t.uid);
      let f = this.fronts.get(t.uid);
      const art = this.art.get(t.def.id)!;
      if (!f) {
        const mask = new Graphics();
        const sprite = new Sprite(art.tex);
        this.things.addChild(mask, sprite);
        sprite.setMask({ mask, inverse: true });
        f = { sprite, mask };
        this.fronts.set(t.uid, f);
      }
      const base = this.sprites.get(t.uid)!;
      f.sprite.anchor.copyFrom(base.anchor);
      f.sprite.scale.copyFrom(base.scale);
      f.sprite.position.copyFrom(base.position);
      f.sprite.alpha = base.alpha;
      f.mask.clear();
      for (const h of holes) f.mask.poly(hexagon(h)).fill({ color: 0xffffff });
      // after everything inside, before anything in front of the bookcase that overlaps it
      const lo = Math.max(...inside.map((o) => index.get(o.uid)!));
      const rect = this.boundsOf(t);
      const front = order.filter((o) => !inside.includes(o) && o !== t && !o.spec.shell && behind(box, boxOf(o)) && overlap(rect, this.boundsOf(o)));
      const hi = front.length ? Math.min(...front.map((o) => index.get(o.uid)!)) : Infinity;
      f.sprite.zIndex = lo < hi ? lo + 0.5 : hi - 0.5;
      f.mask.zIndex = f.sprite.zIndex;
    }
    for (const [uid, f] of this.fronts) {
      if (seen.has(uid)) continue;
      f.sprite.destroy();
      f.mask.destroy();
      this.fronts.delete(uid);
    }
  }

  private tick() {
    if (!this.world.visible) return;
    this.edgePan();
    this.sync();
    const now = performance.now();
    for (const [uid, sp] of this.sprites) {
      const b = this.blink.get(uid);
      const g = this.glow.get(uid);
      const blinking = b != null && b > now && Math.floor(now / 250) % 2 === 0;
      const glowing = g != null && g > now;
      sp.filters = uid === this.hover || blinking || glowing ? [this.bright] : null;
      sp.alpha = 1;
    }
    // things in front of the held item become see-through so the ghost stays visible
    const g = this.game;
    const held = g.held?.thing;
    const heldArt = held ? this.art.get(held.def.id) : undefined;
    if (held && !heldArt) void this.loadArt(held.def.id);
    this.ghost.visible = !!heldArt && !!g.target;
    if (held && heldArt && g.target) {
      const art = heldArt;
      const p = g.target;
      this.ghost.texture = art.tex;
      this.ghost.anchor.set(art.ax, art.ay);
      this.ghost.scale.x = p.flip ? -1 : 1;
      const [x, y] = toScreen(p.x, p.y, p.z);
      this.ghost.position.set(x, y);
      this.ghost.alpha = p.ok ? 0.95 : 0.8;
      this.ghost.filters = p.ok ? null : [this.ghostBad];
      const gb = { x0: p.x, y0: p.y, z0: p.z, x1: p.x + sizeOf(held.def, p.flip)[0], y1: p.y + sizeOf(held.def, p.flip)[1], z1: p.z + sizeOf(held.def, p.flip)[2] };
      const gs = { x: x - art.ax * art.w, y: y - art.ay * art.h, w: art.w, h: art.h };
      for (const t of g.world.things) {
        if (t.spec.shell || t.def.clean) continue;
        const tb = boxOf(t);
        const sp = this.sprites.get(t.uid);
        if (sp && behind(gb, tb) && overlap(gs, this.boundsOf(t))) {
          sp.alpha = 0.35;
          const f = this.fronts.get(t.uid);
          if (f) f.sprite.alpha = 0.35;
        }
      }
    }
    this.drawRiderGhosts();
    this.reportHeld();
    this.drawCursor();
    this.onFrame();
    if (DEBUG_GRID) this.drawGrid();
  }

  private reportHeld() {
    if (!this.ghost.visible) return this.onHeldMoved(null);
    const b = this.ghost.getBounds();
    const c = this.app.canvas.getBoundingClientRect();
    this.onHeldMoved({ x: c.left + b.x, y: c.top + b.y, w: b.width, h: b.height });
  }

  /** Ghosts of the things riding on the held thing, where they will land. */
  private drawRiderGhosts() {
    const g = this.game;
    this.riderGhosts.removeChildren().forEach((c) => c.destroy());
    const p = g.target;
    if (!g.held || !p || !this.ghost.visible) return;
    for (const k of carriedPoses(g.world.carried, g.world.carriedBaseFlip, p.x, p.y, p.z, p.flip)) {
      const art = this.art.get(k.thing.def.id);
      if (!art) { void this.loadArt(k.thing.def.id); continue; }
      const sp = new Sprite(art.tex);
      sp.anchor.set(art.ax, art.ay);
      sp.scale.x = k.flip ? -1 : 1;
      sp.position.set(...toScreen(k.x, k.y, k.z));
      sp.alpha = this.ghost.alpha;
      sp.filters = this.ghost.filters ? [...this.ghost.filters] : null;
      this.riderGhosts.addChild(sp);
    }
  }

  /** ?grid in the URL: outline every surface, to check art against the grid. */
  private drawGrid() {
    const g = this.cursor;
    for (const s of this.game.world.surfaces()) {
      let pts: [number, number][];
      if (s.plane === 'floor') pts = [toScreen(s.x0, s.y0, s.z0), toScreen(s.x0, s.y1, s.z0), toScreen(s.x1, s.y1, s.z0), toScreen(s.x1, s.y0, s.z0)];
      else if (s.plane === 'wallY') pts = [toScreen(s.x0, s.y0, s.z0), toScreen(s.x0, s.y1, s.z0), toScreen(s.x0, s.y1, s.z1), toScreen(s.x0, s.y0, s.z1)];
      else pts = [toScreen(s.x0, s.y0, s.z0), toScreen(s.x1, s.y0, s.z0), toScreen(s.x1, s.y0, s.z1), toScreen(s.x0, s.y0, s.z1)];
      g.poly(pts.flat()).stroke({ width: 1, color: s.plane === 'floor' ? 0x00e0ff : 0xff40c0, alpha: 0.9 });
    }
  }

  private drawCursor() {
    const g = this.game;
    this.cursor.clear();
    if (g.mode !== 'keys') return;
    let { x, y, z } = g.cursor;
    let w = 1, d = 1;
    const p = g.target;
    if (g.held && p) {
      [w, d] = sizeOf(g.held.thing.def, p.flip);
      if (planeOf(g.held.thing.def, p.flip) !== 'floor') return;
      ({ x, y, z } = p);
    } else {
      // stand the cursor on the highest surface over that cell
      const s = g.world.surfaces().filter((s) => s.plane === 'floor' && x >= s.x0 && x < s.x1 && y >= s.y0 && y < s.y1);
      z = s.length ? Math.max(...s.map((s) => s.z0)) : 2;
    }
    const c = [toScreen(x, y, z), toScreen(x, y + d, z), toScreen(x + w, y + d, z), toScreen(x + w, y, z)];
    const color = p && !p.ok ? 0xff6b6b : 0xfff3a0;
    this.cursor.poly(c.flat()).fill({ color, alpha: 0.35 }).stroke({ width: 1.5, color, alpha: 0.95 });
    if (!g.held) {
      // a bobbing arrow over the cell so the cursor is easy to find
      const [ax, ay] = toScreen(x + 0.5, y + 0.5, z);
      const bob = Math.sin(performance.now() / 180) * 2 - 14;
      this.cursor.poly([ax - 5, ay + bob - 7, ax + 5, ay + bob - 7, ax, ay + bob]).fill({ color: 0xfff3a0 }).stroke({ width: 1, color: 0x4a3426 });
    }
  }
}

function nearestZoom(z: number) {
  let best = 0;
  ZOOMS.forEach((v, k) => { if (Math.abs(v - z) < Math.abs(ZOOMS[best] - z)) best = k; });
  return best;
}

export function readAlpha(tex: Texture): Uint8ClampedArray {
  const src = tex.source.resource as CanvasImageSource;
  const w = tex.width, h = tex.height;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, tex.frame.x, tex.frame.y, w, h, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const a = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
  return a;
}

/** The open spaces inside a thing (between its inner shelves), in world cells. */
function innerBoxes(t: Thing): Box3[] {
  const [, , sz] = t.def.size;
  const out: Box3[] = [];
  const inner = t.def.frames.filter((f) => f.plane === 'floor' && f.pos[2] < sz);
  for (const f of inner) {
    const above = t.def.frames.filter((g) => g.plane === 'floor' && g.pos[2] > f.pos[2]).map((g) => g.pos[2]);
    const top = Math.min(sz, ...above);
    let [fx, fy] = [f.pos[0], f.pos[1]];
    let [wx, wy] = [f.space[0], f.space[1]];
    if (t.flip) { [fx, fy] = [fy, fx]; [wx, wy] = [wy, wx]; }
    out.push({ x0: t.x + fx, y0: t.y + fy, z0: t.z + f.pos[2], x1: t.x + fx + wx, y1: t.y + fy + wy, z1: t.z + top });
  }
  return out;
}

/** Screen outline of a box: its six silhouette corners. */
function hexagon(b: Box3): number[] {
  return [
    toScreen(b.x0, b.y0, b.z1), toScreen(b.x0, b.y1, b.z1), toScreen(b.x0, b.y1, b.z0),
    toScreen(b.x1, b.y1, b.z0), toScreen(b.x1, b.y0, b.z0), toScreen(b.x1, b.y0, b.z1),
  ].flat();
}

function within(a: Box3, b: Box3) {
  return a.x0 >= b.x0 && a.x1 <= b.x1 && a.y0 >= b.y0 && a.y1 <= b.y1 && a.z0 >= b.z0 && a.z1 <= b.z1;
}

function boxOf(t: Thing): Box3 {
  const [sx, sy, sz] = sizeOf(t.def, t.flip);
  return { x0: t.x, y0: t.y, z0: t.z, x1: t.x + sx, y1: t.y + sy, z1: t.z + (t.def.clean ? 0 : sz) };
}

/** a is drawn before b (a is farther from the viewer). */
function behind(a: Box3, b: Box3): boolean {
  if (a.x1 <= b.x0) return true;
  if (b.x1 <= a.x0) return false;
  if (a.y1 <= b.y0) return true;
  if (b.y1 <= a.y0) return false;
  if (a.z1 <= b.z0) return true;
  if (b.z1 <= a.z0) return false;
  // overlapping boxes (a book inside a bookcase): the container first
  const av = (a.x1 - a.x0) * (a.y1 - a.y0) * (a.z1 - a.z0);
  const bv = (b.x1 - b.x0) * (b.y1 - b.y0) * (b.z1 - b.z0);
  return av > bv;
}

function overlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Painter's order: shell first (floor, then walls), then rugs, then a topological sort of the rest. */
function depthOrder(things: Thing[], rect: (t: Thing) => { x: number; y: number; w: number; h: number }): Thing[] {
  const shell = things.filter((t) => t.spec.shell).sort((a, b) => a.def.size[0] - b.def.size[0] || a.uid - b.uid);
  const mats = things.filter((t) => t.spec.mat);
  const rest = things.filter((t) => !t.spec.shell && !t.spec.mat);
  const boxes = rest.map(boxOf);
  const rects = rest.map(rect);
  const n = rest.length;
  const after: number[][] = rest.map(() => []);
  const indeg = new Array(n).fill(0);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (!overlap(rects[i], rects[j])) continue;
      if (behind(boxes[i], boxes[j])) { after[i].push(j); indeg[j]++; }
      else { after[j].push(i); indeg[i]++; }
    }
  const key = (i: number) => boxes[i].x0 + boxes[i].y0 + boxes[i].z0 * 0.5;
  const ready = rest.map((_, i) => i).filter((i) => indeg[i] === 0);
  const out: number[] = [];
  const done = new Array(n).fill(false);
  while (out.length < n) {
    if (ready.length === 0) {
      // cycle: take the farthest remaining thing
      const left = rest.map((_, i) => i).filter((i) => !done[i]).sort((a, b) => key(a) - key(b));
      ready.push(left[0]);
      indeg[left[0]] = 0;
    }
    ready.sort((a, b) => key(a) - key(b));
    const i = ready.shift()!;
    if (done[i]) continue;
    done[i] = true;
    out.push(i);
    for (const j of after[i]) if (--indeg[j] === 0 && !done[j]) ready.push(j);
  }
  return [...shell, ...mats, ...out.map((i) => rest[i])];
}

export { CELL_W, CELL_H, CELL_Z };
