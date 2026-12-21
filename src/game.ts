import { World, carriedPoses, sizeOf, type RuleState, type Snapshot } from './core/world';
import type { ItemDef, Placement, Thing, ThingSpec } from './core/types';
import type { RoomDef } from './rooms/room';
import { eul, eun } from './josa';
import type { Sfx } from './audio/sound';

export interface SaveData {
  version: 1;
  room: string;
  snapshot: Snapshot;
  moves: number;
  hints: number;
  cleared: boolean;
  /** purchased decorations added to this room's spec list */
  extraSpecs?: ThingSpec[];
}

export interface Held {
  thing: Thing;
  /** world state before it was picked up, restored on cancel */
  before: Snapshot;
  /** taken out of the bag: goes back there on cancel */
  fromBag?: string;
}

type Events = {
  change: void;
  toast: { text: string; kind?: 'good' | 'info' | 'warn' };
  good: { uid: number };
  hint: { uids: number[] };
  clear: { stars: number };
  save: SaveData;
  /** a purchased item goes back into the bag */
  bag: { def: string };
  sfx: { name: Sfx };
};

/** how many specs each room has before purchased decorations are added */
const baseCount = new WeakMap<RoomDef, number>();

export class Game {
  world: World;
  rules: RuleState[] = [];
  held: Held | null = null;
  target: Placement | null = null;
  flip = false;
  cursor = { x: 12, y: 12, z: 2 };
  level = 0;
  mode: 'pointer' | 'keys' = 'pointer';
  moves = 0;
  hints = 0;
  cleared = false;
  private history: Snapshot[] = [];
  private baseSpecs = 0;
  private handlers: { [K in keyof Events]?: ((d: Events[K]) => void)[] } = {};

  constructor(public room: RoomDef, private defs: Record<string, ItemDef>) {
    this.world = this.build(room);
    this.reset();
  }

  private build(room: RoomDef): World {
    this.room = room;
    // purchased decorations are pushed onto room.specs; remember where the room's own list ends
    if (!baseCount.has(room)) baseCount.set(room, room.specs.length);
    this.baseSpecs = baseCount.get(room)!;
    room.specs.length = this.baseSpecs;
    const w = new World(room.specs, this.defs);
    w.holes = room.holes;
    return w;
  }

  /** Walk into another room: its things as they start (load its save after this). */
  setRoom(room: RoomDef) {
    this.world = this.build(room);
    this.flip = false;
    this.level = 0;
    const [si, , , fz] = room.start[0];
    this.cursor = { x: 8, y: 8, z: fz + (this.defs[room.specs[si].def].frames[0]?.pos[2] ?? 0) };
    this.start();
  }

  on<K extends keyof Events>(k: K, f: (d: Events[K]) => void) {
    (this.handlers[k] ??= [] as never[]).push(f as never);
  }

  private emit<K extends keyof Events>(k: K, d: Events[K]) {
    for (const f of this.handlers[k] ?? []) (f as (d: Events[K]) => void)(d);
  }

  reset() {
    // purchased decorations go back to the bag; the room starts over
    for (const t of this.world.things) if (t.spec.bought) this.emit('bag', { def: t.def.id });
    if (this.held?.thing.spec.bought) this.emit('bag', { def: this.held.thing.def.id });
    this.start();
  }

  private start() {
    this.room.specs.length = this.baseSpecs;
    this.world.carried = [];
    this.world.things = [];
    this.world.nextUid = 1;
    for (const [si, x, y, z, flip, contents] of this.room.start) this.world.add(si, x, y, z, !!flip, contents ? [...contents] : undefined);
    this.world.initialDust = this.world.things.filter((t) => t.def.clean).length;
    this.held = null;
    this.target = null;
    this.history = [];
    this.moves = 0;
    this.hints = 0;
    this.cleared = false;
    this.rules = this.world.evaluate(this.room.rules);
    this.emit('change', undefined);
  }

