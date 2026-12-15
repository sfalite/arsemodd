/**
 * Ray against the tile map (DDA: it steps from tile edge to tile edge). The sim uses it to know
 * where a shot hits a wall and the client uses it to draw every column of the screen, so both
 * agree on what is solid. Only + - * / and floor/abs are used, so it is deterministic.
 */
import { cell } from './map';

export interface RayHit {
  /**
   * How far along the direction vector the ray goes before it hits. For a unit direction that is
   * tiles; for the client's camera rays (direction + plane * x) it is already the distance to the
   * camera plane, so there is no fisheye. `maxDist` when nothing is hit before it.
   */
  dist: number;
  /** The wall type that was hit (0: nothing within maxDist). */
  tile: number;
  /** 0: a wall facing east/west was hit, 1: one facing north/south. */
  side: 0 | 1;
  /** Where along the wall it was hit, 0 to 1 (for edge lines). */
  u: number;
}

export function castRay(ox: number, oy: number, dx: number, dy: number, maxDist: number): RayHit {
  let mx = Math.floor(ox), my = Math.floor(oy);
  const ddx = dx === 0 ? 1e30 : Math.abs(1 / dx);
  const ddy = dy === 0 ? 1e30 : Math.abs(1 / dy);
  let stepX: number, stepY: number, sdx: number, sdy: number;
  if (dx < 0) { stepX = -1; sdx = (ox - mx) * ddx; } else { stepX = 1; sdx = (mx + 1 - ox) * ddx; }
  if (dy < 0) { stepY = -1; sdy = (oy - my) * ddy; } else { stepY = 1; sdy = (my + 1 - oy) * ddy; }
  let side: 0 | 1 = 0;
  for (let i = 0; i < 256; i++) {
    let dist: number;
    if (sdx < sdy) { dist = sdx; sdx += ddx; mx += stepX; side = 0; }
    else { dist = sdy; sdy += ddy; my += stepY; side = 1; }
    if (dist > maxDist) return { dist: maxDist, tile: 0, side, u: 0 };
    const tile = cell(mx, my);
    if (tile !== 0) {
      const w = side === 0 ? oy + dist * dy : ox + dist * dx;
      return { dist, tile, side, u: w - Math.floor(w) };
    }
  }
  return { dist: maxDist, tile: 0, side, u: 0 };
}
