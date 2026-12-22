import { floorPoint, wallXPoint, wallYPoint } from './iso';
import type { ItemDef, Placement, Plane, RuleSpec, Surface, Thing, ThingSpec, Vec3 } from './types';

export interface Rect { x0: number; x1: number; y0: number; y1: number }

export interface Snapshot {
  nextUid: number;
  things: { uid: number; si: number; x: number; y: number; z: number; flip: boolean; contents?: number[]; def?: string }[];
}

export interface RuleState {
  rule: RuleSpec;
  done: number;
  total: number;
  ok: boolean;
  /** uids of placed things that do not satisfy the rule yet */
  wrong: number[];
}

/** Things with this tag disappear when they are put in a bin, in every room. */
export const TRASH = '쓰레기';
export const BIN = '쓰레기통';
/** items that are bins wherever they stand, also when bought in a shop */
const BIN_DEFS = new Set(['903']);

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

export function swapPlane(p: Plane): Plane {
  return p === 'wallX' ? 'wallY' : p === 'wallY' ? 'wallX' : 'floor';
}

/** Size of a thing as placed (mirroring swaps x and y). */
export function sizeOf(def: ItemDef, flip: boolean): Vec3 {
  const [a, b, c] = def.size;
  return flip ? [b, a, c] : [a, b, c];
}

export function planeOf(def: ItemDef, flip: boolean): Plane {
  return flip ? swapPlane(def.plane) : def.plane;
}

/** A thing carried along on top of the held thing, relative to it as it faced when picked up. */
export interface Carried {
  thing: Thing;
  rel: Vec3;
  flip: boolean;
}

/**
 * Where carried things end up when their base lands at (x, y, z) facing `flip`.
 * Turning the base mirrors it across its diagonal, which swaps x and y of
 * everything on it and turns each of them as well.
 */
export function carriedPoses(carried: Carried[], baseFlip0: boolean, x: number, y: number, z: number, flip: boolean) {
  const turned = flip !== baseFlip0;
  return carried.map((c) => ({
    thing: c.thing,
    x: x + (turned ? c.rel[1] : c.rel[0]),
    y: y + (turned ? c.rel[0] : c.rel[1]),
    z: z + c.rel[2],
    flip: turned ? !c.flip : c.flip,
  }));
}

export class World {
  things: Thing[] = [];
  nextUid = 1;
  /** floor areas of the room shell where nothing may stand (stair holes) */
  holes: Rect[] = [];
  /** dust count at the start, for the cleaning rule */
  initialDust = 0;
  /** pieces of trash at the start (boxes included), for counting what was thrown away */
  initialTrash = 0;
  /** things riding on the held thing (checked together with it) */
  carried: Carried[] = [];
  carriedBaseFlip = false;

  constructor(
    public specs: ThingSpec[],
    public defs: Record<string, ItemDef>,
  ) {}

  make(si: number, x = 0, y = 0, z = 0, flip = false, contents?: number[]): Thing {
    const spec = this.specs[si];
    const def = this.defs[spec.def];
    if (!def) throw new Error(`missing item data ${spec.def}`);
    return { uid: this.nextUid++, si, spec, def, x, y, z, flip, contents };
  }

  add(si: number, x: number, y: number, z: number, flip = false, contents?: number[]): Thing {
    const t = this.make(si, x, y, z, flip, contents);
    this.things.push(t);
    return t;
  }

  get(uid: number): Thing | undefined {
    return this.things.find((t) => t.uid === uid);
  }

  remove(t: Thing) {
    this.things = this.things.filter((o) => o !== t);
  }

  // ---------- geometry ----------

  /** Cells a thing fills at a given pose: its box minus the open space above inner floor frames. */
  cellsAt(t: Thing, x: number, y: number, z: number, flip: boolean): Vec3[] {
    if (t.def.clean || t.spec.mat) return [];
    const [sx, sy, sz] = sizeOf(t.def, flip);
    if (sx * sy * sz === 0) return [];
    const open = new Set<string>();
    const inner = t.def.frames.filter((f) => f.plane === 'floor' && f.pos[2] < sz);
    for (const f of inner) {
      const above = t.def.frames
        .filter((g) => g.plane === 'floor' && g.pos[2] > f.pos[2])
        .map((g) => g.pos[2]);
      const top = Math.min(sz, ...above);
      let [fx, fy] = [f.pos[0], f.pos[1]];
      let [wx, wy] = [f.space[0], f.space[1]];
      if (flip) { [fx, fy] = [fy, fx]; [wx, wy] = [wy, wx]; }
      for (let i = fx; i < fx + wx; i++)
        for (let j = fy; j < fy + wy; j++)
          for (let k = f.pos[2]; k < top; k++) open.add(key(i, j, k));
    }
    const cells: Vec3[] = [];
    for (let i = 0; i < sx; i++)
      for (let j = 0; j < sy; j++)
        for (let k = 0; k < sz; k++) if (!open.has(key(i, j, k))) cells.push([x + i, y + j, z + k]);
    return cells;
  }

