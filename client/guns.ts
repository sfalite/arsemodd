/**
 * 3D weapon models, built in code from extruded side profiles, boxes, cylinders and cones (nothing to
 * download) and dressed with PBR materials: blued steel with machining marks, stippled polymer,
 * walnut, brushed aluminium, a polished blade, rubber and brass (textures.ts makes the maps).
 * Every gun points down -Z with its origin at the grip, in real-world metres. The same model is used
 * in first person (viewmodel.ts) and in the hands of the other players (avatars.ts).
 *
 * Geometry and materials are shared by every copy of a model, so building one is cheap.
 */
import * as THREE from 'three';
import { getSurface, pbrMaterial, type SurfaceRecipe } from './textures';

export interface GunModel {
  group: any;
  /** Where the bullets leave. */
  muzzle: any;
  /** Part that drops out and comes back during a reload. */
  mag: any | null;
  /** Slide, bolt or pump: kicks back when it fires. */
  slide: any | null;
  slideTravel: number;
  /** Where the hands hold it (gun space). */
  rhand: [number, number, number];
  lhand: [number, number, number];
  /** Where the gun sits in first person, from the hip and when aiming (camera space). */
  hip: [number, number, number];
  ads: [number, number, number];
  /** Reload style: 'mag' swaps a magazine, 'pump' cycles the action, 'bolt' works a bolt, 'cylinder' swings out a
   * revolver's cylinder and refills it, 'rocket' slides a new rocket into the front of the tube. */
  reload: 'mag' | 'pump' | 'bolt' | 'cylinder' | 'rocket' | 'none';
  /** The part of `mag` that spins (the cylinder's chambers) while it is being reloaded. */
  spinner?: any;
  /** Glass of a red-dot sight or optic: hidden while aiming through it (it would block the view), shown again after. */
  lenses?: any[];
}

// ---------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------

interface SurfDef { recipe: SurfaceRecipe; /** Metres one repeat of the texture covers. */ tile: number; normal: number }

const SURFS: Record<string, SurfDef> = {
  steel: { recipe: { gen: 'gunmetal', size: 256, p: { base: [84, 90, 100] } }, tile: 0.16, normal: 0.8 },
  steelDark: { recipe: { gen: 'gunmetal', size: 256, p: { base: [44, 47, 54] } }, tile: 0.16, normal: 0.8 },
  silver: { recipe: { gen: 'gunmetal', size: 256, p: { base: [160, 165, 174] } }, tile: 0.16, normal: 0.7 },
  polymer: { recipe: { gen: 'polymer', size: 256, p: { base: [52, 55, 60] } }, tile: 0.09, normal: 0.9 },
  polymerTan: { recipe: { gen: 'polymer', size: 256, p: { base: [128, 108, 74] } }, tile: 0.09, normal: 0.9 },
  wood: { recipe: { gen: 'wood', size: 256 }, tile: 0.3, normal: 0.6 },
  walnut: { recipe: { gen: 'wood', size: 256, p: { base: [74, 42, 24] } }, tile: 0.3, normal: 0.6 },
  alu: { recipe: { gen: 'anodized', size: 256 }, tile: 0.14, normal: 0.6 },
  aluDark: { recipe: { gen: 'anodized', size: 256, p: { base: [70, 74, 84] } }, tile: 0.14, normal: 0.6 },
  blade: { recipe: { gen: 'steelblade', size: 256 }, tile: 0.2, normal: 0.5 },
  rubber: { recipe: { gen: 'rubber', size: 256 }, tile: 0.06, normal: 1.0 },
  brass: { recipe: { gen: 'brass', size: 256 }, tile: 0.1, normal: 0.5 },
  olive: { recipe: { gen: 'polymer', size: 256, p: { base: [70, 84, 48] } }, tile: 0.1, normal: 0.9 },
  oliveDark: { recipe: { gen: 'polymer', size: 256, p: { base: [44, 54, 34] } }, tile: 0.1, normal: 0.9 },
};

const matCache = new Map<string, any>();
/** A PBR material for one of the surfaces above. `userData.tile` is how many metres one texture repeat covers (the geometry's UVs use it). */
function surf(key: string): any {
  let m = matCache.get(key);
  if (m) return m;
  const d = SURFS[key];
  m = pbrMaterial(getSurface(d.recipe, 8), { normalScale: d.normal, envIntensity: 1.1 });
  m.userData.tile = d.tile;
  matCache.set(key, m);
  return m;
}

let PLAIN: Record<string, any> | null = null;
/** Materials without textures: lenses, sight dots, bore holes, paint. */
function plains(): Record<string, any> {
  if (PLAIN) return PLAIN;
  PLAIN = {
    accent: new THREE.MeshStandardMaterial({ color: 0xffa81c, roughness: 0.45, metalness: 0.25 }),
    red: new THREE.MeshStandardMaterial({ color: 0xb3201a, roughness: 0.55, metalness: 0.05 }),
    black: new THREE.MeshBasicMaterial({ color: 0x0c0d10 }),
    white: new THREE.MeshBasicMaterial({ color: 0xf2f2ea }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0a2233, roughness: 0.04, metalness: 0.3, emissive: 0x1a6a9a, emissiveIntensity: 0.5 }),
    dot: new THREE.MeshBasicMaterial({ color: 0xff2a2a }),
  };
  for (const m of Object.values(PLAIN)) m.userData.tile = 0.1;
  return PLAIN;
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers. UVs are in texture repeats (metres divided by the material's tile).
// ---------------------------------------------------------------------------------------------

const geoCache = new Map<string, any>();
function cached(key: string, make: () => any): any {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
}
const tileOf = (mat: any): number => mat.userData.tile ?? 0.1;

function boxGeo(w: number, h: number, d: number, tile: number): any {
  return cached(`b|${w}|${h}|${d}|${tile}`, () => {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) {
      const f = Math.floor(i / 4);
      uv.setXY(i, uv.getX(i) * sizes[f][0] / tile, uv.getY(i) * sizes[f][1] / tile);
    }
    return g;
  });
}

