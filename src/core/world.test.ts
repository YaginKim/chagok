import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { Game } from '../game';
import { bedroom } from '../rooms/bedroom';
import { classroom } from '../rooms/classroom';
import { library } from '../rooms/library';
import type { ItemDef, Thing } from './types';

const path = 'public/licensed/items.json';
const hasArt = fs.existsSync(path);
const defs: Record<string, ItemDef> = hasArt ? JSON.parse(fs.readFileSync(path, 'utf8')) : {};

/** Pick a thing up and put it on the first valid spot of a target, trying both facings. */
function moveOnto(g: Game, t: Thing, targetTag: string): boolean {
  g.mode = 'keys';
  g.use(t);
  if (!g.held) return false;
  const targets = g.world.things.filter((o) => o.spec.tags.includes(targetTag) || (targetTag === '*wall' && o.spec.tags.includes('벽')));
  for (const s of g.world.surfaces([g.held.thing])) {
    if (!targets.some((o) => o.uid === s.owner) && !g.world.restsOnTag(g.world.get(s.owner)!, targetTag)) continue;
    for (let x = s.x0; x <= Math.max(s.x0, s.x1); x++)
      for (let y = s.y0; y <= Math.max(s.y0, s.y1); y++)
        for (let z = s.z0; z <= Math.max(s.z0, s.z1); z++)
          for (const flip of [false, true]) {
            const p = g.world.check(g.held.thing, x, y, z, flip, s, [g.held.thing]);
            if (p.ok) { g.target = p; return g.place(); }
          }
  }
  g.cancel();
  return false;
}

describe.skipIf(!hasArt)('bedroom', () => {
  it('starts with every rule open', () => {
    const g = new Game(bedroom, defs);
    expect(g.rules.every((r) => !r.ok)).toBe(true);
    expect(g.world.initialDust).toBe(3);
  });

  it('can be tidied completely', () => {
    const g = new Game(bedroom, defs);
    let clear = 0;
    g.on('clear', () => clear++);
    const where: Record<string, string> = { 책: '책장', 옷: '서랍장', 침구: '침대', 공부: '책상', 탁상시계: '협탁', 벽시계: '*wall' };
    // empty the box first
    for (let i = 0; i < 10; i++) {
      const box = g.world.things.find((t) => t.spec.box);
      if (!box) break;
      g.use(box);
      const held = g.held!.thing;
      const tag = Object.keys(where).find((k) => held.spec.tags.includes(k))!;
      expect(tag).toBeTruthy();
      expect(placeHeldOnto(g, where[tag]), `${held.spec.name} → ${where[tag]}`).toBe(true);
    }
    expect(g.world.things.some((t) => t.spec.box)).toBe(false);
    for (const [tag, target] of Object.entries(where)) {
      for (const t of g.world.things.filter((t) => t.spec.tags.includes(tag))) {
        if (target === '*wall' ? g.world.restingOn(t) != null && t.def.plane !== 'floor' && g.rules.find((r) => r.rule.id === 'wallclock')!.ok : g.world.restsOnTag(t, target)) continue;
        expect(moveOnto(g, t, target), `${t.spec.name} → ${target}`).toBe(true);
      }
    }
    for (const d of g.world.things.filter((t) => t.def.clean)) g.clean(d);
    expect(g.rules.filter((r) => !r.ok).map((r) => r.rule.title)).toEqual([]);
    expect(clear).toBe(1);
  });

  it('picking up furniture carries what rests on it', () => {
    const g = new Game(bedroom, defs);
    const shelf = g.world.things.find((t) => t.spec.name === '책장')!;
    const book = g.world.things.find((t) => t.spec.name === '진홍색 책')!;
    expect(moveOnto(g, book, '책장')).toBe(true);
    const placedBook = g.world.things.find((t) => t.uid === book.uid)!;
    const rel = [placedBook.x - shelf.x, placedBook.y - shelf.y, placedBook.z - shelf.z];
    g.use(g.world.things.find((t) => t.uid === shelf.uid)!);
    expect(g.held?.thing.uid).toBe(shelf.uid);
    expect(g.world.carried.map((c) => c.thing.uid)).toEqual([book.uid]);
    // put the bookcase down somewhere else on the floor, facing the same way
    expect(placeHeldOnto(g, '*floor', [shelf.flip])).toBe(true);
    const s2 = g.world.things.find((t) => t.uid === shelf.uid)!;
    const b2 = g.world.things.find((t) => t.uid === book.uid)!;
    expect([b2.x - s2.x, b2.y - s2.y, b2.z - s2.z]).toEqual(rel);
    expect(g.rules.find((r) => r.rule.id === 'books')!.done).toBe(1);
  });

  it('turning furniture turns what rides on it', () => {
    const g = new Game(bedroom, defs);
    const desk = g.world.things.find((t) => t.spec.name === '책상')!;
    const flip0 = desk.flip;
    g.use(desk);
    const riders = g.world.carried.length;
    expect(riders).toBeGreaterThan(0);
    g.flip = !g.flip;
    // find a free floor spot for the turned desk
    const h = g.held!.thing;
    let ok = false;
    for (const s of g.world.surfaces([h]).filter((s) => g.world.get(s.owner)?.spec.shell && s.plane === 'floor'))
      for (let x = s.x0; x < s.x1 && !ok; x++)
        for (let y = s.y0; y < s.y1 && !ok; y++) {
          const p = g.world.check(h, x, y, s.z0, !flip0, s, [h]);
          if (p.ok) { g.target = p; ok = g.place(); }
        }
    expect(ok).toBe(true);
    const d2 = g.world.things.find((t) => t.uid === desk.uid)!;
    expect(d2.flip).toBe(!flip0);
    for (const t of g.world.things.filter((t) => g.world.restingOn(t) === desk.uid)) {
      // still on the desk top, inside its footprint
      const [w, d] = d2.flip ? [d2.def.size[1], d2.def.size[0]] : [d2.def.size[0], d2.def.size[1]];
      expect(t.x >= d2.x && t.y >= d2.y && t.x < d2.x + w && t.y < d2.y + d).toBe(true);
    }
    expect(g.world.things.filter((t) => g.world.restingOn(t) === desk.uid).length).toBe(riders);
  });

  it('undo returns the last move', () => {
    const g = new Game(bedroom, defs);
    const book = g.world.things.find((t) => t.spec.tags.includes('책'))!;
    const before = [book.x, book.y, book.z];
    expect(moveOnto(g, book, '책장')).toBe(true);
    g.undo();
    const again = g.world.things.find((t) => t.uid === book.uid)!;
    expect([again.x, again.y, again.z]).toEqual(before);
  });
});

