/**
 * The other players: a stylised soldier built from boxes, holding the same 3D weapon model you
 * would see in first person. Legs swing with speed, the aim pivots with the pitch, the body falls
 * over when it dies, and a floating name tag shows the name and health.
 */
import * as THREE from 'three';
import { PLAYER_CENTER_Y, TICK_RATE } from '../config';
import { heldIndex, type Player } from '../sim';
import { WEAPONS } from '../weapons';
import { buildGun, type GunModel } from './guns';

const SKIN = [0xe0ac86, 0xc68e6b, 0x9a6a48, 0x6f4a32];

function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A stable colour for a player id. */
export function colorOf(id: string): number {
  const h = hashOf(id) % 360;
  return new THREE.Color().setHSL(h / 360, 0.62, 0.46).getHex();
}

interface Av {
  root: any;
  /** Everything above the legs: it sinks when the player crouches and leans when they run. */
  upper: any;
  aim: any;
  armL: any[];
  crouchT: number;
  sprintT: number;
  head: any;
  legL: any;
  legR: any;
  mount: any;
  gun: GunModel | null;
  weapon: number;
  bodyMats: any[];
  shield: any;
  tag: any;
  tagKey: string;
  tagCanvas: HTMLCanvasElement;
  tagTex: any;
  phase: number;
  flash: number;
  kick: number;
  lastHurt: number;
  lastFired: number;
  deadSince: number;
}

const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  shield: new THREE.SphereGeometry(1.05, 20, 14),
};

export class Avatars {
  group = new THREE.Group();
  private map = new Map<string, Av>();

  constructor(scene: any) { scene.add(this.group); }

