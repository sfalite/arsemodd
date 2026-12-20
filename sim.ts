/**
 * Arsemodd: free-for-all first-person shooter in 3D. Everyone against everyone; the round ends at
 * KILL_LIMIT kills or when time runs out, and whoever has the most kills wins. Then a short pause
 * on the winner screen and a new round starts with everyone at zero, on the next map.
 *
 * Rounds only run with MIN_PLAYERS or more players: until then the phase is 'wait' (players can move
 * and shoot but nobody takes damage), and the round starts after a short countdown once enough have
 * joined. If the players drop below the minimum the game goes back to waiting.
 *
 * Physics: Rapier 3D (the deterministic build). The arenas are static boxes (maps.ts), all of them in
 * the one world, side by side; every player is a dynamic capsule that can't rotate and doesn't collide
 * with other players. A crouched player is the same body with a shorter collider. The game state keeps
 * each player's body and collider handles and a copy of its position, so the renderer needs no physics.
 *
 * Shots are hitscan: a Rapier ray from the eyes along where the player looks, to the first wall or
 * player. Headshots count extra. Weapons have magazines, reloads and aiming (weapons.ts).
 *
 * Coordinates: x and z are the floor, y is up (metres). A player's x, y, z is the centre of the
 * capsule. Looking: (fx, fz) is the horizontal direction (unit length), pitch is up (+) or down (-).
 */
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { defineSim } from '@moddio/sim';
import { bodyFingerprint, rapier } from '@moddio/sim/rapier';
import {
  AIR_ACCEL, CROUCH_COLLIDER_OFFSET, CROUCH_EYE_OFFSET, CROUCH_HALF_HEIGHT, CROUCH_HEAD_HEIGHT, CROUCH_MULT, EYE_OFFSET,
  GRAVITY, GROUND_ACCEL, HEAD_HEIGHT, INTERMISSION_SECONDS, JUMP_SPEED, KILL_LIMIT, MAX_HP, MIN_PLAYERS, PLAYER_CENTER_Y,
  PLAYER_HALF_HEIGHT, PLAYER_RADIUS, PROTECT_SECONDS, RESPAWN_SECONDS, ROUND_SECONDS, SPRINT_MULT, START_COUNTDOWN_SECONDS,
  TICK_RATE, WALK_SPEED,
} from './config';
import { MAPS, TILE } from './maps';
import { KNIFE_INDEX, ROCKET, WEAPONS, weaponIndexFor } from './weapons';

type World = InstanceType<typeof RAPIER.World>;

export interface Player {
  name: string;
  /** Handles of the player's Rapier body and of its collider (a ray reports the collider). */
  body: number;
  col: number;
  /** Centre of the capsule, in metres. */
  x: number;
  y: number;
  z: number;
  /** Horizontal look direction (unit length) and the pitch in radians (up is positive). Set by the input only. */
  fx: number;
  fz: number;
  pitch: number;
  /** The held movement: [strafe right, back] as -1..1 (so forward is -move[1]). */
  move: [number, number];
  /** Horizontal speed in m/s, and whether the feet are on the ground (for animation and spread). */
  speed: number;
  grounded: boolean;
  /** Held buttons. */
  fire: boolean;
  aim: boolean;
  jump: boolean;
  reloadKey: boolean;
  sprintKey: boolean;
  crouchKey: boolean;
  primaryKey: boolean;
  meleeKey: boolean;
  /** Crouched right now (the collider is the short one), and running right now. */
  crouch: boolean;
  sprinting: boolean;
  /** The weapon in hand: 0 the primary (the ladder weapon `weapon`), 1 the knife. `slotWant` is a pending switch (-1: none). */
  slot: number;
  slotWant: number;
  /** A click on a semi-automatic weapon is remembered until this tick. */
  trigger: number;
  reloadWanted: boolean;
  hp: number;
  alive: boolean;
  kills: number;
  deaths: number;
  /** The name of whoever killed this player last, and the id of whoever hurt them last (for the HUD). */
  killedBy: string;
  lastAttacker: string;
  /** Index in WEAPONS of the primary weapon, rounds in its magazine, and the tick a reload finishes on (0: not reloading). */
  weapon: number;
  ammo: number;
  reloadEnd: number;
  /** Can't fire again until this tick. */
  cooldownUntil: number;
  /** Tick (state.tick) at which a dead player comes back, and at which they died. */
  respawnAt: number;
  deadAt: number;
  /** Can't be hurt until this tick. */
  protectedUntil: number;
  /** Can't jump again until this tick. */
  jumpCd: number;
  /** Ticks of the last shot fired, hit landed, headshot landed, kill made, damage taken and jump (for the renderer's effects). */
  firedAt: number;
  hitAt: number;
  headAt: number;
  killAt: number;
  hurtAt: number;
  jumpedAt: number;
}

