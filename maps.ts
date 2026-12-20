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
 *
 * Houses are not made of tiles: a house is a footprint (marked HOUSE on the grid, so nothing else is
 * built there) with thin walls, doors, windows and a flat roof, all extra boxes in metres. The roof is
 * as high as a tower (3 m), so a staircase of crate and block tiles beside a wall leads onto it.
 */

export const TILE = 2;
/** Distance in metres between the origins of two maps in the physics world (the widest map is 152 m). */
export const MAP_SPACING = 200;

export const OUTER = 1; // the wall around the arena
export const WALL = 2; // tall concrete walls: cover you can't climb
export const TOWER = 3;
export const BLOCK = 4;
export const CRATE = 5;
/** The footprint of a house on the grid (tiles only; the house itself is made of HWALL and ROOF boxes). */
export const HOUSE = 6;
/** Pieces of a house: its walls (cut around the doors and windows) and its roof slab. */
export const HWALL = 7;
export const ROOF = 8;

/** Height in metres of each kind (the top of its boxes). */
export const KIND_HEIGHT: Record<number, number> = { [OUTER]: 9, [WALL]: 4, [TOWER]: 3, [BLOCK]: 2, [CRATE]: 1, [HOUSE]: 3, [HWALL]: 2.7, [ROOF]: 3 };

/** House dimensions in metres. */
export const HOUSE_WALL = 0.3;
export const HOUSE_HEIGHT = 2.7;
export const ROOF_TOP = 3;

export interface Box {
  /** Corners in metres on the ground plane, relative to the map's origin. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Top of the box, in metres above the floor. */
  height: number;
  /** Bottom of the box (a lintel above a door, a roof): 0 or missing when it starts on the floor. */
  y0?: number;
  kind: number;
}

/** A hole in a house wall: a door (to the floor), a window (with a sill) or a wide garage door. */
export interface Opening {
  side: 'N' | 'S' | 'E' | 'W';
  /** Metres along the outside of the wall from its west end (N and S walls) or north end (E and W walls). */
  at: number;
  type: 'door' | 'window' | 'garage';
}

/** Furniture inside a house: a crate (1 m) or block (2 m) at a place in metres from the house's north-west corner. */
export interface HouseProp {
  x: number;
  z: number;
  w: number;
  d: number;
  height: number;
}

/** A house: where it stands (metres on the map; x, z, w and d are whole tiles), its openings and its furniture. */
export interface HouseSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  openings: Opening[];
  props?: HouseProp[];
}

/** Width, bottom and top of each kind of opening. A window is a gap to shoot through (or to crouch and jump through). */
export const OPENING = {
  door: { w: 1.7, sill: 0, top: 2.2 },
  window: { w: 1.4, sill: 0.9, top: 2.2 },
  garage: { w: 3.2, sill: 0, top: 2.5 },
};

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
  /** Row-major tiles: 0 empty, else a kind (HOUSE marks the footprint of a house). */
  tiles: number[];
  /** Everything solid (tiles merged, plus the pieces of every house). */
  boxes: Box[];
  /** The houses (their pieces are in `boxes` too; the client also uses the footprints for floors and the minimap). */
  houses: HouseSpec[];
  /** Where players appear, as [x, z] in metres on the map (add `ox` for the world). */
  spawns: [number, number][];
}

function flipHouseX(s: HouseSpec, W: number): HouseSpec {
  return {
    ...s,
    x: W - s.x - s.w,
    openings: s.openings.map((o) => ({
      ...o,
      side: o.side === 'E' ? 'W' : o.side === 'W' ? 'E' : o.side,
      at: o.side === 'N' || o.side === 'S' ? s.w - o.at - OPENING[o.type].w : o.at,
    })),
    props: s.props?.map((p) => ({ ...p, x: s.w - p.x - p.w })),
  };
}

function flipHouseZ(s: HouseSpec, H: number): HouseSpec {
  return {
    ...s,
    z: H - s.z - s.d,
    openings: s.openings.map((o) => ({
      ...o,
      side: o.side === 'N' ? 'S' : o.side === 'S' ? 'N' : o.side,
      at: o.side === 'E' || o.side === 'W' ? s.d - o.at - OPENING[o.type].w : o.at,
    })),
    props: s.props?.map((p) => ({ ...p, z: s.d - p.z - p.d })),
  };
}

