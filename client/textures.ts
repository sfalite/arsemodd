/**
 * Procedural PBR textures. Nothing is downloaded: every surface is generated when the map loads.
 * A surface is three maps, like the ones a texture library ships:
 *   - albedo (base colour),
 *   - a tangent-space normal map (made from a height field, so seams, rivets, grain and chips catch the light),
 *   - an ORM map packed in one texture: R = ambient occlusion, G = roughness, B = metalness (the glTF layout).
 * All of them tile, so they can repeat over big walls and floors.
 */
import * as THREE from 'three';

export interface PbrSet { map: any; normal: any; orm: any }

/** A recipe: which generator to run, its parameters, and the size of the maps in pixels. */
export interface SurfaceRecipe {
  gen: GenName;
  /** Generator parameters (colours as [r, g, b] 0..255). */
  p?: Record<string, any>;
  size?: number;
  /** How hard the normal map pushes (1 is neutral). */
  bump?: number;
}

export type GenName =
  | 'slabs' | 'sand' | 'snow' | 'asphalt' | 'plates' | 'corrugated' | 'bricks' | 'concrete' | 'planks' | 'boards'
  | 'gunmetal' | 'polymer' | 'wood' | 'anodized' | 'steelblade' | 'rubber' | 'brass';

type RGB = [number, number, number];

// ---------------------------------------------------------------------------------------------
// Noise that tiles: lattice noise whose lattice wraps every `per` cells.
// ---------------------------------------------------------------------------------------------

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vnoise(x: number, y: number, pu: number, pv: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % pu) + pu) % pu, x1 = (x0 + 1) % pu;
  const y0 = ((iy % pv) + pv) % pv, y1 = (y0 + 1) % pv;
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed), c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fractal noise over the tile: `per` lattice cells across at the first octave. Returns about 0..1. */
function fbm(u: number, v: number, per: number, oct: number, seed: number): number {
  let a = 0.5, s = 0, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    s += a * vnoise(u * per * f, v * per * f, per * f, per * f, seed + o * 31);
    norm += a; a *= 0.5; f *= 2;
  }
  return s / norm;
}