export interface FeedItem {
  /** Unique (the renderer matches list items by id). */
  id: string;
  t: number;
  killer: string;
  victim: string;
  killerName: string;
  victimName: string;
  /** Index in WEAPONS of the weapon that made the kill. */
  weapon: number;
  head: boolean;
}

/** One bullet's path, kept for a few ticks so renderers can draw tracers and impacts. */
export interface Shot {
  id: string;
  by: string;
  /** Index in WEAPONS of the weapon fired. */
  w: number;
  t: number;
  /** Where the ray started (the eyes) and where it ended. */
  ox: number;
  oy: number;
  oz: number;
  hx: number;
  hy: number;
  hz: number;
  /** Surface normal at the end (for walls). */
  nx: number;
  ny: number;
  nz: number;
  /** What it ended on: 0 nothing (out of range), 1 a wall, 2 a player. */
  k: number;
}

/**
 * A rocket in flight. It starts at the eyes on tick `t0` and flies straight, so where it is on any tick is
 * `rocketAt()`: nothing is added up from tick to tick, and the renderer can place it between ticks.
 */
export interface Rocket {
  id: string;
  by: string;
  t0: number;
  ox: number;
  oy: number;
  oz: number;
  /** Direction (almost a unit vector). */
  dx: number;
  dy: number;
  dz: number;
}

/** A rocket that exploded, kept for a few ticks so renderers can show the blast. Same id as its rocket. */
export interface Blast {
  id: string;
  by: string;
  t: number;
  x: number;
  y: number;
  z: number;
  /** Surface normal where it hit a wall (0, 0, 0 in the air or on a player). */
  nx: number;
  ny: number;
  nz: number;
  /** What it ended on: 0 the end of its flight, 1 a wall, 2 a player. */
  k: number;
}

export interface Round {
  /** wait: not enough players (endsAt 0) or counting down to the start (endsAt); play: a round; over: the winner screen. */
  phase: 'wait' | 'play' | 'over';
  number: number;
  /** The tick the countdown (wait), the round (play) or the pause (over) ends on. */
  endsAt: number;
  /** After a round: the winners' ids (more than one on a tie; empty when nobody scored). */
  winners: string[];
  /** Index in MAPS of the map being played, and of the one that comes next. */
  map: number;
  next: number;
}

export interface ArsemoddState {
  tick: number;
  players: Record<string, Player>;
  feed: FeedItem[];
  shots: Shot[];
  rockets: Rocket[];
  blasts: Blast[];
  round: Round;
}

type Ctx = { rng(): number; int(n: number): number };
interface Hit { attacker: string; victim: string; amount: number; head: boolean; /** Index in WEAPONS. */ w: number }

const ROUND_TICKS = ROUND_SECONDS * TICK_RATE;
const PAUSE_TICKS = INTERMISSION_SECONDS * TICK_RATE;
const START_TICKS = START_COUNTDOWN_SECONDS * TICK_RATE;
const RESPAWN_TICKS = RESPAWN_SECONDS * TICK_RATE;
const PROTECT_TICKS = PROTECT_SECONDS * TICK_RATE;
const TAU = Math.PI * 2;
const SHOT_TICKS = 6;
const BLAST_TICKS = 30;
const ROCKET_STEP = ROCKET.speed / TICK_RATE;
const r4 = (v: number): number => Math.round(v * 10000) / 10000 + 0;

// Who collides with whom: the world (floor, walls, boxes) is group 1 and hits everything; players are
// group 2 and only touch the world, so they walk through each other. WORLD_QUERY makes a ray see only the world.
const WORLD_GROUPS = 0x0001ffff;
const PLAYER_GROUPS = 0x00020001;
const WORLD_QUERY = 0x00010001;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** Rounds to centimetres. The `+ 0` turns -0 into 0: a state that holds -0 doesn't survive being cloned bit for bit. */
const r2 = (v: number): number => Math.round(v * 100) / 100 + 0;

const FOOT_RAYS: [number, number][] = [[0, 0], [0.27, 0], [-0.27, 0], [0, 0.27], [0, -0.27]];

/** Index in WEAPONS of the weapon in hand: the knife in slot 1, else the ladder weapon. */
export function heldIndex(p: { slot: number; weapon: number }): number {
  return p.slot === 1 ? KNIFE_INDEX : p.weapon;
}

/** Where a rocket is on a tick (it starts at tick t0 and flies straight). */
export function rocketAt(r: Rocket, tick: number): [number, number, number] {
  const d = Math.max(0, tick - r.t0) * ROCKET_STEP;
  return [r.ox + r.dx * d, r.oy + r.dy * d, r.oz + r.dz * d];
}

