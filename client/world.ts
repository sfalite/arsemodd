/**
 * The 3D arena: sky, sun, shadows, fog and the map's boxes as a handful of merged meshes.
 * Everything is built from map.ts, so the pictures and the physics always agree.
 */
import * as THREE from 'three';
import { BLOCK, BOXES, CRATE, OUTER, TOWER, WALL, WORLD_H, WORLD_W, type Box } from '../map';
import { getTextures, type TextureKind } from './textures';

interface Buf { pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] }
const newBuf = (): Buf => ({ pos: [], nor: [], uv: [], col: [], idx: [] });

/** How a kind of box looks: texture, how many metres one texture tile covers (across, up), roughness and metalness. */
const LOOK: Record<number, { tex: TextureKind; su: number; sv: number; rough: number; metal: number }> = {
  [OUTER]: { tex: 'steel', su: 6, sv: 9, rough: 0.5, metal: 0.45 },
  [WALL]: { tex: 'brick', su: 4, sv: 4, rough: 0.92, metal: 0 },
  [TOWER]: { tex: 'teal', su: 3, sv: 3, rough: 0.55, metal: 0.3 },
  [BLOCK]: { tex: 'sand', su: 2, sv: 2, rough: 0.95, metal: 0 },
  [CRATE]: { tex: 'crate', su: 1, sv: 1, rough: 0.85, metal: 0 },
};

/** Fake ambient occlusion: faces get darker towards the floor. */
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const ao = (y: number) => 0.62 + 0.38 * smooth(0, 1.4, y);

type V3 = [number, number, number];