/** Noise stretched along one axis (scratches, grain): `pu` x `pv` cells over the tile. */
function stretched(u: number, v: number, pu: number, pv: number, seed: number): number {
  return vnoise(u * pu, v * pv, pu, pv, seed);
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const frac = (x: number) => x - Math.floor(x);

/** What a generator fills in for one pixel. `h` is the height (0..1), colour is 0..255. */
interface Px { h: number; r: number; g: number; b: number; rough: number; metal: number; ao: number }

function setCol(px: Px, c: RGB, k = 1): void { px.r = c[0] * k; px.g = c[1] * k; px.b = c[2] * k; }
function lerpCol(px: Px, c: RGB, t: number): void { px.r = mix(px.r, c[0], t); px.g = mix(px.g, c[1], t); px.b = mix(px.b, c[2], t); }
function shade(px: Px, k: number): void { px.r *= k; px.g *= k; px.b *= k; }

type Gen = (u: number, v: number, px: Px, p: Record<string, any>) => void;

// ---------------------------------------------------------------------------------------------
// The generators
// ---------------------------------------------------------------------------------------------

/** Concrete slabs with joints, stains and (optionally) a painted lane line: the foundry floor. */
const slabs: Gen = (u, v, px, p) => {
  const n = p.slabs ?? 4;
  const sx = u * n, sy = v * n;
  const ix = Math.floor(sx), iy = Math.floor(sy);
  const fx = sx - ix, fy = sy - iy;
  const e = Math.min(fx, 1 - fx, fy, 1 - fy);
  const joint = smooth(0.0, 0.03, e);
  const tint = hash2(ix, iy, 7);
  const grain = fbm(u, v, 64, 3, 3);
  const mottled = fbm(u, v, 6, 4, 11);
  px.h = 0.55 + 0.16 * grain + 0.08 * mottled - (1 - joint) * 0.5;
  setCol(px, p.base ?? [128, 130, 134], 0.82 + 0.3 * tint);
  shade(px, 0.78 + 0.45 * mottled);
  shade(px, 0.9 + 0.2 * grain);
  shade(px, 0.45 + 0.55 * joint);
  const stain = smooth(0.6, 0.72, fbm(u, v, 5, 5, 23));
  shade(px, 1 - stain * 0.35);
  px.rough = 0.78 + 0.2 * grain - stain * 0.15; px.metal = 0;
  px.ao = 0.55 + 0.45 * joint;
  if (p.lane) {
    const d = Math.abs(v - 0.5);
    if (d < 0.014) {
      const worn = smooth(0.5, 0.7, fbm(u, v, 24, 3, 5));
      lerpCol(px, p.lane, 0.85 * (1 - worn * 0.6));
      px.rough = 0.6; px.h += 0.02;
    }
  }
};

/** Rippled sand with fine grain. */
const sand: Gen = (u, v, px, p) => {
  const warp = fbm(u, v, 4, 3, 2) * 2.5;
  const ripple = Math.sin((v * 22 + warp) * Math.PI * 2) * 0.5 + 0.5;
  const dunes = fbm(u, v, 3, 4, 8);
  const grain = fbm(u, v, 128, 2, 13);
  px.h = 0.4 + 0.2 * ripple * (0.4 + 0.6 * dunes) + 0.3 * dunes + 0.08 * grain;
  setCol(px, p.base ?? [206, 170, 112], 0.8 + 0.3 * dunes + 0.12 * (ripple - 0.5));
  shade(px, 0.9 + 0.2 * grain);
  const dark = smooth(0.55, 0.7, fbm(u, v, 6, 4, 31));
  lerpCol(px, p.dark ?? [150, 112, 70], dark * 0.4);
  px.rough = 0.93; px.metal = 0; px.ao = 0.75 + 0.25 * ripple;
};

/** Snow: soft drifts, a little blue in the hollows and sparkles. */
const snow: Gen = (u, v, px, p) => {
  const drift = fbm(u, v, 4, 5, 4);
  const grain = fbm(u, v, 96, 2, 17);
  px.h = 0.35 + 0.5 * drift + 0.05 * grain;
  setCol(px, p.base ?? [238, 243, 250], 0.9 + 0.12 * drift);
  lerpCol(px, [170, 196, 232], (1 - drift) * 0.35);
  const spark = hash2(Math.floor(u * 512), Math.floor(v * 512), 91) > 0.992;
  px.rough = spark ? 0.12 : 0.55 + 0.2 * grain;
  px.metal = 0; px.ao = 0.8 + 0.2 * drift;
  if (p.dirt) lerpCol(px, [120, 110, 100], smooth(0.62, 0.8, fbm(u, v, 5, 4, 41)) * 0.5);
};

/** Wet asphalt with puddles that mirror the sky, and painted lines. */
const asphalt: Gen = (u, v, px, p) => {
  const agg = fbm(u, v, 96, 2, 5);
  const pat = fbm(u, v, 5, 5, 9);
  const puddle = smooth(p.wet ?? 0.56, (p.wet ?? 0.56) + 0.07, fbm(u, v, 4, 4, 19));
  px.h = 0.5 + 0.3 * agg - puddle * 0.15;
  setCol(px, p.base ?? [46, 48, 54], 0.7 + 0.6 * agg);
  shade(px, 0.85 + 0.3 * pat);
  shade(px, 1 - puddle * 0.45);
  px.rough = mix(0.82, 0.07, puddle); px.metal = 0; px.ao = 0.8 + 0.2 * agg;
  // Cracks.
  const crack = smooth(0.012, 0.0, Math.abs(fbm(u, v, 7, 3, 33) - 0.5));
  px.h -= crack * 0.25; shade(px, 1 - crack * 0.5);
  // A dashed line down the middle and a solid edge line.
  const line = (c: RGB, d: number, w: number, dash: boolean) => {
    if (d < w && (!dash || frac(u * 4) < 0.55)) {
      const worn = smooth(0.45, 0.65, fbm(u, v, 30, 3, 6));
      lerpCol(px, c, 0.9 * (1 - worn * 0.7) * (1 - puddle * 0.4)); px.rough = 0.55; px.h += 0.01;
    }
  };
  line(p.line ?? [215, 215, 205], Math.abs(v - 0.5), 0.012, true);
  line(p.line2 ?? [225, 190, 60], Math.abs(v - 0.06), 0.01, false);
};

/** Painted steel panels: bevelled seams, rivets, worn paint over bare metal, rust and grime. */
const plates: Gen = (u, v, px, p) => {
  const cols = p.cols ?? 2, rows = p.rows ?? 2;
  const sx = u * cols, sy = v * rows;
  const fx = frac(sx), fy = frac(sy);
  const e = Math.min(fx, 1 - fx, fy, 1 - fy);
  const bevel = smooth(0.0, 0.05, e);
  const seam = smooth(0.0, 0.012, e);
  const edgeWear = 1 - smooth(0.02, 0.16, e);
  const w = fbm(u, v, 9, 5, 12);
  const scratch = stretched(u, v, 3, 140, 4) * 0.5 + stretched(u, v, 160, 4, 6) * 0.5;
  const worn = smooth(p.wearAt ?? 0.62, (p.wearAt ?? 0.62) + 0.1, w * 0.75 + edgeWear * 0.55 + (scratch > 0.93 ? 0.4 : 0) - 0.18);
  px.h = 0.65 + 0.06 * fbm(u, v, 48, 2, 3) - (1 - seam) * 0.4 - (1 - bevel) * 0.1;
  // Rivets at the panel corners.
  for (const [cx, cy] of [[0.09, 0.09], [0.91, 0.09], [0.09, 0.91], [0.91, 0.91]]) {
    const dx = (fx - cx) * cols, dy = (fy - cy) * rows;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 0.13) { px.h += (1 - d / 0.13) * 0.3; }
  }
  setCol(px, p.base ?? [70, 168, 178], 0.9 + 0.2 * fbm(u, v, 14, 3, 21));
  shade(px, 0.55 + 0.45 * seam);
  // Streaks of grime running down.
  const streak = stretched(u, v, 22, 3, 9) * smooth(0.45, 0.8, fbm(u, v, 4, 3, 15));
  shade(px, 1 - streak * 0.28);
  px.rough = (p.rough ?? 0.48) + 0.2 * w; px.metal = p.metal ?? 0.1;
  if (worn > 0) {
    lerpCol(px, [158, 160, 166], worn);
    px.metal = mix(px.metal, 1, worn); px.rough = mix(px.rough, 0.38 + 0.3 * scratch, worn);
    px.h -= worn * 0.04;
  }
  const rust = smooth(p.rustAt ?? 0.74, 0.9, fbm(u, v, 6, 5, 27) + (1 - fy) * 0.05) * (p.rust ?? 0.8);
  if (rust > 0) { lerpCol(px, [128, 70, 34], rust * 0.8); px.metal = mix(px.metal, 0, rust); px.rough = mix(px.rough, 0.9, rust); }
  if (p.stripe) {
    // A bright band across the panels.
    const d = Math.abs(v - 0.32);
    if (d < 0.025) { lerpCol(px, p.stripe, 0.85 * (1 - worn * 0.7)); px.metal = 0; px.rough = 0.4; }
  }
  if (p.frost) lerpCol(px, [235, 244, 252], smooth(0.3, 0.95, fbm(u, v, 16, 5, 51) * 0.8 + (1 - v) * 0.3) * p.frost * 0.7);
  px.ao = 0.6 + 0.4 * seam * (0.8 + 0.2 * bevel);
};

