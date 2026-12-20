/**
 * The 3D arena: sky, sun, shadows, fog, weather and the map's boxes as a handful of merged meshes,
 * dressed with PBR surfaces from themes.ts. Everything is built from maps.ts, so the pictures and
 * the physics always agree. All maps stand side by side in one world (see maps.ts): only the one
 * being played is visible.
 *
 * Making a map's textures takes a moment, so it is done in small steps (`ensure`), and the next map is
 * prepared during the intermission.
 */
import * as THREE from 'three';
import { BLOCK, CRATE, HOUSE_WALL, HWALL, MAPS, OUTER, ROOF, TILE, TOWER, WALL, type Box, type MapDef } from '../maps';
import { getSurface, pbrMaterial, releaseSurface, surfaceKey, softDot, type PbrSet, type SurfaceRecipe } from './textures';
import { THEMES, type Role, type Theme } from './themes';

interface Buf { pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] }
const newBuf = (): Buf => ({ pos: [], nor: [], uv: [], col: [], idx: [] });

const ROLE_OF: Record<number, Role> = { [OUTER]: 'outer', [WALL]: 'wall', [TOWER]: 'tower', [BLOCK]: 'block', [CRATE]: 'crate', [HWALL]: 'house', [ROOF]: 'roof' };
const ROLES: Role[] = ['floor', 'wall', 'tower', 'block', 'crate', 'outer', 'house', 'roof', 'indoor'];

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Fake ambient occlusion: faces get darker towards the floor. */
const ao = (y: number) => 0.6 + 0.4 * smooth(0, 1.5, y);

type V3 = [number, number, number];
type Tint = [number, number, number];
const WHITE: Tint = [1, 1, 1];

function face(b: Buf, pts: V3[], n: V3, uvf: (p: V3) => [number, number], shade: (p: V3) => number, tint: Tint): void {
  const base = b.pos.length / 3;
  for (const p of pts) {
    b.pos.push(p[0], p[1], p[2]);
    b.nor.push(n[0], n[1], n[2]);
    const [u, v] = uvf(p);
    b.uv.push(u, v);
    const s = shade(p);
    b.col.push(s * tint[0], s * tint[1], s * tint[2]);
  }
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** A side face from `y0` to `height`, cut into strips so the ambient-occlusion gradient has vertices to sit on. */
function side(b: Buf, a: V3, c: V3, y0: number, height: number, n: V3, uf: (p: V3) => number, sv: number, tint: Tint): void {
  const span = height - y0;
  const cuts = [y0, ...(span > 1.5 ? [y0 + 0.4, y0 + 1.2] : span > 0.6 ? [y0 + 0.5 * span] : []), height];
  for (let i = 0; i < cuts.length - 1; i++) {
    const ya = cuts[i], yb = cuts[i + 1];
    face(b, [[a[0], ya, a[2]], [c[0], ya, c[2]], [c[0], yb, c[2]], [a[0], yb, a[2]]], n,
      (p) => [uf(p), p[1] / sv], (p) => ao(p[1]), tint);
  }
}

/** One box (it may float: a lintel or a roof has `y0` above the floor). */
function addBox(b: Buf, bx: Box, su: number, sv: number, tint: Tint): void {
  const { x0, z0, x1, z1, height: h } = bx;
  const y0 = bx.y0 ?? 0;
  // east (+x), west (-x), north (-z), south (+z), top
  side(b, [x1, 0, z1], [x1, 0, z0], y0, h, [1, 0, 0], (p) => -p[2] / su, sv, tint);
  side(b, [x0, 0, z0], [x0, 0, z1], y0, h, [-1, 0, 0], (p) => p[2] / su, sv, tint);
  side(b, [x1, 0, z0], [x0, 0, z0], y0, h, [0, 0, -1], (p) => -p[0] / su, sv, tint);
  side(b, [x0, 0, z1], [x1, 0, z1], y0, h, [0, 0, 1], (p) => p[0] / su, sv, tint);
  face(b, [[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], (p) => [p[0] / su, -p[2] / su], () => 1, tint);
  // The underside of a floating box (the ceiling of a room, the top of a doorway).
  if (y0 > 0) face(b, [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], [0, -1, 0], (p) => [p[0] / su, p[2] / su], () => 0.8, tint);
}

function toGeometry(b: Buf): any {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setIndex(b.idx);
  g.computeBoundingSphere();
  return g;
}

/** Smooth low-frequency noise, to vary the floor over big distances so the texture does not read as a grid. */
function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function lowNoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** The floor: a grid whose vertex colours carry large-scale variation and the shade next to walls. */
function floorBuf(m: MapDef, su: number): Buf {
  const b = newBuf();
  const pad = 6, step = 0.5;
  const x0 = -pad, z0 = -pad, x1 = m.worldW + pad, z1 = m.worldH + pad;
  const nx = Math.round((x1 - x0) / step), nz = Math.round((z1 - z0) / step);
  const solid = (x: number, z: number) => {
    const tx = Math.floor(x / TILE), ty = Math.floor(z / TILE);
    return tx < 0 || ty < 0 || tx >= m.w || ty >= m.h ? 1 : m.tiles[ty * m.w + tx] ? 1 : 0;
  };
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      b.pos.push(x, 0, z); b.nor.push(0, 1, 0); b.uv.push(x / su, -z / su);
      // Contact shadow: the closer a wall, the darker (looks at the tiles within 1.4 m).
      let dark = 0;
      for (let dz = -1.4; dz <= 1.41; dz += 0.7) {
        for (let dx = -1.4; dx <= 1.41; dx += 0.7) {
          if (solid(x + dx, z + dz)) dark = Math.max(dark, 1 - Math.hypot(dx, dz) / 2.0);
        }
      }
      const v = 0.86 + 0.28 * lowNoise(x / 9, z / 9) + 0.08 * (lowNoise(x / 2.3, z / 2.3) - 0.5);
      const c = v * (1 - 0.5 * Math.max(0, dark));
      b.col.push(c, c, c);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, bb = a + 1, c = a + nx + 1, d = c + 1;
      // Facing up: counter-clockwise seen from above.
      b.idx.push(a, c, bb, bb, c, d);
    }
  }
  return b;
}