  load(s: SaveData) {
    if (s.room !== this.room.id) return;
    this.room.specs.length = this.baseSpecs;
    this.room.specs.push(...(s.extraSpecs ?? []));
    this.world.restore(s.snapshot);
    this.moves = s.moves;
    this.hints = s.hints;
    this.cleared = s.cleared;
    this.rules = this.world.evaluate(this.room.rules);
    this.emit('change', undefined);
  }

  saveData(): SaveData {
    // while something is in hand, save the room as it was before picking it up
    const snapshot = this.held ? this.held.before : this.world.snapshot();
    return {
      version: 1, room: this.room.id, snapshot, moves: this.moves, hints: this.hints, cleared: this.cleared,
      extraSpecs: this.room.specs.slice(this.baseSpecs),
    };
  }

  // ---------- actions ----------

  /** Left click / tap / A on a thing with empty hands. */
  use(t: Thing | null) {
    if (this.held || !t) return;
    if (t.def.clean) return this.emit('toast', { text: '먼지는 길게 눌러서 닦아요', kind: 'info' });
    if (t.spec.box) return this.takeFromBox(t);
    if (t.spec.fixed) return this.emit('toast', { text: `${eun(t.spec.name)} 옮길 수 없어요`, kind: 'info' });
    this.pick(t);
  }

  pick(t: Thing) {
    const before = this.world.snapshot();
    // everything resting on it comes along (a bookcase with its books, a bed with its pillow)
    const group = this.world.withDependents(t);
    const riders = group.slice(1);
    for (const o of group) this.world.remove(o);
    this.world.carried = riders.map((o) => ({ thing: o, rel: [o.x - t.x, o.y - t.y, o.z - t.z], flip: o.flip }));
    this.world.carriedBaseFlip = t.flip;
    this.held = { thing: t, before };
    this.emit('sfx', { name: 'pick' });
    if (riders.length) this.emit('toast', { text: `${eul(t.spec.name)} 위에 있던 물건 ${riders.length}개와 함께 들었어요`, kind: 'info' });
    this.flip = t.flip;
    this.target = null;
    this.cursor = { x: t.x + Math.floor(sizeOf(t.def, t.flip)[0] / 2), y: t.y + Math.floor(sizeOf(t.def, t.flip)[1] / 2), z: t.z };
    this.level = 0;
    if (this.mode === 'keys') this.aimAtCursor();
    this.emit('change', undefined);
  }

  takeFromBox(box: Thing) {
    const before = this.world.snapshot();
    const si = box.contents?.shift();
    if (si == null) return;
    const t = this.world.make(si, box.x, box.y, box.z + box.def.size[2]);
    this.world.carried = [];
    if (!box.contents?.length) {
      this.world.remove(box);
      this.emit('toast', { text: '빈 상자는 접어서 치웠어요', kind: 'info' });
    }
    this.held = { thing: t, before };
    this.flip = false;
    this.cursor = { x: box.x, y: box.y + 3, z: box.z };
    this.level = 0;
    if (this.mode === 'keys') this.aimAtCursor();
    this.emit('sfx', { name: 'box' });
    this.emit('toast', { text: `상자에서 ${eul(t.spec.name)} 꺼냈어요`, kind: 'info' });
    this.emit('change', undefined);
  }

  /** Take a purchased item out of the bag into hand. */
  takeFromBag(def: string, name: string) {
    if (this.held) this.cancel();
    if (!this.world.defs[def]) return;
    let si = this.room.specs.findIndex((s, i) => i >= this.baseSpecs && s.def === def);
    if (si < 0) {
      this.room.specs.push({ def, name, tags: ['꾸미기'], bought: true });
      si = this.room.specs.length - 1;
    }
    const before = this.world.snapshot();
    const t = this.world.make(si, this.cursor.x, this.cursor.y, 2);
    this.world.carried = [];
    this.held = { thing: t, before, fromBag: def };
    this.flip = false;
    this.target = null;
    this.level = 0;
    if (this.mode === 'keys') this.aimAtCursor();
    this.emit('toast', { text: `${eul(name)} 꺼냈어요. 놓을 곳을 고르세요.`, kind: 'info' });
    this.emit('change', undefined);
  }

