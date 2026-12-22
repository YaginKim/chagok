// Default setups the admin saved from the decorate mode: config/rooms.json in the repository
// (for everyone) and this browser's storage (for this device only, which wins).
import { RAW, updateJson } from '../github';
import type { RoomLayout } from './index';

const PATH = 'config/rooms.json';
const LOCAL_KEY = 'chagok.roomLayouts';

type Layouts = Record<string, RoomLayout>;
interface LayoutFile { version: 1; rooms: Layouts }

let shared: Layouts = {};

export async function loadShared() {
  try {
    const r = await fetch(`${RAW}${PATH}?t=${Date.now()}`, { cache: 'no-store' });
    if (r.ok) shared = ((await r.json()) as LayoutFile).rooms ?? {};
  } catch { /* offline, or nothing saved yet */ }
}

function local(): Layouts {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}'); } catch { return {}; }
}

export const allLayouts = (): Layouts => ({ ...shared, ...local() });
export const hasLocalLayout = (id: string) => !!local()[id];

export function saveLocalLayout(id: string, layout: RoomLayout | null) {
  const l = local();
  if (layout) l[id] = layout;
  else delete l[id];
  localStorage.setItem(LOCAL_KEY, JSON.stringify(l));
}

/** Save one room's setup for every player; null goes back to the one in the code. */
export async function publishLayout(id: string, layout: RoomLayout | null, title: string) {
  const file = await updateJson<LayoutFile>(PATH, (cur) => {
    const rooms = { ...(cur?.rooms ?? {}) };
    if (layout) rooms[id] = layout;
    else delete rooms[id];
    return { version: 1, rooms };
  }, `관리자 꾸미기: ${title} 기본 배치 저장`);
  shared = file.rooms;
  saveLocalLayout(id, null);
}
