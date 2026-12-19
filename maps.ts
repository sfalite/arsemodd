/**
 * Arsemodd's arenas, shared by the sim (colliders, spawns) and the client (drawing, minimap).
 *
 * A map is a grid of tiles, each TILE metres wide. A tile is empty (0) or one of the kinds below,
 * which also sets how tall it is. Every layout is mirrored left-right and front-back so no corner is
 * better than another. Heights are chosen so a jump (about 1.36 m) climbs one step at a time:
 * crate (1 m) -> block (2 m) -> tower (3 m). Tall walls can't be climbed.
 *
 * All maps live in the same physics world, side by side: map `i` is moved MAP_SPACING metres along x
 * for each index (its `ox`), so the sim never adds or removes colliders. A position in the game state
 * is a world position: subtract `ox` to get a place on the map's grid.
 *
 * Each grid is merged into the fewest boxes (`boxes`) once, when the file loads; nothing changes it later.
 */

export const TILE = 2;
/** Distance in metres between the origins of two maps in the physics world. */
export const MAP_SPACING = 130;

export const OUTER = 1; // the wall around the arena
export const WALL = 2; // tall concrete walls: cover you can't climb
export const TOWER = 3;
export const BLOCK = 4;
export const CRATE = 5;

/** Height in metres of each kind. */
export const KIND_HEIGHT: Record<number, number> = { [OUTER]: 9, [WALL]: 4, [TOWER]: 3, [BLOCK]: 2, [CRATE]: 1 };

export interface Box {
  /** Corners in metres on the ground plane, relative to the map's origin. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Top of the box, in metres above the floor (it starts on the floor). */
  height: number;
  kind: number;
}

export interface MapDef {
  /** Index in MAPS. */
  index: number;
  name: string;
  /** Which look the client gives it (client/themes.ts). */
  theme: 'foundry' | 'dust' | 'neon' | 'frost';
  /** Size in tiles and in metres. */
  w: number;
  h: number;
  worldW: number;
  worldH: number;
  /** Where this map's origin is in the physics world, in metres along x. */
  ox: number;
  /** Row-major tiles: 0 empty, else a kind. */
  tiles: number[];
  boxes: Box[];
  /** Where players appear, as [x, z] in metres on the map (add `ox` for the world). */
  spawns: [number, number][];
}

class Grid {
  readonly tiles: number[];
  readonly spawnTiles: [number, number][] = [];
  constructor(readonly w: number, readonly h: number) {
    this.tiles = new Array(w * h).fill(0);
    for (let x = 0; x < w; x++) { this.tiles[x] = OUTER; this.tiles[(h - 1) * w + x] = OUTER; }
    for (let y = 0; y < h; y++) { this.tiles[y * w] = OUTER; this.tiles[y * w + w - 1] = OUTER; }
  }
  rect(x0: number, y0: number, x1: number, y1: number, kind: number): this {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.tiles[y * this.w + x] = kind;
    return this;
  }
  /** The same rectangle in all four quadrants (mirrored). */
  mirror4(x0: number, y0: number, x1: number, y1: number, kind: number): this {
    const mx = this.w - 1, my = this.h - 1;
    this.rect(x0, y0, x1, y1, kind);
    this.rect(mx - x1, y0, mx - x0, y1, kind);
    this.rect(x0, my - y1, x1, my - y0, kind);
    this.rect(mx - x1, my - y1, mx - x0, my - y0, kind);
    return this;
  }
  /** A spawn tile in all four quadrants. */
  spawn4(x: number, y: number): this {
    const mx = this.w - 1, my = this.h - 1;
    this.spawnTiles.push([x, y], [mx - x, y], [x, my - y], [mx - x, my - y]);
    return this;
  }
}

