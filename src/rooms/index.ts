import type { ItemDef, ThingSpec } from '../core/types';
import { bedroom } from './bedroom';
import { classroom } from './classroom';
import { library } from './library';
import type { RoomDef, StartRow } from './room';
import { shopRooms } from './shops';

/** Every room the player can walk into, by id, as it is set up in the code. */
const built: Record<string, RoomDef> = Object.fromEntries([bedroom, classroom, library, ...shopRooms].map((r) => [r.id, r]));

/** A default setup saved from the admin's decorate mode. */
export interface RoomLayout {
  savedAt: number;
  specs: ThingSpec[];
  start: StartRow[];
}

let layouts: Record<string, RoomLayout> = {};

export function setLayouts(l: Record<string, RoomLayout>, defs: Record<string, ItemDef>) {
  layouts = Object.fromEntries(Object.entries(l).filter(([id, v]) => built[id] && usable(v, defs)));
}

/** Skip a saved setup that names items this build does not have. */
function usable(l: RoomLayout, defs: Record<string, ItemDef>) {
  return Array.isArray(l?.specs) && Array.isArray(l.start) && l.start.length > 0 && l.specs.every((s) => defs[s.def])
    && l.start.every((r) => l.specs[r[0]] && (r[5] ?? []).every((i) => l.specs[i]) && (!r[6] || defs[r[6]]));
}

export function hasRoom(id: string) {
  return !!built[id];
}

/** The room as players get it: the admin's setup when there is one, else the one in the code. */
export function getRoom(id: string, original = false): RoomDef {
  const base = built[id];
  const l = original ? undefined : layouts[id];
  if (!l) return { ...base, specs: [...base.specs] };
  return { ...base, specs: structuredClone(l.specs), start: structuredClone(l.start), layout: `e${l.savedAt}` };
}
