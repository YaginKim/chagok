import { World, carriedPoses, sizeOf, type RuleState, type Snapshot } from './core/world';
import type { ItemDef, Placement, RuleSpec, Thing, ThingSpec } from './core/types';
import type { RoomDef, StartRow } from './rooms/room';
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
  /** the default setup this was played on */
  layout?: string;
  /** how many specs the room had before extraSpecs */
  baseSpecs?: number;
  /** dust and trash there were to begin with */
  initial?: { dust: number; trash: number };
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
  /** the player spoke to the shop's merchant */
  talk: { thing: Thing };
};

/** how many specs a room had in saves that do not say so (setup '1') */
const OLD_SPECS: Record<string, number> = { 'home-bedroom': 32, 'school-classroom': 34 };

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
  /** decorate mode: everything but the walls and floor can be moved, nothing is judged or saved */
  editing = false;
  /** the rules in force: the room's own that have something to tidy, or a merchant's request */
  private ruleSpecs: RuleSpec[] = [];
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
  setRoom(room: RoomDef, editing = false) {
    this.editing = editing;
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
    for (const [si, x, y, z, flip, contents, def] of this.room.start) {
      const t = this.world.add(si, x, y, z, !!flip, contents ? [...contents] : undefined);
      if (def && this.defs[def]) t.def = this.defs[def];
    }
    this.world.initialDust = this.world.things.filter((t) => t.def.clean).length;
    this.world.initialTrash = this.world.trashLeft();
    this.held = null;
    this.target = null;
    this.history = [];
    this.moves = 0;
    this.hints = 0;
    this.cleared = false;
    this.ruleSpecs = this.editing ? [] : this.room.rules.filter((r) => this.world.evaluate([r])[0].total > 0);
    this.rules = this.world.evaluate(this.ruleSpecs);
    this.emit('change', undefined);
  }

  /**
   * Take up a saved room. If the default setup changed since, the save no longer fits:
   * the new setup stays and the purchased items that stood in the old one are returned.
   */
  load(s: SaveData): string[] | null {
    if (s.room !== this.room.id) return [];
    if ((s.layout ?? '1') !== (this.room.layout ?? '1')) {
      const extra = s.extraSpecs ?? [];
      // saves from before setups had versions: the room's own list ended right below the extra ones
      const base = s.baseSpecs ?? OLD_SPECS[s.room] ?? Infinity;
      return s.snapshot.things.flatMap((t) => (extra[t.si - base]?.bought ? [t.def ?? extra[t.si - base].def] : []));
    }
    this.room.specs.length = this.baseSpecs;
    this.room.specs.push(...(s.extraSpecs ?? []));
    this.world.restore(s.snapshot);
    // rooms saved before bins emptied themselves may still have trash lying on one
    for (const t of this.world.things.filter((t) => this.isTrash(t))) {
      const under = this.world.restingOn(t);
      if (under != null && this.world.isBin(this.world.get(under)!)) this.world.remove(t);
    }
    this.moves = s.moves;
    this.hints = s.hints;
    this.cleared = s.cleared;
    if (s.initial) { this.world.initialDust = s.initial.dust; this.world.initialTrash = s.initial.trash; }
    this.rules = this.world.evaluate(this.ruleSpecs);
    this.emit('change', undefined);
    return null;
  }

  saveData(): SaveData {
    // while something is in hand, save the room as it was before picking it up
    const snapshot = this.held ? this.held.before : this.world.snapshot();
    return {
      version: 1, room: this.room.id, snapshot, moves: this.moves, hints: this.hints, cleared: this.cleared,
      extraSpecs: this.room.specs.slice(this.baseSpecs), baseSpecs: this.baseSpecs,
      layout: this.room.layout ?? '1', initial: { dust: this.world.initialDust, trash: this.world.initialTrash },
    };
  }

  isTrash(t: Thing): boolean {
    return this.world.isTrash(t);
  }

  // ---------- actions ----------

  /** Left click / tap / A on a thing with empty hands. */
  use(t: Thing | null) {
    if (this.held || !t) return;
    if (this.editing) { if (!t.spec.shell) this.pick(t); return; }
    if (t.spec.merchant) return this.emit('talk', { thing: t });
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
    let si = this.room.specs.findIndex((s, i) => i >= this.baseSpecs && s.bought && s.def === def);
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
    this.save();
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
    const t = h.thing;
    const onto = p.surface && this.world.get(p.surface.owner);
    const thrown = !this.editing && this.isTrash(t) && !!onto && this.world.isBin(onto);
    this.emit('sfx', { name: thrown ? 'clean' : 'place' });
    for (const k of carriedPoses(this.world.carried, this.world.carriedBaseFlip, p.x, p.y, p.z, p.flip)) {
      Object.assign(k.thing, { x: k.x, y: k.y, z: k.z, flip: k.flip });
      this.world.things.push(k.thing);
    }
    this.world.carried = [];
    t.x = p.x; t.y = p.y; t.z = p.z; t.flip = p.flip;
    // trash put in a bin is gone (undo brings it back)
    if (!thrown) this.world.things.push(t);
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
    if (!t.def.clean || this.held || this.editing) return;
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
    this.rules = this.world.evaluate(this.ruleSpecs);
    this.cleared = this.allDone();
    this.emit('change', undefined);
    this.save();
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
    this.rules = this.world.evaluate(this.ruleSpecs);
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
    this.cleared = this.allDone();
    this.emit('change', undefined);
    if (this.cleared && !was) { this.emit('sfx', { name: 'clear' }); this.emit('clear', { stars: this.stars() }); }
    this.save();
  }

  /** Everything asked for is tidy (a room that asks for nothing is never "cleared"). */
  allDone() {
    return this.rules.length > 0 && this.rules.every((r) => r.ok);
  }

  private save() {
    if (!this.editing) this.emit('save', this.saveData());
  }

  // ---------- a merchant's request ----------

  /** Judge the room by these rules from now on (after loading a shop with a request under way). */
  setRules(rules: RuleSpec[]) {
    this.ruleSpecs = rules;
    this.rules = this.world.evaluate(rules);
    this.cleared = this.allDone();
    this.emit('change', undefined);
  }

  /** Put the things of a new request into the room. Returns false when there is no room for them. */
  beginQuest(rules: RuleSpec[], things: { spec: ThingSpec; contents?: ThingSpec[] }[]): boolean {
    this.cancel();
    // a new box of decorations takes the place of the last ones, unless something stands on them
    if (things.some((q) => q.contents)) {
      for (const t of this.world.things.filter((t) => t.spec.quest && !t.def.clean)) if (this.world.withDependents(t).length === 1) this.world.remove(t);
    }
    let put = 0;
    for (const q of things) {
      const at = this.world.freeSpot(this.defs[q.spec.def]);
      if (!at) continue;
      this.world.add(this.specIndex(q.spec), ...at, false, q.contents?.map((c) => this.specIndex(c)));
      put++;
    }
    this.world.initialDust = this.world.things.filter((t) => t.def.clean).length;
    this.world.initialTrash = this.world.trashLeft();
    this.history = [];
    if (put) this.setRules(rules);
    this.save();
    return put > 0;
  }

  endQuest() {
    this.history = [];
    this.setRules([]);
    this.save();
  }

  private specIndex(spec: ThingSpec): number {
    const i = this.room.specs.findIndex((s, i) => i >= this.baseSpecs && s.quest && s.def === spec.def && s.name === spec.name);
    return i >= 0 ? i : this.room.specs.push(spec) - 1;
  }

  // ---------- decorate mode ----------

  /** Take any item at all into hand. */
  editTake(spec: ThingSpec) {
    if (!this.editing || !this.defs[spec.def]) return;
    if (this.held) this.cancel();
    // the same item as one the room already has does the same job (another book is a book to tidy)
    let si = this.room.specs.findIndex((s) => s.def === spec.def && !s.box && !s.shell);
    if (si < 0) si = this.room.specs.push(spec) - 1;
    const before = this.world.snapshot();
    const t = this.world.make(si, this.cursor.x, this.cursor.y, 0);
    this.world.carried = [];
    this.held = { thing: t, before };
    this.flip = false;
    this.target = null;
    this.level = 0;
    this.emit('sfx', { name: 'pick' });
    if (this.mode === 'keys') this.aimAtCursor();
    this.emit('change', undefined);
  }

  /** Take the thing in hand (and what is on it) out of the room. */
  editRemove() {
    if (!this.editing || !this.held) return;
    if ([this.held.thing, ...this.world.carried.map((c) => c.thing)].some((t) => t.spec.merchant)) return this.emit('toast', { text: '가게 주인은 치울 수 없어요', kind: 'warn' });
    this.history.push(this.held.before);
    this.held = null;
    this.target = null;
    this.world.carried = [];
    this.emit('sfx', { name: 'clean' });
    this.emit('change', undefined);
  }

  /** Something was changed since the decorate mode opened. */
  get edited() { return this.editing && this.history.length > 0; }

  /** The room as it stands, as a default setup. */
  editLayout(): { specs: ThingSpec[]; start: StartRow[] } {
    this.cancel();
    const start = this.world.things.map((t): StartRow => t.def.id === t.spec.def
      ? [t.si, t.x, t.y, t.z, t.flip, t.contents ?? null]
      : [t.si, t.x, t.y, t.z, t.flip, t.contents ?? null, t.def.id]);
    return { specs: structuredClone(this.room.specs), start };
  }

  /** What would make the room impossible to finish, in words for the admin. */
  editProblems(): string[] {
    const out: string[] = [];
    const has = (f: (t: Thing) => boolean) => this.world.things.some(f);
    if (this.room.shop && !has((t) => !!t.spec.merchant)) out.push('가게 주인이 없어요');
    if (this.room.shop && !has((t) => this.world.isBin(t))) out.push('쓰레기통이 없어요 (청소 부탁에 필요해요)');
    for (const r of this.room.rules) {
      if (this.world.evaluate([r])[0].total === 0) continue;
      if (r.kind === 'on' && !has((t) => t.spec.tags.includes(r.target!))) out.push(`"${r.title}"에 필요한 ${r.target}이 없어요`);
      if (r.kind === 'bin' && !has((t) => this.world.isBin(t))) out.push('쓰레기통이 없어요');
    }
    return out;
  }
}
