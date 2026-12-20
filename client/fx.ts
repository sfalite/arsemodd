/**
 * Visual effects in the world: bullet tracers, impact sparks and dust, bullet holes, muzzle
 * flashes for the other players and the light they throw on the walls. All of them are pooled:
 * nothing is created while you play (new lights or materials would make the GPU recompile shaders).
 */
import * as THREE from 'three';
import { bulletHole, flashStar, getSurface, pbrMaterial, smokePuff, softDot } from './textures';
import { ROCKET } from '../weapons';

class Particles {
  readonly points: any;
  private pos: Float32Array; private col: Float32Array; private vel: Float32Array;
  private life: Float32Array; private max: Float32Array; private base: Float32Array;
  private next = 0;
  constructor(private n: number, size: number, private gravity: number, private drag: number, map: any) {
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.base = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.pos[i * 3 + 1] = -1000;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({
      size, sizeAttenuation: true, map, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.points.frustumCulled = false;
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number): void {
    const i = this.next; this.next = (this.next + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.max[i] = life;
    this.base[i * 3] = r; this.base[i * 3 + 1] = g; this.base[i * 3 + 2] = b;
  }
  update(dt: number): void {
    const k = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) { this.pos[j + 1] = -1000; this.col[j] = this.col[j + 1] = this.col[j + 2] = 0; continue; }
      this.vel[j] *= k; this.vel[j + 1] = this.vel[j + 1] * k - this.gravity * dt; this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.02) { this.pos[j + 1] = 0.02; this.vel[j + 1] *= -0.3; }
      const f = this.life[i] / this.max[i];
      this.col[j] = this.base[j] * f; this.col[j + 1] = this.base[j + 1] * f; this.col[j + 2] = this.base[j + 2] * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

interface Tracer { mesh: any; from: any; dir: any; len: number; t: number; speed: number; seg: number; on: boolean; fade: number }
interface Decal { mesh: any; age: number; on: boolean }

const Z = new THREE.Vector3(0, 0, 1);
const NEG_Z = new THREE.Vector3(0, 0, -1);
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const tmpDir = new THREE.Vector3(), tmpUp = new THREE.Vector3(), tmpA = new THREE.Vector3();

/** One flying rocket for the renderer (a position, a direction and the id it has in the game state). */
export interface RocketView { id: string; x: number; y: number; z: number; dx: number; dy: number; dz: number }

interface Puff { sprite: any; vel: any; life: number; max: number; s0: number; s1: number; alpha: number; spin: number; buoy: number }
interface Boom { on: boolean; t: number; flash: any; fire: any[]; dirs: any[]; ring: any; pos: any; n: any; scale: number }
interface RocketSlot { group: any; flame: any; glow: any; id: string; on: boolean; acc: number }

/** A cylinder along Z from `z0` (the front) back by `len`, with UVs in texture repeats (one repeat per `tile` metres). */
function cylZ(rFront: number, rRear: number, len: number, z: number, seg = 16, tile = 0.09): any {
  const g = new THREE.CylinderGeometry(rFront, rRear, len, seg, 1);
  const uv = g.attributes.uv;
  const circ = Math.PI * 2 * Math.max(rFront, rRear);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ / tile, uv.getY(i) * len / tile);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, z);
  return g;
}

export class Fx {
  private tracers: Tracer[] = [];
  private decals: Decal[] = [];
  private sparks: Particles;
  private dust: Particles;
  private lights: { light: any; i: number }[] = [];
  private flashes: { sprite: any; t: number }[] = [];
  private nextTracer = 0; private nextDecal = 0; private nextLight = 0; private nextFlash = 0;
  private puffs: Puff[] = [];
  private nextPuff = 0;
  private booms: Boom[] = [];
  private nextBoom = 0;
  private scorches: { mesh: any; age: number; on: boolean }[] = [];
  private nextScorch = 0;
  private rocketSlots: RocketSlot[] = [];
  private lightK: number[] = [];
  /** Camera shake from the biggest recent blast, 0..1 (main.ts shakes the camera by it). */
  private shakeAmt = 0;