  /** Put the purchased item in hand back into the bag. */
  storeHeld() {
    const h = this.held;
    if (!h || !h.thing.spec.bought) return;
    if (this.world.carried.length) return this.emit('toast', { text: '위에 올려 둔 물건을 먼저 내려 주세요', kind: 'warn' });
    // storing is not undoable, so the item can never be both in the bag and in the room
    this.history = [];
    this.held = null;
    this.target = null;
    this.emit('bag', { def: h.thing.def.id });
    this.emit('toast', { text: `${eul(h.thing.spec.name)} 보관함에 넣었어요`, kind: 'info' });
    this.emit('change', undefined);
    this.emit('save', this.saveData());
  }

  aimAtScreen(sx: number, sy: number) {
    if (!this.held) return;
    this.mode = 'pointer';
    this.target = this.tryTurn((flip) => this.world.placeAtScreen(this.held!.thing, sx, sy, flip));
    this.emit('change', undefined);
  }

  aimAtCursor() {
    if (!this.held) return;
    const c = this.cursor;
    const t = this.held.thing;
    let p = this.tryTurn((flip) => this.world.placeAtCell(t, c.x, c.y, c.z, flip, this.level));
    if (!p.ok && p.surface?.plane === 'floor') {
      // pad play: slide to the nearest free spot on the same surface
      const s = p.surface;
      let best: Placement | null = null;
      for (let r = 1; r <= 3 && !best; r++)
        for (let dx = -r; dx <= r && !best; dx++)
          for (let dy = -r; dy <= r && !best; dy++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            for (const flip of [p.flip, !p.flip]) {
              const q = this.world.check(t, p.x + dx, p.y + dy, p.z, flip, s, [t]);
              if (q.ok) { best = q; break; }
            }
          }
      if (best) { p = best; this.flip = best.flip; }
    }
    this.target = p;
    this.emit('change', undefined);
  }

  /** If the item does not fit as it faces, try it turned the other way (like the original game). */
  private tryTurn(at: (flip: boolean) => Placement): Placement {
    const p = at(this.flip);
    if (p.ok) return p;
    const q = at(!this.flip);
    const same = !!p.surface && !!q.surface && p.surface.owner === q.surface.owner && p.surface.z0 === q.surface.z0 && p.surface.x0 === q.surface.x0 && p.surface.y0 === q.surface.y0;
    if (q.ok && (same || !p.surface)) {
      this.flip = q.flip;
      return q;
    }
    return p;
  }

  /**
   * Arrow keys / pad. dx: right = +1, left = -1. dy: down = +1, up = -1.
   * On the floor the arrows follow the diagonals the player sees:
   * up = up-right (-x), down = down-left (+x), right = down-right (+y), left = up-left (-y).
   * On a wall, left/right slide along the wall and up/down change height.
   */
  moveCursor(dx: number, dy: number) {
    this.mode = 'keys';
    const c = this.cursor;
    const plane = this.held && this.target?.surface ? this.target.surface.plane : 'floor';
    if (plane === 'wallY') {
      c.y += dx;
      c.z -= dy;
    } else if (plane === 'wallX') {
      c.x -= dx;
      c.z -= dy;
    } else {
      c.x += dy;
      c.y += dx;
      this.level = 0;
    }
    c.x = Math.max(-1, Math.min(40, c.x));
    c.y = Math.max(-1, Math.min(40, c.y));
    c.z = Math.max(0, Math.min(30, c.z));
    if (this.held) this.aimAtCursor();
    else this.emit('change', undefined);
  }

  cycleLevel() {
    this.level++;
    this.mode = 'keys';
    this.aimAtCursor();
  }

  /**
   * Turn the held thing a quarter. Things with a back view in the art go round all four sides:
   * front, front mirrored, back, back mirrored. Others just mirror.
   */
  rotate() {
    if (!this.held) return;
    const t = this.held.thing;
    this.emit('sfx', { name: 'turn' });
    const other = this.world.otherSide(t.def);
    if (other && this.flip) {
      t.def = other;
      this.flip = false;
    } else {
      this.flip = !this.flip;
    }
    if (this.mode === 'keys') this.aimAtCursor();
    else this.emit('change', undefined);
  }

