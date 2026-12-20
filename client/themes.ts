/**
 * How each map looks: the sky, the light, the fog and the PBR material of every surface. A theme only
 * describes; world.ts builds it. Colours are 0xRRGGBB, sizes in metres.
 */
import type { StepSurface } from './audio';
import type { SurfaceRecipe } from './textures';

export type Role = 'floor' | 'wall' | 'tower' | 'block' | 'crate' | 'outer' | 'house' | 'roof' | 'indoor';

export interface Surface {
  recipe: SurfaceRecipe;
  /** Metres one repeat of the texture covers, across and up (the floor uses `across` both ways). */
  across: number;
  up: number;
  /** Normal-map strength in the material. */
  normal?: number;
  /** Colours to tint each box with (picked by the box's position), for variety (shipping containers). */
  tints?: number[];
}

export interface ThemeLight { fx: number; fz: number; y: number; color: number; intensity: number; distance: number }

export interface Theme {
  id: 'foundry' | 'dust' | 'neon' | 'frost';
  sky: { top: number; horizon: number; ground: number; sunDir: [number, number, number]; sunColor: number; cloud: number; cloudColor: number; stars: number; sunSize: number };
  fog: { color: number; near: number; far: number };
  hemi: { sky: number; ground: number; intensity: number };
  sun: { color: number; intensity: number };
  envIntensity: number;
  exposure: number;
  /** Colours of the light strips on the walls and tower roofs. */
  glow: { a: number; b: number };
  surfaces: Record<Role, Surface>;
  /** Coloured point lights, placed by fractions of the map size. */
  lights: ThemeLight[];
  weather: 'none' | 'snow' | 'rain' | 'dust';
  /** The sound of the floor underfoot. */
  steps: StepSurface;
}

const FOUNDRY: Theme = {
  id: 'foundry',
  sky: { top: 0x2f6fc2, horizon: 0xbcd8ef, ground: 0x6f7a82, sunDir: [-0.42, 0.62, 0.66], sunColor: 0xfff0d0, cloud: 0.5, cloudColor: 0xe8eef8, stars: 0, sunSize: 1 },
  fog: { color: 0xb4cde4, near: 50, far: 170 },
  hemi: { sky: 0xcfe3f7, ground: 0x7a7266, intensity: 1.35 },
  sun: { color: 0xfff0d4, intensity: 4.2 },
  envIntensity: 0.9,
  exposure: 1.05,
  glow: { a: 0x38d6ff, b: 0xffb020 },
  surfaces: {
    floor: { recipe: { gen: 'slabs', p: { base: [128, 130, 136], slabs: 4, lane: [226, 190, 70] } }, across: 4, up: 4, normal: 1.2 },
    wall: { recipe: { gen: 'bricks', p: { colors: [[150, 84, 62], [170, 96, 70], [128, 70, 54], [160, 92, 66]], rows: 8, cols: 4, mortar: 0.07 } }, across: 4, up: 4, normal: 1.3 },
    tower: { recipe: { gen: 'plates', p: { base: [58, 160, 172], cols: 2, rows: 2, metal: 0.15, stripe: [218, 176, 62], rust: 0.5 } }, across: 3, up: 3, normal: 1.1 },
    block: { recipe: { gen: 'bricks', p: { colors: [[196, 170, 120], [184, 156, 108], [206, 182, 132]], rows: 4, cols: 2, mortar: 0.06, wobble: 0.015, mortarColor: [176, 158, 126] } }, across: 2, up: 2, normal: 1.2 },
    crate: { recipe: { gen: 'planks', size: 256, p: { base: [160, 116, 66] } }, across: 1, up: 1, normal: 1.2 },
    outer: { recipe: { gen: 'corrugated', p: { base: [96, 112, 134], ribs: 24, rustLow: 0.8 } }, across: 6, up: 9, normal: 1.2 },
    // Workshops: painted sheet-metal walls, dark plate roofs, plank floors.
    house: { recipe: { gen: 'corrugated', p: { base: [176, 184, 192], ribs: 16, rustLow: 0.5 } }, across: 3, up: 3, normal: 1.3 },
    roof: { recipe: { gen: 'plates', p: { base: [74, 84, 98], cols: 2, rows: 2, metal: 0.3, rust: 0.4 } }, across: 3, up: 3, normal: 1.1 },
    indoor: { recipe: { gen: 'boards', size: 256, p: { base: [118, 92, 62], rows: 8 } }, across: 2, up: 2, normal: 1.1 },
  },
  lights: [],
  weather: 'none',
  steps: 'concrete',
};