/** Whether something solid is just under the feet. */
function onGround(world: World, body: ReturnType<World['getRigidBody']>, x: number, y: number, z: number): boolean {
  for (const [ox, oz] of FOOT_RAYS) {
    const hit = world.castRay(new RAPIER.Ray({ x: x + ox, y, z: z + oz }, { x: 0, y: -1, z: 0 }), PLAYER_CENTER_Y + 0.12, true, undefined, WORLD_QUERY, undefined, body);
    if (hit) return true;
  }
  return false;
}

/** Makes the player's collider the short (crouched) or the tall one. The feet stay where they are. */
function setCrouch(world: World, p: Player, crouch: boolean): void {
  if (p.crouch === crouch) return;
  const col = world.getCollider(p.col);
  col.setHalfHeight(crouch ? CROUCH_HALF_HEIGHT : PLAYER_HALF_HEIGHT);
  col.setTranslationWrtParent({ x: 0, y: crouch ? CROUCH_COLLIDER_OFFSET : 0, z: 0 });
  p.crouch = crouch;
}

/** Puts a player on the spawn point farthest from the others still alive (one of the best three). */
function spawnPlayer(state: ArsemoddState, world: World, id: string, ctx: Ctx): void {
  const p = state.players[id];
  const map = MAPS[state.round.map];
  const others: Player[] = [];
  for (const oid of Object.keys(state.players).sort()) {
    const o = state.players[oid];
    if (oid !== id && o.alive) others.push(o);
  }
  const scored = map.spawns.map(([sx, sz], i) => {
    let nearest = 1e9;
    for (const o of others) {
      const d = (map.ox + sx - o.x) * (map.ox + sx - o.x) + (sz - o.z) * (sz - o.z);
      if (d < nearest) nearest = d;
    }
    return { i, d: nearest };
  });
  scored.sort((a, b) => (b.d !== a.d ? b.d - a.d : a.i - b.i));
  const pick = scored[ctx.int(Math.min(3, scored.length))];
  const [lx, sz] = map.spawns[pick.i];
  const sx = map.ox + lx;
  setCrouch(world, p, false);
  const body = world.getRigidBody(p.body);
  body.setEnabled(true);
  body.setTranslation({ x: sx, y: PLAYER_CENTER_Y + 0.02, z: sz }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  p.x = sx; p.y = PLAYER_CENTER_Y + 0.02; p.z = sz;
  // Facing the middle of the map.
  const dx = map.worldW / 2 - lx, dz = map.worldH / 2 - sz;
  const len = Math.sqrt(dx * dx + dz * dz) || 1;
  p.fx = dx / len; p.fz = dz / len; p.pitch = 0;
  p.speed = 0; p.grounded = true; p.sprinting = false;
  p.hp = MAX_HP;
  p.alive = true;
  p.slot = 0; p.slotWant = -1;
  p.protectedUntil = state.tick + PROTECT_TICKS;
  p.ammo = WEAPONS[p.weapon].mag;
  p.reloadEnd = 0;
  p.reloadWanted = false;
  p.cooldownUntil = state.tick + WEAPONS[p.weapon].draw;
}

function newPlayer(name: string, body: number, col: number): Player {
  return {
    name, body, col, x: 1, y: PLAYER_CENTER_Y, z: 1, fx: 0, fz: -1, pitch: 0, move: [0, 0], speed: 0, grounded: true,
    fire: false, aim: false, jump: false, reloadKey: false, sprintKey: false, crouchKey: false, primaryKey: false, meleeKey: false,
    crouch: false, sprinting: false, slot: 0, slotWant: -1, trigger: 0, reloadWanted: false,
    hp: MAX_HP, alive: false, kills: 0, deaths: 0, killedBy: '', lastAttacker: '',
    weapon: 0, ammo: WEAPONS[0].mag, reloadEnd: 0, cooldownUntil: 0,
    respawnAt: 0, deadAt: -1000, protectedUntil: 0, jumpCd: 0,
    firedAt: -1000, hitAt: -1000, headAt: -1000, killAt: -1000, hurtAt: -1000, jumpedAt: -1000,
  };
}

/** Sets the body's velocity from the held input, and jumps. */
function drive(state: ArsemoddState, world: World, p: Player, moving: boolean): void {
  const body = world.getRigidBody(p.body);
  const t = body.translation(), v = body.linvel();
  const grounded = onGround(world, body, t.x, t.y, t.z);
  p.grounded = grounded;
  const w = WEAPONS[heldIndex(p)];
  let fwd = moving ? -p.move[1] : 0, side = moving ? p.move[0] : 0;
  const len = Math.sqrt(fwd * fwd + side * side);
  if (len > 1) { fwd /= len; side /= len; }
  const aiming = moving && p.aim && w.zoom > 1;
  // Running needs Shift, mostly forward, no aiming, no crouching and no trigger held.
  p.sprinting = moving && p.sprintKey && fwd > 0.3 && !p.crouch && !aiming && !p.fire;
  const speed = WALK_SPEED * w.moveMult * (aiming ? w.adsMoveMult : 1) * (p.reloadEnd ? 0.92 : 1)
    * (p.sprinting ? SPRINT_MULT : 1) * (p.crouch ? CROUCH_MULT : 1);
  // Forward is (fx, fz); right is (-fz, fx).
  const wx = (p.fx * fwd - p.fz * side) * speed;
  const wz = (p.fz * fwd + p.fx * side) * speed;
  const k = grounded ? GROUND_ACCEL : AIR_ACCEL;
  let vy = v.y;
  if (moving && p.jump && !p.crouch && grounded && state.tick >= p.jumpCd && vy < 2) {
    vy = JUMP_SPEED;
    p.jumpCd = state.tick + 6;
    p.jumpedAt = state.tick;
    p.grounded = false;
  }
  body.setLinvel({ x: v.x + (wx - v.x) * k, y: vy, z: v.z + (wz - v.z) * k }, true);
}

/** One trigger pull: ammo, cooldown and every pellet's ray. Damage is applied later, all at once (and only in a live round). */
function fireWeapon(state: ArsemoddState, world: World, ids: string[], id: string, ctx: Ctx, hits: Hit[], live: boolean): void {
  const p = state.players[id];
  const wi = heldIndex(p);
  const w = WEAPONS[wi];
  const tick = state.tick;
  p.cooldownUntil = tick + w.cooldown;
  p.firedAt = tick;
  p.trigger = 0;
  if (p.protectedUntil > tick) p.protectedUntil = tick; // firing ends the spawn protection
  if (!w.melee) {
    p.ammo -= 1;
    if (p.ammo <= 0) { p.ammo = 0; p.reloadEnd = tick + w.reload; }
  }
  const ox = p.x, oy = p.y + (p.crouch ? CROUCH_EYE_OFFSET : EYE_OFFSET), oz = p.z;
  const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
  const fx = p.fx * cp, fy = sp, fz = p.fz * cp;
  // Right and up of the view (both unit length and perpendicular to the look direction).
  const rx = -p.fz, rz = p.fx;
  const ux = -p.fx * sp, uy = cp, uz = -p.fz * sp;
  let spread = p.aim && w.zoom > 1 ? w.adsSpread : w.hipSpread;
  if (!p.grounded) spread *= 2.5;
  else if (p.sprinting) spread *= 1.8;
  else if (p.speed > 1.5) spread *= 1.5;
  if (p.crouch) spread *= 0.7;
  const body = world.getRigidBody(p.body);
  for (let i = 0; i < w.pellets; i++) {
    let dx = fx, dy = fy, dz = fz;
    if (spread > 0) {
      const a = ctx.rng() * TAU;
      const r = spread * Math.sqrt(ctx.rng());
      const cr = r * Math.cos(a), sr = r * Math.sin(a);
      dx += rx * cr + ux * sr; dy += uy * sr; dz += rz * cr + uz * sr;
      const n = Math.sqrt(dx * dx + dy * dy + dz * dz);
      dx /= n; dy /= n; dz /= n;
    }
    if (w.rocket) {
      // A rocket leaves the eyes and flies on its own (stepRockets); the shot is only here for the flash and the sound.
      state.rockets.push({ id: `${tick}:${id}`, by: id, t0: tick, ox: r2(ox), oy: r2(oy), oz: r2(oz), dx: r4(dx), dy: r4(dy), dz: r4(dz) });
      state.shots.push({
        id: `${tick}:${id}:${i}`, by: id, w: wi, t: tick,
        ox: r2(ox), oy: r2(oy), oz: r2(oz), hx: r2(ox + dx * 2), hy: r2(oy + dy * 2), hz: r2(oz + dz * 2), nx: 0, ny: 0, nz: 0, k: 0,
      });
      continue;
    }
    const hit = world.castRayAndGetNormal(new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }), w.range, true, undefined, undefined, undefined, body);
    const toi = hit ? hit.timeOfImpact : w.range;
    const hx = ox + dx * toi, hy = oy + dy * toi, hz = oz + dz * toi;
    let kind = hit ? 1 : 0;
    if (hit) {
      // Which player's collider was it? (Not collider.parent(): in a restored world it isn't null for the static colliders.)
      const handle = hit.collider.handle;
      for (const vid of ids) {
        const v = state.players[vid];
        if (v.col !== handle) continue;
        kind = 2;
        // A protected player stops the shot but takes no damage; nobody is hurt while waiting for players.
        if (live && v.protectedUntil <= tick) {
          const head = hy > v.y - PLAYER_CENTER_Y + (v.crouch ? CROUCH_HEAD_HEIGHT : HEAD_HEIGHT);
          hits.push({ attacker: id, victim: vid, amount: w.damage * (head ? w.headMult : 1), head, w: wi });
        }
        break;
      }
    }
    const n = hit ? hit.normal : { x: 0, y: 0, z: 0 };
    state.shots.push({
      id: `${tick}:${id}:${i}`, by: id, w: wi, t: tick,
      ox: r2(ox), oy: r2(oy), oz: r2(oz), hx: r2(hx), hy: r2(hy), hz: r2(hz), nx: r2(n.x), ny: r2(n.y), nz: r2(n.z), k: kind,
    });
  }
  while (state.shots.length > 48) state.shots.shift();
}

