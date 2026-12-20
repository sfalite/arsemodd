/**
 * The weapon in your hands. It lives in its own scene and is drawn over the world with its own
 * camera (so it never clips into walls and keeps a steady field of view while you zoom).
 * It sways with the mouse, bobs with your steps, kicks when it fires, dips when you land, rises
 * when drawn, moves to the sights when you aim and plays a reload animation for each weapon.
 */
import * as THREE from 'three';
import { WEAPONS } from '../weapons';
import { buildGun, type GunModel } from './guns';
import { flashStar } from './textures';

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const pulse = (a: number, b: number, x: number) => smooth(a, (a + b) / 2, x) * (1 - smooth((a + b) / 2, b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface ViewState {
  weapon: number;
  aiming: boolean;
  /** Horizontal speed in m/s, vertical speed in m/s. */
  speed: number;
  vy: number;
  grounded: boolean;
  /** 0..1 while reloading, -1 otherwise. */
  reload: number;
  /** 0..1 while the weapon is being drawn, 1 once ready. */
  draw: number;
  /** Mouse movement since the last frame, in pixels. */
  lookDX: number;
  lookDY: number;
  bob: boolean;
  alive: boolean;
  /** Running right now: the weapon is held low and angled across. */
  sprinting: boolean;
  /** Rounds in the magazine (the RPG-7's rocket is only in the tube while there is one). */
  ammo: number;
}

export class ViewModel {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1, 0.01, 6);
  /** True when aiming a scoped weapon all the way: the scope overlay takes over. */
  scoped = false;
  /** How far the sights are up, 0..1. */
  aimT = 0;
  /** Test hook: when set, the weapon floats in front of the camera at this pose, with no hands, to look at the model. */
  showcase: { yaw: number; pitch: number; dist: number; x: number; y: number } | null = null;

  private holder = new THREE.Group();
  private gun: GunModel | null = null;
  private weapon = -1;
  private armR: any; private armL: any; private handR: any; private handL: any;
  private flash: any; private flashLight: any;
  private hemi: any; private key: any; private rim: any;
  private sprintT = 0;
  private flashT = 0;
  private bobPhase = 0;
  private kick = 0;
  private swayX = 0; private swayY = 0;
  private landDip = 0;
  private wasGrounded = true;
  private time = 0;
  private tmpA = new THREE.Vector3(); private tmpB = new THREE.Vector3();

  constructor(env: any) {
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.9;
    this.hemi = new THREE.HemisphereLight(0xdfeaff, 0x6c6459, 1.5);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff0d6, 2.6);
    this.key.position.set(0.6, 1, 0.5);
    this.scene.add(this.key);
    this.rim = new THREE.DirectionalLight(0x9fd4ff, 0.9);
    this.rim.position.set(-0.8, 0.3, -0.4);
    this.scene.add(this.rim);
    this.scene.add(this.camera);
    this.scene.add(this.holder);

    const sleeve = new THREE.MeshStandardMaterial({ color: 0x2d3744, roughness: 0.75, metalness: 0.05 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.6, metalness: 0.1 });
    const arm = () => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), sleeve); this.scene.add(m); return m; };
    const hand = () => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.045, 0.085), glove); this.scene.add(m); return m; };
    this.armR = arm(); this.armL = arm(); this.handR = hand(); this.handL = hand();
    this.sleeve = sleeve;

    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashStar(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, color: 0xffd9a0 }));
    this.flash.scale.set(0.24, 0.24, 1);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 3, 2);
    this.scene.add(this.flashLight);
  }
  private sleeve: any;

  /** The map changed: the weapon gets its sky for reflections and takes the colour and strength of its light. */
  setTheme(theme: { hemi: { sky: number; ground: number; intensity: number }; sun: { color: number; intensity: number }; envIntensity: number; sky: { top: number } }, env: any): void {
    this.scene.environment = env;
    this.scene.environmentIntensity = Math.min(1.1, theme.envIntensity + 0.1);
    this.hemi.color.set(theme.hemi.sky); this.hemi.groundColor.set(theme.hemi.ground);
    this.hemi.intensity = Math.min(1.6, theme.hemi.intensity * 1.05 + 0.15);
    this.key.color.set(theme.sun.color); this.key.intensity = Math.min(2.8, 0.7 + theme.sun.intensity * 0.45);
    this.rim.color.set(theme.sky.top).lerp(new THREE.Color(0xffffff), 0.5);
  }

  /** Builds every weapon once and compiles the shaders, so the first time you pull one out nothing stalls. */
  warm(renderer: any): void {
    const prev = this.weapon;
    for (let i = 0; i < WEAPONS.length; i++) { this.setWeapon(i); this.holder.visible = true; renderer.compile(this.scene, this.camera); }
    if (prev >= 0) this.setWeapon(prev); else { if (this.gun) this.holder.remove(this.gun.group); this.gun = null; this.weapon = -1; }
  }

  setColor(hex: number): void { this.sleeve.color.setHex(hex).lerp(new THREE.Color(0x1c232c), 0.86); }
  resize(aspect: number): void { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  private setWeapon(i: number): void {
    if (this.gun) this.holder.remove(this.gun.group);
    this.gun = buildGun(WEAPONS[i].id);
    this.weapon = i;
    this.holder.add(this.gun.group);
    this.gun.muzzle.add(this.flash);
    this.flash.material.opacity = 0;
  }

  /** The weapon fired: kick it and flash the muzzle. */
  fire(): void {
    const w = WEAPONS[this.weapon];
    if (!w) return;
    this.kick = 1;
    if (!w.melee) { this.flashT = 1; this.flash.material.rotation = Math.random() * 6.28; }
    if (this.gun?.slide) this.gun.slide.userData.kick = 1;
  }

  /** Where the muzzle is on screen, in normalised device coordinates (for tracers). */
  muzzleNdc(out: any): any {
    if (!this.gun) return out.set(0.3, -0.3, 0);
    this.gun.muzzle.getWorldPosition(this.tmpA);
    return out.copy(this.tmpA.project(this.camera));
  }

  update(dt: number, s: ViewState): void {
    this.time += dt;
    if (s.weapon !== this.weapon) this.setWeapon(s.weapon);
    const gun = this.gun!;
    const w = WEAPONS[s.weapon];
    if (this.showcase) {
      const sc = this.showcase;
      this.holder.visible = true; this.armR.visible = this.armL.visible = this.handR.visible = this.handL.visible = false;
      this.holder.position.set(sc.x, sc.y, -sc.dist);
      this.holder.rotation.set(sc.pitch, sc.yaw, 0);
      this.flash.material.opacity = 0; this.flashLight.intensity = 0;
      if (gun.slide) gun.slide.position.z = 0;
      if (gun.mag) { gun.mag.position.set(0, 0, 0); gun.mag.rotation.set(0, 0, 0); gun.mag.visible = true; }
      if (gun.spinner) gun.spinner.rotation.z = 0;
      return;
    }
    const show = s.alive;
    this.holder.visible = show; this.armR.visible = show; this.armL.visible = show && gun.reload !== 'none'; this.handR.visible = show; this.handL.visible = show && gun.reload !== 'none';
    if (!show) { this.flash.material.opacity = 0; this.flashLight.intensity = 0; return; }

    // Aim down the sights.
    const want = s.aiming && s.reload < 0 && !w.melee ? 1 : 0;
    this.aimT += (want - this.aimT) * Math.min(1, dt * (w.scope ? 9 : 14));
    this.scoped = w.scope && this.aimT > 0.88;
    const a = this.aimT;
    if (gun.lenses) for (const l of gun.lenses) l.visible = a < 0.2; // the sight's glass is out of the way while you look through it

    // Walking bob.
    const moving = s.grounded ? Math.min(1, s.speed / 6.5) : 0;
    this.bobPhase += dt * (4 + s.speed * 1.6);
    const bobK = s.bob ? moving * (1 - a * 0.85) : 0;
    const bobX = Math.cos(this.bobPhase * 0.5) * 0.011 * bobK * (1 + this.sprintT * 0.9);
    const bobY = Math.sin(this.bobPhase) * 0.0075 * bobK * (1 + this.sprintT * 1.2);
    const breathe = Math.sin(this.time * 1.7) * 0.0016 * (1 - a * 0.7);

    // Weapon sway behind the camera's turning.
    const tx = Math.max(-0.05, Math.min(0.05, -s.lookDX * 0.0005));
    const ty = Math.max(-0.04, Math.min(0.04, s.lookDY * 0.0005));
    const sk = Math.min(1, dt * 9);
    this.swayX += (tx - this.swayX) * sk;
    this.swayY += (ty - this.swayY) * sk;
    const swayK = 1 - a * 0.8;

    // Running: the weapon drops and turns across the body.
    this.sprintT += ((s.sprinting && s.grounded && s.reload < 0 && a < 0.2 ? 1 : 0) - this.sprintT) * Math.min(1, dt * 9);
    const sp = this.sprintT;

    // Landing dip and jump lift.
    if (s.grounded && !this.wasGrounded) this.landDip = Math.min(1, Math.abs(s.vy) / 9);
    this.wasGrounded = s.grounded;
    this.landDip = Math.max(0, this.landDip - dt * 5);
    const air = s.grounded ? 0 : Math.max(-1, Math.min(1, s.vy / 8));

    // Recoil.
    this.kick = Math.max(0, this.kick - dt * (w.melee ? 4.5 : 11));
    const k = this.kick * this.kick;
    const kickBack = w.melee ? 0 : (0.018 + w.kickPitch * 1.3) * k * (1 - a * 0.5);
    const kickRot = w.melee ? 0 : (0.04 + w.kickPitch * 5.5) * k * (1 - a * 0.55);

    // Draw (raising the weapon).
    const d = smooth(0, 1, s.draw);

    // Reload.
    const r = s.reload;
    const lowered = r < 0 ? 0 : smooth(0, 0.14, r) * (1 - smooth(0.86, 1, r));

    const hip = gun.hip, ads = gun.ads;
    const px = lerp(hip[0], ads[0], a) + bobX + this.swayX * swayK - sp * 0.045;
    const py = lerp(hip[1], ads[1], a) + bobY + breathe - this.landDip * 0.035 + air * 0.012 - (1 - d) * 0.28 - lowered * 0.025 + this.swayY * swayK - sp * 0.05;
    const pz = lerp(hip[2], ads[2], a) + kickBack - this.landDip * 0.01 + lowered * 0.02 + sp * 0.03;
    this.holder.position.set(px, py, pz);
    this.holder.rotation.set(
      kickRot - (1 - d) * 0.9 - lowered * 0.3 + this.swayY * 1.2 * swayK - sp * 0.42,
      this.swayX * 1.6 * swayK + bobX * 0.6 + sp * 0.55,
      lowered * 0.22 + this.swayX * 0.5 * swayK - sp * 0.16,
    );
    // The knife swings instead of kicking.
    if (w.melee && this.kick > 0) {
      const sweep = 1 - this.kick;
      const arc = Math.sin(sweep * Math.PI);
      this.holder.rotation.x += -0.55 * arc;
      this.holder.rotation.y += lerp(-0.8, 1.0, sweep) * arc;
      this.holder.position.z += -0.2 * arc;
      this.holder.position.x += lerp(0.12, -0.22, sweep) * arc;
    }

    // Moving parts.
    let lhx = gun.lhand[0], lhy = gun.lhand[1], lhz = gun.lhand[2];
    if (gun.slide) {
      const kk = gun.slide.userData.kick ?? 0;
      gun.slide.userData.kick = Math.max(0, kk - dt * 12);
      let z = gun.slideTravel * (kk > 0 ? Math.sin(Math.min(1, kk) * Math.PI * 0.5) : 0) * (gun.reload === 'bolt' || gun.reload === 'pump' ? Math.max(0, kk - 0.35) / 0.65 : 1);
      if (r >= 0) {
        if (gun.reload === 'pump') z = gun.slideTravel * pulse(0.78, 0.97, r);
        else if (gun.reload === 'bolt') z = gun.slideTravel * (pulse(0.2, 0.42, r) + pulse(0.45, 0.66, r));
        else z = gun.slideTravel * pulse(0.86, 0.96, r);
      } else if (gun.reload === 'bolt' && kk <= 0) {
        // After a shot the sniper works its bolt before the next one.
        z = 0;
      }
      gun.slide.position.z = z;
      if (gun.reload === 'bolt') gun.slide.position.x = 0;
    }
    if (gun.mag) {
      let out = 0;
      if (r >= 0 && gun.reload === 'mag') out = smooth(0.22, 0.4, r) - smooth(0.58, 0.76, r);
      else if (r >= 0 && gun.reload === 'bolt') out = 0;
      if (gun.reload === 'cylinder') {
        // The cylinder swings out to the left, spins as it is refilled, and swings back.
        const swing = r >= 0 ? smooth(0.12, 0.28, r) - smooth(0.78, 0.9, r) : 0;
        gun.mag.position.set(-0.05 * swing, -0.012 * swing, 0.0);
        gun.mag.rotation.set(0, 0.5 * swing, 0.3 * swing);
        if (gun.spinner) gun.spinner.rotation.z = r >= 0 ? smooth(0.32, 0.7, r) * Math.PI * 2 / 3 : 0;
        gun.mag.visible = true;
      } else if (gun.reload === 'rocket') {
        // The rocket sits in the front of the tube while there is one; a new one slides in from the front.
        const ins = r >= 0 ? smooth(0.4, 0.85, r) : 1;
        gun.mag.position.set(0, -0.025 * (1 - ins), -0.4 * (1 - ins));
        gun.mag.visible = r >= 0 ? r >= 0.4 : s.ammo > 0;
      } else {
        gun.mag.position.set(0, -0.16 * out, 0.02 * out);
        gun.mag.visible = !(r >= 0 && gun.reload === 'mag' && r > 0.4 && r < 0.5);
      }
    }
    if (r >= 0) {
      if (gun.reload === 'mag') {
        // The off hand goes to the magazine, pulls it, and brings a new one.
        const to = pulse(0.08, 0.86, r) * (1 - 0.0);
        const down = smooth(0.22, 0.4, r) - smooth(0.58, 0.76, r);
        lhx = lerp(lhx, 0, to); lhy = lerp(lhy, -0.1 - 0.14 * down, to); lhz = lerp(lhz, -0.04 + 0.03 * down, to);
      } else if (gun.reload === 'pump') {
        const load = pulse(0.1, 0.78, r);
        const shell = Math.abs(Math.sin(r * Math.PI * 6)) * load;
        lhx = lerp(lhx, 0.02, load); lhy = lerp(lhy, -0.09 - 0.05 * shell, load); lhz = lerp(lhz, -0.04 + 0.03 * shell, load);
      } else if (gun.reload === 'bolt') {
        const to = pulse(0.1, 0.8, r);
        lhx = lerp(lhx, 0.0, to); lhy = lerp(lhy, -0.06, to); lhz = lerp(lhz, 0.02, to);
      } else if (gun.reload === 'cylinder') {
        // The off hand takes the empty brass out and pushes the new rounds in.
        const to = pulse(0.06, 0.92, r);
        const dip = smooth(0.3, 0.45, r) - smooth(0.62, 0.75, r);
        lhx = lerp(lhx, -0.05, to); lhy = lerp(lhy, -0.062 - 0.03 * dip, to); lhz = lerp(lhz, -0.03, to);
      } else if (gun.reload === 'rocket') {
        // The off hand reaches out past the muzzle, takes a rocket and slides it into the tube.
        const hold = smooth(0.06, 0.3, r) * (1 - smooth(0.86, 0.97, r));
        const ins = smooth(0.4, 0.85, r);
        lhx = lerp(lhx, 0, hold); lhy = lerp(lhy, 0.035 - 0.025 * (1 - ins), hold); lhz = lerp(lhz, -0.745 - 0.4 * (1 - ins), hold);
      }
    }

    // Muzzle flash.
    this.flashT = Math.max(0, this.flashT - dt * 22);
    this.flash.material.opacity = Math.min(1, this.flashT * 1.5);
    const fs = 0.16 + 0.12 * this.flashT + (w.pellets > 1 ? 0.12 : 0);
    this.flash.scale.set(fs, fs, 1);
    this.flashLight.intensity = this.flashT * (w.pellets > 1 ? 7 : 4);
    gun.muzzle.getWorldPosition(this.flashLight.position);

    // Arms and hands follow the grip points of the gun.
    this.holder.updateMatrix();
    this.holder.updateMatrixWorld(true);
    const rh = this.tmpA.set(gun.rhand[0], gun.rhand[1], gun.rhand[2]);
    gun.group.localToWorld(rh);
    this.handR.position.copy(rh);
    this.handR.quaternion.copy(this.holder.quaternion);
    this.limb(this.armR, this.tmpB.set(0.27, -0.34, 0.02), rh);
    if (this.armL.visible) {
      const lh = new THREE.Vector3(lhx, lhy, lhz);
      gun.group.localToWorld(lh);
      this.handL.position.copy(lh);
      this.handL.quaternion.copy(this.holder.quaternion);
      this.limb(this.armL, this.tmpB.set(-0.26, -0.34, 0.02), lh);
    }
  }

  private limb(mesh: any, from: any, to: any): void {
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    const len = from.distanceTo(to);
    mesh.scale.set(0.062, 0.062, len);
    mesh.lookAt(to);
  }

  render(renderer: any): void {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
