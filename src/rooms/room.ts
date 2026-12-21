import type { RuleSpec, ThingSpec } from '../core/types';
import type { Rect } from '../core/world';

export interface RoomDef {
  id: string;
  title: string;
  place: string;
  specs: ThingSpec[];
  /** spec index, x, y, z, flip, box contents */
  start: [number, number, number, number, boolean?, number[]?][];
  holes: Rect[];
  rules: RuleSpec[];
  /** moves needed for the third star */
  par: number;
}

export const S = (def: string, name: string, tags: string[], extra: Partial<ThingSpec> = {}): ThingSpec => ({ def, name, tags, ...extra });