  private mesh(parent: any, w: number, h: number, d: number, x: number, y: number, z: number, mat: any): any {
    const m = new THREE.Mesh(G.box, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  }

  private create(id: string): Av {
    const body = colorOf(id);
    const mk = (color: number, rough = 0.7, metal = 0.05) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    const shirt = mk(body), pants = mk(0x2a313a), skin = mk(SKIN[hashOf(id) % SKIN.length], 0.8, 0), helmet = mk(new THREE.Color(body).multiplyScalar(0.55).getHex(), 0.5, 0.2);
    const vest = mk(0x20262d, 0.6, 0.2);
    const visor = new THREE.MeshStandardMaterial({ color: 0x0b1a24, roughness: 0.15, metalness: 0.6, emissive: 0x2bb7ff, emissiveIntensity: 0.65 });
    const root = new THREE.Group();

    const legL = new THREE.Group(); legL.position.set(-0.11, 0.9, 0);
    const legR = new THREE.Group(); legR.position.set(0.11, 0.9, 0);
    this.mesh(legL, 0.17, 0.86, 0.2, 0, -0.43, 0, pants);
    this.mesh(legR, 0.17, 0.86, 0.2, 0, -0.43, 0, pants);
    this.mesh(legL, 0.19, 0.12, 0.28, 0, -0.84, -0.03, vest);   // boots
    this.mesh(legR, 0.19, 0.12, 0.28, 0, -0.84, -0.03, vest);
    root.add(legL, legR);

    const upper = new THREE.Group(); root.add(upper);
    this.mesh(upper, 0.46, 0.56, 0.27, 0, 1.18, 0, shirt);
    this.mesh(upper, 0.48, 0.34, 0.29, 0, 1.24, 0, vest);       // plate carrier
    this.mesh(upper, 0.46, 0.12, 0.27, 0, 0.93, 0, pants);      // belt

    const head = new THREE.Group(); head.position.set(0, 1.5, 0); upper.add(head);
    this.mesh(head, 0.2, 0.22, 0.22, 0, 0.11, 0, skin);
    this.mesh(head, 0.25, 0.1, 0.27, 0, 0.22, 0, helmet);
    this.mesh(head, 0.19, 0.06, 0.03, 0, 0.14, -0.115, visor);
    this.mesh(head, 0.07, 0.06, 0.07, 0, -0.03, 0, skin);       // neck

    const aim = new THREE.Group(); aim.position.set(0, 1.38, 0); upper.add(aim);
    const mount = new THREE.Group(); mount.position.set(0.17, -0.12, -0.36); aim.add(mount);
    this.mesh(aim, 0.1, 0.1, 0.46, 0.2, -0.1, -0.16, shirt).rotation.y = -0.12;       // right arm
    const lArm = this.mesh(aim, 0.1, 0.1, 0.52, 0.0, -0.13, -0.3, shirt); lArm.rotation.y = 0.32;  // left arm
    this.mesh(aim, 0.09, 0.09, 0.08, 0.15, -0.1, -0.38, skin);                        // right hand
    const lHand = this.mesh(aim, 0.09, 0.09, 0.08, -0.08, -0.14, -0.55, skin);        // left hand

    const shield = new THREE.Mesh(G.shield, new THREE.MeshBasicMaterial({ color: 0x38d6ff, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
    shield.position.y = 0.95; shield.scale.set(0.8, 1, 0.8); shield.visible = false;
    upper.add(shield);

    const tagCanvas = document.createElement('canvas'); tagCanvas.width = 256; tagCanvas.height = 72;
    const tagTex = new THREE.CanvasTexture(tagCanvas); tagTex.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthWrite: false, fog: false }));
    tag.scale.set(1.15, 0.324, 1); tag.position.y = 2.18;
    upper.add(tag);

    this.group.add(root);
    return { root, upper, aim, armL: [lArm, lHand], crouchT: 0, sprintT: 0, head, legL, legR, mount, gun: null, weapon: -1, bodyMats: [shirt, skin, helmet, pants, vest], shield, tag, tagKey: '', tagCanvas, tagTex, phase: 0, flash: 0, kick: 0, lastHurt: 0, lastFired: 0, deadSince: -1 };
  }

  private setGun(av: Av, weapon: number): void {
    if (av.gun) av.mount.remove(av.gun.group);
    const w = WEAPONS[weapon];
    av.gun = buildGun(w.id);
    for (const a of av.armL) a.visible = av.gun.reload !== 'none';
    av.mount.add(av.gun.group);
    av.gun.group.position.set(-av.gun.rhand[0], -av.gun.rhand[1], -av.gun.rhand[2]);
    av.weapon = weapon;
  }

  private drawTag(av: Av, name: string, hp: number): void {
    const bucket = Math.ceil(Math.max(0, hp) / 10);
    const key = `${name}|${bucket}`;
    if (key === av.tagKey) return;
    av.tagKey = key;
    const c = av.tagCanvas.getContext('2d')!;
    c.clearRect(0, 0, 256, 72);
    c.font = '700 30px "Segoe UI", Roboto, Arial, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,.75)'; c.lineJoin = 'round';
    c.strokeText(name, 128, 24);
    c.fillStyle = '#fff'; c.fillText(name, 128, 24);
    c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(38, 48, 180, 14);
    const f = Math.max(0, Math.min(1, hp / 100));
    c.fillStyle = f > 0.55 ? '#4ade80' : f > 0.25 ? '#ffb020' : '#ff4d4d';
    c.fillRect(40, 50, 176 * f, 10);
    av.tagTex.needsUpdate = true;
  }

  /** World position of an avatar's muzzle (false if it isn't shown). */
  muzzle(id: string, out: any): boolean {
    const av = this.map.get(id);
    if (!av || !av.gun || !av.root.visible) return false;
    av.gun.muzzle.getWorldPosition(out);
    return true;
  }

  update(players: Record<string, Player>, meId: string, tickNow: number, dt: number, camPos: any): void {
    const seen = new Set<string>();
    for (const id of Object.keys(players)) {
      if (id === meId) continue;
      const p = players[id];
      seen.add(id);
      let av = this.map.get(id);
      if (!av) { av = this.create(id); this.map.set(id, av); }
      const held = heldIndex(p);
      if (av.weapon !== held) this.setGun(av, held);

      const sinceDeath = p.alive ? -1 : (tickNow - p.deadAt) / TICK_RATE;
      av.root.visible = p.alive || sinceDeath < 3.2;
      if (!av.root.visible) continue;
      av.root.position.set(p.x, p.y - PLAYER_CENTER_Y, p.z);
      av.root.rotation.y = Math.atan2(-p.fx, -p.fz);

      // Falling over.
      if (sinceDeath >= 0) {
        const t = Math.min(1, sinceDeath / 0.45);
        const e = 1 - (1 - t) * (1 - t);
        av.root.rotation.x = e * (Math.PI / 2);
        av.root.position.y += e * 0.2;
        av.tag.visible = false;
        av.shield.visible = false;
        av.root.scale.setScalar(sinceDeath > 2.4 ? Math.max(0.01, 1 - (sinceDeath - 2.4) / 0.8) : 1);
        for (const m of av.bodyMats) m.emissive.setRGB(0, 0, 0);
        continue;
      }
      av.root.rotation.x = 0;
      av.root.scale.setScalar(1);

      // Pose: aim pivots with the pitch, legs swing with the speed.
      const ck = Math.min(1, dt * 12);
      av.crouchT += ((p.crouch ? 1 : 0) - av.crouchT) * ck;
      av.sprintT += ((p.sprinting ? 1 : 0) - av.sprintT) * ck;
      const c = av.crouchT, sp = av.sprintT;
      // Crouching: the body sinks and the legs shorten. Running: a forward lean, the weapon held low.
      av.upper.position.y = -0.4 * c;
      av.upper.rotation.x = -0.12 * sp - 0.1 * c;
      av.legL.position.y = av.legR.position.y = 0.9 - 0.4 * c;
      av.legL.scale.y = av.legR.scale.y = 1 - 0.38 * c;
      av.aim.rotation.x = p.pitch * (1 - 0.6 * sp) - 0.55 * sp;
      av.head.rotation.x = p.pitch * 0.7;
      const stride = Math.min(1, p.speed / 6.5);
      av.phase += dt * (3 + p.speed * 1.5);
      if (p.grounded) {
        const s = Math.sin(av.phase) * (0.9 - 0.3 * c) * stride;
        av.legL.rotation.x = s; av.legR.rotation.x = -s;
      } else {
        av.legL.rotation.x = -0.5; av.legR.rotation.x = 0.35;
      }
      av.root.position.y += p.grounded ? Math.abs(Math.sin(av.phase)) * 0.03 * stride * (1 - c) : 0;

      // Firing kick and getting hurt.
      if (p.firedAt > av.lastFired) { av.kick = 1; }
      av.lastFired = p.firedAt;
      if (p.hurtAt > av.lastHurt) { av.flash = 1; }
      av.lastHurt = p.hurtAt;
      av.kick = Math.max(0, av.kick - dt * 9);
      av.flash = Math.max(0, av.flash - dt * 4);
      const w = WEAPONS[held];
      av.mount.position.set(0.17, -0.12, -0.36 + av.kick * (w.melee ? -0.16 : 0.05));
      const reloading = p.reloadEnd > tickNow;
      if (av.gun && av.gun.reload === 'rocket' && av.gun.mag) av.gun.mag.visible = p.ammo > 0 || reloading; // the RPG-7 is empty after its one rocket
      av.mount.rotation.x = reloading ? -0.55 : av.kick * (w.melee ? 0.6 : 0.12);
      for (const m of av.bodyMats) m.emissive.setRGB(av.flash * 0.85, av.flash * 0.08, av.flash * 0.08);

      av.shield.visible = p.protectedUntil > tickNow;
      if (av.shield.visible) av.shield.material.opacity = 0.12 + 0.05 * Math.sin(tickNow * 0.6);

      // Name tag: only close enough to read, and the walls hide it.
      const dx = p.x - camPos.x, dz = p.z - camPos.z;
      av.tag.visible = dx * dx + dz * dz < 40 * 40;
      av.tag.position.y = 2.18;
      if (av.tag.visible) this.drawTag(av, p.name, p.hp);
    }
    for (const [id, av] of this.map) {
      if (seen.has(id)) continue;
      this.group.remove(av.root);
      av.tagTex.dispose(); // (geometries are shared or tiny, so they are left to the garbage collector)
      this.map.delete(id);
    }
    this.group.updateMatrixWorld(true);
  }
}
