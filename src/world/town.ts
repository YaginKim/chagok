// The town the player walks around: buildings, decorations and roads.
// Grid units are the same cells as inside rooms; buildings' footprints are measured
// from their art at load time, so only the back corner position is given here.

export type BuildingKind = 'room' | 'shop' | 'soon';

export interface BuildingSpec {
  key: string;
  def: string;
  name: string;
  kind: BuildingKind;
  /** grid position of the footprint's back corner */
  x: number;
  y: number;
  /** which front face the door is on: 'x' = lower-left face, 'y' = lower-right face */
  door: 'x' | 'y';
  /** where along that face (0..1) */
  doorAt?: number;
  room?: string;
  shop?: 'furniture' | 'books' | 'grocery';
}

export interface DecorSpec {
  def: string;
  x: number;
  y: number;
}

export interface Road {
  x0: number; x1: number; y0: number; y1: number;
}

export const TOWN_SIZE = 200;

export const buildings: BuildingSpec[] = [
  { key: 'home', def: '10475', name: '우리 집', kind: 'room', room: 'home-bedroom', x: 84, y: 84, door: 'y', doorAt: 0.45 },
  { key: 'friend', def: '13377', name: '친구 집', kind: 'soon', x: 68, y: 84, door: 'y' },
  { key: 'furniture', def: '20079', name: '가구점', kind: 'shop', shop: 'furniture', x: 106, y: 84, door: 'y' },
  { key: 'grocery', def: '30050', name: '식료품점', kind: 'shop', shop: 'grocery', x: 86, y: 108, door: 'x' },
  { key: 'books', def: '30296', name: '서점', kind: 'shop', shop: 'books', x: 56, y: 52, door: 'x', doorAt: 0.55 },
  { key: 'restaurant', def: '30275', name: '음식점', kind: 'soon', x: 112, y: 62, door: 'x' },
  { key: 'school', def: '10001', name: '학교', kind: 'soon', x: 8, y: 30, door: 'x' },
  { key: 'workshop', def: '30078', name: '작업장', kind: 'soon', x: 126, y: 108, door: 'x' },
  { key: 'museum', def: '10415', name: '박물관', kind: 'soon', x: 120, y: 12, door: 'x' },
];

export const decor: DecorSpec[] = [
  { def: '10316', x: 92, y: 94 },
  { def: '10329', x: 88, y: 94 },
  { def: '10329', x: 108, y: 94 },
  { def: '10329', x: 112, y: 94 },
  { def: '30007', x: 96, y: 96 },
  { def: '30007', x: 106, y: 96 },
  { def: '30007', x: 96, y: 106 },
  { def: '30007', x: 106, y: 106 },
  { def: '30025', x: 99, y: 90 },
  { def: '30067', x: 70, y: 96 },
  { def: '30008', x: 94, y: 92 },
  { def: '10316', x: 50, y: 92 },
  { def: '10329', x: 128, y: 92 },
  { def: '10329', x: 60, y: 130 },
  { def: '10316', x: 140, y: 92 },
  { def: '10316', x: 120, y: 140 },
];

/** Paved streets (drawn under everything, walkable). */
export const roads: Road[] = [
  { x0: 16, x1: 184, y0: 98, y1: 104 },
  { x0: 98, x1: 104, y0: 16, y1: 184 },
];

/** Where the player starts and where they appear when leaving a building. */
export const START = { x: 101, y: 101 };
