import type { RuleSpec, ThingSpec } from '../core/types';
import type { Rect } from '../core/world';
import type { Shop } from '../world/shops';

/** spec index, x, y, z, flip, box contents, item shown instead of the spec's (its back view) */
export type StartRow = [number, number, number, number, boolean?, (number[] | null)?, string?];

export interface RoomDef {
  id: string;
  title: string;
  place: string;
  specs: ThingSpec[];
  start: StartRow[];
  holes: Rect[];
  rules: RuleSpec[];
  /** moves needed for the third star */
  par: number;
  /** changes when the default setup changes, so progress saved on the old setup is not loaded onto it */
  layout?: string;
  /** a shop: its merchant sells this shop's goods */
  shop?: Shop['id'];
}

export const S = (def: string, name: string, tags: string[], extra: Partial<ThingSpec> = {}): ThingSpec => ({ def, name, tags, ...extra });

/** Floor and walls of a 40×40 room (made by scripts/make-big-rooms.py). They are always specs 0 to 2. */
export function bigShell(kind: 'home' | 'class' | 'library' | 'furniture' | 'books' | 'grocery'): { specs: ThingSpec[]; start: StartRow[] } {
  const floorZ = kind === 'home' || kind === 'library' ? -2 : kind === 'furniture' || kind === 'grocery' ? -1 : 0;
  const rightY = kind === 'grocery' || kind === 'home' ? 0 : -1;
  return {
    specs: [
      S(`big-${kind}-floor`, '바닥', [], { fixed: true, shell: true }),
      S(`big-${kind}-left`, '왼쪽 벽', ['벽'], { fixed: true, shell: true }),
      S(`big-${kind}-right`, '오른쪽 벽', ['벽'], { fixed: true, shell: true }),
    ],
    start: [[0, 0, 0, floorZ], [1, 0, -1, 0], [2, -1, rightY, 0]],
  };
}
