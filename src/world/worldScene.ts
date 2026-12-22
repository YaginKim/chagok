import { Application, Assets, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { floorPoint, toScreen } from '../core/iso';
import { readAlpha } from '../render';
import { START, TOWN_SIZE, buildings, decor, isBuilt, roads, type BuildingSpec } from './town';

interface Art { tex: Texture; w: number; h: number; alpha: Uint8ClampedArray; L: number; R: number; B: number; bottom: number }
interface Box { x0: number; y0: number; x1: number; y1: number; z1: number }
interface Obj { sprite: Sprite; box: Box; art: Art; building?: BuildingSpec }

// cells per second
const WALK = 12;
const RUN = 20;
const ZOOMS = [1, 1.5, 2, 2.5, 3];
// the player art faces down-left; mirror it when walking toward screen-right
const PLAYER_FACES_LEFT = true;

export type PadDir = 'up' | 'down' | 'left' | 'right';

/** The walkable town: buildings, player, camera. Knows nothing about rooms or shops. */
export class WorldScene {
  root = new Container();
  private ground = new Graphics();
  private objects = new Container();
  private overlay = new Container();
  private marker = new Graphics();
  private objs: Obj[] = [];
  private blocked = new Uint8Array(TOWN_SIZE * TOWN_SIZE);
  private playerSprite = new Sprite();
  private frames = { front: [] as Texture[], back: [] as Texture[], idleFront: Texture.EMPTY, idleBack: Texture.EMPTY };
  private playerObj!: Obj;
  private keys = new Set<string>();
  private pad: { dir: PadDir; until: number } | null = null;
  private padRun = false;
  private path: [number, number][] = [];
  private enterOnArrive: BuildingSpec | null = null;
  private anim = 0;
  private front = true;
  private faceRight = false;
  private zoomIndex = 1;
  private cam = { x: 0, y: 0 };
  active = false;
  player = { ...START };
  near: BuildingSpec | null = null;
  onNear: (b: BuildingSpec | null) => void = () => {};
  onEnter: (b: BuildingSpec) => void = () => {};
  onMove: (x: number, y: number) => void = () => {};

  constructor(private app: Application) {}

  async init(base: string) {
    this.root.visible = false;
    this.root.addChild(this.ground, this.marker, this.objects, this.overlay);
    this.objects.sortableChildren = true;
    this.app.stage.addChildAt(this.root, 0);

    const load = async (url: string) => {
      const tex = await Assets.load<Texture>(url);
      tex.source.scaleMode = 'nearest';
      return tex;
    };
    const arts = new Map<string, Art>();
    const ids = [...new Set([...buildings.map((b) => b.def), ...decor.map((d) => d.def)])];
    await Promise.all(ids.map(async (id) => arts.set(id, measure(await load(`${base}sprites/${id}.png`)))));
    const pf = async (a: number, n: number) => Promise.all(Array.from({ length: n }, (_, i) => load(`${base}player/${a}_${i}.png`)));
    this.frames.front = await pf(5, 11);
    this.frames.back = await pf(7, 11);
    this.frames.idleFront = (await pf(1, 1))[0];
    this.frames.idleBack = (await pf(4, 1))[0];

    this.drawGround();
    for (const b of buildings) this.addObj(arts.get(b.def)!, b.x, b.y, b);
    for (const d of decor) this.addObj(arts.get(d.def)!, d.x, d.y);
    for (const o of this.objs) {
      for (let x = o.box.x0; x < o.box.x1; x++)
        for (let y = o.box.y0; y < o.box.y1; y++) if (x >= 0 && y >= 0 && x < TOWN_SIZE && y < TOWN_SIZE) this.blocked[y * TOWN_SIZE + x] = 1;
    }
    for (const b of buildings) this.addLabel(b);

    this.playerSprite.anchor.set(0.5, 0.92);
    this.playerSprite.texture = this.frames.idleFront;
    this.objects.addChild(this.playerSprite);
    this.playerObj = { sprite: this.playerSprite, box: { x0: 0, y0: 0, x1: 0, y1: 0, z1: 3 }, art: undefined as unknown as Art };

    const canvas = this.app.canvas;
    canvas.addEventListener('pointerdown', (e) => this.pointer(e));
    canvas.addEventListener('wheel', (e) => { if (this.active) { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1 : -1); } }, { passive: false });
    window.addEventListener('keydown', (e) => this.keyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    this.app.ticker.add((t) => this.tick(t.deltaMS / 1000));
  }

  show(at?: { x: number; y: number }) {
    if (at) this.player = { ...at };
    this.active = true;
    this.root.visible = true;
    this.keys.clear();
    this.path = [];
    this.enterOnArrive = null;
    this.snapCamera();
  }

  hide() {
    this.active = false;
    this.root.visible = false;
    this.keys.clear();
  }

  /** Where a building's door is, one step outside its front face. */
  doorOf(b: BuildingSpec): { x: number; y: number } {
    const o = this.objs.find((o) => o.building === b)!;
    const t = b.doorAt ?? 0.5;
    if (b.door === 'y') return { x: o.box.x0 + (o.box.x1 - o.box.x0) * t, y: o.box.y1 + 0.7 };
    return { x: o.box.x1 + 0.7, y: o.box.y0 + (o.box.y1 - o.box.y0) * t };
  }

  // ---------- input ----------

  /** On-screen pad and the shared A button. */
  action(a: string) {
    if (a === 'runUp') { this.padRun = false; return; }
    if (!this.active) return;
    if (a === 'run') { this.padRun = true; return; }
    if (a === 'up' || a === 'down' || a === 'left' || a === 'right') {
      this.pad = { dir: a, until: performance.now() + 200 };
      this.path = [];
      this.enterOnArrive = null;
    } else if (a === 'a' || a === 'interact') {
      if (this.near) this.onEnter(this.near);
    }
  }

  zoom(step: number) {
    this.zoomIndex = Math.max(0, Math.min(ZOOMS.length - 1, this.zoomIndex + step));
    this.snapCamera();
  }

  private keyDown(e: KeyboardEvent) {
    if (!this.active || ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes((e.target as HTMLElement)?.tagName)) return;
    const move = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];
    if (move.includes(e.code)) {
      e.preventDefault();
      this.keys.add(e.code);
      this.path = [];
      this.enterOnArrive = null;
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.keys.add(e.code);
    } else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE') {
      e.preventDefault();
      if (this.near) this.onEnter(this.near);
    } else if (e.key === '+' || e.key === '=') this.zoom(1);
    else if (e.key === '-') this.zoom(-1);
  }

  private pointer(e: PointerEvent) {
    if (!this.active || e.button !== 0) return;
    const rect = this.app.canvas.getBoundingClientRect();
    const p = this.root.toLocal({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    const hit = this.buildingAt(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) {
      const d = this.doorOf(hit);
      if (Math.hypot(d.x - this.player.x, d.y - this.player.y) < 1.8) return this.onEnter(hit);
      this.walkTo(d.x, d.y);
      this.enterOnArrive = hit;
      return;
    }
    const [fx, fy] = floorPoint(p.x, p.y, 0);
    this.walkTo(fx, fy);
    this.enterOnArrive = null;
  }

  private buildingAt(px: number, py: number): BuildingSpec | null {
    const order = [...this.objs].filter((o) => o.building).sort((a, b) => b.sprite.zIndex - a.sprite.zIndex);
    for (const o of order) {
      const l = o.sprite.toLocal({ x: px, y: py });
      const tx = Math.floor(l.x + o.sprite.anchor.x * o.art.w);
      const ty = Math.floor(l.y + o.sprite.anchor.y * o.art.h);
      if (tx >= 0 && ty >= 0 && tx < o.art.w && ty < o.art.h && o.art.alpha[ty * o.art.w + tx] > 40) return o.building!;
    }
    return null;
  }

  // ---------- movement ----------

  private walkTo(tx: number, ty: number) {
    const goal = this.nearestFree(Math.floor(tx), Math.floor(ty));
    if (!goal) return;
    const path = findPath(this.blocked, [Math.floor(this.player.x), Math.floor(this.player.y)], goal);
    this.path = path.map(([x, y]) => [x + 0.5, y + 0.5]);
    if (this.path.length) {
      // finish exactly on the clicked point when it is free
      this.path[this.path.length - 1] = this.free(tx, ty) ? [tx, ty] : this.path[this.path.length - 1];
    }
    this.drawMarker(tx, ty);
  }

  private nearestFree(x: number, y: number): [number, number] | null {
    for (let r = 0; r < 6; r++)
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && this.free(x + dx + 0.5, y + dy + 0.5)) return [x + dx, y + dy];
    return null;
  }

  private free(x: number, y: number): boolean {
    const cx = Math.floor(x), cy = Math.floor(y);
    if (cx < 1 || cy < 1 || cx >= TOWN_SIZE - 1 || cy >= TOWN_SIZE - 1) return false;
    return !this.blocked[cy * TOWN_SIZE + cx];
  }

  /** Move this far in this direction, sliding along whatever is in the way. */
  private step(dx: number, dy: number, dist: number) {
    const len = Math.hypot(dx, dy);
    const nx = this.player.x + (dx / len) * dist;
    const ny = this.player.y + (dy / len) * dist;
    if (this.free(nx, this.player.y)) this.player.x = nx;
    if (this.free(this.player.x, ny)) this.player.y = ny;
  }

  private tick(dt: number) {
    if (!this.active) return;
    dt = Math.min(dt, 0.05);
    let sx = 0, sy = 0;
    const k = this.keys;
    if (k.has('ArrowUp') || k.has('KeyW')) sy -= 1;
    if (k.has('ArrowDown') || k.has('KeyS')) sy += 1;
    if (k.has('ArrowLeft') || k.has('KeyA')) sx -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) sx += 1;
    if (this.pad && this.pad.until > performance.now()) {
      if (this.pad.dir === 'up') sy -= 1;
      if (this.pad.dir === 'down') sy += 1;
      if (this.pad.dir === 'left') sx -= 1;
      if (this.pad.dir === 'right') sx += 1;
    }
    // screen direction → grid direction (up = -x -y, right = -x +y)
    let wx = sy - sx, wy = sy + sx;
    const running = this.padRun || k.has('ShiftLeft') || k.has('ShiftRight');
    let left = (running ? RUN : WALK) * dt;
    let arrived = false;
    if (wx || wy) this.step(wx, wy, left);
    else {
      // follow the path for the whole step, past its points: stopping at each one would slow the walk
      while (left > 0 && this.path.length) {
        const dx = this.path[0][0] - this.player.x, dy = this.path[0][1] - this.player.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.001) { wx = dx; wy = dy; this.step(dx, dy, Math.min(left, d)); }
        if (d <= left) { this.path.shift(); arrived = !this.path.length; }
        left -= d;
      }
    }
    const moving = !!(wx || wy);
    if (moving) {
      this.front = wx + wy > 0.01 ? true : wx + wy < -0.01 ? false : this.front;
      const screenX = wy - wx;
      if (Math.abs(screenX) > 0.01) this.faceRight = screenX > 0;
      this.anim += dt * (running ? 26 : 18);
      this.onMove(this.player.x, this.player.y);
    }
    if (arrived) {
      this.marker.clear();
      if (this.enterOnArrive) { const b = this.enterOnArrive; this.enterOnArrive = null; this.updateNear(); if (this.near === b) this.onEnter(b); }
    }
    const set = this.front ? this.frames.front : this.frames.back;
    this.playerSprite.texture = moving ? set[Math.floor(this.anim) % set.length] : this.front ? this.frames.idleFront : this.frames.idleBack;
    this.playerSprite.scale.x = (this.faceRight === PLAYER_FACES_LEFT) ? -1 : 1;
    const [px, py] = toScreen(this.player.x, this.player.y, 0);
    this.playerSprite.position.set(Math.round(px), Math.round(py));
    this.playerObj.box = { x0: this.player.x - 0.3, y0: this.player.y - 0.3, x1: this.player.x + 0.3, y1: this.player.y + 0.3, z1: 3 };
    this.sortDepth();
    this.seeThrough();
    this.updateNear();
    this.followCamera(dt);
  }

  /** Anything drawn in front of the player that covers them turns see-through (like the original). */
  private seeThrough() {
    const p = this.playerSprite.getBounds();
    for (const o of this.objs) {
      const b = o.sprite.getBounds();
      const covers = o.sprite.zIndex > this.playerSprite.zIndex && b.x < p.x + p.width && p.x < b.x + b.width && b.y < p.y + p.height && p.y < b.y + b.height;
      const want = covers ? 0.45 : 1;
      o.sprite.alpha += (want - o.sprite.alpha) * 0.25;
    }
  }

  private updateNear() {
    let best: BuildingSpec | null = null, bd = 1.8;
    for (const b of buildings) {
      const d = this.doorOf(b);
      const dist = Math.hypot(d.x - this.player.x, d.y - this.player.y);
      if (dist < bd) { bd = dist; best = b; }
    }
    if (best !== this.near) { this.near = best; this.onNear(best); }
  }

  private followCamera(dt: number) {
    const z = ZOOMS[this.zoomIndex];
    const [px, py] = toScreen(this.player.x, this.player.y, 0);
    const tx = this.app.screen.width / 2 - px * z;
    const ty = this.app.screen.height / 2 + 40 - py * z;
    const a = 1 - Math.exp(-dt * 8);
    this.cam.x += (tx - this.cam.x) * a;
    this.cam.y += (ty - this.cam.y) * a;
    this.root.scale.set(z);
    this.root.position.set(Math.round(this.cam.x), Math.round(this.cam.y));
  }

  private snapCamera() {
    const z = ZOOMS[this.zoomIndex];
    const [px, py] = toScreen(this.player.x, this.player.y, 0);
    this.cam = { x: this.app.screen.width / 2 - px * z, y: this.app.screen.height / 2 + 40 - py * z };
    this.root.scale.set(z);
    this.root.position.set(Math.round(this.cam.x), Math.round(this.cam.y));
  }

  // ---------- drawing ----------

  private addObj(art: Art, x: number, y: number, building?: BuildingSpec) {
    // footprint from the art: left and right tips and the bottom tip of the base diamond
    const Y = Math.max(1, Math.round((art.B - art.L) / 8));
    const X = Math.max(1, Math.round((art.R - art.B) / 8));
    const sp = new Sprite(art.tex);
    sp.anchor.set((art.B + 0.5) / art.w, (art.bottom + 1) / art.h);
    const [sx, sy] = toScreen(x + X, y + Y, 0);
    sp.position.set(sx, sy);
    this.objects.addChild(sp);
    this.objs.push({ sprite: sp, art, building, box: { x0: x, y0: y, x1: x + X, y1: y + Y, z1: art.h / 9 } });
  }

  private addLabel(b: BuildingSpec) {
    const o = this.objs.find((o) => o.building === b)!;
    const top = o.sprite.y - o.sprite.anchor.y * o.art.h;
    const cx = o.sprite.x - o.sprite.anchor.x * o.art.w + o.art.w / 2;
    const text = new Text({
      text: isBuilt(b) ? b.name : `${b.name} · 준비 중`,
      style: { fontFamily: 'Jua, Gowun Dodum, sans-serif', fontSize: 9, fill: isBuilt(b) ? '#fff6e5' : '#e7dcc8', stroke: { color: '#4a3426', width: 3 } },
      resolution: 6,
    });
    text.anchor.set(0.5, 1);
    text.position.set(Math.round(cx), Math.round(top - 2));
    const door = this.doorOf(b);
    const [dx, dy] = toScreen(door.x, door.y, 0);
    const pin = new Graphics().poly([dx - 4, dy - 12, dx + 4, dy - 12, dx, dy - 6]).fill({ color: isBuilt(b) ? 0xf3b33d : 0xb7ad9e }).stroke({ width: 1, color: 0x4a3426 });
    this.overlay.addChild(pin, text);
  }

  private drawMarker(x: number, y: number) {
    const m = this.marker;
    m.clear();
    const c = [toScreen(x - 0.6, y - 0.6, 0), toScreen(x - 0.6, y + 0.6, 0), toScreen(x + 0.6, y + 0.6, 0), toScreen(x + 0.6, y - 0.6, 0)];
    m.poly(c.flat()).stroke({ width: 1.5, color: 0xfff3a0, alpha: 0.9 });
  }

  private drawGround() {
    const g = this.ground;
    const N = TOWN_SIZE;
    const quad = (x0: number, y0: number, x1: number, y1: number) => [toScreen(x0, y0, 0), toScreen(x0, y1, 0), toScreen(x1, y1, 0), toScreen(x1, y0, 0)].flat();
    g.poly(quad(0, 0, N, N)).fill({ color: 0x86a65a });
    // grass texture: a few darker and lighter tufts, the same every time
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * N, y = rnd() * N;
      const [sx, sy] = toScreen(x, y, 0);
      g.rect(Math.round(sx), Math.round(sy), 2, 1).fill({ color: rnd() < 0.5 ? 0x77984f : 0x97b868 });
    }
    for (const r of roads) {
      g.poly(quad(r.x0, r.y0, r.x1, r.y1)).fill({ color: 0xcdb892 }).stroke({ width: 1, color: 0xa8916c });
      for (let x = r.x0; x < r.x1; x += 2)
        for (let y = r.y0; y < r.y1; y += 2) {
          const [sx, sy] = toScreen(x + 1, y + 1, 0);
          if (((x + y) / 2) % 3 === 0) g.rect(Math.round(sx), Math.round(sy), 2, 1).fill({ color: 0xbda680 });
        }
    }
    // a small paved square in the middle of town
    g.poly(quad(52, 44, 62, 54)).fill({ color: 0xd8c4a0 }).stroke({ width: 1, color: 0xa8916c });
    // edge of the world
    const [ax, ay] = toScreen(0, N, 0), [bx, by] = toScreen(N, N, 0), [cx, cy] = toScreen(N, 0, 0);
    g.poly([ax, ay, bx, by, bx, by + 14, ax, ay + 14]).fill({ color: 0x5d4a3a });
    g.poly([bx, by, cx, cy, cx, cy + 14, bx, by + 14]).fill({ color: 0x4a3a2e });
  }

  private sortDepth() {
    const list = [...this.objs, this.playerObj];
    const n = list.length;
    const before = (a: Box, b: Box) => {
      if (a.x1 <= b.x0) return true;
      if (b.x1 <= a.x0) return false;
      if (a.y1 <= b.y0) return true;
      if (b.y1 <= a.y0) return false;
      return a.x0 + a.y0 < b.x0 + b.y0;
    };
    const indeg = new Array(n).fill(0);
    const next: number[][] = list.map(() => []);
    const rects = list.map((o) => o.sprite.getBounds());
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = rects[i], b = rects[j];
        if (a.x > b.x + b.width || b.x > a.x + a.width || a.y > b.y + b.height || b.y > a.y + a.height) continue;
        if (before(list[i].box, list[j].box)) { next[i].push(j); indeg[j]++; } else { next[j].push(i); indeg[i]++; }
      }
    const key = (i: number) => list[i].box.x1 + list[i].box.y1;
    const ready = list.map((_, i) => i).filter((i) => indeg[i] === 0);
    const done = new Array(n).fill(false);
    let z = 0;
    while (z < n) {
      if (!ready.length) { const left = list.map((_, i) => i).filter((i) => !done[i]).sort((a, b) => key(a) - key(b)); ready.push(left[0]); }
      ready.sort((a, b) => key(a) - key(b));
      const i = ready.shift()!;
      if (done[i]) continue;
      done[i] = true;
      list[i].sprite.zIndex = z++;
      for (const j of next[i]) if (--indeg[j] === 0 && !done[j]) ready.push(j);
    }
  }
}