// ---------------------------------------------------------------------------------------------
// Sky
// ---------------------------------------------------------------------------------------------

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uTime;
  uniform float uCloud; uniform vec3 uCloudColor; uniform float uStars; uniform float uSunSize;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
    return s;
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.5));
    col = mix(col, uGround, smoothstep(0.0, -0.3, h));
    float s = max(dot(d, uSunDir), 0.0);
    col += uSunColor * (pow(s, 900.0 / uSunSize) * 14.0 + pow(s, 28.0) * 0.5 + pow(s, 5.0) * 0.12);
    if (h > 0.0) {
      if (uStars > 0.0) {
        vec2 sp = vec2(atan(d.z, d.x) * 70.0, asin(clamp(d.y, -1.0, 1.0)) * 70.0);
        float r = hash(floor(sp));
        float star = smoothstep(0.985, 1.0, r) * (0.55 + 0.45 * sin(uTime * 2.0 + r * 60.0));
        col += vec3(0.85, 0.9, 1.0) * star * smoothstep(0.02, 0.3, h) * uStars;
      }
      vec2 p = d.xz / (h + 0.2) * 1.3 + vec2(uTime * 0.012, uTime * 0.004);
      float n = fbm(p);
      float cl = smoothstep(1.0 - uCloud * 0.55, 1.0 - uCloud * 0.55 + 0.34, n);
      vec3 cc = mix(uCloudColor, uCloudColor * vec3(1.0, 0.95, 0.85) + uSunColor * 0.1, pow(s, 3.0));
      cc *= 0.8 + 0.3 * fbm(p * 2.0 + 3.0);
      col = mix(col, cc, cl * smoothstep(0.0, 0.18, h) * 0.9 * step(0.001, uCloud));
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function skyUniforms(): Record<string, { value: any }> {
  return {
    uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() },
    uTime: { value: 0 }, uCloud: { value: 0.5 }, uCloudColor: { value: new THREE.Color() }, uStars: { value: 0 }, uSunSize: { value: 1 },
  };
}
function setSky(u: Record<string, { value: any }>, th: Theme): void {
  u.uTop.value.set(th.sky.top); u.uHorizon.value.set(th.sky.horizon); u.uGround.value.set(th.sky.ground);
  u.uSunDir.value.set(...th.sky.sunDir).normalize(); u.uSunColor.value.set(th.sky.sunColor);
  u.uCloud.value = th.sky.cloud; u.uCloudColor.value.set(th.sky.cloudColor); u.uStars.value = th.sky.stars; u.uSunSize.value = th.sky.sunSize;
}
const skyMaterial = (u: Record<string, { value: any }>) =>
  new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false });