function face(b: Buf, pts: V3[], n: V3, uvf: (p: V3) => [number, number], shade: (p: V3) => number): void {
  const base = b.pos.length / 3;
  for (const p of pts) {
    b.pos.push(p[0], p[1], p[2]);
    b.nor.push(n[0], n[1], n[2]);
    const [u, v] = uvf(p);
    b.uv.push(u, v);
    const s = shade(p);
    b.col.push(s, s, s);
  }
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** A side face, cut into strips so the ambient-occlusion gradient has vertices to sit on. */
function side(b: Buf, a: V3, c: V3, height: number, n: V3, uf: (p: V3) => number, sv: number): void {
  const cuts = [0, ...(height > 1.5 ? [0.45, 1.4] : height > 0.6 ? [0.5 * height] : []), height];
  for (let i = 0; i < cuts.length - 1; i++) {
    const y0 = cuts[i], y1 = cuts[i + 1];
    face(b, [[a[0], y0, a[2]], [c[0], y0, c[2]], [c[0], y1, c[2]], [a[0], y1, a[2]]], n,
      (p) => [uf(p), p[1] / sv], (p) => ao(p[1]));
  }
}

function addBox(b: Buf, bx: Box, su: number, sv: number): void {
  const { x0, z0, x1, z1, height: h } = bx;
  // east (+x), west (-x), north (-z), south (+z), top
  side(b, [x1, 0, z1], [x1, 0, z0], h, [1, 0, 0], (p) => -p[2] / su, sv);
  side(b, [x0, 0, z0], [x0, 0, z1], h, [-1, 0, 0], (p) => p[2] / su, sv);
  side(b, [x1, 0, z0], [x0, 0, z0], h, [0, 0, -1], (p) => -p[0] / su, sv);
  side(b, [x0, 0, z1], [x1, 0, z1], h, [0, 0, 1], (p) => p[0] / su, sv);
  face(b, [[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], (p) => [p[0] / su, -p[2] / su], () => 1);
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

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uTime;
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
    col += uSunColor * (pow(s, 900.0) * 14.0 + pow(s, 28.0) * 0.5 + pow(s, 5.0) * 0.12);
    if (h > 0.0) {
      vec2 p = d.xz / (h + 0.2) * 1.3 + vec2(uTime * 0.012, uTime * 0.004);
      float n = fbm(p);
      float cl = smoothstep(0.48, 0.82, n);
      vec3 cc = mix(vec3(0.82, 0.86, 0.95), vec3(1.0, 0.95, 0.85), pow(s, 3.0));
      cc *= 0.8 + 0.3 * fbm(p * 2.0 + 3.0);
      col = mix(col, cc, cl * smoothstep(0.0, 0.18, h) * 0.9);
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export interface World {
  scene: any;
  sun: any;
  /** Reflection environment, shared with the weapon scene. */
  env: any;
  /** Keeps the sky centred on the camera and drifts the clouds. */
  update(camPos: any, seconds: number): void;
  setShadows(on: boolean): void;
  sunDir: any;
}

export function createWorld(renderer: any): World {
  const scene = new THREE.Scene();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // ---- sky ---------------------------------------------------------------------------------
  const sunDir = new THREE.Vector3(-0.42, 0.62, 0.66).normalize();
  const skyUniforms = {
    uTop: { value: new THREE.Color(0x2f6fc2) },
    uHorizon: { value: new THREE.Color(0xbcd8ef) },
    uGround: { value: new THREE.Color(0x6f7a82) },
    uSunDir: { value: sunDir },
    uSunColor: { value: new THREE.Color(0xfff0d0) },
    uTime: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // Reflections and soft ambient light come from this sky, filtered once.
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat);
  envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(envScene, 0.02, 0.1, 200);
  const env = envTarget.texture;
  pmrem.dispose();
  scene.environment = env;
  scene.environmentIntensity = 0.85;
  scene.fog = new THREE.Fog(0xb4cde4, 50, 170);

  // ---- lights ------------------------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xcfe3f7, 0x7a7266, 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d4, 4.2);
  sun.position.set(WORLD_W / 2 + sunDir.x * 90, sunDir.y * 90, WORLD_H / 2 + sunDir.z * 90);
  sun.target.position.set(WORLD_W / 2, 0, WORLD_H / 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera;
  cam.left = -58; cam.right = 58; cam.top = 58; cam.bottom = -58; cam.near = 5; cam.far = 220;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);

  // ---- the arena ---------------------------------------------------------------------------
  const arena = new THREE.Group();
  scene.add(arena);

  const floorBuf = newBuf();
  const pad = 6;
  face(floorBuf, [[-pad, 0, WORLD_H + pad], [WORLD_W + pad, 0, WORLD_H + pad], [WORLD_W + pad, 0, -pad], [-pad, 0, -pad]], [0, 1, 0],
    (p) => [p[0] / 4, -p[2] / 4], () => 1);
  const floorTex = getTextures('floor', aniso);
  const floor = new THREE.Mesh(toGeometry(floorBuf), new THREE.MeshStandardMaterial({
    map: floorTex.map, bumpMap: floorTex.bump, bumpScale: 1.6, roughness: 0.9, metalness: 0, vertexColors: true,
  }));
  floor.receiveShadow = true;
  arena.add(floor);

  const byKind = new Map<number, Buf>();
  for (const bx of BOXES) {
    const look = LOOK[bx.kind];
    if (!look) continue;
    let buf = byKind.get(bx.kind);
    if (!buf) byKind.set(bx.kind, (buf = newBuf()));
    addBox(buf, bx, look.su, look.sv);
  }
  const meshes: any[] = [floor];
  for (const [kind, buf] of byKind) {
    const look = LOOK[kind];
    const tex = getTextures(look.tex, aniso);
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map, bumpMap: tex.bump, bumpScale: 1.8, roughness: look.rough, metalness: look.metal, vertexColors: true,
    });
    const mesh = new THREE.Mesh(toGeometry(buf), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    arena.add(mesh);
    meshes.push(mesh);
  }

  // ---- details: glowing strips along the top of the outer wall and on tower roofs -----------
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x38d6ff, emissiveIntensity: 2.2, roughness: 0.4 });
  const warmMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffb020, emissiveIntensity: 1.8, roughness: 0.4 });
  const strip = (x: number, y: number, z: number, w: number, h: number, d: number, m: any) => {
    const s = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    s.position.set(x, y, z);
    arena.add(s);
  };
  const T = 2;
  strip(WORLD_W / 2, 8.2, T - 0.02, WORLD_W - 2 * T, 0.12, 0.06, glowMat);
  strip(WORLD_W / 2, 8.2, WORLD_H - T + 0.02, WORLD_W - 2 * T, 0.12, 0.06, glowMat);
  strip(T - 0.02, 8.2, WORLD_H / 2, 0.06, 0.12, WORLD_H - 2 * T, glowMat);
  strip(WORLD_W - T + 0.02, 8.2, WORLD_H / 2, 0.06, 0.12, WORLD_H - 2 * T, glowMat);
  for (const bx of BOXES) {
    if (bx.kind !== TOWER) continue;
    const cx = (bx.x0 + bx.x1) / 2, cz = (bx.z0 + bx.z1) / 2;
    strip(cx, bx.height + 0.03, bx.z0 + 0.06, bx.x1 - bx.x0 - 0.2, 0.05, 0.06, warmMat);
    strip(cx, bx.height + 0.03, bx.z1 - 0.06, bx.x1 - bx.x0 - 0.2, 0.05, 0.06, warmMat);
  }
  void WALL; void BLOCK;

  return {
    scene, sun, env, sunDir,
    update(camPos: any, seconds: number) {
      sky.position.copy(camPos);
      skyUniforms.uTime.value = seconds;
    },
    setShadows(on: boolean) {
      sun.castShadow = on;
      for (const m of meshes) m.receiveShadow = on;
      renderer.shadowMap.needsUpdate = true;
    },
  };
}