/** Corrugated sheet metal (shipping containers, outer walls). */
const corrugated: Gen = (u, v, px, p) => {
  const ribs = p.ribs ?? 24;
  const phase = u * ribs;
  const rib = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
  const w = fbm(u, v, 8, 5, 14);
  const edge = smooth(0.0, 0.03, Math.min(v, 1 - v));
  px.h = 0.5 + 0.4 * rib * edge + 0.04 * fbm(u, v, 64, 2, 2);
  setCol(px, p.base ?? [52, 96, 150], 0.82 + 0.3 * rib);
  shade(px, 0.9 + 0.2 * fbm(u, v, 16, 3, 33));
  // Bottom and top bands are flat, darker steel.
  const band = smooth(0.075, 0.06, v) + smooth(0.925, 0.94, v);
  lerpCol(px, [60, 62, 68], clamp01(band) * 0.8);
  const dent = smooth(0.62, 0.78, fbm(u, v, 3, 4, 44));
  shade(px, 1 - dent * 0.2);
  px.rough = 0.5 + 0.2 * w; px.metal = 0.2;
  const rustMask = smooth(0.55, 0.85, fbm(u, v, 7, 5, 18) + (1 - v) * 0.18 * (p.rustLow ?? 1) + (v < 0.12 ? 0.2 : 0));
  const worn = smooth(0.68, 0.8, fbm(u, v, 11, 5, 66) + rib * 0.1);
  if (worn > 0) { lerpCol(px, [150, 152, 158], worn * 0.8); px.metal = mix(px.metal, 1, worn); px.rough = mix(px.rough, 0.42, worn); }
  if (rustMask > 0) { lerpCol(px, [120, 66, 32], rustMask * 0.7); px.metal = mix(px.metal, 0, rustMask); px.rough = mix(px.rough, 0.92, rustMask); }
  // Door handles and a stencil bar, for a container look.
  if (p.door && u > 0.46 && u < 0.54 && v > 0.3 && v < 0.7) { lerpCol(px, [180, 182, 186], 0.6); px.metal = 0.9; px.rough = 0.35; px.h += 0.12; }
  px.ao = 0.6 + 0.4 * (0.5 + 0.5 * rib);
};

