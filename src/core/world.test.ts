import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { Game } from '../game';
import { bedroom } from '../rooms/bedroom';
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

  it('blocks picking up a thing with something on top', () => {
    const g = new Game(bedroom, defs);
    const shirt = g.world.things.find((t) => t.spec.name === '카키색 셔츠')!;
    expect(moveOnto(g, shirt, '서랍장')).toBe(true);
    const other = g.world.things.find((t) => t.spec.name === '하늘색 셔츠')!;
    expect(moveOnto(g, other, '서랍장')).toBe(true);
    g.use(g.world.things.find((t) => t.spec.name === '카키색 셔츠')!);
    expect(g.held).toBeNull();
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

function placeHeldOnto(g: Game, targetTag: string): boolean {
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
          for (const flip of [false, true]) {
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
