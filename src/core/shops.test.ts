import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { Game } from '../game';
import { getRoom, setLayouts } from '../rooms';
import { shops, type Shop } from '../world/shops';
import { BUNDLE, bundleOf, nextQuest, priceAt, questRules, questThings } from '../world/quests';
import { sizeOf } from './world';
import type { ItemDef, Thing } from './types';

const path = 'public/licensed/items.json';
const hasArt = fs.existsSync(path);
const defs: Record<string, ItemDef> = hasArt ? JSON.parse(fs.readFileSync(path, 'utf8')) : {};
const ids = Object.keys(shops) as Shop['id'][];

/** Put what is in hand on the first free spot of a surface the owner filter allows. */
function put(g: Game, owner: (t: Thing) => boolean): boolean {
  const h = g.held!.thing;
  for (const s of g.world.surfaces([h]).filter((s) => owner(g.world.get(s.owner)!)))
    for (let x = s.x0; x <= s.x1; x++)
      for (let y = s.y0; y <= s.y1; y++) {
        const p = g.world.check(h, x, y, s.z0, false, s, [h]);
        if (p.ok) { g.target = p; return g.place(); }
      }
  return false;
}
const onFloor = (t: Thing) => !!t.spec.shell;

describe.skipIf(!hasArt || !defs['big-class-floor'])('default setups', () => {
  it.each(['home-bedroom', 'school-classroom', 'school-library', ...ids.map((s) => `shop-${s}`)])('%s: everything stands on something and nothing overlaps', (id) => {
    const g = new Game(getRoom(id), defs);
    const w = g.world;
    const seen = new Map<string, string>();
    for (const t of w.things) {
      if (t.spec.shell) continue;
      expect(w.restingOn(t), `${t.spec.name} at ${t.x},${t.y},${t.z}`).not.toBeNull();
      for (const c of w.cellsAt(t, t.x, t.y, t.z, t.flip)) {
        expect(seen.get(c.join()), `${t.spec.name} at ${c}`).toBeUndefined();
        seen.set(c.join(), t.spec.name);
      }
    }
  });

  it.each(['home-bedroom', 'school-classroom', 'school-library', ...ids.map((s) => `shop-${s}`)])('%s: the floor is 40 by 40', (id) => {
    const g = new Game(getRoom(id), defs);
    expect(g.world.surfacesOf(g.world.things[0])[0]).toMatchObject({ x0: 0, x1: 40, y0: 0, y1: 40, z0: 0 });
  });

  it.each(['home-bedroom', 'school-classroom', 'school-library'])('%s: small things are not hidden behind furniture', (id) => {
    const g = new Game(getRoom(id), defs);
    const w = g.world;
    const occ = w.occupancy();
    for (const t of w.things.filter((t) => !t.spec.shell && !t.spec.tags.includes('침대') && t.def.size[2] <= 2)) {
      // walk from the thing's top towards the viewer
      const [sx, sy, sz] = sizeOf(t.def, t.flip);
      const cx = t.x + Math.floor(sx / 2), cy = t.y + Math.floor(sy / 2), cz = t.z + Math.max(0, sz - 1);
      for (let k = 1; k <= 10; k++) {
        const o = occ.get(`${cx + k},${cy + k},${cz + k}`);
        expect(o === undefined || o === t.uid, `${t.spec.name} is behind ${o && w.get(o)?.spec.name}`).toBe(true);
      }
    }
  });
});