  /** The thing plus everything resting on it, directly or further up. */
  withDependents(t: Thing): Thing[] {
    const out = [t];
    for (let i = 0; i < out.length; i++) {
      for (const o of this.things) if (!out.includes(o) && this.restingOn(o) === out[i].uid) out.push(o);
    }
    return out;
  }

  occupancy(exclude: Thing[] = []): Map<string, number> {
    const m = new Map<string, number>();
    for (const t of this.things) {
      if (exclude.includes(t)) continue;
      for (const [a, b, c] of this.cellsAt(t, t.x, t.y, t.z, t.flip)) m.set(key(a, b, c), t.uid);
    }
    return m;
  }

  surfacesOf(t: Thing): Surface[] {
    const out: Surface[] = [];
    const frames = t.spec.frames ? t.def.frames.filter((_, i) => t.spec.frames!.includes(i)) : t.def.frames;
    for (const f of frames) {
      let [px, py, pz] = f.pos;
      let [wx, wy, wz] = f.space;
      let plane = f.plane;
      if (t.flip) { [px, py] = [py, px]; [wx, wy] = [wy, wx]; plane = swapPlane(plane); }
      const x0 = t.x + px, y0 = t.y + py, z0 = t.z + pz;
      if (plane === 'floor') out.push({ owner: t.uid, plane, x0, x1: x0 + wx, y0, y1: y0 + wy, z0, z1: z0 });
      else if (plane === 'wallX') out.push({ owner: t.uid, plane, x0, x1: x0 + wx, y0, y1: y0, z0, z1: z0 + wz });
      else out.push({ owner: t.uid, plane, x0, x1: x0, y0, y1: y0 + wy, z0, z1: z0 + wz });
    }
    if (t.spec.mat) {
      const [sx, sy] = sizeOf(t.def, t.flip);
      out.push({ owner: t.uid, plane: 'floor', x0: t.x, x1: t.x + sx, y0: t.y, y1: t.y + sy, z0: t.z, z1: t.z });
    }
    // folded clothes and other stack items take more of the same kind on top
    if (t.def.stack && t.def.frames.length === 0) {
      const [sx, sy, sz] = sizeOf(t.def, t.flip);
      out.push({ owner: t.uid, plane: 'floor', x0: t.x, x1: t.x + sx, y0: t.y, y1: t.y + sy, z0: t.z + sz, z1: t.z + sz, stackOnly: [sx, sy] });
    }
    return out;
  }

  surfaces(exclude: Thing[] = []): Surface[] {
    return this.things.filter((t) => !exclude.includes(t)).flatMap((t) => this.surfacesOf(t));
  }

  /** The uid of the thing whose surface this thing stands on or hangs from. */
  restingOn(t: Thing): number | null {
    const [sx, sy, sz] = sizeOf(t.def, t.flip);
    const plane = planeOf(t.def, t.flip);
    // a rug is level with the floor under it, so rugs are asked first
    for (const o of [...this.things.filter((o) => o.spec.mat), ...this.things.filter((o) => !o.spec.mat)]) {
      if (o === t || (o.spec.mat && t.spec.mat)) continue;
      for (const s of this.surfacesOf(o)) {
        if (s.plane !== plane) continue;
        if (plane === 'floor') {
          if (s.z0 === t.z && t.x >= s.x0 && t.x + sx <= s.x1 && t.y >= s.y0 && t.y + sy <= s.y1) return o.uid;
        } else if (plane === 'wallY') {
          if (s.x0 === t.x && t.y >= s.y0 && t.y + sy <= s.y1 && t.z >= s.z0 && t.z + sz <= s.z1) return o.uid;
        } else if (s.y0 === t.y && t.x >= s.x0 && t.x + sx <= s.x1 && t.z >= s.z0 && t.z + sz <= s.z1) {
          return o.uid;
        }
      }
    }
    return null;
  }