/** All of a tick's damage at once, so the player with the lower id doesn't win every trade. */
function applyHits(state: ArsemoddState, world: World, hits: Hit[]): void {
  const tick = state.tick;
  const total: Record<string, number> = {};
  const by: Record<string, Record<string, number>> = {};
  const headBy: Record<string, Record<string, boolean>> = {};
  const wBy: Record<string, Record<string, number>> = {};
  for (const h of hits) {
    total[h.victim] = (total[h.victim] ?? 0) + h.amount;
    if (!by[h.victim]) { by[h.victim] = {}; headBy[h.victim] = {}; wBy[h.victim] = {}; }
    by[h.victim][h.attacker] = (by[h.victim][h.attacker] ?? 0) + h.amount;
    wBy[h.victim][h.attacker] = h.w;
    if (h.head) headBy[h.victim][h.attacker] = true;
    if (h.attacker !== h.victim) {
      const a = state.players[h.attacker];
      a.hitAt = tick;
      if (h.head) a.headAt = tick;
    }
  }
  for (const vid of Object.keys(total).sort()) {
    const v = state.players[vid];
    v.hp -= total[vid];
    v.hurtAt = tick;
    // The credit goes to whoever did the most damage this tick (the lowest id on a tie); your own blast counts only when nobody else did damage.
    let killerId = '';
    let most = -1;
    for (const aid of Object.keys(by[vid]).sort()) {
      if (aid === vid) continue;
      if (by[vid][aid] > most) { most = by[vid][aid]; killerId = aid; }
    }
    if (!killerId) killerId = vid;
    v.lastAttacker = killerId;
    if (v.hp > 0) continue;
    const suicide = killerId === vid;
    const k = state.players[killerId];
    v.hp = 0;
    v.alive = false;
    v.deaths += 1;
    v.killedBy = suicide ? '' : k.name;
    v.deadAt = tick;
    v.respawnAt = tick + RESPAWN_TICKS;
    v.fire = false; v.aim = false; v.sprinting = false;
    v.reloadEnd = 0;
    world.getRigidBody(v.body).setEnabled(false);
    if (!suicide) {
      k.kills += 1;
      k.killAt = tick;
      // Every kill hands over the next gun of the ladder, with a full magazine.
      const next = weaponIndexFor(k.kills);
      if (next !== k.weapon) {
        k.weapon = next;
        k.ammo = WEAPONS[next].mag;
        k.reloadEnd = 0;
        if (k.slot === 0) k.cooldownUntil = tick + WEAPONS[next].draw;
      }
    }
    state.feed.push({ id: `${tick}:${vid}`, t: tick, killer: killerId, victim: vid, killerName: k.name, victimName: v.name, weapon: wBy[vid][killerId], head: !!headBy[vid][killerId] });
    if (state.feed.length > 6) state.feed.shift();
  }
}