// ---------------------------------------------------------------------------------------------
// Weather: particles that live in the world and wrap around the camera
// ---------------------------------------------------------------------------------------------

class Weather {
  readonly group = new THREE.Group();
  private kind: Theme['weather'] = 'none';
  private snow: any; private dust: any; private rain: any;
  private sp: Float32Array; private dp: Float32Array; private rp: Float32Array;
  private sv: Float32Array; private dv: Float32Array;
  private readonly BOX = [44, 22, 44];
  private t = 0;
  constructor() {
    const dot = softDot();
    const fill = (n: number): Float32Array => {
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = Math.random() * this.BOX[0]; a[i * 3 + 1] = Math.random() * this.BOX[1]; a[i * 3 + 2] = Math.random() * this.BOX[2]; }
      return a;
    };
    const points = (arr: Float32Array, size: number, color: number, opacity: number): any => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr.length), 3).setUsage(THREE.DynamicDrawUsage));
      const p = new THREE.Points(g, new THREE.PointsMaterial({ size, sizeAttenuation: true, map: dot, color, transparent: true, opacity, depthWrite: false, fog: true }));
      p.frustumCulled = false; p.visible = false;
      this.group.add(p);
      return p;
    };
    this.sp = fill(1300); this.sv = new Float32Array(1300 * 3);
    for (let i = 0; i < 1300; i++) { this.sv[i * 3] = (Math.random() - 0.5) * 0.7; this.sv[i * 3 + 1] = -(0.9 + Math.random() * 1.1); this.sv[i * 3 + 2] = (Math.random() - 0.5) * 0.7; }
    this.snow = points(this.sp, 0.13, 0xffffff, 0.95);
    this.dp = fill(520); this.dv = new Float32Array(520 * 3);
    for (let i = 0; i < 520; i++) { this.dv[i * 3] = 2.2 + Math.random() * 1.6; this.dv[i * 3 + 1] = (Math.random() - 0.5) * 0.3; this.dv[i * 3 + 2] = 0.7 + Math.random() * 0.8; }
    this.dust = points(this.dp, 0.22, 0xe8c890, 0.32);
    this.rp = fill(900);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(900 * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xa8c4ff, transparent: true, opacity: 0.32, depthWrite: false, fog: true }));
    this.rain.frustumCulled = false; this.rain.visible = false;
    this.group.add(this.rain);
  }
  setKind(k: Theme['weather']): void {
    this.kind = k;
    this.snow.visible = k === 'snow'; this.dust.visible = k === 'dust'; this.rain.visible = k === 'rain';
  }
  update(cam: any, dt: number): void {
    if (this.kind === 'none') return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const [bx, by, bz] = this.BOX;
    // Particles live in the world and wrap around the camera horizontally; heights wrap between the floor and the top of the box.
    const wrap = (v: number, c: number, size: number) => ((((v - c) % size) + size) % size) - size / 2 + c;
    const wrapY = (v: number, size: number) => ((v % size) + size) % size;
    if (this.kind === 'snow' || this.kind === 'dust') {
      const snow = this.kind === 'snow';
      const P = snow ? this.sp : this.dp, V = snow ? this.sv : this.dv, out = (snow ? this.snow : this.dust).geometry.attributes.position;
      const n = P.length / 3;
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        const sway = snow ? Math.sin(this.t * 0.8 + i) * 0.35 : Math.sin(this.t * 0.5 + i * 1.7) * 0.5;
        P[j] += (V[j] + sway) * dt; P[j + 1] += V[j + 1] * dt; P[j + 2] += (V[j + 2] + (snow ? Math.cos(this.t * 0.7 + i) * 0.3 : 0)) * dt;
        out.array[j] = wrap(P[j], cam.x, bx); out.array[j + 1] = wrapY(P[j + 1], by); out.array[j + 2] = wrap(P[j + 2], cam.z, bz);
      }
      out.needsUpdate = true;
    } else {
      const out = this.rain.geometry.attributes.position;
      const n = this.rp.length / 3;
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        this.rp[j + 1] -= 24 * dt;
        const x = wrap(this.rp[j], cam.x, bx), y = wrapY(this.rp[j + 1], by), z = wrap(this.rp[j + 2], cam.z, bz);
        out.array[i * 6] = x; out.array[i * 6 + 1] = y; out.array[i * 6 + 2] = z;
        out.array[i * 6 + 3] = x - 0.06; out.array[i * 6 + 4] = y + 0.55; out.array[i * 6 + 5] = z - 0.02;
      }
      out.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The world
