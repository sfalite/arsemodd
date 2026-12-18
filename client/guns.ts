/**
 * 3D weapon models, built from boxes and cylinders (nothing to download). Every gun points down
 * -Z with its origin at the grip, in real-world metres. The same model is used in first person
 * (viewmodel.ts) and in the hands of the other players (avatars.ts).
 */
import * as THREE from 'three';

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
  /** Reload style: 'mag' swaps a magazine, 'pump' cycles the action, 'bolt' works a bolt. */
  reload: 'mag' | 'pump' | 'bolt' | 'none';
}

let M: Record<string, any> | null = null;
function mats(): Record<string, any> {
  if (M) return M;
  const std = (color: number, rough: number, metal: number, extra: Record<string, unknown> = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
  M = {
    metal: std(0x8b939c, 0.34, 0.9),
    dark: std(0x23272d, 0.55, 0.55),
    polymer: std(0x15181c, 0.7, 0.15),
    wood: std(0x7a4a24, 0.65, 0.05),
    brass: std(0xc9a24b, 0.35, 0.85),
    accent: std(0xffb020, 0.5, 0.3),
    blade: std(0xdfe6ee, 0.18, 1),
    glass: new THREE.MeshStandardMaterial({ color: 0x0a2233, roughness: 0.05, metalness: 0.2, emissive: 0x1a6a9a, emissiveIntensity: 0.55 }),
    dot: new THREE.MeshBasicMaterial({ color: 0xff2a2a }),
    leather: std(0x3a2a1c, 0.8, 0.05),
  };
  return M;
}

const cylGeo = new Map<string, any>();
function cylinder(r: number, len: number, seg: number): any {
  const k = `${r}|${len}|${seg}`;
  let g = cylGeo.get(k);
  if (!g) { g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateX(Math.PI / 2); cylGeo.set(k, g); }
  return g;
}

function box(parent: any, w: number, h: number, d: number, x: number, y: number, z: number, mat: any, rx = 0, ry = 0, rz = 0): any {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** A cylinder lying along Z. */
function cyl(parent: any, r: number, len: number, x: number, y: number, z: number, mat: any, seg = 14): any {
  const m = new THREE.Mesh(cylinder(r, len, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function marker(parent: any, x: number, y: number, z: number): any {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

function pistol(): GunModel {
  const m = mats();
  const g = new THREE.Group();
  box(g, 0.032, 0.04, 0.17, 0, -0.012, -0.065, m.dark);
  const slide = new THREE.Group(); g.add(slide);
  box(slide, 0.033, 0.036, 0.2, 0, 0.03, -0.085, m.metal);
  box(slide, 0.034, 0.006, 0.2, 0, 0.049, -0.085, m.dark);
  box(slide, 0.006, 0.011, 0.012, 0, 0.058, -0.17, m.polymer);   // front sight
  box(slide, 0.02, 0.011, 0.012, 0, 0.058, -0.0, m.polymer);     // rear sight
  box(slide, 0.034, 0.03, 0.006, 0, 0.03, -0.186, m.dark);
  for (let i = 0; i < 5; i++) box(slide, 0.035, 0.026, 0.004, 0, 0.03, -0.01 - i * 0.008, m.dark);
  cyl(g, 0.009, 0.03, 0, 0.03, -0.2, m.dark, 10);
  box(g, 0.03, 0.09, 0.05, 0, -0.07, 0.016, m.polymer, 0.2);      // grip
  box(g, 0.026, 0.005, 0.045, 0, -0.045, -0.04, m.dark);          // trigger guard bottom
  box(g, 0.026, 0.026, 0.004, 0, -0.032, -0.062, m.dark);
  box(g, 0.006, 0.02, 0.006, 0, -0.03, -0.035, m.dark);           // trigger
  const mag = new THREE.Group(); g.add(mag);
  box(mag, 0.026, 0.045, 0.04, 0, -0.125, 0.027, m.dark, 0.2);
  box(mag, 0.028, 0.008, 0.044, 0, -0.152, 0.033, m.accent, 0.2);
  return { group: g, muzzle: marker(g, 0, 0.03, -0.22), mag, slide, slideTravel: 0.05, rhand: [0, -0.07, 0.025], lhand: [-0.012, -0.095, 0.03], hip: [0.115, -0.1, -0.36], ads: [0, -0.07, -0.27], reload: 'mag' };
}

function smg(): GunModel {
  const m = mats();
  const g = new THREE.Group();
  box(g, 0.046, 0.07, 0.28, 0, 0.0, -0.1, m.dark);
  box(g, 0.036, 0.012, 0.28, 0, 0.041, -0.1, m.metal);           // top rail
  for (let i = 0; i < 6; i++) box(g, 0.003, 0.012, 0.012, 0.024, 0.0, -0.18 - i * 0.025, m.polymer); // vents
  const slide = box(g, 0.012, 0.014, 0.05, 0.027, 0.012, -0.05, m.metal);
  cyl(g, 0.011, 0.1, 0, 0.005, -0.29, m.dark, 12);
  cyl(g, 0.02, 0.17, 0, 0.005, -0.4, m.polymer, 14);               // suppressor
  for (let i = 0; i < 4; i++) cyl(g, 0.0205, 0.004, 0, 0.005, -0.34 - i * 0.04, m.metal, 14);
  box(g, 0.03, 0.095, 0.042, 0, -0.075, 0.03, m.polymer, 0.22);    // grip
  box(g, 0.03, 0.06, 0.03, 0, -0.065, -0.2, m.polymer);            // foregrip
  box(g, 0.026, 0.04, 0.17, 0, 0.0, 0.2, m.dark);                  // stock
  box(g, 0.03, 0.06, 0.012, 0, -0.006, 0.292, m.polymer);
  const dotSight = new THREE.Group(); g.add(dotSight);
  box(dotSight, 0.034, 0.008, 0.06, 0, 0.052, -0.09, m.polymer);
  box(dotSight, 0.004, 0.034, 0.05, 0.016, 0.07, -0.09, m.polymer);
  box(dotSight, 0.004, 0.034, 0.05, -0.016, 0.07, -0.09, m.polymer);
  box(dotSight, 0.028, 0.03, 0.003, 0, 0.07, -0.113, m.glass);
  box(dotSight, 0.004, 0.004, 0.001, 0, 0.07, -0.115, m.dot);
  const mag = new THREE.Group(); g.add(mag);
  box(mag, 0.024, 0.16, 0.038, 0, -0.125, -0.07, m.dark, -0.06);
  box(mag, 0.026, 0.01, 0.04, 0, -0.205, -0.074, m.accent, -0.06);
  return { group: g, muzzle: marker(g, 0, 0.005, -0.49), mag, slide, slideTravel: 0.03, rhand: [0, -0.07, 0.03], lhand: [0, -0.07, -0.2], hip: [0.125, -0.112, -0.42], ads: [0, -0.077, -0.28], reload: 'mag' };
}

function shotgun(): GunModel {
  const m = mats();
  const g = new THREE.Group();
  box(g, 0.05, 0.07, 0.24, 0, 0, -0.04, m.dark);
  box(g, 0.012, 0.03, 0.09, 0.028, 0.004, -0.06, m.metal);        // ejection port
  cyl(g, 0.016, 0.62, 0, 0.02, -0.42, m.metal, 14);                 // barrel
  cyl(g, 0.014, 0.5, 0, -0.025, -0.37, m.dark, 12);                 // magazine tube
  cyl(g, 0.012, 0.03, 0, 0.02, -0.74, m.dark, 10);
  box(g, 0.004, 0.012, 0.004, 0, 0.044, -0.73, m.accent);           // bead sight
  box(g, 0.008, 0.008, 0.4, 0, 0.042, -0.42, m.dark);               // rib
  const pump = new THREE.Group(); g.add(pump);
  box(pump, 0.054, 0.05, 0.16, 0, -0.03, -0.36, m.wood);
  for (let i = 0; i < 5; i++) box(pump, 0.056, 0.004, 0.006, 0, -0.03, -0.31 - i * 0.025, m.leather);
  box(g, 0.04, 0.085, 0.3, 0, -0.03, 0.21, m.wood, 0.12);         // stock
  box(g, 0.042, 0.1, 0.014, 0, -0.045, 0.37, m.polymer, 0.12);
  box(g, 0.03, 0.08, 0.045, 0, -0.07, 0.03, m.wood, 0.25);         // grip
  box(g, 0.024, 0.004, 0.06, 0, -0.045, -0.025, m.dark);
  return { group: g, muzzle: marker(g, 0, 0.02, -0.78), mag: null, slide: pump, slideTravel: 0.11, rhand: [0, -0.07, 0.035], lhand: [0, -0.04, -0.36], hip: [0.135, -0.118, -0.42], ads: [0, -0.06, -0.3], reload: 'pump' };
}

function rifle(): GunModel {
  const m = mats();
  const g = new THREE.Group();
  box(g, 0.048, 0.07, 0.28, 0, 0, -0.05, m.dark);                  // receiver
  box(g, 0.034, 0.012, 0.28, 0, 0.041, -0.05, m.metal);
  box(g, 0.052, 0.058, 0.3, 0, 0.002, -0.3, m.polymer);            // handguard
  for (let i = 0; i < 7; i++) box(g, 0.054, 0.016, 0.012, 0, 0.002, -0.2 - i * 0.036, m.dark);
  box(g, 0.038, 0.01, 0.3, 0, 0.034, -0.3, m.metal);               // upper rail
  cyl(g, 0.011, 0.1, 0, 0.007, -0.5, m.metal, 12);
  cyl(g, 0.017, 0.06, 0, 0.007, -0.58, m.dark, 12);                // flash hider
  box(g, 0.006, 0.038, 0.01, 0, 0.056, -0.5, m.polymer);           // front sight post
  const bolt = box(g, 0.012, 0.012, 0.05, 0.028, 0.016, -0.04, m.metal);
  box(g, 0.03, 0.09, 0.045, 0, -0.075, 0.03, m.polymer, 0.25);     // grip
  box(g, 0.04, 0.075, 0.24, 0, -0.01, 0.23, m.polymer);            // stock
  box(g, 0.044, 0.095, 0.014, 0, -0.012, 0.355, m.dark);
  // optic
  box(g, 0.03, 0.02, 0.07, 0, 0.056, -0.04, m.polymer);
  cyl(g, 0.02, 0.11, 0, 0.082, -0.04, m.dark, 14);
  cyl(g, 0.0175, 0.004, 0, 0.082, -0.097, m.glass, 14);
  box(g, 0.004, 0.004, 0.001, 0, 0.082, -0.1, m.dot);
  box(g, 0.006, 0.034, 0.006, 0, 0.06, -0.09, m.polymer);
  const mag = new THREE.Group(); g.add(mag);
  box(mag, 0.028, 0.15, 0.045, 0, -0.115, -0.07, m.dark, -0.2);
  box(mag, 0.03, 0.01, 0.047, 0, -0.19, -0.088, m.accent, -0.2);
  return { group: g, muzzle: marker(g, 0, 0.007, -0.62), mag, slide: bolt, slideTravel: 0.04, rhand: [0, -0.07, 0.03], lhand: [0, -0.04, -0.27], hip: [0.135, -0.118, -0.44], ads: [0, -0.089, -0.3], reload: 'mag' };
}

function sniper(): GunModel {
  const m = mats();
  const g = new THREE.Group();
  box(g, 0.05, 0.07, 0.34, 0, 0, -0.06, m.dark);                   // receiver
  cyl(g, 0.0145, 0.78, 0, 0.012, -0.62, m.metal, 14);               // barrel
  cyl(g, 0.02, 0.07, 0, 0.012, -1.03, m.dark, 12);                  // muzzle brake
  for (let i = 0; i < 3; i++) box(g, 0.044, 0.006, 0.01, 0, 0.012, -1.0 - i * 0.02, m.polymer);
  box(g, 0.052, 0.06, 0.3, 0, 0.0, -0.4, m.wood);                  // fore-end
  // scope
  const scope = new THREE.Group(); g.add(scope);
  cyl(scope, 0.0235, 0.32, 0, 0.1, -0.08, m.polymer, 18);
  cyl(scope, 0.037, 0.07, 0, 0.1, -0.27, m.polymer, 18);           // objective bell
  cyl(scope, 0.034, 0.004, 0, 0.1, -0.306, m.glass, 18);
  cyl(scope, 0.03, 0.05, 0, 0.1, 0.1, m.polymer, 18);              // eyepiece
  cyl(scope, 0.0265, 0.004, 0, 0.1, 0.126, m.glass, 18);
  box(scope, 0.012, 0.03, 0.018, 0, 0.064, -0.1, m.metal);
  box(scope, 0.012, 0.03, 0.018, 0, 0.064, 0.04, m.metal);
  cyl(scope, 0.011, 0.03, 0, 0.138, -0.08, m.metal, 10);            // turret
  // bolt
  const bolt = new THREE.Group(); g.add(bolt);
  box(bolt, 0.04, 0.012, 0.012, 0.035, 0.022, 0.07, m.metal);
  cyl(bolt, 0.011, 0.03, 0.056, 0.022, 0.07, m.polymer, 10);
  box(bolt, 0.024, 0.024, 0.08, 0, 0.022, 0.1, m.metal);
  box(g, 0.042, 0.1, 0.34, 0, -0.04, 0.3, m.wood, 0.06);          // stock
  box(g, 0.04, 0.03, 0.2, 0, 0.03, 0.27, m.wood);                   // cheek riser
  box(g, 0.046, 0.11, 0.016, 0, -0.04, 0.475, m.polymer, 0.06);
  box(g, 0.03, 0.085, 0.045, 0, -0.07, 0.03, m.wood, 0.25);        // grip
  const mag = new THREE.Group(); g.add(mag);
  box(mag, 0.03, 0.05, 0.1, 0, -0.055, -0.06, m.dark);
  // bipod
  box(g, 0.01, 0.12, 0.01, 0.025, -0.05, -0.54, m.dark, 0, 0, 0.35);
  box(g, 0.01, 0.12, 0.01, -0.025, -0.05, -0.54, m.dark, 0, 0, -0.35);
  return { group: g, muzzle: marker(g, 0, 0.012, -1.08), mag, slide: bolt, slideTravel: 0.085, rhand: [0, -0.07, 0.03], lhand: [0, -0.045, -0.32], hip: [0.145, -0.125, -0.48], ads: [0, -0.108, -0.26], reload: 'bolt' };
}

function knife(): GunModel {
  const m = mats();
  const g = new THREE.Group();
  cyl(g, 0.0155, 0.12, 0, 0, 0.03, m.leather, 12);                  // handle
  for (let i = 0; i < 4; i++) cyl(g, 0.0165, 0.006, 0, 0, 0.0 + i * 0.026, m.polymer, 12);
  box(g, 0.012, 0.05, 0.016, 0, 0, -0.04, m.metal);                // guard
  box(g, 0.006, 0.036, 0.15, 0, -0.002, -0.125, m.blade);          // blade
  const tip = box(g, 0.006, 0.036, 0.06, 0, 0.0, -0.22, m.blade, 0);
  tip.scale.set(1, 0.6, 1);
  box(g, 0.0062, 0.006, 0.17, 0, 0.0185, -0.13, m.metal);          // spine
  box(g, 0.0064, 0.004, 0.14, 0, -0.019, -0.12, m.blade);          // edge
  cyl(g, 0.007, 0.02, 0, 0, 0.1, m.metal, 10);                      // pommel
  const gm: GunModel = { group: g, muzzle: marker(g, 0, 0, -0.24), mag: null, slide: null, slideTravel: 0, rhand: [0, 0, 0.03], lhand: [0, -0.4, 0.2], hip: [0.16, -0.12, -0.34], ads: [0.16, -0.12, -0.34], reload: 'none' };
  return gm;
}

const BUILDERS: Record<string, () => GunModel> = { pistol, smg, shotgun, rifle, sniper, knife };

/** A fresh model of the weapon with this id (models are cheap: boxes and cylinders). */
export function buildGun(id: string): GunModel {
  const gm = (BUILDERS[id] ?? pistol)();
  gm.group.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
  return gm;
}