function measure(tex: Texture): Art {
  const alpha = readAlpha(tex);
  const w = tex.width, h = tex.height;
  let L = w, R = 0, bottom = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (alpha[y * w + x] > 40) { if (x < L) L = x; if (x > R) R = x; if (y > bottom) bottom = y; }
  // bottom tip: the middle of the solid pixels in the lowest two rows
  const cols: number[] = [];
  for (let y = Math.max(0, bottom - 1); y <= bottom; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 40) cols.push(x);
  const B = cols.length ? (Math.min(...cols) + Math.max(...cols)) / 2 : w / 2;
  return { tex, w, h, alpha, L, R, B, bottom };
}

/** A* over the town grid, 8 directions, no corner cutting. */
function findPath(blocked: Uint8Array, from: [number, number], to: [number, number]): [number, number][] {
  const N = TOWN_SIZE;
  const idx = (x: number, y: number) => y * N + x;
  const start = idx(...from), goal = idx(...to);
  if (start === goal) return [to];
  const g = new Float32Array(N * N).fill(Infinity);
  const came = new Int32Array(N * N).fill(-1);
  const open: number[] = [start];
  const f = new Float32Array(N * N).fill(Infinity);
  const h = (i: number) => Math.hypot((i % N) - to[0], Math.floor(i / N) - to[1]);
  g[start] = 0; f[start] = h(start);
  const closed = new Uint8Array(N * N);
  let guard = 0;
  while (open.length && guard++ < 20000) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (f[open[k]] < f[open[bi]]) bi = k;
    const cur = open.splice(bi, 1)[0];
    if (cur === goal) break;
    closed[cur] = 1;
    const cx = cur % N, cy = Math.floor(cur / N);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 1 || ny < 1 || nx >= N - 1 || ny >= N - 1) continue;
        const ni = idx(nx, ny);
        if (blocked[ni] || closed[ni]) continue;
        if (dx && dy && (blocked[idx(cx + dx, cy)] || blocked[idx(cx, cy + dy)])) continue;
        const ng = g[cur] + (dx && dy ? 1.414 : 1);
        if (ng < g[ni]) {
          g[ni] = ng; f[ni] = ng + h(ni); came[ni] = cur;
          if (!open.includes(ni)) open.push(ni);
        }
      }
  }
  if (came[goal] === -1) return [];
  const out: [number, number][] = [];
  for (let i = goal; i !== start; i = came[i]) out.push([i % N, Math.floor(i / N)]);
  return out.reverse();
}