const DUST: Theme = {
  id: 'dust',
  sky: { top: 0x3a86d6, horizon: 0xf2dcb2, ground: 0xb39a70, sunDir: [0.5, 0.52, -0.62], sunColor: 0xffe2b0, cloud: 0.18, cloudColor: 0xfff2dc, stars: 0, sunSize: 1.3 },
  fog: { color: 0xe6d2ac, near: 45, far: 160 },
  hemi: { sky: 0xffe9c8, ground: 0xb08a5a, intensity: 1.4 },
  sun: { color: 0xffe0b0, intensity: 4.8 },
  envIntensity: 0.8,
  exposure: 1.1,
  glow: { a: 0xffb040, b: 0xff6a30 },
  surfaces: {
    floor: { recipe: { gen: 'sand', p: { base: [208, 172, 114] } }, across: 6, up: 6, normal: 1.0 },
    wall: { recipe: { gen: 'bricks', p: { colors: [[206, 174, 124], [194, 160, 110], [216, 186, 138], [186, 150, 102]], rows: 6, cols: 3, mortar: 0.05, wobble: 0.02, mortarColor: [178, 158, 124] } }, across: 4, up: 4, normal: 1.3 },
    tower: { recipe: { gen: 'bricks', p: { colors: [[172, 122, 86], [160, 110, 78], [182, 134, 96]], rows: 5, cols: 3, mortar: 0.06, wobble: 0.025, mortarColor: [150, 130, 104] } }, across: 3, up: 3, normal: 1.3 },
    block: { recipe: { gen: 'concrete', p: { base: [204, 190, 164], panelsX: 2, panelsY: 2, stainColor: [150, 120, 80] } }, across: 2, up: 2, normal: 1.1 },
    crate: { recipe: { gen: 'planks', size: 256, p: { base: [190, 150, 98] } }, across: 1, up: 1, normal: 1.2 },
    outer: { recipe: { gen: 'bricks', p: { colors: [[198, 160, 108], [184, 144, 96], [210, 172, 120], [170, 132, 88]], rows: 12, cols: 3, mortar: 0.04, wobble: 0.04, mortarColor: [160, 138, 104] } }, across: 6, up: 9, normal: 1.5 },
    // Adobe houses: pale plaster, plank roofs, hard floors.
    house: { recipe: { gen: 'concrete', p: { base: [230, 208, 168], panelsX: 1, panelsY: 1, stainColor: [176, 140, 96] } }, across: 3, up: 3, normal: 1.0 },
    roof: { recipe: { gen: 'boards', size: 256, p: { base: [150, 104, 64], rows: 6 } }, across: 2, up: 2, normal: 1.2 },
    indoor: { recipe: { gen: 'concrete', p: { base: [196, 170, 130], panelsX: 2, panelsY: 2, stainColor: [140, 110, 76] } }, across: 2, up: 2, normal: 1.0 },
  },
  lights: [],
  weather: 'dust',
  steps: 'sand',
};

