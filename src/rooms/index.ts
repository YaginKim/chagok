import { bedroom } from './bedroom';
import { classroom } from './classroom';
import type { RoomDef } from './room';

/** Every room the player can walk into, by id. */
export const rooms: Record<string, RoomDef> = {
  [bedroom.id]: bedroom,
  [classroom.id]: classroom,
};