// ---------------------------------------------------------------------------------------------

interface Built {
  index: number;
  group: any;
  meshes: any[];
  mats: any[];
  geos: any[];
  recipes: SurfaceRecipe[];
  env: any;
}

export interface World {
  scene: any;
  sun: any;
  /** Reflection environment of the map on screen (also lights the weapon scene). */
  readonly env: any;
  readonly sunDir: any;
  /** Index of the map on screen (-1 before the first one is shown). */
  readonly shown: number;
  readonly theme: Theme;
  /** Called after a map is shown: the viewmodel takes the new environment and light. */
  onShow: ((theme: Theme, env: any) => void) | null;
  /** Makes a map's textures and meshes in small steps; resolves when it can be shown. */
  ensure(index: number): Promise<void>;
  isReady(index: number): boolean;
  /** Shows a map that `ensure` has made. */
  show(index: number): void;
  /** Keeps the sky centred on the camera, drifts the clouds and weather, and moves the shadow box. */
  update(camPos: any, seconds: number, dt: number): void;
  setShadows(on: boolean): void;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const SHADOW_HALF = 50;
const SHADOW_SIZE = 2048;

export function createWorld(renderer: any): World {
  const scene = new THREE.Scene();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // ---- sky ---------------------------------------------------------------------------------
  const uni = skyUniforms();
  setSky(uni, THEMES.foundry);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMaterial(uni));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  scene.fog = new THREE.Fog(0xb4cde4, 50, 170);
  const hemi = new THREE.HemisphereLight(0xcfe3f7, 0x7a7266, 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d4, 4.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  const sc = sun.shadow.camera;
  sc.left = -SHADOW_HALF; sc.right = SHADOW_HALF; sc.top = SHADOW_HALF; sc.bottom = -SHADOW_HALF; sc.near = 5; sc.far = 220;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);
  const weather = new Weather();
  scene.add(weather.group);