/** Whether nothing solid stands between two points. */
function clearBetween(world: World, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 0.01) return true;
  const hit = world.castRay(new RAPIER.Ray({ x: ax, y: ay, z: az }, { x: dx / len, y: dy / len, z: dz / len }), len, true, undefined, WORLD_QUERY);
  return !hit;
}

/** A rocket bursts at (x, y, z): the blast is recorded for the renderers, hurts everyone near it and throws them away from it. */
function explode(state: ArsemoddState, world: World, ids: string[], r: Rocket, x: number, y: number, z: number, nx: number, ny: number, nz: number, kind: number, hits: Hit[], live: boolean): void {
  const tick = state.tick;
  state.blasts.push({ id: r.id, by: r.by, t: tick, x: r2(x), y: r2(y), z: r2(z), nx: r2(nx), ny: r2(ny), nz: r2(nz), k: kind });
  while (state.blasts.length > 12) state.blasts.shift();
  const rpg = WEAPONS.findIndex((w) => w.rocket);
  for (const vid of ids) {
    const v = state.players[vid];
    if (!v.alive) continue;
    const cy = v.y + (v.crouch ? -0.2 : 0);
    const dx = v.x - x, dy = cy - y, dz = v.z - z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    // The distance counts from the body's surface, not from its middle.
    const eff = Math.max(0, dist - PLAYER_RADIUS - 0.3);
    if (eff >= ROCKET.radius) continue;
    // Cover blocks a blast: it needs a clear line to the middle, the head or the feet.
    if (!clearBetween(world, x, y, z, v.x, cy, v.z) && !clearBetween(world, x, y, z, v.x, cy + 0.55, v.z) && !clearBetween(world, x, y, z, v.x, cy - 0.55, v.z)) continue;
    const f = 1 - eff / ROCKET.radius;
    if (live && v.protectedUntil <= tick) {
      hits.push({ attacker: r.by, victim: vid, amount: ROCKET.damage * f * (vid === r.by ? ROCKET.selfScale : 1), head: false, w: rpg });
    }
    // Thrown away from the centre of the blast, and a little up (so a rocket at your feet lifts you).
    let ix = dist > 0.05 ? dx / dist : 0, iy = dist > 0.05 ? dy / dist : 1, iz = dist > 0.05 ? dz / dist : 0;
    iy += 0.45;
    const n = Math.sqrt(ix * ix + iy * iy + iz * iz);
    const kb = (ROCKET.knock * f) / n;
    const body = world.getRigidBody(v.body);
    const lv = body.linvel();
    body.setLinvel({ x: lv.x + ix * kb, y: lv.y + iy * kb, z: lv.z + iz * kb }, true);
  }
}

