// Isometric projection used by the asset art.
// x runs down-left, y runs down-right, z runs up.
// One cell is 8 px across per axis step, 4 px down, and 9 px tall.

export const CELL_W = 8;
export const CELL_H = 4;
export const CELL_Z = 9;

export function toScreen(x: number, y: number, z: number): [number, number] {
  return [(y - x) * CELL_W, (x + y) * CELL_H - z * CELL_Z];
}

/** Point on the horizontal plane at height z under a screen point. */
export function floorPoint(sx: number, sy: number, z: number): [number, number] {
  const d = sx / CELL_W; // y - x
  const s = (sy + z * CELL_Z) / CELL_H; // x + y
  return [(s - d) / 2, (s + d) / 2];
}

/** Point (y, z) on the wall plane x = c under a screen point. */
export function wallYPoint(sx: number, sy: number, c: number): [number, number] {
  const y = sx / CELL_W + c;
  const z = ((c + y) * CELL_H - sy) / CELL_Z;
  return [y, z];
}

/** Point (x, z) on the wall plane y = c under a screen point. */
export function wallXPoint(sx: number, sy: number, c: number): [number, number] {
  const x = c - sx / CELL_W;
  const z = ((x + c) * CELL_H - sy) / CELL_Z;
  return [x, z];
}