/** A cone or cylinder along Z: radius `rf` at the front (-Z) end and `rr` at the rear. */
function coneGeo(rf: number, rr: number, len: number, seg: number, tile: number): any {
  return cached(`c|${rf}|${rr}|${len}|${seg}|${tile}`, () => {
    const g = new THREE.CylinderGeometry(rr, rf, len, seg, 1);
    const uv = g.attributes.uv;
    const torso = (seg + 1) * 2;
    const rmax = Math.max(rf, rr);
    for (let i = 0; i < uv.count; i++) {
      if (i < torso) uv.setXY(i, uv.getX(i) * Math.PI * 2 * rmax / tile, uv.getY(i) * len / tile);
      else uv.setXY(i, uv.getX(i) * 2 * rmax / tile, uv.getY(i) * 2 * rmax / tile);
    }
    g.rotateX(Math.PI / 2);
    return g;
  });
}

type P2 = [number, number];
/**
 * A side profile (points are [z, y] in gun space) extruded across the gun by `width`, centred on x = 0.
 * Optional holes. `bevel` rounds the edges a little.
 */
function extGeo(key: string, pts: P2[], holes: P2[][], width: number, bevel: number, tile: number): any {
  return cached(`e|${key}|${width}|${bevel}|${tile}`, () => {
    const shape = new THREE.Shape();
    pts.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
    shape.closePath();
    for (const h of holes) {
      const path = new THREE.Path();
      h.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1])));
      path.closePath();
      shape.holes.push(path);
    }
    const depth = Math.max(0.0006, width - 2 * bevel);
    const g = new THREE.ExtrudeGeometry(shape, bevel > 0
      ? { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 6 }
      : { depth, bevelEnabled: false, curveSegments: 6 });
    g.rotateY(-Math.PI / 2);
    g.translate(depth / 2, 0, 0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count * 2; i++) uv.array[i] /= tile;
    return g;
  });
}

function put(parent: any, geo: any, mat: any, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): any {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}
const box = (parent: any, w: number, h: number, d: number, x: number, y: number, z: number, mat: any, rx = 0, ry = 0, rz = 0): any =>
  put(parent, boxGeo(w, h, d, tileOf(mat)), mat, x, y, z, rx, ry, rz);
/** A cylinder lying along Z. */
const cyl = (parent: any, r: number, len: number, x: number, y: number, z: number, mat: any, seg = 16): any =>
  put(parent, coneGeo(r, r, len, seg, tileOf(mat)), mat, x, y, z);
/** A cone along Z: radius `rf` at the front, `rr` at the rear. */
const cone = (parent: any, rf: number, rr: number, len: number, x: number, y: number, z: number, mat: any, seg = 16): any =>
  put(parent, coneGeo(rf, rr, len, seg, tileOf(mat)), mat, x, y, z);
/** A cylinder standing along Y. */
function cylY(parent: any, r: number, len: number, x: number, y: number, z: number, mat: any, seg = 14): any {
  const g = cached(`cy|${r}|${len}|${seg}|${tileOf(mat)}`, () => { const q = coneGeo(r, r, len, seg, tileOf(mat)).clone(); q.rotateX(-Math.PI / 2); return q; });
  return put(parent, g, mat, x, y, z);
}
/** A cylinder lying along X. */
function cylX(parent: any, r: number, len: number, x: number, y: number, z: number, mat: any, seg = 14): any {
  const g = cached(`cx|${r}|${len}|${seg}|${tileOf(mat)}`, () => { const q = coneGeo(r, r, len, seg, tileOf(mat)).clone(); q.rotateY(Math.PI / 2); return q; });
  return put(parent, g, mat, x, y, z);
}
/** An extruded side profile. */
const ext = (parent: any, key: string, pts: P2[], width: number, mat: any, bevel = 0.0015, holes: P2[][] = [], x = 0, y = 0, z = 0): any =>
  put(parent, extGeo(key, pts, holes, width, bevel, tileOf(mat)), mat, x, y, z);

