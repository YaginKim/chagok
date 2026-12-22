// Player-wide progress that outlives a single room: money, inventory, where they stand.
import * as store from '../save';
import { START } from './town';
import type { ShopProgress } from './quests';
import type { Shop } from './shops';

export interface GlobalState {
  version: 1;
  money: number;
  /** item data ids the player owns but has not placed */
  inventory: string[];
  player: { x: number; y: number };
  /** rooms whose clear reward has been paid */
  rewarded: Record<string, boolean>;
  /** the merchants' requests */
  quests: Partial<Record<Shop['id'], ShopProgress>>;
  /** purchases left at a lower price, by shop */
  discounts: Partial<Record<Shop['id'], number>>;
}

const KEY = 'global';

export function fresh(): GlobalState {
  return { version: 1, money: 200, inventory: [], player: { ...START }, rewarded: {}, quests: {}, discounts: {} };
}

export async function loadGlobal(): Promise<GlobalState> {
  const s = await store.load<GlobalState>(KEY);
  return s?.version === 1 ? { ...fresh(), ...s } : fresh();
}

export function saveGlobal(s: GlobalState) {
  store.save(KEY, s);
}

export function clearGlobal() {
  return store.clear(KEY);
}

/** Coins for clearing a room the first time. */
export function rewardFor(stars: number) {
  return 100 + 50 * (stars - 1);
}