/** Brick or cut stone laid in rows. */
const bricks: Gen = (u, v, px, p) => {
  const rows = p.rows ?? 8, cols = p.cols ?? 4;
  // Hand-cut look: the coordinates wobble a little.
  const wob = (p.wobble ?? 0.0) * (fbm(u, v, 6, 3, 5) - 0.5);
  const wob2 = (p.wobble ?? 0.0) * (fbm(u, v, 6, 3, 15) - 0.5);
  const sy = (v + wob2) * rows;
  const row = Math.floor(sy);
  const off = (row % 2) * 0.5;
  const sx = (u + wob) * cols + off;
  const col = Math.floor(sx);
  const fx = frac(sx), fy = frac(sy);
  const mortar = p.mortar ?? 0.07;
  const ex = Math.min(fx, 1 - fx) * (rows / cols), ey = Math.min(fy, 1 - fy);
  const e = Math.min(ex, ey);
  const inB = smooth(mortar * 0.5, mortar * 1.6, e);
  const tint = hash2(((col % cols) + cols) % cols, ((row % rows) + rows) % rows, 3);
  const palette: RGB[] = p.colors ?? [[150, 84, 62], [172, 96, 70], [128, 70, 54]];
  const c = palette[Math.floor(tint * palette.length) % palette.length];
  const chip = fbm(u, v, 40, 3, 7);
  px.h = 0.3 + 0.55 * inB + 0.12 * chip;
  setCol(px, c, 0.86 + 0.28 * hash2(col, row, 9));
  shade(px, 0.82 + 0.36 * chip);
  lerpCol(px, p.mortarColor ?? [168, 160, 148], 1 - inB);
  shade(px, 0.82 + 0.2 * fbm(u, v, 30, 2, 8));
  const soot = smooth(0.58, 0.8, fbm(u, v, 4, 5, 77));
  shade(px, 1 - soot * 0.3);
  px.rough = 0.88 + 0.1 * chip; px.metal = 0;
  px.ao = 0.55 + 0.45 * inB;
};

/** Poured concrete panels with tie holes, stains and hairline cracks. */
const concrete: Gen = (u, v, px, p) => {
  const pr = p.panelsY ?? 2, pc = p.panelsX ?? 2;
  const fx = frac(u * pc), fy = frac(v * pr);
  const e = Math.min(fx, 1 - fx, fy, 1 - fy);
  const seam = smooth(0.0, 0.014, e);
  const grain = fbm(u, v, 80, 3, 2);
  const cloud = fbm(u, v, 5, 5, 6);
  px.h = 0.6 + 0.2 * grain - (1 - seam) * 0.5;
  setCol(px, p.base ?? [160, 162, 164], 0.78 + 0.4 * cloud);
  shade(px, 0.9 + 0.2 * grain);
  shade(px, 0.55 + 0.45 * seam);
  // Tie holes on a grid.
  const hx = frac(u * pc * 2 + 0.25) - 0.5, hy = frac(v * pr * 2 + 0.25) - 0.5;
  const hd = Math.sqrt(hx * hx + hy * hy);
  if (hd < 0.045) { shade(px, 0.55); px.h -= 0.2 * (1 - hd / 0.045); }
  const stain = smooth(0.58, 0.75, fbm(u, v, 4, 5, 31)) * (0.4 + 0.6 * (1 - v));
  shade(px, 1 - stain * 0.4);
  if (p.stainColor) lerpCol(px, p.stainColor, stain * 0.5);
  const crack = smooth(0.0035, 0.0, Math.abs(fbm(u, v, 6, 4, 55) - 0.5));
  px.h -= crack * 0.2; shade(px, 1 - crack * 0.3);
  px.rough = 0.85 + 0.12 * grain; px.metal = 0;
  px.ao = 0.55 + 0.45 * seam;
  if (p.frost) lerpCol(px, [236, 244, 252], smooth(0.3, 0.95, fbm(u, v, 14, 5, 71) * 0.8 + (1 - v) * 0.3) * p.frost * 0.7);
  if (p.stripe) { const d = Math.abs(v - 0.2); if (d < 0.03) { lerpCol(px, p.stripe, 0.9); px.rough = 0.45; } }
};