function placeHeldOnto(g: Game, targetTag: string, flips = [false, true]): boolean {
  const h = g.held!.thing;
  for (const s of g.world.surfaces([h])) {
    const owner = g.world.get(s.owner)!;
    const okOwner = targetTag === '*floor' ? !!owner.spec.shell && s.plane === 'floor'
      : targetTag === '*wall' ? owner.spec.tags.includes('벽') && s.plane !== 'floor'
      : owner.spec.tags.includes(targetTag) || g.world.restsOnTag(owner, targetTag);
    if (!okOwner) continue;
    for (let x = s.x0; x <= Math.max(s.x0, s.x1); x++)
      for (let y = s.y0; y <= Math.max(s.y0, s.y1); y++)
        for (let z = s.z0; z <= Math.max(s.z0, s.z1); z++)
          for (const flip of flips) {
            const p = g.world.check(h, x, y, z, flip, s, [h]);
            if (p.ok) { g.target = p; return g.place(); }
          }
  }
  return false;
}

describe.skipIf(!hasArt || !defs['10195'])('bag', () => {
  it('a bought item can be placed, undone back to the bag, and stored', () => {
    const g = new Game(bedroom, defs);
    const back: string[] = [];
    g.on('bag', ({ def }) => back.push(def));
    g.takeFromBag('10195', '원목 4단 서랍장');
    expect(g.held?.thing.spec.bought).toBe(true);
    expect(placeHeldOnto(g, '*floor')).toBe(true);
    const placed = g.world.things.find((t) => t.def.id === '10195')!;
    expect(placed).toBeTruthy();
    g.undo();
    expect(g.world.things.some((t) => t.def.id === '10195')).toBe(false);
    expect(back).toEqual(['10195']);
    // cancel also returns it
    g.takeFromBag('10195', '원목 4단 서랍장');
    g.cancel();
    expect(back).toEqual(['10195', '10195']);
    // stored after being placed
    g.takeFromBag('10195', '원목 4단 서랍장');
    expect(placeHeldOnto(g, '*floor')).toBe(true);
    g.use(g.world.things.find((t) => t.def.id === '10195')!);
    g.storeHeld();
    expect(back).toEqual(['10195', '10195', '10195']);
    expect(g.world.things.some((t) => t.def.id === '10195')).toBe(false);
  });

  it('purchased specs survive a save and load', () => {
    const g = new Game(bedroom, defs);
    g.takeFromBag('10195', '원목 4단 서랍장');
    expect(placeHeldOnto(g, '*floor')).toBe(true);
    const data = g.saveData();
    const g2 = new Game(bedroom, defs);
    g2.load(JSON.parse(JSON.stringify(data)));
    expect(g2.world.things.find((t) => t.def.id === '10195')?.spec.bought).toBe(true);
  });
});