/** The grid merged into boxes: runs of tiles along a row, then identical runs of neighbouring rows. */
function mergeBoxes(g: Grid): Box[] {
  const runs: { x0: number; x1: number; y0: number; y1: number; kind: number }[] = [];
  for (let y = 0; y < g.h; y++) {
    let x = 0;
    while (x < g.w) {
      const kind = g.tiles[y * g.w + x];
      if (!kind) { x++; continue; }
      let e = x;
      while (e + 1 < g.w && g.tiles[y * g.w + e + 1] === kind) e++;
      const above = runs.find((r) => r.y1 === y - 1 && r.x0 === x && r.x1 === e && r.kind === kind);
      if (above) above.y1 = y;
      else runs.push({ x0: x, x1: e, y0: y, y1: y, kind });
      x = e + 1;
    }
  }
  return runs.map((r) => ({ x0: r.x0 * TILE, z0: r.y0 * TILE, x1: (r.x1 + 1) * TILE, z1: (r.y1 + 1) * TILE, height: KIND_HEIGHT[r.kind], kind: r.kind }));
}

function finish(index: number, name: string, theme: MapDef['theme'], g: Grid): MapDef {
  return {
    index, name, theme, w: g.w, h: g.h, worldW: g.w * TILE, worldH: g.h * TILE, ox: index * MAP_SPACING,
    tiles: g.tiles, boxes: mergeBoxes(g),
    spawns: g.spawnTiles.map(([x, y]) => [(x + 0.5) * TILE, (y + 0.5) * TILE] as [number, number]),
  };
}

// ---------------------------------------------------------------------------------------------
// 0. Foundry: steel and teal, four corner towers and a walled yard in the middle.
function foundry(): MapDef {
  const g = new Grid(36, 36);
  // Corner towers (3 m high, 6 x 6 m on top) with a staircase of crate and block on the side.
  g.mirror4(3, 3, 5, 5, TOWER).mirror4(6, 4, 6, 4, BLOCK).mirror4(7, 4, 7, 4, CRATE).mirror4(4, 6, 4, 6, BLOCK).mirror4(4, 7, 4, 7, CRATE);
  // Long cover walls and pillars.
  g.mirror4(9, 6, 13, 6, WALL).mirror4(6, 9, 6, 13, WALL).mirror4(10, 10, 10, 10, WALL).mirror4(13, 12, 13, 12, WALL);
  // Low crates to jump over and climb.
  g.mirror4(10, 13, 11, 13, CRATE).mirror4(14, 3, 15, 3, CRATE).mirror4(2, 12, 2, 13, CRATE).mirror4(9, 16, 9, 17, BLOCK).mirror4(8, 16, 8, 17, CRATE);
  // The centre: a walled yard with a door on each side and a block (with crates to climb it) in the middle.
  g.rect(14, 14, 21, 21, WALL).rect(15, 15, 20, 20, 0).rect(17, 14, 18, 14, 0).rect(17, 21, 18, 21, 0).rect(14, 17, 14, 18, 0).rect(21, 17, 21, 18, 0);
  g.rect(17, 17, 18, 18, BLOCK).rect(16, 17, 16, 18, CRATE).rect(19, 17, 19, 18, CRATE);
  for (const [x, y] of [[2, 2], [33, 2], [2, 33], [33, 33], [17, 2], [18, 33], [2, 17], [33, 18], [9, 9], [26, 9], [9, 26], [26, 26], [12, 17], [23, 18], [17, 9], [18, 26]]) g.spawnTiles.push([x, y]);
  return finish(0, 'Foundry', 'foundry', g);
}

// 1. Dust Yard: sandstone ruins around a stepped tower, open sunlit lanes.
function dustYard(): MapDef {
  const g = new Grid(40, 28);
  // L-shaped ruins in each corner with furniture inside.
  g.mirror4(4, 3, 9, 3, WALL).mirror4(4, 3, 4, 7, WALL).mirror4(7, 5, 8, 5, BLOCK).mirror4(6, 6, 6, 6, CRATE);
  // Market stalls: rows of crates and a few blocks.
  g.mirror4(12, 2, 14, 2, CRATE).mirror4(16, 4, 16, 4, BLOCK).mirror4(17, 4, 17, 4, CRATE).mirror4(12, 7, 12, 8, CRATE);
  // Walls to fight around.
  g.mirror4(9, 10, 9, 13, WALL).mirror4(13, 11, 15, 11, WALL).mirror4(8, 9, 8, 9, CRATE);
  // The central tower with a crate -> block staircase on its west and east faces.
  g.mirror4(18, 12, 19, 13, TOWER).mirror4(16, 12, 16, 13, CRATE).mirror4(17, 12, 17, 13, BLOCK);
  g.mirror4(12, 14, 12, 14, BLOCK).mirror4(13, 6, 13, 6, CRATE);
  for (const [x, y] of [[2, 2], [11, 4], [2, 12], [13, 9]]) g.spawn4(x, y);
  dedupe(g);
  return finish(1, 'Dust Yard', 'dust', g);
}