class Grid {
  readonly tiles: number[];
  readonly spawnTiles: [number, number][] = [];
  readonly houses: HouseSpec[] = [];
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
  /** A house. Its footprint must be empty ground, and its walls must leave room for the openings. */
  house(spec: HouseSpec): this {
    const { x, z, w, d } = spec;
    if (x % TILE || z % TILE || w % TILE || d % TILE) throw new Error(`house at ${x},${z} is not on the tile grid`);
    for (const o of spec.openings) {
      const len = o.side === 'N' || o.side === 'S' ? w : d;
      if (o.at < 0.6 || o.at + OPENING[o.type].w > len - 0.6) throw new Error(`opening ${o.side}${o.at} of the house at ${x},${z} is too close to a corner`);
    }
    for (let ty = z / TILE; ty < (z + d) / TILE; ty++) {
      for (let tx = x / TILE; tx < (x + w) / TILE; tx++) {
        if (this.tiles[ty * this.w + tx] !== 0) throw new Error(`house at ${x},${z} overlaps tile ${tx},${ty}`);
        this.tiles[ty * this.w + tx] = HOUSE;
      }
    }
    this.houses.push({ ...spec, openings: spec.openings.map((o) => ({ ...o })), props: spec.props?.map((p) => ({ ...p })) });
    return this;
  }
  /** The house and its mirror image in the other quadrants (doors, windows and furniture are mirrored with it). */
  house4(spec: HouseSpec): this {
    const W = this.w * TILE, H = this.h * TILE;
    return this.house(spec).house(flipHouseX(spec, W)).house(flipHouseZ(spec, H)).house(flipHouseZ(flipHouseX(spec, W), H));
  }
  /** For a house in the middle of the north edge: the house and its mirror image on the south edge. */
  house2z(spec: HouseSpec): this {
    return this.house(spec).house(flipHouseZ(spec, this.h * TILE));
  }
  /** For a house in the middle of the west edge: the house and its mirror image on the east edge. */
  house2x(spec: HouseSpec): this {
    return this.house(spec).house(flipHouseX(spec, this.w * TILE));
  }
  /**
   * Spawn tiles on a lattice in the north-west quadrant (every `step` tiles from `off`), kept where a
   * 3 x 3 patch of tiles is empty, and mirrored into the other quadrants.
   */
  autoSpawns(step: number, off: number): this {
    for (let y = off; y <= this.h / 2 - 3; y += step) {
      for (let x = off; x <= this.w / 2 - 3; x += step) {
        let free = true;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (this.tiles[(y + j) * this.w + x + i] !== 0) free = false;
        if (free) this.spawn4(x, y);
      }
    }
    return this;
  }
}

/** The pieces of a house: walls cut around the openings (a sill below and a lintel above each), furniture and the roof. */
function houseBoxes(h: HouseSpec): Box[] {
  const out: Box[] = [];
  const T = HOUSE_WALL;
  const add = (x0: number, z0: number, x1: number, z1: number, y0: number, top: number, kind = HWALL) => {
    if (x1 - x0 > 0.001 && z1 - z0 > 0.001 && top - y0 > 0.001) out.push({ x0, z0, x1, z1, height: top, ...(y0 > 0 ? { y0 } : {}), kind });
  };
  // One wall from `a` to `b` along its axis; `base` is where `at` is measured from, `box` adds a piece of it.
  const wall = (side: Opening['side'], a: number, b: number, base: number, box: (s0: number, s1: number, y0: number, top: number) => void) => {
    const ops = h.openings.filter((o) => o.side === side).sort((p, q) => p.at - q.at);
    let cur = a;
    for (const o of ops) {
      const spec = OPENING[o.type];
      const o0 = base + o.at, o1 = o0 + spec.w;
      box(cur, o0, 0, HOUSE_HEIGHT);
      if (spec.sill > 0) box(o0, o1, 0, spec.sill);
      box(o0, o1, spec.top, HOUSE_HEIGHT);
      cur = o1;
    }
    box(cur, b, 0, HOUSE_HEIGHT);
  };
  const { x, z, w, d } = h;
  wall('N', x, x + w, x, (s0, s1, y0, top) => add(s0, z, s1, z + T, y0, top));
  wall('S', x, x + w, x, (s0, s1, y0, top) => add(s0, z + d - T, s1, z + d, y0, top));
  wall('W', z + T, z + d - T, z, (s0, s1, y0, top) => add(x, s0, x + T, s1, y0, top));
  wall('E', z + T, z + d - T, z, (s0, s1, y0, top) => add(x + w - T, s0, x + w, s1, y0, top));
  for (const p of h.props ?? []) add(x + p.x, z + p.z, x + p.x + p.w, z + p.z + p.d, 0, p.height, p.height <= 1 ? CRATE : BLOCK);
  add(x, z, x + w, z + d, HOUSE_HEIGHT, ROOF_TOP, ROOF);
  return out;
}