/** Moves every rocket one tick along its line: it explodes on the first wall or player it meets, or at the end of its flight. */
function stepRockets(state: ArsemoddState, world: World, ids: string[], hits: Hit[], live: boolean): void {
  const tick = state.tick;
  const keep: Rocket[] = [];
  for (const r of state.rockets) {
    const owner = state.players[r.by];
    if (!owner) continue;
    const age = tick - r.t0;
    if (age <= 0) { keep.push(r); continue; }
    const from = rocketAt(r, tick - 1);
    const hit = world.castRayAndGetNormal(new RAPIER.Ray({ x: from[0], y: from[1], z: from[2] }, { x: r.dx, y: r.dy, z: r.dz }), ROCKET_STEP, true, undefined, undefined, undefined, world.getRigidBody(owner.body));
    if (hit) {
      const toi = hit.timeOfImpact;
      let kind = 1;
      for (const vid of ids) if (state.players[vid].col === hit.collider.handle) { kind = 2; break; }
      const n = kind === 1 ? hit.normal : { x: 0, y: 0, z: 0 };
      // A little off the wall, so that the wall itself doesn't shield anyone from the blast.
      const back = kind === 1 ? 0.12 : 0.05;
      const bx = from[0] + r.dx * toi + (kind === 1 ? n.x * back : -r.dx * back);
      const by = from[1] + r.dy * toi + (kind === 1 ? n.y * back : -r.dy * back);
      const bz = from[2] + r.dz * toi + (kind === 1 ? n.z * back : -r.dz * back);
      explode(state, world, ids, r, bx, by, bz, n.x, n.y, n.z, kind, hits, live);
    } else if (age >= ROCKET.life) {
      const at = rocketAt(r, tick);
      explode(state, world, ids, r, at[0], at[1], at[2], 0, 0, 0, 0, hits, live);
    } else keep.push(r);
  }
  state.rockets = keep;
}

/** Resets everyone for a fresh start on the map `state.round.map` and puts them on its spawn points. */
function resetAll(state: ArsemoddState, world: World, ids: string[], ctx: Ctx): void {
  state.feed = [];
  state.rockets = [];
  state.blasts = [];
  for (const id of ids) {
    const p = state.players[id];
    p.kills = 0;
    p.deaths = 0;
    p.weapon = weaponIndexFor(0);
    p.alive = false;
  }
  for (const id of ids) spawnPlayer(state, world, id, ctx);
}