describe.skipIf(!hasArt || !defs['31694'])('shops', () => {
  it.each(ids)('%s: speaking to the merchant opens the talk and the merchant stays put', (shop) => {
    const g = new Game(getRoom(`shop-${shop}`), defs);
    let talks = 0;
    g.on('talk', () => talks++);
    g.use(g.world.things.find((t) => t.spec.merchant)!);
    expect(talks).toBe(1);
    expect(g.held).toBeNull();
    expect(g.rules).toEqual([]);
    expect(g.allDone()).toBe(false);
  });

  it.each(ids)('%s: the cleaning request can be finished, also after saving and loading', (shop) => {
    const q = nextQuest(shop, 0);
    expect(q.kind).toBe('clean');
    let g = new Game(getRoom(`shop-${shop}`), defs);
    expect(g.beginQuest(questRules(q), questThings(shop, q))).toBe(true);
    expect(g.rules.map((r) => r.total)).toEqual([4, 4]);
    const save = JSON.parse(JSON.stringify(g.saveData()));
    g = new Game(getRoom(`shop-${shop}`), defs);
    expect(g.load(save)).toBeNull();
    g.setRules(questRules(q));
    let clear = 0;
    g.on('clear', () => clear++);
    for (const t of g.world.things.filter((t) => t.def.clean)) g.clean(t);
    for (const t of g.world.things.filter((t) => g.isTrash(t))) { g.use(t); expect(put(g, (o) => g.world.isBin(o))).toBe(true); }
    expect(g.allDone()).toBe(true);
    expect(clear).toBe(1);
    g.endQuest();
    expect(g.rules).toEqual([]);
  });

  it.each(ids)('%s: the decorating request can be finished and the next one replaces its decorations', (shop) => {
    const q = nextQuest(shop, 1);
    expect(q.kind).toBe('decorate');
    const g = new Game(getRoom(`shop-${shop}`), defs);
    const count = g.world.things.length;
    g.beginQuest(questRules(q), questThings(shop, q));
    expect(g.rules[0].total).toBe(6);
    for (let i = 0; i < 6; i++) {
      expect(g.allDone()).toBe(false);
      g.use(g.world.things.find((t) => t.spec.box)!);
      expect(put(g, onFloor)).toBe(true);
    }
    expect(g.allDone()).toBe(true);
    g.endQuest();
    expect(g.world.things.length).toBe(count + 6);
    // cleaning keeps the decorations; a new box takes their place
    const clean = nextQuest(shop, 2);
    g.beginQuest(questRules(clean), questThings(shop, clean));
    expect(g.world.things.length).toBe(count + 6 + 8);
    g.beginQuest(questRules(q), questThings(shop, q));
    expect(g.world.things.filter((t) => t.spec.quest && t.def.id !== '10719' && !t.def.clean).length).toBe(0);
  });

  it('rewards: each kind comes round, a bundle is ten things the shop sells, a discount is cheaper', () => {
    for (const s of ids) {
      expect(new Set([0, 1, 2].map((n) => nextQuest(s, n).reward)).size).toBe(3);
      const b = bundleOf(s);
      expect(new Set(b).size).toBe(BUNDLE);
      expect(b.every((d) => shops[s].wares.some((w) => w.def === d))).toBe(true);
      for (const w of shops[s].wares) expect(priceAt(w.price, true)).toBeLessThan(w.price);
    }
  });
});

describe.skipIf(!hasArt || !defs['10195'])('decorate mode', () => {
  it('anything but walls and floor can be moved, added and removed, and becomes the default setup', () => {
    const g = new Game(getRoom('shop-furniture'), defs);
    let saves = 0;
    g.on('save', () => saves++);
    g.setRoom(getRoom('shop-furniture'), true);
    const n = g.world.things.length;
    expect(g.edited).toBe(false);
    g.use(g.world.things[0]);
    expect(g.held).toBeNull();
    // the merchant can be moved but not removed
    g.use(g.world.things.find((t) => t.spec.merchant)!);
    g.editRemove();
    expect(g.held).not.toBeNull();
    expect(put(g, onFloor)).toBe(true);
    g.editTake({ def: '10195', name: '원목 4단 서랍장', tags: ['꾸미기'] });
    expect(put(g, onFloor)).toBe(true);
    expect(g.world.things.length).toBe(n + 1);
    g.use(g.world.things.find((t) => t.spec.name === '캣타워')!);
    g.editRemove();
    expect(g.world.things.length).toBe(n);
    expect(g.editProblems()).toEqual([]);
    expect(saves).toBe(0);

    setLayouts({ 'shop-furniture': JSON.parse(JSON.stringify({ savedAt: 5, ...g.editLayout() })) }, defs);
    const g2 = new Game(getRoom('shop-furniture'), defs);
    expect(g2.room.layout).toBe('e5');
    const key = (t: Thing) => `${t.def.id}:${t.x},${t.y},${t.z},${t.flip}`;
    expect(g2.world.things.map(key).sort()).toEqual(g.world.things.map(key).sort());
    setLayouts({}, defs);
  });

  it('without a bin the room cannot be saved', () => {
    const g = new Game(getRoom('school-classroom'), defs);
    g.setRoom(getRoom('school-classroom'), true);
    g.use(g.world.things.find((t) => t.spec.name === '쓰레기통')!);
    g.editRemove();
    expect(g.editProblems()).toEqual(['쓰레기통이 없어요']);
  });

  it('a saved setup with unknown items is ignored', () => {
    setLayouts({ 'school-classroom': { savedAt: 1, specs: [{ def: 'nope', name: '', tags: [] }], start: [[0, 0, 0, 0]] } }, defs);
    expect(getRoom('school-classroom').layout).toBe('2');
    setLayouts({}, defs);
  });

  it('progress from an older setup gives back what was bought and does not touch the new one', () => {
    const g = new Game(getRoom('school-classroom'), defs);
    g.takeFromBag('10195', '원목 4단 서랍장');
    expect(put(g, onFloor)).toBe(true);
    const save = JSON.parse(JSON.stringify(g.saveData()));
    save.layout = '1';
    const g2 = new Game(getRoom('school-classroom'), defs);
    const n = g2.world.things.length;
    expect(g2.load(save)).toEqual(['10195']);
    expect(g2.world.things.length).toBe(n);
    // saves made before setups had versions have no baseSpecs either
    delete save.layout; delete save.baseSpecs;
    expect(g2.load(save)).toEqual(['10195']);
  });
});
