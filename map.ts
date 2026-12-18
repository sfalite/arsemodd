/**
 * Arsemodd's arena, shared by the sim (colliders, spawns) and the client (drawing, minimap).
 *
 * The map is a grid of tiles, each TILE metres wide. A tile is empty (0) or one of the kinds below,
 * which also sets how tall it is. The layout is mirrored left-right and front-back so no corner is
 * better than another. Heights are chosen so a jump (about 1.36 m) climbs one step at a time:
 * crate (1 m) -> block (2 m) -> tower (3 m). Tall walls can't be climbed.
 *
 * The grid is merged into the fewest boxes (BOXES) once, when the file loads; nothing changes it later.
 */

export const TILE = 2;
export const MAP_W = 36;
export const MAP_H = 36;
/** Size of the arena in metres. */
export const WORLD_W = MAP_W * TILE;
export const WORLD_H = MAP_H * TILE;

export const OUTER = 1; // the wall around the arena
export const WALL = 2; // tall concrete walls: cover you can't climb
export const TOWER = 3;
export const BLOCK = 4;
export const CRATE = 5;

/** Height in metres of each kind. */
export const KIND_HEIGHT: Record<number, number> = { [OUTER]: 9, [WALL]: 4, [TOWER]: 3, [BLOCK]: 2, [CRATE]: 1 };

export const MAP: number[] = new Array(MAP_W * MAP_H).fill(0);

function rect(x0: number, y0: number, x1: number, y1: number, kind: number): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) MAP[y * MAP_W + x] = kind;
}

/** The same rectangle in all four quadrants (mirrored). */
function mirror4(x0: number, y0: number, x1: number, y1: number, kind: number): void {
  const mx = MAP_W - 1, my = MAP_H - 1;
  rect(x0, y0, x1, y1, kind);
  rect(mx - x1, y0, mx - x0, y1, kind);
  rect(x0, my - y1, x1, my - y0, kind);
  rect(mx - x1, my - y1, mx - x0, my - y0, kind);
}

// The wall around the arena.
rect(0, 0, MAP_W - 1, 0, OUTER);
rect(0, MAP_H - 1, MAP_W - 1, MAP_H - 1, OUTER);
rect(0, 0, 0, MAP_H - 1, OUTER);
rect(MAP_W - 1, 0, MAP_W - 1, MAP_H - 1, OUTER);

// Corner towers (3 m high, 6 x 6 m on top) with a staircase of crate and block on the side.
mirror4(3, 3, 5, 5, TOWER);
mirror4(6, 4, 6, 4, BLOCK);
mirror4(7, 4, 7, 4, CRATE);
mirror4(4, 6, 4, 6, BLOCK);
mirror4(4, 7, 4, 7, CRATE);

// Long cover walls and pillars.
mirror4(9, 6, 13, 6, WALL);
mirror4(6, 9, 6, 13, WALL);
mirror4(10, 10, 10, 10, WALL);
mirror4(13, 12, 13, 12, WALL);

// Low crates to jump over and climb.
mirror4(10, 13, 11, 13, CRATE);
mirror4(14, 3, 15, 3, CRATE);
mirror4(2, 12, 2, 13, CRATE);
mirror4(9, 16, 9, 17, BLOCK);
mirror4(8, 16, 8, 17, CRATE);

// The centre: a walled yard with a door on each side and a block (with crates to climb it) in the middle.
rect(14, 14, 21, 21, WALL);
rect(15, 15, 20, 20, 0);
rect(17, 14, 18, 14, 0);
rect(17, 21, 18, 21, 0);
rect(14, 17, 14, 18, 0);
rect(21, 17, 21, 18, 0);
rect(17, 17, 18, 18, BLOCK);
rect(16, 17, 16, 18, CRATE);
rect(19, 17, 19, 18, CRATE);

export interface Box {
  /** Corners in metres on the ground plane. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Top of the box, in metres above the floor (it starts on the floor). */
  height: number;
  kind: number;
}

/** The grid merged into boxes: runs of tiles along a row, then identical runs of neighbouring rows. */
export const BOXES: Box[] = (() => {
  const runs: { x0: number; x1: number; y0: number; y1: number; kind: number }[] = [];
  for (let y = 0; y < MAP_H; y++) {
    let x = 0;
    while (x < MAP_W) {
      const kind = MAP[y * MAP_W + x];
      if (!kind) { x++; continue; }
      let e = x;
      while (e + 1 < MAP_W && MAP[y * MAP_W + e + 1] === kind) e++;
      const above = runs.find((r) => r.y1 === y - 1 && r.x0 === x && r.x1 === e && r.kind === kind);
      if (above) above.y1 = y;
      else runs.push({ x0: x, x1: e, y0: y, y1: y, kind });
      x = e + 1;
    }
  }
  return runs.map((r) => ({ x0: r.x0 * TILE, z0: r.y0 * TILE, x1: (r.x1 + 1) * TILE, z1: (r.y1 + 1) * TILE, height: KIND_HEIGHT[r.kind], kind: r.kind }));
})();

/** Where players appear: tile centres on the floor, spread all over the map, as [x, z] in metres. */
export const SPAWNS: [number, number][] = [
  [2, 2], [33, 2], [2, 33], [33, 33],
  [17, 2], [18, 33], [2, 17], [33, 18],
  [9, 9], [26, 9], [9, 26], [26, 26],
  [12, 17], [23, 18], [17, 9], [18, 26],
].map(([x, y]) => [(x + 0.5) * TILE, (y + 0.5) * TILE] as [number, number]);

/** The kind of tile at a point in metres (outside the map counts as the outer wall). */
export function kindAt(x: number, z: number): number {
  const tx = Math.floor(x / TILE), ty = Math.floor(z / TILE);
  if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return OUTER;
  return MAP[ty * MAP_W + tx];
}