function endRound(state: ArsemoddState, ids: string[], ctx: Ctx): void {
  let bestKills = 0, bestDeaths = 0;
  for (const id of ids) {
    const p = state.players[id];
    if (p.kills > bestKills || (p.kills === bestKills && p.kills > 0 && p.deaths < bestDeaths)) {
      bestKills = p.kills;
      bestDeaths = p.deaths;
    }
  }
  const winners: string[] = [];
  if (bestKills > 0) {
    for (const id of ids) {
      const p = state.players[id];
      if (p.kills === bestKills && p.deaths === bestDeaths) winners.push(id);
    }
  }
  state.round.phase = 'over';
  state.rockets = [];
  state.round.winners = winners;
  state.round.endsAt = state.tick + PAUSE_TICKS;
  // The next map is any other one.
  state.round.next = MAPS.length > 1 ? (state.round.map + 1 + ctx.int(MAPS.length - 1)) % MAPS.length : 0;
  for (const id of ids) { const p = state.players[id]; p.fire = false; p.aim = false; p.jump = false; p.sprinting = false; }
}

function startRound(state: ArsemoddState, world: World, ids: string[], ctx: Ctx): void {
  state.round.phase = 'play';
  state.round.number += 1;
  state.round.endsAt = state.tick + ROUND_TICKS;
  state.round.winners = [];
  state.round.map = state.round.next;
  resetAll(state, world, ids, ctx);
}

/** Back to waiting for players (too few are left): everyone starts again on the next map. */
function backToWaiting(state: ArsemoddState, world: World, ids: string[], ctx: Ctx): void {
  state.round.phase = 'wait';
  state.round.endsAt = 0;
  state.round.winners = [];
  state.round.map = state.round.next;
  resetAll(state, world, ids, ctx);
}