function marker(parent: any, x: number, y: number, z: number): any {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

/** A dark disc: the hole at the end of a barrel (it faces forward, or backward when `back` is set). */
function bore(parent: any, r: number, x: number, y: number, z: number, back = false): void {
  const m = new THREE.Mesh(cached(`bore|${r}`, () => new THREE.CircleGeometry(r, 14)), plains().black);
  m.position.set(x, y, z);
  m.rotation.y = back ? 0 : Math.PI;
  parent.add(m);
}

/** A row of thin cross-slots (rail slots, serrations): `n` boxes spaced `step` apart starting at z0 and going forward. */
function slots(parent: any, n: number, w: number, h: number, d: number, x: number, y: number, z0: number, step: number, mat: any): void {
  for (let i = 0; i < n; i++) box(parent, w, h, d, x, y, z0 - i * step, mat);
}

// ---------------------------------------------------------------------------------------------
// The weapons
// ---------------------------------------------------------------------------------------------

function pistol(): GunModel {
  const P = plains();
  const steel = surf('steel'), dark = surf('steelDark'), poly = surf('polymer'), silver = surf('silver');
  const g = new THREE.Group();
  // Frame: grip, dust cover and trigger guard in one piece (with the guard's opening cut out).
  ext(g, 'pistol-frame', [[0.02, 0.013], [0.02, 0.0], [0.045, -0.118], [0.004, -0.118], [-0.014, -0.05], [-0.066, -0.05], [-0.078, -0.034], [-0.082, -0.012], [-0.125, -0.012], [-0.125, 0.013]],
    0.028, poly, 0.0015, [[[-0.02, -0.02], [-0.07, -0.02], [-0.073, -0.034], [-0.064, -0.043], [-0.021, -0.043]]]);
  box(g, 0.022, 0.009, 0.05, 0, -0.019, -0.095, dark);                // light rail
  slots(g, 4, 0.0235, 0.002, 0.004, 0, -0.0235, -0.075, 0.011, P.black);
  // Trigger.
  box(g, 0.006, 0.02, 0.005, 0, -0.03, -0.033, silver, 0.45);
  // The slide, in one group so it can recoil.
  const slide = new THREE.Group(); g.add(slide);
  ext(slide, 'pistol-slide', [[0.016, 0.011], [0.016, 0.046], [0.01, 0.052], [-0.19, 0.052], [-0.198, 0.044], [-0.198, 0.011]], 0.026, steel, 0.0015);
  for (let i = 0; i < 6; i++) box(slide, 0.0272, 0.034, 0.0022, 0, 0.029, 0.005 - i * 0.0056, dark);
  for (let i = 0; i < 4; i++) box(slide, 0.0272, 0.032, 0.0022, 0, 0.029, -0.158 - i * 0.0056, dark);
  box(slide, 0.0012, 0.011, 0.04, 0.0131, 0.038, -0.05, P.black);     // ejection port
  box(slide, 0.006, 0.007, 0.014, 0, 0.0555, -0.18, dark);             // front sight
  box(slide, 0.0026, 0.0026, 0.0006, 0, 0.0565, -0.1732, P.white);
  box(slide, 0.007, 0.007, 0.009, 0.0072, 0.0555, 0.007, dark);       // rear sight
  box(slide, 0.007, 0.007, 0.009, -0.0072, 0.0555, 0.007, dark);
  box(slide, 0.0024, 0.0024, 0.0006, 0.0072, 0.0565, 0.0024, P.white);
  box(slide, 0.0024, 0.0024, 0.0006, -0.0072, 0.0565, 0.0024, P.white);
  // Barrel poking out of the slide.
  cyl(g, 0.0082, 0.016, 0, 0.0305, -0.2, silver, 14);
  bore(g, 0.0055, 0, 0.0305, -0.2082);
  // Magazine (hidden in the grip except for its orange base plate until it is pulled out).
  const mag = new THREE.Group(); g.add(mag);
  ext(mag, 'pistol-mag', [[0.014, 0.0], [0.038, -0.11], [0.006, -0.11], [-0.006, 0.0]], 0.0235, dark, 0.001);
  box(mag, 0.027, 0.008, 0.043, 0, -0.114, 0.0245, P.accent, -0.234);
  return { group: g, muzzle: marker(g, 0, 0.0305, -0.215), mag, slide, slideTravel: 0.05, rhand: [0, -0.07, 0.022], lhand: [-0.012, -0.095, 0.03], hip: [0.115, -0.1, -0.36], ads: [0, -0.07, -0.27], reload: 'mag' };
}

function smg(): GunModel {
  const P = plains();
  const alu = surf('aluDark'), steel = surf('steel'), dark = surf('steelDark'), poly = surf('polymer'), rub = surf('rubber'), silver = surf('silver');
  const g = new THREE.Group();
  // Receiver and the rail on top.
  ext(g, 'smg-rec', [[0.07, 0.035], [0.07, -0.03], [0.0, -0.035], [-0.05, -0.035], [-0.25, -0.032], [-0.25, 0.035]], 0.044, alu, 0.002);
  box(g, 0.025, 0.008, 0.32, 0, 0.039, -0.09, steel);
  slots(g, 19, 0.0252, 0.0032, 0.004, 0, 0.0425, 0.05, 0.0165, P.black);
  box(g, 0.0012, 0.016, 0.05, 0.0225, 0.01, -0.06, P.black);           // ejection port
  box(g, 0.005, 0.014, 0.004, -0.0235, 0.0, 0.02, silver);             // selector lever
  box(g, 0.005, 0.004, 0.026, -0.0235, -0.012, -0.035, silver);        // magazine release
  // Handguard with vents, then the suppressor.
  box(g, 0.05, 0.058, 0.12, 0, -0.002, -0.31, alu);
  for (let i = 0; i < 4; i++) box(g, 0.0525, 0.012, 0.016, 0, 0.012, -0.275 - i * 0.026, P.black);
  box(g, 0.036, 0.007, 0.12, 0, 0.0285, -0.31, steel);
  cyl(g, 0.0095, 0.03, 0, 0.002, -0.375, silver, 12);
  cyl(g, 0.0218, 0.118, 0, 0.002, -0.43, poly, 18);                    // suppressor
  cyl(g, 0.0235, 0.009, 0, 0.002, -0.373, steel, 18);
  cyl(g, 0.0235, 0.009, 0, 0.002, -0.487, steel, 18);
  for (let i = 0; i < 3; i++) cyl(g, 0.0222, 0.004, 0, 0.002, -0.4 - i * 0.03, P.black, 18);
  bore(g, 0.008, 0, 0.002, -0.4915);
  // Pistol grip, trigger guard and foregrip.
  ext(g, 'smg-grip', [[0.045, -0.028], [0.074, -0.118], [0.026, -0.118], [0.012, -0.028]], 0.03, poly, 0.002);
  box(g, 0.011, 0.004, 0.058, 0, -0.058, -0.017, dark);
  box(g, 0.011, 0.024, 0.004, 0, -0.046, -0.044, dark);
  box(g, 0.006, 0.02, 0.006, 0, -0.045, -0.002, silver, 0.4);
  ext(g, 'smg-fore', [[0.015, 0.0], [0.016, -0.075], [-0.016, -0.08], [-0.015, 0.0]], 0.028, poly, 0.003, [], 0, -0.033, -0.245);
  for (let i = 0; i < 3; i++) box(g, 0.03, 0.004, 0.034, 0, -0.06 - i * 0.017, -0.245, rub);
  // Stock: two tubes, a butt and a rubber pad.
  cyl(g, 0.0055, 0.13, 0.012, 0.012, 0.135, silver, 8);
  cyl(g, 0.0055, 0.13, -0.012, 0.012, 0.135, silver, 8);
  ext(g, 'smg-stock', [[0.17, 0.026], [0.215, 0.03], [0.224, -0.05], [0.2, -0.054], [0.17, -0.015]], 0.034, poly, 0.003);
  box(g, 0.036, 0.086, 0.009, 0, -0.01, 0.228, rub, -0.12);
  // Charging handle (the moving part).
  const slide = new THREE.Group(); g.add(slide);
  box(slide, 0.03, 0.008, 0.014, 0, 0.0505, 0.06, steel);
  box(slide, 0.008, 0.01, 0.03, 0, 0.0465, 0.04, steel);
  box(slide, 0.006, 0.01, 0.006, 0.015, 0.0505, 0.06, rub);
  box(slide, 0.006, 0.01, 0.006, -0.015, 0.0505, 0.06, rub);
  // Red-dot sight on the rail (centre of its window at y = 0.07).
  const sight = new THREE.Group(); g.add(sight);
  box(sight, 0.034, 0.01, 0.07, 0, 0.048, -0.09, steel);
  box(sight, 0.004, 0.032, 0.068, 0.0165, 0.07, -0.09, alu);
  box(sight, 0.004, 0.032, 0.068, -0.0165, 0.07, -0.09, alu);
  box(sight, 0.037, 0.005, 0.068, 0, 0.0875, -0.09, alu);
  const lens = box(sight, 0.028, 0.03, 0.003, 0, 0.07, -0.1215, P.glass);
  box(sight, 0.0035, 0.0035, 0.001, 0, 0.07, -0.123, P.dot);
  cylY(sight, 0.0045, 0.01, 0.0175, 0.092, -0.07, steel, 8);
  // Magazine: a curved stick.
  const mag = new THREE.Group(); g.add(mag);
  ext(mag, 'smg-mag', [[-0.054, -0.03], [-0.093, -0.03], [-0.101, -0.1], [-0.112, -0.2], [-0.07, -0.2], [-0.064, -0.1]], 0.026, dark, 0.0015);
  box(mag, 0.028, 0.008, 0.046, 0, -0.204, -0.0915, P.accent);
  for (let i = 0; i < 3; i++) box(mag, 0.0272, 0.003, 0.04, 0, -0.07 - i * 0.03, -0.083 - i * 0.004, silver);
  return { group: g, muzzle: marker(g, 0, 0.002, -0.5), mag, slide, slideTravel: 0.03, rhand: [0, -0.07, 0.034], lhand: [0, -0.078, -0.245], hip: [0.125, -0.112, -0.42], ads: [0, -0.077, -0.28], reload: 'mag', lenses: [lens] };
}

function shotgun(): GunModel {
  const P = plains();
  const alu = surf('aluDark'), steel = surf('steel'), dark = surf('steelDark'), wood = surf('walnut'), rub = surf('rubber'), silver = surf('silver'), brass = surf('brass');
  const g = new THREE.Group();
  // Receiver, with the loading port and ejection port.
  ext(g, 'sg-rec', [[0.085, 0.036], [0.085, -0.034], [-0.16, -0.038], [-0.16, 0.036]], 0.05, alu, 0.003);
  box(g, 0.0012, 0.024, 0.09, 0.0255, 0.008, -0.045, P.black);
  box(g, 0.03, 0.003, 0.05, 0, -0.0385, -0.02, P.black);
  box(g, 0.006, 0.008, 0.02, 0.026, 0.02, 0.04, silver);               // safety button
  slots(g, 9, 0.029, 0.0012, 0.0032, 0, 0.0394, -0.01, 0.0125, dark);
  // A shell holder on the left side with four shells.
  box(g, 0.005, 0.052, 0.11, -0.0275, -0.002, -0.04, rub);
  for (let i = 0; i < 4; i++) {
    const z = -0.0775 + i * 0.0275;
    cylX(g, 0.0092, 0.036, -0.0325, -0.002, z, P.red, 12);
    cylX(g, 0.0095, 0.011, -0.0505, -0.002, z, brass, 12);
  }
  // Barrel, magazine tube, bead, rib and clamps.
  cyl(g, 0.0165, 0.62, 0, 0.02, -0.42, steel, 16);
  cyl(g, 0.0138, 0.5, 0, -0.026, -0.37, dark, 14);
  cyl(g, 0.0155, 0.014, 0, -0.026, -0.625, silver, 14);
  box(g, 0.008, 0.007, 0.5, 0, 0.0395, -0.45, dark);
  cylY(g, 0.0035, 0.01, 0, 0.0425, -0.735, P.white, 8);
  bore(g, 0.0125, 0, 0.02, -0.7305);
  for (const z of [-0.46, -0.62]) box(g, 0.036, 0.056, 0.012, 0, -0.003, z, steel);
  // The pump (forend), which slides on two action bars.
  const pump = new THREE.Group(); g.add(pump);
  ext(pump, 'sg-fore', [[-0.27, 0.03], [-0.43, 0.026], [-0.43, -0.036], [-0.27, -0.04]], 0.056, wood, 0.009);
  for (let i = 0; i < 5; i++) box(pump, 0.0585, 0.058, 0.0052, 0, -0.005, -0.3 - i * 0.021, rub);
  cyl(pump, 0.0042, 0.14, 0.021, -0.012, -0.2, silver, 8);
  cyl(pump, 0.0042, 0.14, -0.021, -0.012, -0.2, silver, 8);
  // Stock (wood, with a rubber pad) and pistol grip.
  ext(g, 'sg-stock', [[0.08, 0.033], [0.385, -0.01], [0.395, -0.125], [0.25, -0.088], [0.11, -0.068], [0.08, -0.04]], 0.044, wood, 0.005);
  box(g, 0.046, 0.12, 0.016, 0, -0.0675, 0.397, rub, -0.12);
  ext(g, 'sg-grip', [[0.035, -0.03], [0.078, -0.12], [0.032, -0.128], [0.0, -0.036]], 0.032, wood, 0.004);
  box(g, 0.0116, 0.003, 0.06, 0, -0.052, -0.012, dark);                // trigger guard
  box(g, 0.0116, 0.022, 0.004, 0, -0.04, -0.04, dark);
  box(g, 0.0062, 0.018, 0.005, 0, -0.04, -0.006, silver, 0.4);
  cylX(g, 0.005, 0.008, 0.026, -0.058, 0.39, silver, 8);               // sling stud
  return { group: g, muzzle: marker(g, 0, 0.02, -0.78), mag: null, slide: pump, slideTravel: 0.11, rhand: [0, -0.07, 0.035], lhand: [0, -0.05, -0.36], hip: [0.135, -0.118, -0.42], ads: [0, -0.06, -0.3], reload: 'pump' };
}

function rifle(): GunModel {
  const P = plains();
  const alu = surf('aluDark'), steel = surf('steel'), dark = surf('steelDark'), poly = surf('polymer'), rub = surf('rubber'), silver = surf('silver');
  const g = new THREE.Group();
  // Upper and lower receivers.
  ext(g, 'rf-upper', [[0.08, 0.045], [0.08, 0.0], [-0.22, 0.0], [-0.22, 0.042], [-0.12, 0.045]], 0.042, alu, 0.002);
  ext(g, 'rf-lower', [[0.075, 0.0], [0.07, -0.03], [0.04, -0.04], [0.012, -0.052], [-0.092, -0.052], [-0.13, -0.035], [-0.2, 0.0]], 0.042, alu, 0.002);
  box(g, 0.0012, 0.018, 0.06, 0.0212, 0.022, -0.03, P.black);          // ejection port
  box(g, 0.006, 0.012, 0.014, 0.0245, 0.016, 0.02, steel);             // forward assist
  box(g, 0.006, 0.01, 0.02, -0.0235, -0.01, 0.01, silver, 0.5);        // selector
  box(g, 0.006, 0.012, 0.02, 0.0235, -0.032, -0.07, silver);           // magazine release
  // Rails: top (with slots) and the free-float handguard (rails, vents and a sling swivel).
  box(g, 0.024, 0.008, 0.62, 0, 0.049, -0.19, steel);
  slots(g, 33, 0.0252, 0.0032, 0.004, 0, 0.0525, 0.1, 0.0185, P.black);
  cyl(g, 0.0285, 0.3, 0, 0.008, -0.35, alu, 8);
  box(g, 0.012, 0.008, 0.3, 0, 0.0405, -0.35, steel);
  box(g, 0.007, 0.012, 0.24, 0.0305, 0.008, -0.34, steel);
  box(g, 0.007, 0.012, 0.24, -0.0305, 0.008, -0.34, steel);
  for (let i = 0; i < 6; i++) {
    for (const sx of [-1, 1]) for (const y of [-0.004, 0.02]) box(g, 0.0012, 0.01, 0.03, sx * 0.0262, y, -0.24 - i * 0.04, P.black);
  }
  cylX(g, 0.004, 0.012, 0.0275, -0.02, -0.46, silver, 8);
  // Barrel, gas block with front sight post, and a slotted flash hider.
  cyl(g, 0.0095, 0.15, 0, 0.008, -0.545, steel, 14);
  box(g, 0.022, 0.05, 0.026, 0, 0.02, -0.5, dark);
  box(g, 0.005, 0.026, 0.005, 0, 0.058, -0.5, dark);
  cyl(g, 0.0158, 0.06, 0, 0.008, -0.59, dark, 12);
  for (const a of [0, Math.PI / 2]) box(g, 0.004, 0.034, 0.036, 0, 0.008, -0.59, P.black).rotation.z = a;
  bore(g, 0.0085, 0, 0.008, -0.6205);
  // Charging handle (the moving part).
  const bolt = new THREE.Group(); g.add(bolt);
  box(bolt, 0.034, 0.007, 0.016, 0, 0.0545, 0.072, dark);
  box(bolt, 0.008, 0.008, 0.03, 0, 0.0515, 0.052, dark);
  // Optic with its mount (centre of the window at y = 0.082).
  box(g, 0.03, 0.014, 0.074, 0, 0.0585, -0.04, dark);
  cyl(g, 0.0205, 0.11, 0, 0.082, -0.04, alu, 18);
  cone(g, 0.0245, 0.0205, 0.024, 0, 0.082, -0.107, alu, 18);
  const lens = cyl(g, 0.0222, 0.004, 0, 0.082, -0.1215, P.glass, 18);
  box(g, 0.004, 0.004, 0.001, 0, 0.082, -0.1245, P.dot);
  cylY(g, 0.0075, 0.012, 0, 0.1055, -0.05, silver, 10);
  cylX(g, 0.0075, 0.012, 0.0225, 0.083, -0.05, silver, 10);
  // Pistol grip, trigger guard, buffer tube and stock.
  ext(g, 'rf-grip', [[0.044, -0.03], [0.078, -0.118], [0.03, -0.122], [0.014, -0.04]], 0.032, poly, 0.002);
  box(g, 0.011, 0.004, 0.065, 0, -0.057, -0.02, dark);
  box(g, 0.011, 0.028, 0.004, 0, -0.043, -0.052, dark);
  box(g, 0.006, 0.02, 0.006, 0, -0.045, -0.004, silver, 0.4);
  cyl(g, 0.0175, 0.19, 0, 0.002, 0.17, dark, 12);
  ext(g, 'rf-stock', [[0.2, 0.03], [0.37, 0.034], [0.384, -0.07], [0.33, -0.072], [0.24, -0.026], [0.2, -0.016]], 0.036, poly, 0.004);
  box(g, 0.038, 0.108, 0.01, 0, -0.018, 0.386, rub, -0.04);
  // Magazine: a banana magazine.
  const mag = new THREE.Group(); g.add(mag);
  ext(mag, 'rf-mag', [[-0.052, -0.05], [-0.095, -0.05], [-0.105, -0.1], [-0.125, -0.15], [-0.152, -0.192], [-0.108, -0.192], [-0.084, -0.15], [-0.064, -0.1]], 0.028, dark, 0.0015);
  ext(mag, 'rf-magplate', [[-0.104, -0.19], [-0.154, -0.19], [-0.154, -0.198], [-0.104, -0.198]], 0.03, P.accent, 0.001);
  return { group: g, muzzle: marker(g, 0, 0.008, -0.63), mag, slide: bolt, slideTravel: 0.04, rhand: [0, -0.07, 0.034], lhand: [0, -0.04, -0.27], hip: [0.135, -0.118, -0.44], ads: [0, -0.089, -0.3], reload: 'mag', lenses: [lens] };
}

function sniper(): GunModel {
  const P = plains();
  const alu = surf('aluDark'), steel = surf('steel'), dark = surf('steelDark'), wood = surf('walnut'), rub = surf('rubber'), silver = surf('silver');
  const g = new THREE.Group();
  // Action: a receiver block with a round top, the ejection port and the bolt handle slot.
  ext(g, 'sn-rec', [[0.1, 0.034], [0.1, -0.03], [-0.22, -0.035], [-0.22, 0.034]], 0.046, dark, 0.003);
  cyl(g, 0.0245, 0.32, 0, 0.012, -0.06, steel, 18);
  box(g, 0.0012, 0.02, 0.08, 0.0245, 0.016, -0.02, P.black);
  // Heavy tapered barrel and a ported muzzle brake.
  cone(g, 0.0128, 0.0172, 0.8, 0, 0.012, -0.62, steel, 18);
  cyl(g, 0.0205, 0.075, 0, 0.012, -1.03, dark, 14);
  for (let i = 0; i < 3; i++) {
    box(g, 0.0425, 0.004, 0.008, 0, 0.012, -1.005 - i * 0.02, P.black);
    box(g, 0.004, 0.0425, 0.008, 0, 0.012, -1.005 - i * 0.02, P.black);
  }
  bore(g, 0.0085, 0, 0.012, -1.0675);
  // Wooden fore-end (under the barrel) and the thumbhole stock.
  ext(g, 'sn-fore', [[-0.22, -0.004], [-0.62, -0.008], [-0.62, -0.056], [-0.22, -0.056]], 0.05, wood, 0.005);
  ext(g, 'sn-stock', [[0.1, 0.04], [0.2, 0.052], [0.46, 0.032], [0.485, -0.13], [0.12, -0.14], [0.06, -0.14], [0.03, -0.04], [0.05, -0.036]], 0.044, wood, 0.005,
    [[[0.115, -0.015], [0.2, -0.015], [0.218, -0.082], [0.128, -0.1]]]);
  box(g, 0.046, 0.13, 0.016, 0, -0.065, 0.49, rub, -0.04);
  box(g, 0.04, 0.012, 0.08, 0, 0.056, 0.21, wood);                     // cheek riser
  // Scope: tube, bells, zoom ring, mounts and turrets (centre line y = 0.1).
  const scope = new THREE.Group(); g.add(scope);
  cyl(scope, 0.0235, 0.32, 0, 0.1, -0.08, alu, 20);
  cone(scope, 0.037, 0.0235, 0.075, 0, 0.1, -0.2775, alu, 20);
  cyl(scope, 0.0375, 0.012, 0, 0.1, -0.3115, dark, 20);
  cyl(scope, 0.034, 0.004, 0, 0.1, -0.3175, P.glass, 20);
  cone(scope, 0.0235, 0.03, 0.05, 0, 0.1, 0.095, alu, 20);
  cyl(scope, 0.0265, 0.004, 0, 0.1, 0.122, P.glass, 20);
  for (let i = 0; i < 6; i++) cyl(scope, 0.0262, 0.0035, 0, 0.1, -0.03 - i * 0.0075, rub, 20);
  for (const z of [-0.12, 0.0]) {
    box(scope, 0.014, 0.036, 0.018, 0, 0.065, z, dark);
    cyl(scope, 0.027, 0.014, 0, 0.1, z, dark, 18);
  }
  cylY(scope, 0.0125, 0.026, 0, 0.1375, -0.08, silver, 12);
  cylY(scope, 0.0095, 0.006, 0, 0.152, -0.08, dark, 12);
  cylX(scope, 0.0125, 0.026, 0.0345, 0.1, -0.08, silver, 12);
  // Bolt: body, handle and a round knob (moves back when worked).
  const bolt = new THREE.Group(); g.add(bolt);
  cyl(bolt, 0.0115, 0.1, 0, 0.0215, 0.06, silver, 12);
  cylX(bolt, 0.0058, 0.044, 0.034, 0.0215, 0.07, silver, 8).rotation.z = -0.4;
  put(bolt, cached('sn-knob', () => new THREE.SphereGeometry(0.0135, 14, 10)), dark, 0.054, 0.0129, 0.07);
  // Trigger and internal magazine.
  box(g, 0.012, 0.003, 0.07, 0, -0.054, -0.01, dark);
  box(g, 0.012, 0.03, 0.004, 0, -0.04, -0.045, dark);
  box(g, 0.006, 0.02, 0.006, 0, -0.045, -0.005, silver, 0.4);
  const mag = new THREE.Group(); g.add(mag);
  box(mag, 0.032, 0.05, 0.1, 0, -0.057, -0.075, dark);
  box(mag, 0.034, 0.006, 0.104, 0, -0.085, -0.075, P.accent);
  // Folded bipod, with its mount and the feet.
  box(g, 0.03, 0.01, 0.03, 0, -0.06, -0.5, dark);
  for (const s of [-1, 1]) {
    cyl(g, 0.0045, 0.17, s * 0.02, -0.066, -0.43, silver, 8);
    box(g, 0.008, 0.012, 0.02, s * 0.02, -0.066, -0.52, rub);
  }
  return { group: g, muzzle: marker(g, 0, 0.012, -1.08), mag, slide: bolt, slideTravel: 0.085, rhand: [0, -0.07, 0.035], lhand: [0, -0.07, -0.32], hip: [0.145, -0.125, -0.48], ads: [0, -0.108, -0.26], reload: 'bolt' };
}

function revolver(): GunModel {
  const P = plains();
  const steel = surf('steel'), dark = surf('steelDark'), silver = surf('silver'), wood = surf('walnut'), brass = surf('brass');
  const g = new THREE.Group();
  // Frame: top strap, the window for the cylinder and the trigger guard (with its opening cut out).
  ext(g, 'rev-frame', [[0.05, 0.046], [0.02, 0.054], [-0.095, 0.054], [-0.095, 0.0], [-0.08, -0.012], [-0.075, -0.05], [-0.05, -0.062], [-0.01, -0.056], [0.0, -0.045], [0.02, -0.01], [0.05, 0.0]],
    0.026, dark, 0.0015, [[[-0.065, -0.02], [-0.066, -0.043], [-0.05, -0.054], [-0.016, -0.049], [-0.009, -0.03], [-0.02, -0.02]]]);
  // Walnut grip with a brass medallion on each side and a lanyard ring.
  ext(g, 'rev-grip', [[0.012, -0.012], [0.05, -0.005], [0.078, -0.112], [0.062, -0.13], [0.02, -0.126], [0.0, -0.058]], 0.032, wood, 0.003);
  for (const s of [-1, 1]) cylX(g, 0.007, 0.002, s * 0.0165, -0.045, 0.042, brass, 12);
  put(g, cached('rev-ring', () => new THREE.TorusGeometry(0.006, 0.0013, 6, 12)), silver, 0, -0.128, 0.066, Math.PI / 2);
  // Trigger.
  box(g, 0.006, 0.02, 0.005, 0, -0.03, -0.03, silver, 0.45);
  // Barrel with a top rib, the ejector-rod shroud underneath, a ramp front sight and a crowned muzzle.
  cyl(g, 0.0135, 0.215, 0, 0.032, -0.2, steel, 18);
  box(g, 0.008, 0.007, 0.215, 0, 0.0472, -0.2, dark);
  cyl(g, 0.0102, 0.17, 0, 0.0, -0.19, dark, 14);
  box(g, 0.016, 0.014, 0.02, 0, 0.005, -0.1, dark);
  cyl(g, 0.0148, 0.006, 0, 0.032, -0.3, silver, 18);
  bore(g, 0.0082, 0, 0.032, -0.3032);
  box(g, 0.0056, 0.011, 0.022, 0, 0.0535, -0.275, dark);
  box(g, 0.003, 0.005, 0.0012, 0, 0.0565, -0.2862, P.accent);
  // Adjustable rear sight with a notch, and the cylinder release latch.
  box(g, 0.02, 0.01, 0.012, 0, 0.0595, -0.018, dark);
  box(g, 0.006, 0.006, 0.0014, 0, 0.0625, -0.0116, P.black);
  box(g, 0.0125, 0.0035, 0.0125, 0, 0.0648, -0.018, dark);
  box(g, 0.004, 0.01, 0.016, -0.0145, 0.016, 0.022, silver);
  // Hammer (the part that moves when you fire).
  const hammer = new THREE.Group(); g.add(hammer);
  box(hammer, 0.009, 0.024, 0.011, 0, 0.052, 0.046, dark, -0.5);
  box(hammer, 0.0092, 0.005, 0.016, 0, 0.0635, 0.0545, rubberLike(), -0.5);
  // The cylinder: six chambers, flutes, and a spinning part inside (the group moves when it is swung out).
  const mag = new THREE.Group(); g.add(mag);
  const spin = new THREE.Group(); spin.position.set(0, 0.012, -0.03); mag.add(spin);
  cyl(spin, 0.0292, 0.056, 0, 0, 0, silver, 24);
  cyl(spin, 0.0302, 0.006, 0, 0, 0.026, steel, 24);
  cyl(spin, 0.0302, 0.006, 0, 0, -0.026, steel, 24);
  cyl(spin, 0.0112, 0.058, 0, 0, 0, dark, 10);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const cx = Math.sin(a) * 0.0185, cy = Math.cos(a) * 0.0185;
    bore(spin, 0.0072, cx, cy, -0.0285);
    box(spin, 0.0064, 0.0021, 0.034, Math.sin(a) * 0.0293, Math.cos(a) * 0.0293, -0.0, P.black).rotation.z = -a;
    // The brass of a chambered round, visible from behind.
    cyl(spin, 0.0066, 0.002, cx, cy, 0.0283, brass, 10);
  }
  return { group: g, muzzle: marker(g, 0, 0.032, -0.318), mag, slide: hammer, slideTravel: 0.012, spinner: spin, rhand: [0, -0.065, 0.03], lhand: [-0.012, -0.092, 0.036], hip: [0.115, -0.105, -0.38], ads: [0, -0.0745, -0.3], reload: 'cylinder' };
}