  place(): boolean {
    const h = this.held;
    const p = this.target;
    if (!h) return false;
    if (!p || !p.ok) {
      this.emit('sfx', { name: 'bad' });
      this.emit('toast', { text: p?.reason ?? '놓을 곳을 가리켜 주세요', kind: 'warn' });
      return false;
    }
    this.emit('sfx', { name: 'place' });
    const t = h.thing;
    for (const k of carriedPoses(this.world.carried, this.world.carriedBaseFlip, p.x, p.y, p.z, p.flip)) {
      Object.assign(k.thing, { x: k.x, y: k.y, z: k.z, flip: k.flip });
      this.world.things.push(k.thing);
    }
    this.world.carried = [];
    t.x = p.x; t.y = p.y; t.z = p.z; t.flip = p.flip;
    this.world.things.push(t);
    this.history.push(h.before);
    this.held = null;
    this.target = null;
    this.moves++;
    this.afterChange(t);
    return true;
  }

  cancel() {
    if (!this.held) return;
    const fromBag = this.held.fromBag;
    this.world.restore(this.held.before);
    this.world.carried = [];
    this.held = null;
    if (fromBag) this.emit('bag', { def: fromBag });
    this.target = null;
    this.emit('change', undefined);
  }

  clean(t: Thing) {
    if (!t.def.clean || this.held) return;
    this.history.push(this.world.snapshot());
    this.world.remove(t);
    this.moves++;
    this.emit('sfx', { name: 'clean' });
    this.afterChange(null);
  }

  undo() {
    if (this.held) return this.cancel();
    const s = this.history.pop();
    if (!s) return this.emit('toast', { text: '되돌릴 것이 없어요', kind: 'info' });
    // a purchased item that undo takes out of the room goes back to the bag
    const kept = new Set(s.things.map((o) => o.uid));
    for (const t of this.world.things) if (t.spec.bought && !kept.has(t.uid)) this.emit('bag', { def: t.def.id });
    this.world.restore(s);
    this.rules = this.world.evaluate(this.room.rules);
    this.cleared = this.rules.every((r) => r.ok);
    this.emit('change', undefined);
    this.emit('save', this.saveData());
  }

  hint() {
    const r = this.rules.find((r) => !r.ok);
    if (!r) return;
    this.hints++;
    if (r.wrong.length) {
      this.emit('hint', { uids: r.wrong });
      this.emit('toast', { text: `힌트: ${r.rule.title}`, kind: 'info' });
    } else {
      this.emit('toast', { text: `힌트: ${r.rule.title} — 상자 안에 남은 물건이 있어요`, kind: 'info' });
      const box = this.world.things.find((t) => t.spec.box);
      if (box) this.emit('hint', { uids: [box.uid] });
    }
  }

  stars(): number {
    return 1 + (this.hints === 0 ? 1 : 0) + (this.moves <= this.room.par ? 1 : 0);
  }

  private afterChange(t: Thing | null) {
    const prev = new Map(this.rules.map((r) => [r.rule.id, r]));
    this.rules = this.world.evaluate(this.room.rules);
    let said = false;
    for (const r of this.rules) {
      const p = prev.get(r.rule.id)!;
      if (r.ok && !p.ok) {
        this.emit('sfx', { name: 'good' });
        this.emit('toast', { text: `${r.rule.title} 완료! ${r.rule.feedback}`, kind: 'good' });
        said = true;
      }
    }
    if (t) {
      const mine = this.rules.find((r) => r.rule.item && t.spec.tags.includes(r.rule.item));
      if (mine && !mine.wrong.includes(t.uid)) {
        this.emit('good', { uid: t.uid });
        if (!said) this.emit('toast', { text: `제자리! ${mine.rule.feedback}`, kind: 'good' });
      }
    }
    const was = this.cleared;
    this.cleared = this.rules.every((r) => r.ok);
    this.emit('change', undefined);
    if (this.cleared && !was) { this.emit('sfx', { name: 'clear' }); this.emit('clear', { stars: this.stars() }); }
    this.emit('save', this.saveData());
  }
}