/** Wooden planks in a frame with a diagonal brace: crates. */
const planks: Gen = (u, v, px, p) => {
  const frame = 0.13;
  const inFrame = u < frame || u > 1 - frame || v < frame || v > 1 - frame;
  const dBrace = Math.abs((u - v)) * 0.7071;
  const brace = dBrace < 0.065 && !inFrame;
  let local = u;
  let n = 5;
  let plankIdx = Math.floor(u * n);
  if (inFrame) { local = u < frame || u > 1 - frame ? v : u; n = 1; plankIdx = u < frame ? 11 : u > 1 - frame ? 12 : v < frame ? 13 : 14; }
  const grainAxisU = inFrame && (v < frame || v > 1 - frame) ? 1 : 0;
  // Grain runs along the plank.
  const g = grainAxisU ? stretched(u, v, 8, 96, 5 + plankIdx) : stretched(u, v, 96, 8, 5 + plankIdx);
  const g2 = grainAxisU ? stretched(u, v, 4, 40, 9) : stretched(u, v, 40, 4, 9);
  const palette: RGB = p.base ?? [160, 116, 66];
  const tint = hash2(plankIdx, 5, 4);
  setCol(px, palette, 0.78 + 0.35 * tint);
  shade(px, 0.78 + 0.34 * g + 0.2 * (g2 - 0.5));
  if (brace) shade(px, 0.88);
  const plankEdge = inFrame || brace ? 1 : smooth(0.0, 0.02, Math.min(frac(u * 5), 1 - frac(u * 5)));
  px.h = 0.55 + 0.1 * g + (inFrame ? 0.18 : 0) + (brace ? 0.16 : 0) - (1 - plankEdge) * 0.35;
  // Frame edge shadow.
  shade(px, 0.5 + 0.5 * plankEdge);
  // Knots.
  const kx = frac(u * 3.1 + plankIdx * 0.37) - 0.5, ky = frac(v * 2.3 + plankIdx * 0.21) - 0.5;
  if (hash2(plankIdx, 77, 1) > 0.7 && kx * kx + ky * ky < 0.004) { shade(px, 0.55); px.h -= 0.1; }
  // Nails at the frame corners.
  for (const [nx, ny] of [[0.065, 0.065], [0.935, 0.065], [0.065, 0.935], [0.935, 0.935], [0.5, 0.5]]) {
    const d = Math.hypot(u - nx, v - ny);
    if (d < 0.02) { setCol(px, [60, 62, 66]); px.metal = 0.9; px.rough = 0.4; px.h += 0.2; }
  }
  const dirt = smooth(0.55, 0.78, fbm(u, v, 6, 4, 25));
  shade(px, 1 - dirt * 0.25);
  if (p.frost) lerpCol(px, [230, 240, 250], smooth(0.35, 0.95, fbm(u, v, 14, 4, 31)) * p.frost * 0.7);
  if (px.metal < 0.5) px.rough = (p.rough ?? 0.72) + 0.2 * g;
  px.ao = 0.6 + 0.4 * plankEdge;
};

/** Plain boards, no frame: floorboards, cabin walls and plank roofs. Tiles in both directions. */
const boards: Gen = (u, v, px, p) => {
  const n: number = p.rows ?? 8;
  const row = Math.floor(v * n);
  const fv = frac(v * n);
  const stagger = hash2(row, 3, 8);
  const ju = u * 2 + stagger; // two boards per tile along u, joints staggered from row to row
  const board = row * 7 + Math.floor(ju);
  const fj = frac(ju);
  const g = stretched(u, v, 8, 96, 5 + (board & 7));
  const g2 = stretched(u, v, 4, 40, 9);
  const palette: RGB = p.base ?? [140, 100, 62];
  setCol(px, palette, 0.78 + 0.34 * hash2(board, 5, 4));
  shade(px, 0.8 + 0.32 * g + 0.2 * (g2 - 0.5));
  const gapV = smooth(0.0, 0.07, Math.min(fv, 1 - fv));
  const gapU = smooth(0.0, 0.012, Math.min(fj, 1 - fj));
  const edge = Math.min(gapV, gapU);
  px.h = 0.58 + 0.1 * g - (1 - edge) * 0.4;
  shade(px, 0.45 + 0.55 * edge);
  // Knots and nails near the board ends.
  const kx = frac(u * 2.3 + board * 0.37) - 0.5, ky = fv - 0.5;
  if (hash2(board, 77, 1) > 0.75 && kx * kx * 0.3 + ky * ky < 0.02) { shade(px, 0.6); px.h -= 0.08; }
  for (const nu of [0.04, 0.96]) {
    const d = Math.hypot((fj - nu) * 3, (fv - 0.5) * 0.7);
    if (d < 0.05) { setCol(px, [60, 62, 66]); px.metal = 0.9; px.rough = 0.4; px.h += 0.15; }
  }
  const dirt = smooth(0.55, 0.78, fbm(u, v, 6, 4, 25));
  shade(px, 1 - dirt * 0.25);
  if (p.frost) lerpCol(px, [230, 240, 250], smooth(0.35, 0.95, fbm(u, v, 14, 4, 31)) * p.frost * 0.7);
  if (px.metal < 0.5) px.rough = (p.rough ?? 0.75) + 0.2 * g;
  px.ao = 0.6 + 0.4 * edge;
};