/** A matte black rubber for small details (shared). */
function rubberLike(): any { return surf('rubber'); }

function rpg(): GunModel {
  const P = plains();
  const steel = surf('steel'), dark = surf('steelDark'), silver = surf('silver'), wood = surf('wood'), rub = surf('rubber'), olive = surf('olive'), oliveDark = surf('oliveDark'), alu = surf('aluDark');
  const g = new THREE.Group();
  const Y = 0.05; // height of the tube's axis
  // Launch tube: a long steel tube with the flared venturi at the back (where the blast leaves) and a funnel at the front.
  cyl(g, 0.0215, 0.78, 0, Y, -0.19, dark, 24);
  cone(g, 0.0215, 0.046, 0.12, 0, Y, 0.24, steel, 24);                 // rear venturi
  cyl(g, 0.0375, 0.006, 0, Y, 0.3, steel, 24);
  bore(g, 0.0345, 0, Y, 0.3032, true);
  cone(g, 0.032, 0.0215, 0.05, 0, Y, -0.605, steel, 24);              // front funnel
  cyl(g, 0.0325, 0.006, 0, Y, -0.632, steel, 24);
  // Wooden heat shield: two halves with steel clamps.
  cyl(g, 0.0285, 0.26, 0, Y, -0.17, wood, 20);
  for (const z of [-0.04, -0.3]) cyl(g, 0.0298, 0.012, 0, Y, z, steel, 20);
  // Receiver and trigger group under the tube, pistol grip, trigger guard and the cocking lever.
  box(g, 0.034, 0.034, 0.13, 0, 0.012, -0.0, dark);
  ext(g, 'rpg-grip', [[0.03, 0.0], [0.058, -0.112], [0.012, -0.118], [-0.004, 0.0]], 0.03, oliveDark, 0.002);
  box(g, 0.011, 0.004, 0.06, 0, -0.04, -0.03, dark);
  box(g, 0.011, 0.026, 0.004, 0, -0.027, -0.06, dark);
  box(g, 0.006, 0.02, 0.006, 0, -0.03, -0.012, silver, 0.4);
  box(g, 0.008, 0.012, 0.03, 0.021, 0.025, 0.03, silver);              // cocking lever
  box(g, 0.012, 0.014, 0.012, 0, 0.034, 0.065, steel);                 // hammer housing
  // Front grip: an olive polymer handle on a bracket.
  box(g, 0.03, 0.022, 0.05, 0, 0.0, -0.205, dark);
  ext(g, 'rpg-fgrip', [[0.016, 0.0], [0.02, -0.095], [-0.02, -0.095], [-0.016, 0.0]], 0.03, oliveDark, 0.003, [], 0, -0.011, -0.205);
  for (let i = 0; i < 3; i++) box(g, 0.0305, 0.004, 0.036, 0, -0.04 - i * 0.02, -0.205, rub);
  // Iron sights on top: a rear leaf with a notch and a front post (the optical sight sits on the left).
  box(g, 0.03, 0.008, 0.03, 0, 0.0745, -0.085, dark);
  box(g, 0.022, 0.016, 0.005, 0, 0.0865, -0.085, steel);
  box(g, 0.005, 0.008, 0.006, 0, 0.0905, -0.0845, P.black);
  box(g, 0.012, 0.01, 0.018, 0, 0.0765, -0.56, dark);
  box(g, 0.0035, 0.02, 0.0035, 0, 0.0915, -0.56, dark);
  box(g, 0.002, 0.003, 0.0012, 0, 0.1005, -0.56, P.accent);
  // PGO-7 optical sight on a left-hand mount.
  box(g, 0.016, 0.01, 0.07, -0.0185, 0.082, -0.1, steel);
  const scope = new THREE.Group(); scope.position.set(-0.034, 0.1, -0.1); g.add(scope);
  cyl(scope, 0.0165, 0.17, 0, 0, 0, alu, 18);
  cone(scope, 0.0235, 0.0165, 0.04, 0, 0, -0.105, alu, 18);
  const lensF = cyl(scope, 0.021, 0.004, 0, 0, -0.1265, P.glass, 18);
  cone(scope, 0.0165, 0.02, 0.03, 0, 0, 0.1, alu, 18);
  const lensR = cyl(scope, 0.0175, 0.003, 0, 0, 0.1165, P.glass, 18);
  cylY(scope, 0.0075, 0.014, 0, 0.0195, 0.0, silver, 10);
  // The rocket (PG-7V): a stabiliser stem inside the tube, a stepped neck, the bulbous warhead, the nose cone and the fuse.
  const mag = new THREE.Group(); g.add(mag);
  cyl(mag, 0.0118, 0.05, 0, Y, -0.63, oliveDark, 12);
  cyl(mag, 0.0295, 0.05, 0, Y, -0.665, olive, 18);
  cyl(mag, 0.0435, 0.13, 0, Y, -0.755, olive, 24);
  cyl(mag, 0.0446, 0.012, 0, Y, -0.705, P.accent, 24);
  cone(mag, 0.0085, 0.0435, 0.11, 0, Y, -0.875, olive, 24);
  cyl(mag, 0.0085, 0.028, 0, Y, -0.944, silver, 12);
  cyl(mag, 0.0095, 0.006, 0, Y, -0.96, dark, 12);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    box(mag, 0.003, 0.02, 0.02, Math.sin(a) * 0.0235, Y + Math.cos(a) * 0.0235, -0.64, oliveDark).rotation.z = -a; // fins folded against the neck
  }
  return { group: g, muzzle: marker(g, 0, Y, -0.99), mag, slide: null, slideTravel: 0, rhand: [0, -0.065, 0.02], lhand: [0, -0.085, -0.205], hip: [0.15, -0.165, -0.42], ads: [0, -0.0905, -0.3], reload: 'rocket', lenses: [lensF, lensR] };
}

