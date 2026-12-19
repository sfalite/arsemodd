/**
 * Visual effects in the world: bullet tracers, impact sparks and dust, bullet holes, muzzle
 * flashes for the other players and the light they throw on the walls. All of them are pooled:
 * nothing is created while you play (new lights or materials would make the GPU recompile shaders).
 */
import * as THREE from 'three';
import { bulletHole, flashStar, softDot } from './textures';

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

export class Fx {
  private tracers: Tracer[] = [];
  private decals: Decal[] = [];
  private sparks: Particles;
  private dust: Particles;
  private lights: { light: any; i: number }[] = [];
  private flashes: { sprite: any; t: number }[] = [];
  private nextTracer = 0; private nextDecal = 0; private nextLight = 0; private nextFlash = 0;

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
    this.sparks = new Particles(260, 0.075, 11, 1.2, dot);
    this.dust = new Particles(120, 0.38, -0.25, 2.2, dot);
    scene.add(this.sparks.points, this.dust.points);
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffb060, 0, 14, 2);
      scene.add(light);
      this.lights.push({ light, i: 0 });
    }
    const star = flashStar();
    for (let i = 0; i < 8; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: star, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, fog: false }));
      sprite.visible = false;
      scene.add(sprite);
      this.flashes.push({ sprite, t: 0 });
    }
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
    l.light.position.copy(pos); l.i = big ? 38 : 22; l.light.intensity = l.i;
  }

  /** How many tracers and bullet holes are alive (a test hook). */
  active(): { tracers: number; decals: number } {
    return { tracers: this.tracers.filter((t) => t.on).length, decals: this.decals.filter((d) => d.on).length };
  }

  /** Removes everything in flight (the map changed). */
  clear(): void {
    for (const tr of this.tracers) { tr.on = false; tr.mesh.visible = false; }
    for (const d of this.decals) { d.on = false; d.mesh.visible = false; }
    for (const f of this.flashes) { f.t = 0; f.sprite.visible = false; }
    for (const l of this.lights) { l.i = 0; l.light.intensity = 0; }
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
    for (const l of this.lights) {
      if (l.i <= 0.01) { l.light.intensity = 0; continue; }
      l.i *= Math.exp(-dt * 26);
      l.light.intensity = l.i;
    }
    this.sparks.update(dt);
    this.dust.update(dt);
  }
}