// ---- weapon materials ------------------------------------------------------------------------

/** Dark blued steel with machining marks and worn edges. */
const gunmetal: Gen = (u, v, px, p) => {
  const mach = stretched(u, v, 3, 220, 4) * 0.6 + stretched(u, v, 5, 90, 8) * 0.4;
  const w = fbm(u, v, 10, 5, 12);
  const fine = fbm(u, v, 100, 2, 3);
  px.h = 0.5 + 0.12 * mach + 0.05 * fine;
  setCol(px, p.base ?? [44, 47, 54], 0.8 + 0.4 * mach);
  shade(px, 0.9 + 0.2 * fine);
  const wear = smooth(0.7, 0.82, w + (mach > 0.92 ? 0.1 : 0));
  lerpCol(px, [138, 140, 146], wear * 0.85);
  px.rough = mix(0.36 + 0.2 * mach, 0.3, wear); px.metal = mix(0.85, 1, wear);
  px.ao = 0.85 + 0.15 * fine;
};

/** Matte polymer with a stippled grip texture. */
const polymer: Gen = (u, v, px, p) => {
  const dots = vnoise(u * 90, v * 90, 90, 90, 5);
  const stip = smooth(0.35, 0.8, dots);
  const w = fbm(u, v, 8, 4, 9);
  px.h = 0.4 + 0.45 * stip + 0.05 * w;
  setCol(px, p.base ?? [30, 32, 35], 0.85 + 0.3 * w);
  const wear = smooth(0.74, 0.86, fbm(u, v, 12, 5, 61));
  lerpCol(px, [70, 72, 76], wear * 0.5);
  px.rough = 0.62 + 0.25 * stip; px.metal = 0; px.ao = 0.75 + 0.25 * stip;
};

/** Walnut or beech wood with grain and a satin finish. */
const wood: Gen = (u, v, px, p) => {
  const warp = fbm(u, v, 3, 3, 2) * 0.12;
  const ring = Math.sin(((u + warp) * 14 + stretched(u, v, 5, 60, 3) * 1.5) * Math.PI * 2) * 0.5 + 0.5;
  const g = stretched(u, v, 70, 6, 4);
  const base: RGB = p.base ?? [98, 56, 30];
  setCol(px, base, 0.72 + 0.35 * ring);
  shade(px, 0.85 + 0.3 * g);
  const pore = smooth(0.7, 0.9, stretched(u, v, 160, 10, 8));
  shade(px, 1 - pore * 0.25);
  px.h = 0.5 + 0.12 * g - pore * 0.1;
  px.rough = 0.5 + 0.2 * g; px.metal = 0; px.ao = 0.85 + 0.15 * g;
};

/** Anodised aluminium: a smooth grey with a fine brushed grain. */
const anodized: Gen = (u, v, px, p) => {
  const brushed = stretched(u, v, 4, 260, 6);
  const w = fbm(u, v, 9, 4, 17);
  px.h = 0.5 + 0.06 * brushed;
  setCol(px, p.base ?? [96, 100, 108], 0.85 + 0.3 * brushed);
  const wear = smooth(0.72, 0.84, w);
  lerpCol(px, [172, 174, 180], wear * 0.6);
  px.rough = mix(0.42 + 0.1 * brushed, 0.3, wear); px.metal = 0.9; px.ao = 0.9;
};

/** A polished blade: bright steel with long grind lines. */
const steelblade: Gen = (u, v, px) => {
  const g = stretched(u, v, 2, 300, 5);
  px.h = 0.5 + 0.04 * g;
  setCol(px, [188, 192, 200], 0.8 + 0.35 * g);
  const spot = smooth(0.74, 0.86, fbm(u, v, 12, 4, 29));
  lerpCol(px, [120, 124, 132], spot * 0.5);
  px.rough = 0.2 + 0.2 * g + spot * 0.25; px.metal = 1; px.ao = 1;
};