  constructor(private scene: any) {
    const tMat = new THREE.MeshBasicMaterial({ color: 0xffe3a6, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const tGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 40; i++) {
      const mesh = new THREE.Mesh(tGeo, tMat);
      mesh.visible = false; mesh.frustumCulled = false;
      scene.add(mesh);
      this.tracers.push({ mesh, from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, t: 0, speed: 320, seg: 4, on: false, fade: 1 });
    }
    const hole = bulletHole();
    for (let i = 0; i < 56; i++) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), new THREE.MeshBasicMaterial({
        map: hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      }));
      mesh.visible = false;
      scene.add(mesh);
      this.decals.push({ mesh, age: 0, on: false });
    }
    const dot = softDot();
    this.sparks = new Particles(420, 0.075, 11, 1.2, dot);
    this.dust = new Particles(120, 0.38, -0.25, 2.2, dot);
    scene.add(this.sparks.points, this.dust.points);
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffb060, 0, 14, 2);
      scene.add(light);
      this.lights.push({ light, i: 0 });
      this.lightK.push(26);
    }
    const star = flashStar();
    for (let i = 0; i < 8; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: star, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, fog: false }));
      sprite.visible = false;
      scene.add(sprite);
      this.flashes.push({ sprite, t: 0 });
    }
    this.buildRockets(scene);
    this.buildBlasts(scene, star, dot);
  }

  // -------------------------------------------------------------------------------------------
  // Rockets and blasts
  // -------------------------------------------------------------------------------------------

  private buildRockets(scene: any): void {
    // The rocket (a PG-7V grenade): olive PBR body, an orange band, folded-out fins, a nozzle and a flame.
    const body = pbrMaterial(getSurface({ gen: 'polymer', size: 256, p: { base: [70, 84, 48] } }, 8), { normalScale: 0.9, envIntensity: 1.0 });
    const dark = pbrMaterial(getSurface({ gen: 'gunmetal', size: 256, p: { base: [44, 47, 54] } }, 8), { normalScale: 0.8, envIntensity: 1.0 });
    const band = new THREE.MeshStandardMaterial({ color: 0xffa81c, roughness: 0.45, metalness: 0.25 });
    const geos = {
      nose: cylZ(0.012, 0.052, 0.16, -0.47), war: cylZ(0.052, 0.052, 0.16, -0.31, 20), band: cylZ(0.0535, 0.0535, 0.014, -0.235, 20),
      neck: cylZ(0.032, 0.032, 0.06, -0.2), motor: cylZ(0.038, 0.038, 0.3, -0.02), tail: cylZ(0.026, 0.026, 0.34, 0.3), nozzle: cylZ(0.03, 0.038, 0.05, 0.495, 14),
    };
    const fin = new THREE.BoxGeometry(0.005, 0.07, 0.12);
    const flameTex = flashStar(), glowTex = softDot();
    for (let i = 0; i < 6; i++) {
      const group = new THREE.Group();
      const add = (g: any, m: any) => { const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; group.add(mesh); return mesh; };
      add(geos.nose, body); add(geos.war, body); add(geos.band, band); add(geos.neck, body); add(geos.motor, body); add(geos.tail, body); add(geos.nozzle, dark);
      for (let k = 0; k < 4; k++) {
        const f = add(fin, dark);
        const a = (k / 4) * Math.PI * 2;
        f.position.set(Math.sin(a) * 0.05, Math.cos(a) * 0.05, 0.44);
        f.rotation.z = -a;
      }
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, color: 0xffb050 }));
      flame.position.set(0, 0, 0.62); flame.scale.set(0.8, 0.8, 1);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, color: 0xff7a20, opacity: 0.8 }));
      glow.position.set(0, 0, 0.56); glow.scale.set(1.6, 1.6, 1);
      group.add(flame, glow);
      group.visible = false; group.frustumCulled = false;
      scene.add(group);
      this.rocketSlots.push({ group, flame, glow, id: '', on: false, acc: 0 });
    }
  }

  private buildBlasts(scene: any, star: any, dot: any): void {
    const puffTex = smokePuff();
    for (let i = 0; i < 130; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0, color: 0x555555 }));
      sprite.visible = false; sprite.frustumCulled = false;
      scene.add(sprite);
      this.puffs.push({ sprite, vel: new THREE.Vector3(), life: 0, max: 1, s0: 1, s1: 2, alpha: 1, spin: 0, buoy: 0 });
    }
    const ringGeo = new THREE.RingGeometry(0.82, 1, 56);
    for (let i = 0; i < 3; i++) {
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: star, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
      const fire: any[] = [], dirs: any[] = [];
      for (let k = 0; k < 6; k++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
        s.visible = false; scene.add(s); fire.push(s); dirs.push(new THREE.Vector3());
      }
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, opacity: 0 }));
      flash.visible = false; ring.visible = false;
      scene.add(flash, ring);
      this.booms.push({ on: false, t: 0, flash, fire, dirs, ring, pos: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0), scale: 1 });
    }
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: dot, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false,
      }));
      mesh.visible = false; scene.add(mesh);
      this.scorches.push({ mesh, age: 0, on: false });
    }
  }

  /** A puff of smoke (drawn normally, so it darkens what is behind it). */
  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, shade: number, alpha: number, buoy = 0.5): void {
    const p = this.puffs[this.nextPuff]; this.nextPuff = (this.nextPuff + 1) % this.puffs.length;
    p.sprite.position.set(x, y, z); p.vel.set(vx, vy, vz);
    p.life = p.max = life; p.s0 = s0; p.s1 = s1; p.alpha = alpha; p.spin = rnd(-0.8, 0.8); p.buoy = buoy;
    p.sprite.material.color.setScalar(shade); p.sprite.material.rotation = rnd(0, 6.28);
    p.sprite.visible = true;
  }

  /**
   * The rockets in flight this frame: each one gets a model (with its flame), a trail of smoke and sparks,
   * and a light glow. Rockets that are no longer listed disappear.
   */
  rockets(list: RocketView[], dt: number): void {
    for (const sl of this.rocketSlots) sl.on = false;
    for (const r of list) {
      let sl = this.rocketSlots.find((q) => q.id === r.id && q.group.visible);
      if (!sl) { sl = this.rocketSlots.find((q) => !q.group.visible); if (!sl) continue; sl.id = r.id; sl.acc = 0; }
      sl.on = true;
      sl.group.visible = true;
      sl.group.position.set(r.x, r.y, r.z);
      sl.group.quaternion.setFromUnitVectors(NEG_Z, tmpDir.set(r.dx, r.dy, r.dz).normalize());
      const flick = 0.85 + Math.random() * 0.3;
      sl.flame.scale.set(0.6 * flick, 0.6 * flick, 1); sl.flame.material.rotation = Math.random() * 6.28;
      sl.glow.scale.set(0.95 * flick, 0.95 * flick, 1);
      // Smoke and sparks left behind, about every 3 cm of... every 0.045 s.
      sl.acc += dt;
      while (sl.acc > 0.045) {
        sl.acc -= 0.045;
        const bx = r.x - tmpDir.x * 0.6, by = r.y - tmpDir.y * 0.6, bz = r.z - tmpDir.z * 0.6;
        this.puff(bx + rnd(-0.03, 0.03), by + rnd(-0.03, 0.03), bz + rnd(-0.03, 0.03), rnd(-0.25, 0.25), rnd(-0.05, 0.35), rnd(-0.25, 0.25), rnd(1.1, 1.7), 0.22, rnd(0.9, 1.3), rnd(0.5, 0.75), 0.5, 0.3);
        this.sparks.spawn(bx, by, bz, -tmpDir.x * 3 + rnd(-1.2, 1.2), -tmpDir.y * 3 + rnd(-1, 1.5), -tmpDir.z * 3 + rnd(-1.2, 1.2), rnd(0.15, 0.4), 1.0, rnd(0.55, 0.8), 0.2);
      }
    }
    for (const sl of this.rocketSlots) if (!sl.on) { sl.group.visible = false; sl.id = ''; }
  }

  /** The cloud of fire and smoke that a rocket's launch blows out behind the one who fires it. */
  backblast(origin: any, dir: any): void {
    for (let i = 0; i < 9; i++) {
      const sp = rnd(2.5, 8);
      this.puff(origin.x - dir.x * 0.5 + rnd(-0.1, 0.1), origin.y - dir.y * 0.5 + rnd(-0.1, 0.1), origin.z - dir.z * 0.5 + rnd(-0.1, 0.1),
        -dir.x * sp + rnd(-1.6, 1.6), -dir.y * sp + rnd(-0.5, 1.4), -dir.z * sp + rnd(-1.6, 1.6), rnd(0.8, 1.5), 0.25, rnd(1.2, 2.0), rnd(0.62, 0.85), 0.55, 0.4);
    }
    for (let i = 0; i < 14; i++) {
      const sp = rnd(4, 12);
      this.sparks.spawn(origin.x - dir.x * 0.4, origin.y - dir.y * 0.4, origin.z - dir.z * 0.4, -dir.x * sp + rnd(-2.5, 2.5), -dir.y * sp + rnd(-1, 3), -dir.z * sp + rnd(-2.5, 2.5), rnd(0.15, 0.45), 1.0, rnd(0.6, 0.85), 0.25);
    }
    this.muzzleFlash(tmpA.set(origin.x - dir.x * 0.7, origin.y - dir.y * 0.7, origin.z - dir.z * 0.7), true);
  }

  /**
   * A rocket explodes at `pos`: a flash and fireball, a ring of shock, sparks and debris, a column of smoke, a burn mark on the
   * wall or floor (kind 1, with its `normal`), a light and a shake of the camera that depends on how far away it is.
   */
  explosion(pos: any, normal: any, kind: number, camDist: number): void {
    const b = this.booms[this.nextBoom]; this.nextBoom = (this.nextBoom + 1) % this.booms.length;
    const R = ROCKET.radius;
    b.on = true; b.t = 0; b.scale = R;
    b.pos.copy(pos);
    const flat = normal.lengthSq() < 0.01;
    b.n.copy(flat ? tmpUp.set(0, 1, 0) : normal).normalize();
    b.flash.visible = true; b.ring.visible = true;
    b.ring.position.copy(pos).addScaledVector(b.n, 0.05);
    b.ring.quaternion.setFromUnitVectors(Z, b.n);
    for (let i = 0; i < b.fire.length; i++) {
      b.dirs[i].set(rnd(-1, 1), rnd(-0.4, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(0.15, 0.5) * R);
      if (!flat && b.dirs[i].dot(b.n) < 0) b.dirs[i].reflect(b.n);
      b.fire[i].visible = true;
    }
    for (let i = 0; i < 90; i++) {
      const d = tmpDir.set(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize();
      if (!flat && d.dot(b.n) < 0) d.reflect(b.n);
      const sp = rnd(5, 26);
      this.sparks.spawn(pos.x, pos.y, pos.z, d.x * sp, d.y * sp + 3, d.z * sp, rnd(0.35, 1.3), 1.0, rnd(0.45, 0.9), rnd(0.08, 0.3));
    }
    for (let i = 0; i < 14; i++) {
      this.dust.spawn(pos.x + rnd(-1, 1), pos.y + rnd(0, 0.6), pos.z + rnd(-1, 1), rnd(-4, 4), rnd(1, 5), rnd(-4, 4), rnd(0.8, 1.6), 0.45, 0.4, 0.34);
    }
    // The smoke column: a dark core that rises and spreads, with lighter puffs around it.
    for (let i = 0; i < 22; i++) {
      const up = rnd(0.8, 3.6), side = rnd(0.5, 3.2), a = rnd(0, 6.28);
      this.puff(pos.x + rnd(-0.6, 0.6), pos.y + rnd(0, 0.5), pos.z + rnd(-0.6, 0.6), Math.cos(a) * side, up + (flat ? 0 : b.n.y), Math.sin(a) * side,
        rnd(2.2, 4.2), rnd(1.2, 2), rnd(4, 7.5), rnd(0.08, 0.3), rnd(0.7, 0.95), 0.9);
    }
    const l = this.lights[this.nextLight]; this.nextLight = (this.nextLight + 1) % this.lights.length;
    l.light.position.copy(pos).addScaledVector(b.n, 1.2); l.light.distance = 26; l.i = 260; l.light.intensity = l.i; this.lightK[this.lights.indexOf(l)] = 4.2;
    if (kind === 1) {
      const sc = this.scorches[this.nextScorch]; this.nextScorch = (this.nextScorch + 1) % this.scorches.length;
      sc.on = true; sc.age = 0; sc.mesh.visible = true; sc.mesh.material.opacity = 0.55;
      sc.mesh.position.copy(pos).addScaledVector(b.n, 0.02);
      sc.mesh.lookAt(pos.x + b.n.x, pos.y + b.n.y, pos.z + b.n.z);
      sc.mesh.rotateZ(rnd(0, 6.28));
      sc.mesh.scale.set(R * 0.62, R * 0.62, 1);
    }
    this.shakeAmt = Math.max(this.shakeAmt, Math.min(1.2, 1.25 * (1 - camDist / 26)));
  }

  /** The shake of the camera right now (0..1.2), decaying; call once per frame. */
  shake(dt: number): number {
    const v = this.shakeAmt;
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.8);
    return v;
  }

  /** A streak of light from `from` to `to`. */
  tracer(from: any, to: any, own: boolean, heavy = false): void {
    const tr = this.tracers[this.nextTracer]; this.nextTracer = (this.nextTracer + 1) % this.tracers.length;
    tr.dir.subVectors(to, from);
    tr.len = tr.dir.length();
    if (tr.len < 0.3) return;
    tr.dir.divideScalar(tr.len);
    tr.from.copy(from);
    tr.t = 0; tr.on = true;
    tr.seg = own ? 5 : 7;
    tr.speed = 340;
    tr.fade = own ? 0.75 : 1;
    const th = (own ? 0.011 : 0.02) * (heavy ? 1.6 : 1);
    tr.mesh.userData.th = th;
    tr.mesh.quaternion.setFromUnitVectors(Z, tr.dir);
    tr.mesh.visible = true;
  }

  /** What a bullet leaves behind: kind 1 is a wall or the floor, kind 2 a player. */
  impact(pos: any, normal: any, kind: number): void {
    if (kind === 1) {
      const d = this.decals[this.nextDecal]; this.nextDecal = (this.nextDecal + 1) % this.decals.length;
      d.on = true; d.age = 0;
      d.mesh.visible = true;
      d.mesh.material.opacity = 1;
      d.mesh.position.copy(pos).addScaledVector(normal, 0.012);
      d.mesh.lookAt(pos.x + normal.x, pos.y + normal.y, pos.z + normal.z);
      d.mesh.rotateZ(Math.random() * 6.28);
      for (let i = 0; i < 9; i++) {
        const sp = 2 + Math.random() * 5;
        this.sparks.spawn(pos.x, pos.y, pos.z,
          normal.x * sp + (Math.random() - 0.5) * 4, normal.y * sp + (Math.random() - 0.3) * 4 + 1, normal.z * sp + (Math.random() - 0.5) * 4,
          0.18 + Math.random() * 0.3, 1.0, 0.7 + Math.random() * 0.2, 0.25);
      }
      for (let i = 0; i < 2; i++) {
        this.dust.spawn(pos.x + normal.x * 0.05, pos.y + normal.y * 0.05, pos.z + normal.z * 0.05,
          normal.x * 0.6 + (Math.random() - 0.5) * 0.5, normal.y * 0.6 + Math.random() * 0.3, normal.z * 0.6 + (Math.random() - 0.5) * 0.5,
          0.7 + Math.random() * 0.4, 0.34, 0.32, 0.29);
      }
    } else if (kind === 2) {
      for (let i = 0; i < 12; i++) {
        const sp = 1 + Math.random() * 3.5;
        this.sparks.spawn(pos.x, pos.y, pos.z,
          normal.x * sp + (Math.random() - 0.5) * 3, normal.y * sp + (Math.random() - 0.5) * 3 + 0.5, normal.z * sp + (Math.random() - 0.5) * 3,
          0.25 + Math.random() * 0.3, 1.0, 0.12 + Math.random() * 0.1, 0.08);
      }
      this.dust.spawn(pos.x, pos.y, pos.z, 0, 0.2, 0, 0.5, 0.5, 0.06, 0.04);
    }
  }

  /** A muzzle flash in the world (for other players' guns). */
  muzzleFlash(pos: any, big: boolean): void {
    const f = this.flashes[this.nextFlash]; this.nextFlash = (this.nextFlash + 1) % this.flashes.length;
    f.t = 1; f.sprite.visible = true; f.sprite.position.copy(pos);
    f.sprite.userData.s = big ? 0.75 : 0.5;
    f.sprite.material.rotation = Math.random() * 6.28;
    const l = this.lights[this.nextLight]; this.nextLight = (this.nextLight + 1) % this.lights.length;
    l.light.position.copy(pos); l.light.distance = 14; this.lightK[this.lights.indexOf(l)] = 26; l.i = big ? 38 : 22; l.light.intensity = l.i;
  }

  /** How many tracers and bullet holes are alive (a test hook). */
  active(): { tracers: number; decals: number; booms: number; puffs: number; rockets: number } {
    return {
      tracers: this.tracers.filter((t) => t.on).length, decals: this.decals.filter((d) => d.on).length,
      booms: this.booms.filter((b) => b.on).length, puffs: this.puffs.filter((p) => p.life > 0).length, rockets: this.rocketSlots.filter((r) => r.group.visible).length,
    };
  }

  /** Removes everything in flight (the map changed). */
  clear(): void {
    for (const tr of this.tracers) { tr.on = false; tr.mesh.visible = false; }
    for (const d of this.decals) { d.on = false; d.mesh.visible = false; }
    for (const f of this.flashes) { f.t = 0; f.sprite.visible = false; }
    for (const l of this.lights) { l.i = 0; l.light.intensity = 0; }
    for (const p of this.puffs) { p.life = 0; p.sprite.visible = false; }
    for (const b of this.booms) { b.on = false; b.flash.visible = false; b.ring.visible = false; for (const f of b.fire) f.visible = false; }
    for (const sc of this.scorches) { sc.on = false; sc.mesh.visible = false; }
    for (const r of this.rocketSlots) { r.group.visible = false; r.id = ''; }
    this.shakeAmt = 0;
  }

  private updateBlasts(dt: number): void {
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.sprite.visible = false; continue; }
      const t = 1 - p.life / p.max;
      p.vel.multiplyScalar(Math.exp(-1.7 * dt)); p.vel.y += p.buoy * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      const size = p.s0 + (p.s1 - p.s0) * Math.sqrt(t);
      p.sprite.scale.set(size, size, 1);
      p.sprite.material.rotation += p.spin * dt;
      p.sprite.material.opacity = p.alpha * Math.min(1, t * 9) * (1 - t) * (1 - t);
    }
    for (const b of this.booms) {
      if (!b.on) continue;
      b.t += dt;
      const t = b.t, R = b.scale;
      // The flash: very bright for a moment.
      const fa = Math.max(0, 1 - t / 0.2);
      b.flash.material.opacity = fa; b.flash.position.copy(b.pos);
      const fs = R * (1.2 + 2.2 * Math.min(1, t / 0.12));
      b.flash.scale.set(fs, fs, 1); b.flash.material.rotation = t * 0.6;
      // The fireball: clouds of fire that swell, redden and go out.
      const grow = 1 - (1 - Math.min(1, t / 0.5)) ** 2;
      for (let i = 0; i < b.fire.length; i++) {
        const s = b.fire[i];
        s.position.copy(b.pos).addScaledVector(b.dirs[i], 0.5 + grow);
        s.position.y += t * 1.6;
        const sz = R * (0.7 + 1.5 * grow) * (0.65 + 0.12 * i);
        s.scale.set(sz, sz, 1);
        const f = Math.max(0, 1 - t / (0.55 + 0.04 * i));
        s.material.opacity = f * 0.95;
        s.material.color.setRGB(1, 0.75 * f + 0.12, 0.3 * f * f);
      }
      // The shock ring on the surface.
      const rt = Math.min(1, t / 0.4);
      const rr = R * 0.25 + R * 1.9 * (1 - (1 - rt) ** 3);
      b.ring.scale.set(rr, rr, 1);
      b.ring.material.opacity = Math.max(0, 0.75 * (1 - rt));
      if (t > 0.9) {
        b.on = false; b.flash.visible = false; b.ring.visible = false;
        for (const f of b.fire) f.visible = false;
      }
    }
    for (const sc of this.scorches) {
      if (!sc.on) continue;
      sc.age += dt;
      if (sc.age > 30) { sc.on = false; sc.mesh.visible = false; continue; }
      if (sc.age > 24) sc.mesh.material.opacity = 0.55 * (1 - (sc.age - 24) / 6);
    }
  }

  update(dt: number): void {
    for (const tr of this.tracers) {
      if (!tr.on) continue;
      tr.t += dt;
      // The streak flies on past the target until its tail has reached it, then it is gone.
      const flown = tr.speed * tr.t;
      const tail = Math.min(tr.len, Math.max(0, flown - tr.seg));
      if (tail >= tr.len - 0.01) { tr.on = false; tr.mesh.visible = false; continue; }
      const head = Math.min(tr.len, flown);
      const length = Math.max(0.02, head - tail);
      const mid = (head + tail) / 2;
      tr.mesh.position.set(tr.from.x + tr.dir.x * mid, tr.from.y + tr.dir.y * mid, tr.from.z + tr.dir.z * mid);
      const th = tr.mesh.userData.th;
      tr.mesh.scale.set(th, th, length);
    }
    for (const d of this.decals) {
      if (!d.on) continue;
      d.age += dt;
      if (d.age > 14) { d.on = false; d.mesh.visible = false; continue; }
      if (d.age > 11) d.mesh.material.opacity = 1 - (d.age - 11) / 3;
    }
    for (const f of this.flashes) {
      if (f.t <= 0) continue;
      f.t = Math.max(0, f.t - dt * 18);
      const s = f.sprite.userData.s * (0.6 + 0.6 * f.t);
      f.sprite.scale.set(s, s, 1);
      f.sprite.material.opacity = f.t;
      if (f.t === 0) f.sprite.visible = false;
    }
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      if (l.i <= 0.01) { l.light.intensity = 0; continue; }
      l.i *= Math.exp(-dt * this.lightK[i]);
      l.light.intensity = l.i;
    }
    this.updateBlasts(dt);
    this.sparks.update(dt);
    this.dust.update(dt);
  }
}
