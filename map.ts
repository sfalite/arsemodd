/**
 * Arsemodd's arena: one tile map shared by the sim (walls, spawns, line of fire) and the client
 * (drawing). 0 is open floor, 1-4 are wall types (the number only changes the colour). The map is a
 * constant built once when the file loads; nothing ever changes it.
 *
 * The layout is mirrored left-right and top-bottom, so no corner is better than another.
 */

export const MAP_W = 28;
export const MAP_H = 28;
export const MAP: number[] = new Array(MAP_W * MAP_H).fill(0);

function rect(x0: number, y0: number, x1: number, y1: number, t: number): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) MAP[y * MAP_W + x] = t;
}

/** The same rectangle in all four quadrants. */
function mirror4(x0: number, y0: number, x1: number, y1: number, t: number): void {
  const mx = MAP_W - 1, my = MAP_H - 1;
  rect(x0, y0, x1, y1, t);
  rect(mx - x1, y0, mx - x0, y1, t);
  rect(x0, my - y1, x1, my - y0, t);
  rect(mx - x1, my - y1, mx - x0, my - y0, t);
}

// Outer wall.
rect(0, 0, MAP_W - 1, 0, 1);
rect(0, MAP_H - 1, MAP_W - 1, MAP_H - 1, 1);
rect(0, 0, 0, MAP_H - 1, 1);
rect(MAP_W - 1, 0, MAP_W - 1, MAP_H - 1, 1);

// The centre room: a hollow block with a door on each side.
rect(11, 11, 16, 16, 2);
rect(12, 12, 15, 15, 0);
rect(13, 11, 14, 11, 0);
rect(13, 16, 14, 16, 0);
rect(11, 13, 11, 14, 0);
rect(16, 13, 16, 14, 0);

mirror4(4, 4, 6, 6, 3);     // pillars in the corners
mirror4(8, 7, 11, 7, 4);    // long cover walls
mirror4(3, 10, 5, 10, 2);   // short walls along the sides
mirror4(7, 12, 7, 15, 4);   // walls guarding the centre
mirror4(13, 2, 13, 3, 1);   // pillars at the top and bottom middle
mirror4(9, 3, 9, 5, 2);     // short walls near the top and bottom
mirror4(2, 7, 2, 8, 3);     // nooks on the sides

/** Where players appear: tile centres, spread all over the map. */
export const SPAWNS: [number, number][] = [
  [2, 2], [25, 2], [2, 25], [25, 25],
  [13, 5], [14, 22],
  [2, 13], [25, 14], [5, 13], [22, 14],
  [9, 9], [18, 9], [9, 18], [18, 18],
].map(([x, y]) => [x + 0.5, y + 0.5] as [number, number]);

/** The wall type of a tile (a tile outside the map counts as wall). */
export function cell(tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return 1;
  return MAP[ty * MAP_W + tx];
}

/** The wall type at a point in tile units. */
export function tileAt(x: number, y: number): number {
  return cell(Math.floor(x), Math.floor(y));
}