/** Rubber: matte, with a fine pebbled texture. */
const rubber: Gen = (u, v, px) => {
  const dots = vnoise(u * 70, v * 70, 70, 70, 7);
  px.h = 0.5 + 0.3 * dots;
  setCol(px, [22, 23, 25], 0.8 + 0.4 * dots);
  px.rough = 0.88; px.metal = 0; px.ao = 0.8 + 0.2 * dots;
};

/** Brass: warm yellow metal with fine scratches. */
const brass: Gen = (u, v, px) => {
  const s = stretched(u, v, 3, 160, 5);
  px.h = 0.5 + 0.05 * s;
  setCol(px, [200, 160, 70], 0.8 + 0.3 * s);
  px.rough = 0.32 + 0.15 * s; px.metal = 1; px.ao = 1;
};

const GENS: Record<GenName, Gen> = {
  slabs, sand, snow, asphalt, plates, corrugated, bricks, concrete, planks, boards, gunmetal, polymer, wood, anodized, steelblade, rubber, brass,
};

// ---------------------------------------------------------------------------------------------
// From a height/colour/ORM description to three textures
// ---------------------------------------------------------------------------------------------

/** Blurs a wrapped height field (a box blur, separable): used to find the cavities for ambient occlusion. */
function blurWrap(src: Float32Array, n: number, radius: number): Float32Array {
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  const w = 2 * radius + 1;
  for (let y = 0; y < n; y++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[y * n + ((k % n) + n) % n];
    for (let x = 0; x < n; x++) {
      tmp[y * n + x] = acc / w;
      acc += src[y * n + ((x + radius + 1) % n)] - src[y * n + (((x - radius) % n) + n) % n];
    }
  }
  for (let x = 0; x < n; x++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += tmp[((k % n) + n) % n * n + x];
    for (let y = 0; y < n; y++) {
      out[y * n + x] = acc / w;
      acc += tmp[((y + radius + 1) % n) * n + x] - tmp[(((y - radius) % n) + n) % n * n + x];
    }
  }
  return out;
}

function toTexture(canvas: HTMLCanvasElement, srgb: boolean, aniso: number): any {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

/** Runs a generator over a square and turns the result into the three maps. */
export function buildSurface(recipe: SurfaceRecipe, aniso: number): PbrSet {
  const n = recipe.size ?? 512;
  const gen = GENS[recipe.gen];
  const p = recipe.p ?? {};
  const H = new Float32Array(n * n);
  const col = new Uint8ClampedArray(n * n * 4);
  const orm = new Uint8ClampedArray(n * n * 4);
  const px: Px = { h: 0.5, r: 128, g: 128, b: 128, rough: 0.7, metal: 0, ao: 1 };
  const AO = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    const v = (y + 0.5) / n;
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      px.h = 0.5; px.r = px.g = px.b = 128; px.rough = 0.7; px.metal = 0; px.ao = 1;
      gen(u, v, px, p);
      const i = y * n + x;
      H[i] = px.h;
      AO[i] = px.ao;
      const o = i * 4;
      col[o] = px.r; col[o + 1] = px.g; col[o + 2] = px.b; col[o + 3] = 255;
      orm[o + 1] = clamp01(px.rough) * 255; orm[o + 2] = clamp01(px.metal) * 255; orm[o + 3] = 255;
    }
  }
  // Cavities are darker: compare the height with a blurred copy of itself.
  const blur = blurWrap(H, n, Math.max(2, Math.round(n / 48)));
  for (let i = 0; i < n * n; i++) orm[i * 4] = clamp01(AO[i] * (0.82 + (H[i] - blur[i]) * 3.2)) * 255;
  // The normal map, from the height field (wrapping at the edges so it tiles).
  const nrm = new Uint8ClampedArray(n * n * 4);
  const s = (recipe.bump ?? 1) * 5.5;
  for (let y = 0; y < n; y++) {
    const ym = ((y - 1 + n) % n) * n, yp = ((y + 1) % n) * n, yc = y * n;
    for (let x = 0; x < n; x++) {
      const xm = (x - 1 + n) % n, xp = (x + 1) % n;
      const dx = (H[yc + xp] - H[yc + xm]) * s;
      const dy = (H[yp + x] - H[ym + x]) * s;
      const nx = -dx, ny = dy, nz = 1;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const o = (yc + x) * 4;
      nrm[o] = (nx * l * 0.5 + 0.5) * 255; nrm[o + 1] = (ny * l * 0.5 + 0.5) * 255; nrm[o + 2] = (nz * l * 0.5 + 0.5) * 255; nrm[o + 3] = 255;
    }
  }
  const make = (data: Uint8ClampedArray): HTMLCanvasElement => {
    const c = document.createElement('canvas'); c.width = c.height = n;
    c.getContext('2d')!.putImageData(new ImageData(data as any, n, n), 0, 0);
    return c;
  };
  return {
    map: toTexture(make(col), true, aniso),
    normal: toTexture(make(nrm), false, aniso),
    orm: toTexture(make(orm), false, aniso),
  };
}