  // ---------- placement ----------

  check(t: Thing, x: number, y: number, z: number, flip: boolean, s: Surface | null, exclude: Thing[]): Placement {
    const p: Placement = { x, y, z, flip, surface: s, ok: false };
    if (!s) return { ...p, reason: '놓을 수 있는 곳이 아니에요' };
    if (planeOf(t.def, flip) !== s.plane) return { ...p, reason: s.plane === 'floor' ? '벽에 거는 물건이에요' : '바닥이나 가구 위에 놓는 물건이에요' };
    const [sx, sy, sz] = sizeOf(t.def, flip);
    if (s.plane === 'floor') {
      if (s.z0 !== z || x < s.x0 || x + sx > s.x1 || y < s.y0 || y + sy > s.y1) return { ...p, reason: '자리가 좁아요' };
      if (s.stackOnly && !(t.def.stack && s.stackOnly[0] === sx && s.stackOnly[1] === sy))
        return { ...p, reason: '같은 종류만 쌓을 수 있어요' };
      const owner = this.get(s.owner);
      if (owner?.spec.shell) {
        for (const h of this.holes)
          if (x < h.x1 && x + sx > h.x0 && y < h.y1 && y + sy > h.y0) return { ...p, reason: '계단 자리예요' };
      }
    } else if (s.plane === 'wallY') {
      if (x !== s.x0 || y < s.y0 || y + sy > s.y1 || z < s.z0 || z + sz > s.z1) return { ...p, reason: '벽에 자리가 없어요' };
    } else if (y !== s.y0 || x < s.x0 || x + sx > s.x1 || z < s.z0 || z + sz > s.z1) {
      return { ...p, reason: '벽에 자리가 없어요' };
    }
    const occ = this.occupancy(exclude);
    for (const [a, b, c] of this.cellsAt(t, x, y, z, flip)) if (occ.has(key(a, b, c))) return { ...p, reason: '다른 물건과 겹쳐요' };
    for (const k of carriedPoses(this.carried, this.carriedBaseFlip, x, y, z, flip)) {
      for (const [a, b, c] of this.cellsAt(k.thing, k.x, k.y, k.z, k.flip)) if (occ.has(key(a, b, c))) return { ...p, reason: '위에 올린 물건이 다른 물건과 겹쳐요' };
    }
    return { ...p, ok: true };
  }