export default defineSim({
  name: 'arsemodd',
  version: '4',
  tickRate: TICK_RATE,
  maxPlayers: 16,
  // move: [strafe, back] (-127..127); yaw: the look angle, 0..65535 for a full turn;
  // pitch: -32767..32767 for straight down to straight up; buttons: held (primary / melee pick the gun or the knife).
  input: { move: ['i8', 'i8'], yaw: 'u16', pitch: 'i16', buttons: { flags: ['fire', 'aim', 'jump', 'reload', 'sprint', 'crouch', 'primary', 'melee'] } },
  physics: rapier(RAPIER, { gravity: { x: 0, y: -GRAVITY, z: 0 }, timestep: 1 / TICK_RATE }),

  init(ctx): ArsemoddState {
    const world = ctx.physics;
    // Every map in the one world, side by side: its floor (a little bigger than the arena) and every box.
    for (const m of MAPS) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(m.worldW / 2 + 2, 1, m.worldH / 2 + 2).setTranslation(m.ox + m.worldW / 2, -1, m.worldH / 2).setFriction(0.5).setCollisionGroups(WORLD_GROUPS),
      );
      for (const b of m.boxes) {
        const y0 = b.y0 ?? 0;
        world.createCollider(
          RAPIER.ColliderDesc.cuboid((b.x1 - b.x0) / 2, (b.height - y0) / 2, (b.z1 - b.z0) / 2)
            .setTranslation(m.ox + (b.x0 + b.x1) / 2, (y0 + b.height) / 2, (b.z0 + b.z1) / 2).setFriction(0.5).setCollisionGroups(WORLD_GROUPS),
        );
      }
    }
    return { tick: 0, players: {}, feed: [], shots: [], rockets: [], blasts: [], round: { phase: 'wait', number: 0, endsAt: 0, winners: [], map: 0, next: 0 } };
  },

  join(state, id, ctx, info) {
    const world = ctx.physics;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(MAPS[state.round.map].ox + TILE * 1.5, PLAYER_CENTER_Y + 0.02, TILE * 1.5).lockRotations().setCcdEnabled(true).setCanSleep(false),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS)
        .setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0).setCollisionGroups(PLAYER_GROUPS),
      body,
    );
    const name = String(info?.name ?? 'Player').slice(0, 16) || 'Player';
    state.players[id] = newPlayer(name, body.handle, collider.handle);
    spawnPlayer(state, world, id, ctx);
  },

  leave(state, id, ctx) {
    const p = state.players[id];
    if (!p) return;
    const world = ctx.physics;
    world.removeRigidBody(world.getRigidBody(p.body));
    delete state.players[id];
    state.rockets = state.rockets.filter((r) => r.by !== id);
  },

  onInput(state, id, input) {
    const p = state.players[id];
    if (!p) return;
    p.move = [clamp(input.move[0] / 127, -1, 1), clamp(input.move[1] / 127, -1, 1)];
    const yaw = (input.yaw * TAU) / 65536;
    p.fx = -Math.sin(yaw);
    p.fz = -Math.cos(yaw);
    p.pitch = clamp((input.pitch / 32767) * (Math.PI / 2), -1.5, 1.5);
    const b = input.buttons;
    if (b.fire && !p.fire) p.trigger = state.tick + 6; // a click is remembered for a few ticks
    if (b.reload && !p.reloadKey) p.reloadWanted = true;
    if (b.primary && !p.primaryKey) p.slotWant = 0;
    if (b.melee && !p.meleeKey) p.slotWant = 1;
    p.fire = !!b.fire; p.aim = !!b.aim; p.jump = !!b.jump; p.reloadKey = !!b.reload;
    p.sprintKey = !!b.sprint; p.crouchKey = !!b.crouch; p.primaryKey = !!b.primary; p.meleeKey = !!b.melee;
  },

  // Prediction compares only where my own body is (and whether I'm alive); health and score come from the room.
  fingerprint(state, id, { physics }) {
    const p = state.players[id];
    return p ? `${bodyFingerprint(physics, p.body)}|${p.alive ? 1 : 0}` : 'none';
  },

  step(state, ctx) {
    const world = ctx.physics;
    state.tick += 1;
    const tick = state.tick;
    const ids = Object.keys(state.players).sort();
    while (state.shots.length && tick - state.shots[0].t > SHOT_TICKS) state.shots.shift();
    while (state.blasts.length && tick - state.blasts[0].t > BLAST_TICKS) state.blasts.shift();

    // Rounds: waiting for players -> countdown -> play -> winner screen -> next round (or waiting again).
    const enough = ids.length >= MIN_PLAYERS;
    if (state.round.phase === 'wait') {
      if (!enough) state.round.endsAt = 0;
      else if (!state.round.endsAt) state.round.endsAt = tick + START_TICKS;
      else if (tick >= state.round.endsAt) startRound(state, world, ids, ctx);
    } else if (state.round.phase === 'play') {
      let top = 0;
      for (const id of ids) if (state.players[id].kills > top) top = state.players[id].kills;
      if (!enough) backToWaiting(state, world, ids, ctx);
      else if (tick >= state.round.endsAt || top >= KILL_LIMIT) endRound(state, ids, ctx);
    } else if (tick >= state.round.endsAt) {
      if (enough) startRound(state, world, ids, ctx);
      else backToWaiting(state, world, ids, ctx);
    }
    // Between rounds (the winner screen) everyone stands still; while waiting they can move and shoot, harmlessly.
    const moving = state.round.phase !== 'over';
    const live = state.round.phase === 'play';

    // Movement: the wanted velocity goes into each body, then the world steps.
    for (const id of ids) {
      const p = state.players[id];
      if (!p.alive) {
        if (moving && tick >= p.respawnAt) spawnPlayer(state, world, id, ctx);
        continue;
      }
      setCrouch(world, p, moving && p.crouchKey);
      drive(state, world, p, moving);
    }
    world.step();
    for (const id of ids) {
      const p = state.players[id];
      if (!p.alive) continue;
      const body = world.getRigidBody(p.body);
      const t = body.translation(), v = body.linvel();
      p.x = t.x; p.y = t.y; p.z = t.z;
      p.speed = r2(Math.sqrt(v.x * v.x + v.z * v.z));
    }
    if (!moving) return;

    // Switching weapons, reloading and shooting, from where everyone ended up this tick.
    const hits: Hit[] = [];
    for (const id of ids) {
      const p = state.players[id];
      if (!p.alive) continue;
      if (p.slotWant >= 0) {
        const want = p.slotWant;
        p.slotWant = -1;
        if (want !== p.slot) {
          // Taking out the other weapon: a reload in progress is lost, and it must be drawn first.
          p.slot = want;
          p.reloadEnd = 0;
          p.trigger = 0;
          p.cooldownUntil = tick + WEAPONS[heldIndex(p)].draw;
        }
      }
      const gun = WEAPONS[p.weapon];
      if (p.reloadEnd && tick >= p.reloadEnd) { p.ammo = gun.mag; p.reloadEnd = 0; }
      if (p.reloadWanted) {
        p.reloadWanted = false;
        if (p.slot === 0 && gun.mag > 0 && !p.reloadEnd && p.ammo < gun.mag) p.reloadEnd = tick + gun.reload;
      }
      const w = WEAPONS[heldIndex(p)];
      const pulled = w.auto ? p.fire : p.trigger > tick;
      if (!pulled || tick < p.cooldownUntil) continue;
      if (!w.melee && p.ammo <= 0) {
        // Pulling the trigger on an empty magazine starts a reload.
        if (!p.reloadEnd) p.reloadEnd = tick + w.reload;
        continue;
      }
      if (p.reloadEnd) continue;
      fireWeapon(state, world, ids, id, ctx, hits, live);
    }
    if (state.rockets.length) stepRockets(state, world, ids, hits, live);
    if (hits.length) applyHits(state, world, hits);
  },
});