const cache = new Map<string, PbrSet>();
const recipeKey = (r: SurfaceRecipe) => `${r.gen}|${r.size ?? 512}|${r.bump ?? 1}|${JSON.stringify(r.p ?? {})}`;

/** A surface for a recipe, generated once and shared. */
export function getSurface(recipe: SurfaceRecipe, aniso: number): PbrSet {
  const key = recipeKey(recipe);
  let s = cache.get(key);
  if (!s) { s = buildSurface(recipe, aniso); cache.set(key, s); }
  return s;
}
export const hasSurface = (recipe: SurfaceRecipe): boolean => cache.has(recipeKey(recipe));

/** Frees the graphics memory of a surface nobody draws any more (a map that was left). */
export function releaseSurface(recipe: SurfaceRecipe): void {
  const key = recipeKey(recipe);
  const s = cache.get(key);
  if (!s) return;
  s.map.dispose(); s.normal.dispose(); s.orm.dispose();
  cache.delete(key);
}
export const surfaceKey = recipeKey;

/** A standard PBR material from a surface: the ORM map drives occlusion, roughness and metalness. */
export function pbrMaterial(set: PbrSet, o: { normalScale?: number; vertexColors?: boolean; color?: number; envIntensity?: number; aoIntensity?: number; side?: any } = {}): any {
  const m = new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normal, normalScale: new THREE.Vector2(o.normalScale ?? 1, o.normalScale ?? 1),
    aoMap: set.orm, aoMapIntensity: o.aoIntensity ?? 1, roughnessMap: set.orm, metalnessMap: set.orm,
    roughness: 1, metalness: 1, vertexColors: !!o.vertexColors,
    color: o.color ?? 0xffffff,
  });
  if (o.envIntensity !== undefined) m.envMapIntensity = o.envIntensity;
  if (o.side !== undefined) m.side = o.side;
  return m;
}

// ---------------------------------------------------------------------------------------------
// Small sprites for the effects
// ---------------------------------------------------------------------------------------------

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** A soft round sprite (flashes, smoke, sparks). */
export function softDot(): any {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A puff of smoke: a few soft blobs piled up, white with an alpha so it can be tinted (and drawn normally, not added). */
export function smokePuff(): any {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  let s = 7;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 30, r = 16 + rnd() * 20;
    const px = 64 + Math.cos(a) * d, py = 64 + Math.sin(a) * d;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(255,255,255,${0.16 + rnd() * 0.12})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }
  // Fade the edge so the square never shows.
  const e = x.createRadialGradient(64, 64, 34, 64, 64, 64);
  e.addColorStop(0, 'rgba(0,0,0,0)'); e.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out'; x.fillStyle = e; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A muzzle-flash star. */
export function flashStar(): any {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.translate(64, 64);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 60);
  g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(0.25, 'rgba(255,214,120,.85)'); g.addColorStop(1, 'rgba(255,120,20,0)');
  x.fillStyle = g;
  for (let i = 0; i < 6; i++) {
    x.rotate(Math.PI / 3);
    x.beginPath(); x.moveTo(0, -5); x.lineTo(60, 0); x.lineTo(0, 5); x.closePath(); x.fill();
  }
  x.beginPath(); x.arc(0, 0, 26, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A bullet hole with a scorched ring, for walls. */
export function bulletHole(): any {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,.95)'); g.addColorStop(0.22, 'rgba(10,10,10,.9)'); g.addColorStop(0.45, 'rgba(25,22,20,.55)'); g.addColorStop(1, 'rgba(25,22,20,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const r = rng(5);
  x.strokeStyle = 'rgba(0,0,0,.5)'; x.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.28, l = 10 + r() * 16;
    x.beginPath(); x.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6); x.lineTo(32 + Math.cos(a) * l, 32 + Math.sin(a) * l); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