/** The grid merged into boxes: runs of tiles along a row, then identical runs of neighbouring rows. */
function mergeBoxes(g: Grid): Box[] {
  const runs: { x0: number; x1: number; y0: number; y1: number; kind: number }[] = [];
  for (let y = 0; y < g.h; y++) {
    let x = 0;
    while (x < g.w) {
      const kind = g.tiles[y * g.w + x];
      if (!kind || kind === HOUSE) { x++; continue; }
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
    tiles: g.tiles, boxes: [...mergeBoxes(g), ...g.houses.flatMap(houseBoxes)], houses: g.houses,
    spawns: g.spawnTiles.map(([x, y]) => [(x + 0.5) * TILE, (y + 0.5) * TILE] as [number, number]),
  };
}

// ---------------------------------------------------------------------------------------------
/** Furniture helper: x, z, w, d (metres inside the house) and the height (1 = crate, 2 = block). */
const P = (x: number, z: number, w: number, d: number, height: number): HouseProp => ({ x, z, w, d, height });
const door = (side: Opening['side'], at: number): Opening => ({ side, at, type: 'door' });
const win = (side: Opening['side'], at: number): Opening => ({ side, at, type: 'window' });
const garage = (side: Opening['side'], at: number): Opening => ({ side, at, type: 'garage' });
/** `at` that centres a door on a wall of length `len`. */
const mid = (len: number): number => (len - OPENING.door.w) / 2;

// 0. Foundry: steel and teal, four corner towers, workshops, and a walled yard in the middle (120 x 120 m).
function foundry(): MapDef {
  const g = new Grid(60, 60);
  // Corner towers (3 m high, 6 x 6 m on top) with a staircase of crate and block on the side.
  g.mirror4(3, 3, 5, 5, TOWER).mirror4(6, 4, 6, 4, BLOCK).mirror4(7, 4, 7, 4, CRATE).mirror4(4, 6, 4, 6, BLOCK).mirror4(4, 7, 4, 7, CRATE);
  // Long cover walls and pillars.
  g.mirror4(9, 6, 13, 6, WALL).mirror4(6, 9, 6, 13, WALL).mirror4(10, 10, 10, 10, WALL).mirror4(13, 12, 13, 12, WALL);
  g.mirror4(24, 14, 24, 18, WALL).mirror4(14, 24, 14, 27, WALL);
  // Low crates and blocks to jump over and climb.
  g.mirror4(10, 13, 11, 13, CRATE).mirror4(14, 3, 15, 3, CRATE).mirror4(2, 12, 2, 13, CRATE).mirror4(9, 16, 9, 17, BLOCK).mirror4(8, 16, 8, 17, CRATE);
  g.mirror4(18, 14, 19, 14, CRATE).mirror4(22, 22, 23, 22, BLOCK).mirror4(18, 26, 20, 26, CRATE).mirror4(2, 19, 2, 20, CRATE);
  g.mirror4(16, 29, 17, 29, CRATE).mirror4(18, 22, 19, 22, WALL).mirror4(12, 19, 12, 21, CRATE).mirror4(27, 8, 28, 8, BLOCK).mirror4(20, 4, 22, 4, WALL);
  // The centre: a walled yard with a door on each side and a block (with crates to climb it) in the middle.
  g.rect(26, 26, 33, 33, WALL).rect(27, 27, 32, 32, 0).rect(29, 26, 30, 26, 0).rect(29, 33, 30, 33, 0).rect(26, 29, 26, 30, 0).rect(33, 29, 33, 30, 0);
  g.rect(29, 29, 30, 30, BLOCK).rect(28, 29, 28, 30, CRATE).rect(31, 29, 31, 30, CRATE);
  // Staircases up to the workshop roofs (the houses are added below, so they must not overlap anything).
  g.mirror4(22, 8, 22, 9, BLOCK).mirror4(23, 8, 23, 9, CRATE).mirror4(9, 22, 9, 23, BLOCK).mirror4(10, 22, 10, 23, CRATE);
  // Workshops: one in each quadrant, one by each corner of the yard, and a long hall in the middle of every edge.
  g.house4({ x: 32, z: 16, w: 12, d: 8, openings: [door('S', 2.2), win('S', 8), door('W', 3), win('N', 5), win('E', 5)], props: [P(9, 0.6, 2, 1, 1), P(0.6, 5.4, 1.5, 1.5, 1)] });
  g.house4({ x: 8, z: 40, w: 10, d: 8, openings: [door('E', 2), door('N', 3.2), win('S', 6.5), win('W', 3)], props: [P(7.5, 5, 2, 2, 1)] });
  g.house2z({ x: 52, z: 4, w: 16, d: 8, openings: [door('S', mid(16)), win('N', 2), win('N', 12.6), door('W', 3), door('E', 3)], props: [P(3, 0.6, 3, 1, 1), P(12, 5, 2, 2, 2)] });
  g.house2x({ x: 4, z: 52, w: 8, d: 16, openings: [door('E', mid(16)), win('W', 2), win('W', 12.6), door('N', 3), door('S', 3)], props: [P(0.6, 3, 1, 3, 1), P(5, 11, 2, 2, 2)] });
  g.autoSpawns(7, 3);
  dedupe(g);
  return finish(0, 'Foundry', 'foundry', g);
}

// 1. Dust Yard: sandstone ruins and adobe houses around a stepped tower, open sunlit lanes (140 x 96 m).
function dustYard(): MapDef {
  const g = new Grid(70, 48);
  // L-shaped ruins in each corner with furniture inside.
  g.mirror4(4, 3, 9, 3, WALL).mirror4(4, 3, 4, 7, WALL).mirror4(7, 5, 8, 5, BLOCK).mirror4(6, 6, 6, 6, CRATE);
  // Market stalls: rows of crates and a few blocks.
  g.mirror4(12, 2, 14, 2, CRATE).mirror4(16, 4, 16, 4, BLOCK).mirror4(17, 4, 17, 4, CRATE).mirror4(12, 7, 12, 8, CRATE);
  // Walls to fight around.
  g.mirror4(9, 10, 9, 13, WALL).mirror4(8, 9, 8, 9, CRATE).mirror4(26, 12, 26, 15, WALL).mirror4(10, 18, 10, 21, WALL).mirror4(16, 20, 17, 20, WALL);
  g.mirror4(18, 10, 18, 11, BLOCK).mirror4(30, 16, 32, 16, WALL).mirror4(2, 14, 3, 14, CRATE).mirror4(14, 20, 14, 21, CRATE);
  g.mirror4(24, 18, 25, 18, CRATE).mirror4(28, 20, 28, 21, BLOCK).mirror4(22, 9, 22, 10, CRATE).mirror4(12, 14, 12, 14, BLOCK).mirror4(13, 6, 13, 6, CRATE);
  // The central tower with a crate -> block staircase on its west and east faces.
  g.mirror4(33, 22, 34, 23, TOWER).mirror4(31, 22, 31, 23, CRATE).mirror4(32, 22, 32, 23, BLOCK);
  // Staircases up to the roofs.
  g.mirror4(20, 14, 20, 15, BLOCK).mirror4(21, 14, 21, 15, CRATE).mirror4(27, 4, 27, 5, BLOCK).mirror4(28, 4, 28, 5, CRATE);
  // Houses: a big one and a small one in each quadrant, a long house on every edge.
  g.house4({ x: 28, z: 28, w: 12, d: 8, openings: [door('S', 2), door('N', 8), win('E', 5), win('W', 3)], props: [P(1, 1, 2, 1, 1), P(8.5, 5.5, 2, 2, 1)] });
  g.house4({ x: 44, z: 8, w: 10, d: 8, openings: [door('W', 3), door('S', 6), win('N', 3), win('E', 5.5)], props: [P(1, 5.5, 2, 1.5, 2)] });
  g.house2z({ x: 62, z: 4, w: 16, d: 8, openings: [door('S', mid(16)), win('N', 2), win('N', 12.6), door('W', 3), door('E', 3)], props: [P(3, 0.6, 3, 1, 1), P(11, 5, 2, 2, 2)] });
  g.house2x({ x: 4, z: 40, w: 8, d: 16, openings: [door('E', mid(16)), win('W', 2), win('W', 12.6), door('N', 3), door('S', 3)], props: [P(0.6, 3, 1, 3, 1), P(5, 11, 2, 2, 2)] });
  g.autoSpawns(7, 3);
  dedupe(g);
  return finish(1, 'Dust Yard', 'dust', g);
}

// 2. Neon Docks: a night-time container port, long lanes between stacks of containers and warehouses (152 x 88 m).
function neonDocks(): MapDef {
  const g = new Grid(76, 44);
  // Container stacks (a container is 6 x 1 tiles here): two rows with a taller double stack.
  g.mirror4(4, 3, 9, 3, BLOCK).mirror4(6, 3, 7, 3, TOWER).mirror4(4, 6, 9, 6, BLOCK).mirror4(12, 4, 12, 9, BLOCK).mirror4(13, 4, 13, 4, CRATE);
  // Steps up to the stacks.
  g.mirror4(3, 3, 3, 3, CRATE).mirror4(10, 6, 10, 6, CRATE).mirror4(11, 6, 11, 6, CRATE);
  // Mid-field cover and crates.
  g.mirror4(16, 3, 18, 3, WALL).mirror4(16, 8, 18, 8, CRATE).mirror4(15, 11, 16, 11, BLOCK).mirror4(9, 10, 9, 10, WALL).mirror4(5, 10, 6, 11, CRATE);
  g.mirror4(22, 3, 22, 8, WALL).mirror4(24, 9, 26, 9, CRATE).mirror4(32, 10, 32, 14, BLOCK).mirror4(33, 8, 33, 8, CRATE).mirror4(24, 19, 29, 19, BLOCK);
  // The crane base in the centre: a tower with steps on both long sides.
  g.mirror4(36, 20, 37, 21, TOWER).mirror4(34, 20, 34, 21, CRATE).mirror4(35, 20, 35, 21, BLOCK);
  g.mirror4(18, 14, 20, 14, BLOCK).mirror4(10, 16, 10, 17, CRATE).mirror4(33, 16, 33, 18, WALL).mirror4(14, 20, 15, 20, CRATE);
  // Staircases up to the roofs.
  g.mirror4(30, 12, 30, 13, BLOCK).mirror4(31, 12, 31, 13, CRATE).mirror4(29, 2, 29, 3, BLOCK).mirror4(30, 2, 30, 3, CRATE);
  // Warehouses and offices.
  g.house4({ x: 44, z: 24, w: 16, d: 10, openings: [garage('S', 6.4), door('N', 2), win('N', 11), door('W', 4), win('E', 6.2)], props: [P(1, 1, 3, 1, 2), P(6, 1, 3, 1, 2), P(11, 7, 2, 2, 1)] });
  g.house4({ x: 48, z: 4, w: 10, d: 8, openings: [door('S', 2), door('W', 3), win('E', 5), win('N', 3)], props: [P(5, 5, 3, 2, 1)] });
  g.house2z({ x: 68, z: 4, w: 16, d: 8, openings: [door('S', mid(16)), win('N', 2), win('N', 12.6), door('W', 3), door('E', 3)], props: [P(3, 0.6, 3, 1, 1), P(11, 5, 2, 2, 2)] });
  g.house2x({ x: 4, z: 34, w: 8, d: 20, openings: [garage('E', 8.4), win('W', 3), win('W', 15.5), door('N', 3), door('S', 3)], props: [P(0.6, 3, 1, 3, 1), P(5, 13, 2, 2, 2)] });
  g.autoSpawns(7, 3);
  dedupe(g);
  return finish(2, 'Neon Docks', 'neon', g);
}

// 3. Frostbite: a snowed-in station, a walled fortress in the middle, cabins and outposts (128 x 128 m).
function frostbite(): MapDef {
  const g = new Grid(64, 64);
  // Fortress walls with a gate on every side (8 m wide) and the stepped tower inside.
  g.mirror4(23, 23, 29, 23, WALL).mirror4(23, 23, 23, 29, WALL);
  g.mirror4(30, 30, 31, 31, TOWER).mirror4(28, 30, 28, 31, CRATE).mirror4(29, 30, 29, 31, BLOCK);
  g.mirror4(26, 26, 26, 26, BLOCK).mirror4(27, 27, 27, 27, CRATE);
  // Corner outposts with a crate -> block -> tower staircase.
  g.mirror4(3, 3, 4, 4, TOWER).mirror4(5, 3, 5, 4, BLOCK).mirror4(6, 3, 6, 4, CRATE);
  // Cover in the open snow.
  g.mirror4(8, 7, 8, 9, WALL).mirror4(12, 4, 14, 4, CRATE).mirror4(3, 11, 3, 14, BLOCK).mirror4(7, 13, 7, 14, CRATE).mirror4(28, 9, 29, 9, WALL).mirror4(4, 16, 5, 16, CRATE);
  g.mirror4(14, 8, 15, 8, BLOCK).mirror4(18, 3, 18, 6, WALL).mirror4(12, 20, 12, 22, CRATE).mirror4(2, 22, 2, 23, CRATE);
  g.mirror4(16, 18, 16, 19, WALL).mirror4(20, 16, 22, 16, CRATE).mirror4(18, 26, 19, 26, BLOCK).mirror4(10, 26, 10, 29, WALL);
  // Staircases up to the cabin roofs.
  g.mirror4(17, 12, 17, 13, BLOCK).mirror4(18, 12, 18, 13, CRATE).mirror4(26, 4, 26, 5, BLOCK).mirror4(27, 4, 27, 5, CRATE).mirror4(8, 20, 8, 21, BLOCK).mirror4(9, 20, 9, 21, CRATE);
  // Cabins and lodges.
  g.house4({ x: 24, z: 24, w: 10, d: 8, openings: [door('S', 3), door('E', 5.5), win('N', 3), win('W', 3)], props: [P(1, 1, 2, 1, 1), P(7, 5.5, 2, 1.5, 1)] });
  g.house4({ x: 40, z: 8, w: 12, d: 8, openings: [door('S', 2), door('N', 8), door('W', 3), win('E', 5)], props: [P(8, 1, 2, 1.5, 1)] });
  g.house4({ x: 8, z: 36, w: 8, d: 10, openings: [door('E', 2), win('S', 3), win('W', 3), door('N', 3)], props: [P(1, 1, 2, 2, 1)] });
  g.house2z({ x: 56, z: 4, w: 16, d: 8, openings: [door('S', mid(16)), win('N', 2), win('N', 12.6), win('W', 3), win('E', 3)], props: [P(6, 0.6, 4, 1, 1)] });
  g.house2x({ x: 4, z: 56, w: 8, d: 16, openings: [door('E', mid(16)), win('W', 2), win('W', 12.6), door('N', 3), door('S', 3)], props: [P(0.6, 6, 1, 4, 1)] });
  g.autoSpawns(7, 3);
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