function knife(): GunModel {
  const blade = surf('blade'), dark = surf('steelDark'), rub = surf('rubber'), poly = surf('polymerTan'), silver = surf('silver');
  const g = new THREE.Group();
  // Blade: a clip-point combat knife with a fuller, a swedge on the spine and serrations.
  ext(g, 'kn-blade', [[-0.045, 0.0175], [-0.17, 0.0175], [-0.208, 0.0135], [-0.246, 0.0025], [-0.228, -0.0105], [-0.196, -0.0185], [-0.12, -0.0215], [-0.045, -0.0195]], 0.0046, blade, 0.0013);
  box(g, 0.0053, 0.0042, 0.118, 0, 0.0055, -0.12, dark);               // fuller
  box(g, 0.0053, 0.0024, 0.078, 0, 0.0095, -0.2085, dark, -0.195);
  for (let i = 0; i < 5; i++) box(g, 0.0052, 0.004, 0.0035, 0, 0.0155, -0.065 - i * 0.0085, dark);
  // Guard, handle with finger grooves, butt cap and a lanyard ring.
  box(g, 0.0125, 0.048, 0.01, 0, -0.0005, -0.043, silver);
  box(g, 0.0125, 0.012, 0.016, 0, 0.0235, -0.04, silver);
  cyl(g, 0.0155, 0.118, 0, -0.002, 0.021, poly, 16).scale.set(0.92, 1.12, 1);
  for (let i = 0; i < 4; i++) cyl(g, 0.0168, 0.0075, 0, -0.002, -0.012 + i * 0.0265, rub, 16).scale.set(0.92, 1.12, 1);
  cone(g, 0.0155, 0.0185, 0.014, 0, -0.002, 0.087, silver, 14);
  put(g, cached('kn-ring', () => new THREE.TorusGeometry(0.0072, 0.0015, 6, 14)), silver, 0, -0.002, 0.1);
  return { group: g, muzzle: marker(g, 0, 0, -0.25), mag: null, slide: null, slideTravel: 0, rhand: [0, 0, 0.03], lhand: [0, -0.4, 0.2], hip: [0.16, -0.12, -0.34], ads: [0.16, -0.12, -0.34], reload: 'none' };
}

const BUILDERS: Record<string, () => GunModel> = { pistol, revolver, smg, shotgun, rifle, sniper, rpg, knife };

/** A fresh model of the weapon with this id (geometry and materials are shared between copies). */
export function buildGun(id: string): GunModel {
  const gm = (BUILDERS[id] ?? pistol)();
  gm.group.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
  return gm;
}