  // ---- environments: the sky of each theme, filtered once ----------------------------------------
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envOf = (th: Theme): any => {
    const u = skyUniforms(); setSky(u, th);
    const s = new THREE.Scene();
    const m = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial(u));
    s.add(m);
    const target = pmrem.fromScene(s, 0.02, 0.1, 200);
    m.geometry.dispose(); m.material.dispose();
    return target.texture;
  };

  const built = new Map<number, Built>();
  const pending = new Map<number, Promise<void>>();
  let shown = -1;
  let lastEnsured = -1;
  let theme: Theme = THEMES.foundry;
  let env: any = null;
  const sunDir = new THREE.Vector3();
  const meshesAll = (): any[] => (shown >= 0 && built.get(shown) ? built.get(shown)!.meshes : []);
  let shadowsOn = true;

  function buildMap(m: MapDef, th: Theme, sets: Record<Role, PbrSet>): Built {
    const group = new THREE.Group();
    group.position.set(m.ox, 0, 0);
    const meshes: any[] = [], mats: any[] = [], geos: any[] = [];
    const add = (geo: any, mat: any, cast: boolean) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = cast; mesh.receiveShadow = true;
      group.add(mesh); meshes.push(mesh); mats.push(mat); geos.push(geo);
    };
    // The floor.
    const fl = th.surfaces.floor;
    add(toGeometry(floorBuf(m, fl.across)), pbrMaterial(sets.floor, { normalScale: fl.normal ?? 1, vertexColors: true }), false);
    // The boxes, one mesh per kind.
    const byKind = new Map<number, Buf>();
    const tintOf = (bx: Box, role: Role): Tint => {
      const tints = th.surfaces[role].tints;
      if (!tints || !tints.length) return WHITE;
      const c = new THREE.Color(tints[Math.floor(hash(Math.round(bx.x0 * 3), Math.round(bx.z0 * 3)) * tints.length) % tints.length]);
      return [c.r, c.g, c.b];
    };
    for (const bx of m.boxes) {
      const role = ROLE_OF[bx.kind];
      if (!role) continue;
      const sf = th.surfaces[role];
      let buf = byKind.get(bx.kind);
      if (!buf) byKind.set(bx.kind, (buf = newBuf()));
      addBox(buf, bx, sf.across, sf.up, tintOf(bx, role));
    }
    for (const [kind, buf] of byKind) {
      const role = ROLE_OF[kind];
      add(toGeometry(buf), pbrMaterial(sets[role], { normalScale: th.surfaces[role].normal ?? 1, vertexColors: true }), true);
    }
    // The floor inside every house.
    if (m.houses.length) {
      const ib = newBuf();
      const fsu = th.surfaces.indoor.across;
      for (const h of m.houses) {
        const ix0 = h.x + HOUSE_WALL, iz0 = h.z + HOUSE_WALL, ix1 = h.x + h.w - HOUSE_WALL, iz1 = h.z + h.d - HOUSE_WALL;
        face(ib, [[ix0, 0.03, iz1], [ix1, 0.03, iz1], [ix1, 0.03, iz0], [ix0, 0.03, iz0]], [0, 1, 0], (p) => [p[0] / fsu, -p[2] / fsu], () => 1, WHITE);
      }
      const im = pbrMaterial(sets.indoor, { normalScale: th.surfaces.indoor.normal ?? 1, vertexColors: true });
      im.polygonOffset = true; im.polygonOffsetFactor = -2; im.polygonOffsetUnits = -2;
      add(toGeometry(ib), im, false);
    }
    // Light strips along the top of the outer wall and on the tower roofs.
    const glowA = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: th.glow.a, emissiveIntensity: th.id === 'neon' ? 3.2 : 2.2, roughness: 0.4 });
    const glowB = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: th.glow.b, emissiveIntensity: th.id === 'neon' ? 2.8 : 1.8, roughness: 0.4 });
    mats.push(glowA, glowB);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    geos.push(boxGeo);
    const strip = (x: number, y: number, z: number, w: number, h: number, d: number, mat: any) => {
      const s = new THREE.Mesh(boxGeo, mat);
      s.position.set(x, y, z); s.scale.set(w, h, d);
      group.add(s); meshes.push(s);
    };
    const W = m.worldW, H = m.worldH, T = TILE;
    const top = 8.2;
    strip(W / 2, top, T - 0.02, W - 2 * T, 0.12, 0.06, glowA);
    strip(W / 2, top, H - T + 0.02, W - 2 * T, 0.12, 0.06, glowA);
    strip(T - 0.02, top, H / 2, 0.06, 0.12, H - 2 * T, glowA);
    strip(W - T + 0.02, top, H / 2, 0.06, 0.12, H - 2 * T, glowA);
    if (th.id === 'neon') {
      const low = 5.4;
      strip(W / 2, low, T - 0.02, W - 2 * T, 0.1, 0.06, glowB);
      strip(W / 2, low, H - T + 0.02, W - 2 * T, 0.1, 0.06, glowB);
      strip(T - 0.02, low, H / 2, 0.06, 0.1, H - 2 * T, glowB);
      strip(W - T + 0.02, low, H / 2, 0.06, 0.1, H - 2 * T, glowB);
    }
    for (const bx of m.boxes) {
      if (bx.kind !== TOWER) continue;
      const cx = (bx.x0 + bx.x1) / 2, cz = (bx.z0 + bx.z1) / 2;
      strip(cx, bx.height + 0.03, bx.z0 + 0.06, bx.x1 - bx.x0 - 0.2, 0.05, 0.06, glowB);
      strip(cx, bx.height + 0.03, bx.z1 - 0.06, bx.x1 - bx.x0 - 0.2, 0.05, 0.06, glowB);
      void cz;
    }
    // Coloured lights (the neon map).
    for (const l of th.lights) {
      const pl = new THREE.PointLight(l.color, l.intensity, l.distance, 2);
      pl.position.set(l.fx * W, l.y, l.fz * H);
      group.add(pl);
    }
    group.visible = false;
    scene.add(group);
    return { index: m.index, group, meshes, mats, geos, recipes: ROLES.map((r) => th.surfaces[r].recipe), env: null };
  }

  function evict(keep: number[]): void {
    const used = new Set<string>();
    for (const k of keep) { const b = built.get(k); if (b) for (const r of b.recipes) used.add(surfaceKey(r)); }
    for (const [idx, b] of [...built]) {
      if (keep.includes(idx)) continue;
      scene.remove(b.group);
      for (const g of b.geos) g.dispose();
      for (const m of b.mats) m.dispose();
      for (const r of b.recipes) if (!used.has(surfaceKey(r))) releaseSurface(r);
      if (b.env) b.env.dispose();
      built.delete(idx);
    }
  }

  function ensure(index: number): Promise<void> {
    lastEnsured = index;
    if (built.has(index)) return Promise.resolve();
    const have = pending.get(index);
    if (have) return have;
    const p = (async () => {
      const m = MAPS[index], th = THEMES[m.theme];
      const sets = {} as Record<Role, PbrSet>;
      for (const r of ROLES) { await tick(); sets[r] = getSurface(th.surfaces[r].recipe, aniso); }
      await tick();
      const b = buildMap(m, th, sets);
      await tick();
      b.env = envOf(th);
      built.set(index, b);
    })().finally(() => pending.delete(index));
    pending.set(index, p);
    return p;
  }

  function show(index: number): void {
    const b = built.get(index);
    if (!b) return;
    const th = THEMES[MAPS[index].theme];
    for (const o of built.values()) o.group.visible = o.index === index;
    shown = index; theme = th; env = b.env;
    // Sky, fog, light, exposure.
    setSky(uni, th);
    sunDir.set(...th.sky.sunDir).normalize();
    (scene.fog as any).color.set(th.fog.color); (scene.fog as any).near = th.fog.near; (scene.fog as any).far = th.fog.far;
    hemi.color.set(th.hemi.sky); hemi.groundColor.set(th.hemi.ground); hemi.intensity = th.hemi.intensity;
    sun.color.set(th.sun.color); sun.intensity = th.sun.intensity;
    scene.environment = env; scene.environmentIntensity = th.envIntensity;
    renderer.toneMappingExposure = th.exposure;
    weather.setKind(th.weather);
    for (const m of b.meshes) m.receiveShadow = shadowsOn;
    evict([index, lastEnsured]);
    cb.onShow?.(th, env);
  }

  const snapA = new THREE.Vector3(), snapB = new THREE.Vector3(), snapT = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  const cb: World = {
    scene, sun,
    get env() { return env; },
    get sunDir() { return sunDir; },
    get shown() { return shown; },
    get theme() { return theme; },
    onShow: null,
    ensure,
    isReady: (i) => built.has(i),
    show,
    update(camPos: any, seconds: number, dt: number) {
      sky.position.copy(camPos);
      uni.uTime.value = seconds;
      weather.update(camPos, dt);
      // The shadow box follows the player, in steps of one shadow texel so the edges don't shimmer.
      snapA.crossVectors(UP, sunDir).normalize();
      snapB.crossVectors(sunDir, snapA);
      const texel = (2 * SHADOW_HALF) / SHADOW_SIZE;
      const a = Math.round(camPos.dot(snapA) / texel) * texel, b = Math.round(camPos.dot(snapB) / texel) * texel;
      snapT.set(0, 0, 0).addScaledVector(snapA, a).addScaledVector(snapB, b);
      // Keep the box on the floor: slide along the sun direction until y is 0.
      const k = snapT.y / (sunDir.y || 1);
      snapT.addScaledVector(sunDir, -k);
      sun.target.position.copy(snapT);
      sun.position.copy(snapT).addScaledVector(sunDir, 90);
    },
    setShadows(on: boolean) {
      shadowsOn = on;
      sun.castShadow = on;
      for (const m of meshesAll()) m.receiveShadow = on;
      renderer.shadowMap.needsUpdate = true;
    },
  };
  return cb;
}