describe.skipIf(!hasArt || !defs['31204'])('turning', () => {
  it('things with a back view turn through all four sides', () => {
    const g = new Game(bedroom, defs);
    const lamp = g.world.things.find((t) => t.spec.name === '스탠드')!;
    g.use(lamp);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) { seen.push(`${g.held!.thing.def.id}:${g.flip}`); g.rotate(); }
    expect(new Set(seen).size).toBe(4);
    expect(`${g.held!.thing.def.id}:${g.flip}`).toBe(seen[0]);
  });

  it('a turned thing keeps its back view through save and load', () => {
    const g = new Game(bedroom, defs);
    const lamp = g.world.things.find((t) => t.spec.name === '스탠드')!;
    g.use(lamp);
    g.rotate(); g.rotate();
    const back = g.held!.thing.def.id;
    expect(back).not.toBe('188');
    expect(placeHeldOnto(g, '*floor')).toBe(true);
    const g2 = new Game(bedroom, defs);
    g2.load(JSON.parse(JSON.stringify(g.saveData())));
    expect(g2.world.things.find((t) => t.uid === lamp.uid)!.def.id).toBe(back);
    expect(g2.rules.find((r) => r.rule.id === 'study')).toBeTruthy();
  });
});

describe.skipIf(!hasArt || !defs['60400'])('classroom', () => {
  const where: Record<string, string> = { 책: '책장', 학용품: '책상', 지구본: '교탁', 책가방: '사물함', 공: '바구니', 쓰레기: '쓰레기통', 벽걸이: '*wall' };

  it('starts with every rule open and nothing overlapping', () => {
    const g = new Game(classroom, defs);
    expect(g.rules.every((r) => !r.ok)).toBe(true);
    expect(g.world.things.length).toBe(classroom.start.length);
    // every thing in the start list sits where the rules of placement allow
    for (const t of g.world.things.filter((t) => !t.spec.shell)) {
      const rest = g.world.restingOn(t);
      expect(rest, `${t.spec.name} at ${t.x},${t.y},${t.z}`).not.toBeNull();
    }
  });

  it('can be tidied completely', () => {
    const g = new Game(classroom, defs);
    let clear = 0;
    g.on('clear', () => clear++);
    for (let i = 0; i < 10; i++) {
      const box = g.world.things.find((t) => t.spec.box);
      if (!box) break;
      g.use(box);
      const held = g.held!.thing;
      const tag = Object.keys(where).find((k) => held.spec.tags.includes(k))!;
      expect(placeHeldOnto(g, where[tag]), `${held.spec.name} → ${where[tag]}`).toBe(true);
    }
    for (const [tag, target] of Object.entries(where)) {
      if (target === '*wall') continue;
      for (const t of g.world.things.filter((t) => t.spec.tags.includes(tag))) {
        if (g.world.restsOnTag(t, target)) continue;
        expect(moveOnto(g, t, target), `${t.spec.name} → ${target}`).toBe(true);
      }
    }
    for (const d of g.world.things.filter((t) => t.def.clean)) g.clean(d);
    expect(g.rules.filter((r) => !r.ok).map((r) => r.rule.title)).toEqual([]);
    expect(clear).toBe(1);
  });

  it('trash put in the bin is gone, counted, and undo brings it back', () => {
    const g = new Game(classroom, defs);
    const rule = () => g.rules.find((r) => r.rule.id === 'trash')!;
    const count = g.world.things.length;
    const paper = g.world.things.find((t) => t.spec.tags.includes('쓰레기'))!;
    expect(moveOnto(g, paper, '쓰레기통')).toBe(true);
    expect(g.world.get(paper.uid)).toBeUndefined();
    expect([rule().done, rule().total]).toEqual([1, 3]);
    // still counted after saving and loading
    const g2 = new Game(classroom, defs);
    g2.load(JSON.parse(JSON.stringify(g.saveData())));
    expect(g2.rules.find((r) => r.rule.id === 'trash')!.done).toBe(1);
    g.undo();
    expect(g.world.things.length).toBe(count);
    expect(rule().done).toBe(0);
  });

  it('switching rooms keeps each room to its own things', () => {
    const g = new Game(bedroom, defs);
    const bedroomCount = g.world.things.length;
    g.setRoom(classroom);
    expect(g.room.id).toBe('school-classroom');
    expect(g.world.things.length).toBe(classroom.start.length);
    expect(g.rules.map((r) => r.rule.id)).toContain('globe');
    g.setRoom(bedroom);
    expect(g.world.things.length).toBe(bedroomCount);
    expect(bedroom.specs.length).toBe(32);
  });
});

