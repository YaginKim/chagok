// Shared data types for the game core. The core never touches the screen.

export type Plane = 'floor' | 'wallX' | 'wallY';
export type Vec3 = [number, number, number];

/** A surface an item offers to other items (a "frame" in the asset data). */
export interface FrameDef {
  plane: Plane;
  /** extent along x, y, z (the axis normal to the plane is 0) */
  space: Vec3;
  /** offset from the item's grid origin */
  pos: Vec3;
}

/** One item as described by the licensed asset data (public/licensed/items.json). */
export interface ItemDef {
  id: string;
  nameCh: string;
  plane: Plane;
  size: Vec3;
  /** grid-origin position relative to the sprite centre, in pixels (y down) */
  ori: [number, number];
  frames: FrameDef[];
  price: number;
  categories: string[];
  stack: boolean;
  clean: boolean;
  /** the item showing its other side (back view), for four-way turning */
  turn?: string | null;
  /** place in the packed pictures: page, x, y, w, h (items without their own file) */
  at?: [number, number, number, number, number];
  /** Korean name and group, for the decorate mode */
  ko?: string;
  group?: string;
}

/** How a room uses an item: Korean name, tags and behaviour flags. */
export interface ThingSpec {
  def: string;
  name: string;
  tags: string[];
  /** fixed furniture and room shell pieces cannot be picked up */
  fixed?: boolean;
  /** a box that hands out its contents one by one */
  box?: boolean;
  /** part of the room itself (floor and walls): never picked, drawn first */
  shell?: boolean;
  /** bought in a shop: goes back to the bag instead of being lost */
  bought?: boolean;
  /** runs the shop: talking to them opens the shop and their request */
  merchant?: boolean;
  /** belongs to a merchant's request */
  quest?: boolean;
  /** a rug: lies flat, and whatever stands on it counts as on it */
  mat?: boolean;
  /** use only these frames of the item data (by index) */
  frames?: number[];
}

export interface Thing {
  uid: number;
  /** index into the room's spec list */
  si: number;
  spec: ThingSpec;
  def: ItemDef;
  x: number;
  y: number;
  z: number;
  /** mirrored: x and y axes are swapped */
  flip: boolean;
  /** contents of a box, as indexes into the room's spec list */
  contents?: number[];
}

export interface Surface {
  owner: number;
  plane: Plane;
  /** floor: x0..x1, y0..y1 at height z. wallX: plane y = y0, x0..x1, z0..z1. wallY: plane x = x0, y0..y1, z0..z1 */
  x0: number; x1: number;
  y0: number; y1: number;
  z0: number; z1: number;
  /** only things that are stack items of this size may go here (top of a stack) */
  stackOnly?: [number, number];
}

export interface Placement {
  x: number;
  y: number;
  z: number;
  flip: boolean;
  surface: Surface | null;
  ok: boolean;
  reason?: string;
}

/**
 * 'bin': things thrown into a bin are gone from the room; done when none are left.
 * 'unpack': things with this tag must be out of their box and put down anywhere.
 */
export type RuleKind = 'on' | 'wall' | 'clean' | 'bin' | 'unpack';

export interface RuleSpec {
  id: string;
  kind: RuleKind;
  /** things with this tag must satisfy the rule */
  item?: string;
  /** 'on': they must rest (directly or through a stack) on a thing with this tag */
  target?: string;
  title: string;
  feedback: string;
}