  /**
   * A floor spot for a new thing where it neither touches nor hides behind anything.
   * The view runs along (+x, +y, +z), so the cells on that line must be empty too.
   */
  freeSpot(def: ItemDef, random: () => number = Math.random): Vec3 | null {
    const shell = this.things.find((t) => t.spec.shell && t.def.size[0] === 0);
    const s = shell && this.surfacesOf(shell)[0];
    if (!s) return null;
    const [w, d] = def.size;
    const occ = this.occupancy();
    const dust = this.things.filter((t) => t.def.clean);
    const seen = (x: number, y: number) => {
      for (let i = -1; i <= w; i++) for (let j = -1; j <= d; j++) for (let k = 0; k < 4; k++) if (occ.has(key(x + i, y + j, s.z0 + k))) return false;
      for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) for (let k = 1; k <= 12; k++) for (let v = 0; v <= k; v++) if (occ.has(key(x + i + k, y + j + k, s.z0 + v))) return false;
      return !dust.some((t) => x < t.x + 3 && t.x < x + w + 1 && y < t.y + 3 && t.y < y + d + 1);
    };
    for (let n = 0; n < 600; n++) {
      const x = s.x0 + 1 + Math.floor(random() * (s.x1 - s.x0 - w - 1));
      const y = s.y0 + 1 + Math.floor(random() * (s.y1 - s.y0 - d - 1));
      if (!this.holes.some((h) => x < h.x1 && x + w > h.x0 && y < h.y1 && y + d > h.y0) && seen(x, y)) return [x, y, s.z0];
    }
    return null;
  }

  /** Best placement for a held thing under a screen point (pixels in world space). */
  placeAtScreen(t: Thing, sx: number, sy: number, flip: boolean): Placement {
    const exclude = [t];
    const plane = planeOf(t.def, flip);
    const [wx, wy, wz] = sizeOf(t.def, flip);
    const cands: { p: Placement; dist: number; order: number }[] = [];
    for (const s of this.surfaces(exclude)) {
      if (s.plane !== plane) continue;
      let x: number, y: number, z: number, dist: number, order: number;
      if (plane === 'floor') {
        const [px, py] = floorPoint(sx, sy, s.z0);
        x = clamp(Math.round(px - wx / 2), s.x0, s.x1 - wx);
        y = clamp(Math.round(py - wy / 2), s.y0, s.y1 - wy);
        z = s.z0;
        dist = outside(px, py, s.x0, s.x1, s.y0, s.y1);
        order = s.z0 + (this.get(s.owner)?.spec.mat ? 0.5 : 0);
      } else if (plane === 'wallY') {
        const [py, pz] = wallYPoint(sx, sy, s.x0);
        x = s.x0;
        y = clamp(Math.round(py - wy / 2), s.y0, s.y1 - wy);
        z = clamp(Math.round(pz - wz / 2), s.z0, s.z1 - wz);
        dist = outside(py, pz, s.y0, s.y1, s.z0, s.z1);
        order = -s.x0;
      } else {
        const [px, pz] = wallXPoint(sx, sy, s.y0);
        y = s.y0;
        x = clamp(Math.round(px - wx / 2), s.x0, s.x1 - wx);
        z = clamp(Math.round(pz - wz / 2), s.z0, s.z1 - wz);
        dist = outside(px, pz, s.x0, s.x1, s.z0, s.z1);
        order = -s.y0;
      }
      if (dist > 3) continue;
      cands.push({ p: this.check(t, x, y, z, flip, s, exclude), dist, order });
    }
    if (cands.length === 0) return { x: t.x, y: t.y, z: t.z, flip, surface: null, ok: false, reason: '놓을 수 있는 곳이 아니에요' };
    cands.sort((a, b) => (a.dist === 0) !== (b.dist === 0) ? (a.dist === 0 ? -1 : 1) : b.order - a.order || a.dist - b.dist);
    return (cands.find((c) => c.p.ok && c.dist === 0) ?? cands.find((c) => c.p.ok) ?? cands[0]).p;
  }

  /** Surfaces of a held thing's plane that cover a grid cell, highest first (keyboard / pad play). */
  levelsAt(t: Thing, cx: number, cy: number, flip: boolean): Surface[] {
    const plane = planeOf(t.def, flip);
    return this.surfaces([t])
      .filter((s) => s.plane === plane && (plane !== 'floor' || (cx >= s.x0 && cx < s.x1 && cy >= s.y0 && cy < s.y1)))
      .sort((a, b) => b.z0 - a.z0);
  }

  placeAtCell(t: Thing, cx: number, cy: number, cz: number, flip: boolean, level: number): Placement {
    const [wx, wy, wz] = sizeOf(t.def, flip);
    const levels = this.levelsAt(t, cx, cy, flip);
    const plane = planeOf(t.def, flip);
    if (levels.length === 0) return { x: cx, y: cy, z: t.z, flip, surface: null, ok: false, reason: '놓을 수 있는 곳이 아니에요' };
    if (plane !== 'floor') {
      // walls: pick the wall frame nearest to the cursor
      const s = levels.reduce((best, s) => (wallDist(s, cx, cy, cz) < wallDist(best, cx, cy, cz) ? s : best));
      const x = plane === 'wallY' ? s.x0 : clamp(cx - Math.floor(wx / 2), s.x0, s.x1 - wx);
      const y = plane === 'wallX' ? s.y0 : clamp(cy - Math.floor(wy / 2), s.y0, s.y1 - wy);
      const z = clamp(cz, s.z0, s.z1 - wz);
      return this.check(t, x, y, z, flip, s, [t]);
    }
    const s = levels[((level % levels.length) + levels.length) % levels.length];
    const x = clamp(cx - Math.floor(wx / 2), s.x0, s.x1 - wx);
    const y = clamp(cy - Math.floor(wy / 2), s.y0, s.y1 - wy);
    return this.check(t, x, y, s.z0, flip, s, [t]);
  }

  /** The other side of an item (front ↔ back view), when the art has one. */
  otherSide(def: ItemDef): ItemDef | null {
    if (def.turn && this.defs[def.turn]) return this.defs[def.turn];
    const back = Object.values(this.defs).find((d) => d.turn === def.id);
    return back ?? null;
  }

  // ---------- rules ----------

  restsOnTag(t: Thing, tag: string): boolean {
    let cur: Thing | undefined = t;
    for (let i = 0; i < 12 && cur; i++) {
      const up = this.restingOn(cur);
      if (up == null) return false;
      cur = this.get(up);
      if (cur?.spec.tags.includes(tag)) return true;
    }
    return false;
  }

  isTrash(t: Thing): boolean {
    return t.spec.tags.includes(TRASH);
  }

  isBin(t: Thing): boolean {
    return t.spec.tags.includes(BIN) || BIN_DEFS.has(t.spec.def);
  }

  /** Trash left in the room, still packed in boxes included. */
  trashLeft(): number {
    return this.things.filter((t) => this.isTrash(t)).length
      + this.things.flatMap((t) => t.contents ?? []).filter((si) => this.specs[si].tags.includes(TRASH)).length;
  }

  evaluate(rules: RuleSpec[]): RuleState[] {
    return rules.map((rule) => {
      if (rule.kind === 'clean') {
        const left = this.things.filter((t) => t.def.clean);
        const total = Math.max(this.initialDust, left.length);
        return { rule, total, done: total - left.length, ok: left.length === 0, wrong: left.map((t) => t.uid) };
      }
      if (rule.kind === 'bin') {
        const left = this.trashLeft();
        const total = Math.max(this.initialTrash, left);
        return { rule, total, done: total - left, ok: left === 0, wrong: this.things.filter((t) => this.isTrash(t)).map((t) => t.uid) };
      }
      const tag = rule.item!;
      if (rule.kind === 'unpack') {
        const out = this.things.filter((t) => t.spec.tags.includes(tag)).length;
        const boxes = this.things.filter((t) => t.contents?.some((si) => this.specs[si].tags.includes(tag)));
        const packed = boxes.flatMap((t) => t.contents!).filter((si) => this.specs[si].tags.includes(tag)).length;
        return { rule, total: out + packed, done: out, ok: packed === 0, wrong: boxes.map((t) => t.uid) };
      }
      const placed = this.things.filter((t) => t.spec.tags.includes(tag));
      const inBoxes = this.things.flatMap((t) => t.contents ?? []).filter((si) => this.specs[si].tags.includes(tag)).length;
      const good = placed.filter((t) =>
        rule.kind === 'wall' ? planeOf(t.def, t.flip) !== 'floor' && this.restingOn(t) != null : this.restsOnTag(t, rule.target!),
      );
      const total = placed.length + inBoxes;
      return { rule, total, done: good.length, ok: good.length === total, wrong: placed.filter((t) => !good.includes(t)).map((t) => t.uid) };
    });
  }

  // ---------- save / undo ----------

  snapshot(): Snapshot {
    return {
      nextUid: this.nextUid,
      things: this.things.map((t) => ({
        uid: t.uid, si: t.si, x: t.x, y: t.y, z: t.z, flip: t.flip, contents: t.contents ? [...t.contents] : undefined,
        // turned to its back view
        def: t.def.id !== t.spec.def ? t.def.id : undefined,
      })),
    };
  }

  restore(s: Snapshot) {
    this.nextUid = s.nextUid;
    this.things = s.things.map((o) => {
      const spec = this.specs[o.si];
      const def = (o.def && this.defs[o.def]) || this.defs[spec.def];
      return { uid: o.uid, si: o.si, spec, def, x: o.x, y: o.y, z: o.z, flip: o.flip, contents: o.contents ? [...o.contents] : undefined };
    });
  }
}

function clamp(v: number, lo: number, hi: number) {
  return hi < lo ? lo : Math.max(lo, Math.min(hi, v));
}

function outside(a: number, b: number, a0: number, a1: number, b0: number, b1: number) {
  const da = a < a0 ? a0 - a : a > a1 ? a - a1 : 0;
  const db = b < b0 ? b0 - b : b > b1 ? b - b1 : 0;
  return Math.max(da, db);
}

function wallDist(s: Surface, cx: number, cy: number, cz: number) {
  if (s.plane === 'wallY') return Math.abs(cy - clamp(cy, s.y0, s.y1)) + Math.abs(cz - clamp(cz, s.z0, s.z1)) + Math.abs(cx - s.x0) * 0.1;
  return Math.abs(cx - clamp(cx, s.x0, s.x1)) + Math.abs(cz - clamp(cz, s.z0, s.z1)) + Math.abs(cy - s.y0) * 0.1;
}