describe.skipIf(!hasArt || !defs['big-library-floor'])('library', () => {
  const start = () => new Game(library, defs);

  it('starts with every rule open and can be tidied completely', () => {
    const g = start();
    expect(g.rules.filter((r) => r.ok).map((r) => r.rule.title)).toEqual([]);
    let clear = 0;
    g.on('clear', () => clear++);
    for (let i = 0; i < 10; i++) {
      const box = g.world.things.find((t) => t.spec.box);
      if (!box) break;
      g.use(box);
      expect(placeHeldOnto(g, '*wall')).toBe(true);
    }
    for (const r of library.rules.filter((r) => r.kind === 'on' || r.kind === 'bin'))
      for (const t of g.world.things.filter((t) => t.spec.tags.includes(r.item!)))
        expect(moveOnto(g, t, r.target ?? '쓰레기통'), `${t.spec.name} → ${r.target}`).toBe(true);
    for (const d of g.world.things.filter((t) => t.def.clean)) g.clean(d);
    expect(g.rules.filter((r) => !r.ok).map((r) => r.rule.title)).toEqual([]);
    expect(clear).toBe(1);
  });

  it('a book on the shelf of another colour does not count', () => {
    const g = start();
    const red = () => g.world.things.find((t) => t.spec.tags.includes('빨간 책'))!;
    const done = () => g.rules.find((r) => r.rule.id === 'red')!.done;
    expect(moveOnto(g, red(), '파란 책장')).toBe(true);
    expect(done()).toBe(0);
    const moved = g.world.things.find((t) => g.world.restsOnTag(t, '파란 책장'))!;
    expect(moveOnto(g, moved, '빨간 책장')).toBe(true);
    expect(done()).toBe(1);
  });

  it('things stand on the rug, and moving the rug takes them along', () => {
    const g = start();
    const [rug, seat] = ['러그', '빈백'].map((k) => g.world.things.find((t) => t.spec.tags.includes(k))!.uid);
    const at = (u: number) => g.world.get(u)!;
    expect(moveOnto(g, at(seat), '러그')).toBe(true);
    expect([at(seat).z, g.world.restingOn(at(seat))]).toEqual([at(rug).z, rug]);
    const from = [at(rug).x, at(rug).y], rel = [at(seat).x - from[0], at(seat).y - from[1]];
    g.use(at(rug));
    const held = g.held!.thing;
    const floor = g.world.surfaces([held]).find((s) => g.world.get(s.owner)!.spec.shell && s.plane === 'floor')!;
    const spot = [...Array(29 * 29).keys()]
      .map((i) => g.world.check(held, i % 29, Math.floor(i / 29), 0, false, floor, [held]))
      .find((p) => p.ok && p.x !== from[0])!;
    g.target = spot;
    expect(g.place()).toBe(true);
    expect([at(rug).x, at(rug).y]).toEqual([spot.x, spot.y]);
    expect([at(seat).x - spot.x, at(seat).y - spot.y]).toEqual(rel);
  });
});