// 2. Neon Docks: a night-time container port, long lanes between stacks of containers.
function neonDocks(): MapDef {
  const g = new Grid(44, 26);
  // Container stacks (a container is 6 x 1 tiles here): two rows with a taller double stack.
  g.mirror4(4, 3, 9, 3, BLOCK).mirror4(6, 3, 7, 3, TOWER).mirror4(4, 6, 9, 6, BLOCK).mirror4(12, 4, 12, 9, BLOCK).mirror4(13, 4, 13, 4, CRATE);
  // Steps up to the stacks.
  g.mirror4(3, 3, 3, 3, CRATE).mirror4(10, 6, 10, 6, CRATE).mirror4(11, 6, 11, 6, CRATE);
  // Mid-field cover and crates.
  g.mirror4(16, 3, 18, 3, WALL).mirror4(16, 8, 18, 8, CRATE).mirror4(15, 11, 16, 11, BLOCK).mirror4(9, 10, 9, 10, WALL).mirror4(5, 10, 6, 11, CRATE);
  // The crane base in the centre: a tower with steps on both long sides.
  g.mirror4(20, 11, 21, 12, TOWER).mirror4(18, 11, 18, 12, CRATE).mirror4(19, 11, 19, 12, BLOCK);
  for (const [x, y] of [[2, 2], [14, 1], [2, 11], [10, 9]]) g.spawn4(x, y);
  dedupe(g);
  return finish(2, 'Neon Docks', 'neon', g);
}

// 3. Frostbite: a snowed-in station, a walled fortress in the middle and outposts in the corners.
function frostbite(): MapDef {
  const g = new Grid(40, 40);
  // Fortress walls with a gate on every side (8 m wide) and the stepped tower inside.
  g.mirror4(11, 11, 17, 11, WALL).mirror4(11, 11, 11, 17, WALL);
  g.mirror4(18, 18, 19, 19, TOWER).mirror4(16, 18, 16, 19, CRATE).mirror4(17, 18, 17, 19, BLOCK);
  g.mirror4(14, 14, 14, 14, BLOCK).mirror4(15, 15, 15, 15, CRATE);
  // Corner outposts with a crate -> block -> tower staircase.
  g.mirror4(3, 3, 4, 4, TOWER).mirror4(5, 3, 5, 4, BLOCK).mirror4(6, 3, 6, 4, CRATE);
  // Cover in the open snow.
  g.mirror4(8, 7, 8, 9, WALL).mirror4(12, 4, 14, 4, CRATE).mirror4(3, 11, 3, 14, BLOCK).mirror4(7, 13, 7, 14, CRATE).mirror4(20, 6, 21, 6, WALL).mirror4(4, 18, 5, 18, CRATE);
  for (const [x, y] of [[2, 2], [10, 2], [2, 10], [9, 12], [14, 7], [5, 15]]) g.spawn4(x, y);
  dedupe(g);
  return finish(3, 'Frostbite', 'frost', g);
}

/** Drops spawn tiles that repeat (a spawn on a mirror axis would be added twice). */
function dedupe(g: Grid): void {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (const [x, y] of g.spawnTiles) {
    const k = `${x},${y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([x, y]);
  }
  g.spawnTiles.length = 0;
  g.spawnTiles.push(...out);
}

export const MAPS: MapDef[] = [foundry(), dustYard(), neonDocks(), frostbite()];

/** The kind of tile at a point of a map (x, z in metres on the map; outside it counts as the outer wall). */
export function kindAt(map: MapDef, x: number, z: number): number {
  const tx = Math.floor(x / TILE), ty = Math.floor(z / TILE);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return OUTER;
  return map.tiles[ty * map.w + tx];
}