const NEON: Theme = {
  id: 'neon',
  sky: { top: 0x050818, horizon: 0x3a1a52, ground: 0x07080f, sunDir: [0.3, 0.46, -0.84], sunColor: 0xb8c8ff, cloud: 0.35, cloudColor: 0x3a2a5c, stars: 1, sunSize: 1.6 },
  fog: { color: 0x1a1230, near: 22, far: 120 },
  hemi: { sky: 0x5a6ec0, ground: 0x1c1226, intensity: 0.62 },
  sun: { color: 0x8aa2ff, intensity: 1.25 },
  envIntensity: 0.55,
  exposure: 1.3,
  glow: { a: 0xff2fa6, b: 0x22d8ff },
  surfaces: {
    floor: { recipe: { gen: 'asphalt', p: { base: [48, 50, 58], wet: 0.5 } }, across: 6, up: 6, normal: 0.9 },
    wall: { recipe: { gen: 'concrete', p: { base: [98, 102, 114], panelsX: 2, panelsY: 2, stripe: [255, 60, 190] } }, across: 4, up: 4, normal: 1.2 },
    tower: { recipe: { gen: 'corrugated', p: { base: [214, 216, 224], ribs: 18, door: true } }, across: 3, up: 3, normal: 1.4, tints: [0xc23a3a, 0x2f6fc0, 0xe08a22] },
    block: { recipe: { gen: 'corrugated', p: { base: [214, 216, 224], ribs: 12, door: true } }, across: 2, up: 2, normal: 1.4, tints: [0x1f8f8a, 0xd1a02a, 0x7a3fc0, 0x3a62c8, 0xc24a2a] },
    crate: { recipe: { gen: 'planks', size: 256, p: { base: [118, 88, 58], rough: 0.8 } }, across: 1, up: 1, normal: 1.2 },
    outer: { recipe: { gen: 'plates', p: { base: [36, 40, 54], cols: 3, rows: 3, metal: 0.3, stripe: [255, 50, 170], rust: 0.3 } }, across: 6, up: 9, normal: 1.1 },
    // Warehouses and offices: dark panels with a cyan line, black roofs, concrete floors.
    house: { recipe: { gen: 'plates', p: { base: [92, 100, 130], cols: 2, rows: 2, metal: 0.4, stripe: [34, 216, 255], rust: 0.15 } }, across: 3, up: 3, normal: 1.1 },
    roof: { recipe: { gen: 'plates', p: { base: [30, 34, 46], cols: 3, rows: 3, metal: 0.5, rust: 0.2 } }, across: 3, up: 3, normal: 1.0 },
    indoor: { recipe: { gen: 'concrete', p: { base: [104, 106, 126], panelsX: 2, panelsY: 2, stripe: [255, 60, 190] } }, across: 2, up: 2, normal: 1.0 },
  },
  lights: [
    { fx: 0.25, fz: 0.25, y: 6.5, color: 0xff2fa6, intensity: 300, distance: 46 },
    { fx: 0.75, fz: 0.25, y: 6.5, color: 0x22d8ff, intensity: 300, distance: 46 },
    { fx: 0.25, fz: 0.75, y: 6.5, color: 0x22d8ff, intensity: 300, distance: 46 },
    { fx: 0.75, fz: 0.75, y: 6.5, color: 0xff2fa6, intensity: 300, distance: 46 },
    { fx: 0.5, fz: 0.5, y: 8, color: 0x9a6bff, intensity: 360, distance: 40 },
    { fx: 0.5, fz: 0.12, y: 6.5, color: 0x22d8ff, intensity: 300, distance: 46 },
    { fx: 0.5, fz: 0.88, y: 6.5, color: 0xff2fa6, intensity: 300, distance: 46 },
  ],
  weather: 'rain',
  steps: 'wet',
};

const FROST: Theme = {
  id: 'frost',
  sky: { top: 0x6f95c0, horizon: 0xe2ebf4, ground: 0xcfd9e3, sunDir: [0.3, 0.36, 0.88], sunColor: 0xffeed8, cloud: 0.85, cloudColor: 0xeef3f9, stars: 0, sunSize: 0.8 },
  fog: { color: 0xdbe6f1, near: 30, far: 125 },
  hemi: { sky: 0xdfeaff, ground: 0x8a9ab0, intensity: 1.7 },
  sun: { color: 0xfff0e0, intensity: 2.8 },
  envIntensity: 0.95,
  exposure: 1.05,
  glow: { a: 0x5ab8ff, b: 0xffa030 },
  surfaces: {
    floor: { recipe: { gen: 'snow', p: { base: [238, 243, 250], dirt: true } }, across: 8, up: 8, normal: 0.9 },
    wall: { recipe: { gen: 'concrete', p: { base: [148, 164, 182], panelsX: 2, panelsY: 2, frost: 0.75, stripe: [255, 160, 40] } }, across: 4, up: 4, normal: 1.2 },
    tower: { recipe: { gen: 'plates', p: { base: [56, 76, 100], cols: 2, rows: 2, metal: 0.2, frost: 0.5, stripe: [255, 170, 40], rust: 0.3 } }, across: 3, up: 3, normal: 1.1 },
    block: { recipe: { gen: 'plates', p: { base: [92, 116, 138], cols: 2, rows: 1, metal: 0.2, frost: 0.85, rust: 0.2 } }, across: 2, up: 2, normal: 1.1 },
    crate: { recipe: { gen: 'planks', size: 256, p: { base: [140, 110, 78], frost: 0.85 } }, across: 1, up: 1, normal: 1.2 },
    outer: { recipe: { gen: 'concrete', p: { base: [72, 84, 100], panelsX: 3, panelsY: 4, frost: 0.9 } }, across: 6, up: 9, normal: 1.2 },
    // Cabins: timber walls, snow-covered roofs, plank floors.
    house: { recipe: { gen: 'boards', size: 256, p: { base: [132, 92, 58], frost: 0.35, rows: 6 } }, across: 2, up: 2, normal: 1.3 },
    roof: { recipe: { gen: 'snow', p: { base: [240, 245, 252] } }, across: 3, up: 3, normal: 0.8 },
    indoor: { recipe: { gen: 'boards', size: 256, p: { base: [112, 82, 54], rows: 8 } }, across: 2, up: 2, normal: 1.1 },
  },
  lights: [],
  weather: 'snow',
  steps: 'snow',
};

export const THEMES: Record<Theme['id'], Theme> = { foundry: FOUNDRY, dust: DUST, neon: NEON, frost: FROST };
