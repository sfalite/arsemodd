/**
 * Arsemodd: free-for-all first-person shooter. Everyone against everyone; the round ends at
 * KILL_LIMIT kills or when time runs out, and whoever has the most kills wins. Then a short pause
 * on the winner screen and a new round starts with everyone at zero.
 *
 * The sim is 2D (a tile map seen from above); the client draws it in first person. Shots are
 * hitscan: the line of fire is checked against the walls and then against the players on it.
 */
import { defineSim } from '@moddio/sim';
import {
  HIT_RADIUS, INTERMISSION_SECONDS, KILL_LIMIT, MAX_HP, MOVE_SPEED, PLAYER_RADIUS, PROTECT_SECONDS,
  RESPAWN_SECONDS, ROUND_SECONDS, TICK_RATE,
} from './config';
import { SPAWNS, tileAt } from './map';
import { castRay } from './raycast';
import { WEAPONS, weaponIndexFor } from './weapons';

export interface Player {
  name: string;
  x: number;
  y: number;
  /** Where the player looks, in radians (0 is east, turning clockwise on the map). Set by the input only. */
  angle: number;
  /** The held movement: [strafe right, back] as -1..1 (so forward is -move[1]). */
  move: [number, number];
  fire: boolean;
  hp: number;
  alive: boolean;
  kills: number;
  deaths: number;
  /** The name of whoever killed this player last (for the death screen). */
  killedBy: string;
  /** Ticks (state.tick) at which a dead player comes back. */
  respawnAt: number;
  /** Can't be hurt until this tick. */
  protectedUntil: number;
  /** Can't fire again until this tick. */
  cooldownUntil: number;
  /** Ticks of the last shot fired, hit landed, kill made and damage taken (for the client's effects). */
  firedAt: number;
  hitAt: number;
  killAt: number;
  hurtAt: number;
}

export interface FeedItem {
  /** Unique (the renderer matches list items by id). */
  id: string;
  t: number;
  killer: string;
  victim: string;
  killerName: string;
  victimName: string;
  /** Index in WEAPONS. */
  weapon: number;
}

export interface Round {
  phase: 'play' | 'over';
  number: number;
  /** The tick the round (play) or the pause (over) ends on. */
  endsAt: number;
  /** After a round: the winners' ids (more than one on a tie; empty when nobody scored). */
  winners: string[];
}

export interface ArsemoddState {
  tick: number;
  players: Record<string, Player>;
  feed: FeedItem[];
  round: Round;
}

type Ctx = { rng(): number; int(n: number): number };
interface Hit { attacker: string; victim: string; amount: number }

const ROUND_TICKS = ROUND_SECONDS * TICK_RATE;
const PAUSE_TICKS = INTERMISSION_SECONDS * TICK_RATE;
const RESPAWN_TICKS = RESPAWN_SECONDS * TICK_RATE;
const PROTECT_TICKS = PROTECT_SECONDS * TICK_RATE;
const SPEED_PER_TICK = MOVE_SPEED / TICK_RATE;
const TAU = Math.PI * 2;

function clamp1(v: number): number {
  return v > 1 ? 1 : v < -1 ? -1 : v;
}

/** Puts a player on the spawn point farthest from the others still alive (one of the best three). */
function spawnPlayer(state: ArsemoddState, id: string, ctx: Ctx): void {
  const p = state.players[id];
  const others: Player[] = [];
  for (const oid of Object.keys(state.players).sort()) {
    const o = state.players[oid];
    if (oid !== id && o.alive) others.push(o);
  }
  const scored = SPAWNS.map(([sx, sy], i) => {
    let nearest = 1e9;
    for (const o of others) {
      const d = (sx - o.x) * (sx - o.x) + (sy - o.y) * (sy - o.y);
      if (d < nearest) nearest = d;
    }
    return { i, d: nearest };
  });
  scored.sort((a, b) => (b.d !== a.d ? b.d - a.d : a.i - b.i));
  const pick = scored[ctx.int(Math.min(3, scored.length))];
  p.x = SPAWNS[pick.i][0];
  p.y = SPAWNS[pick.i][1];
  p.hp = MAX_HP;
  p.alive = true;
  p.protectedUntil = state.tick + PROTECT_TICKS;
  p.cooldownUntil = state.tick;
}

function newPlayer(name: string): Player {
  return {
    name, x: 1.5, y: 1.5, angle: 0, move: [0, 0], fire: false,
    hp: MAX_HP, alive: false, kills: 0, deaths: 0, killedBy: '',
    respawnAt: 0, protectedUntil: 0, cooldownUntil: 0,
    firedAt: -1000, hitAt: -1000, killAt: -1000, hurtAt: -1000,
  };
}

function blocked(x: number, y: number): boolean {
  const r = PLAYER_RADIUS;
  return tileAt(x - r, y - r) !== 0 || tileAt(x + r, y - r) !== 0 || tileAt(x - r, y + r) !== 0 || tileAt(x + r, y + r) !== 0;
}

function movePlayer(p: Player): void {
  const dirX = Math.cos(p.angle), dirY = Math.sin(p.angle);
  let fwd = -p.move[1], side = p.move[0];
  const len = Math.sqrt(fwd * fwd + side * side);
  if (len > 1) { fwd /= len; side /= len; }
  // Forward is (dirX, dirY); right is (-dirY, dirX).
  const dx = (dirX * fwd - dirY * side) * SPEED_PER_TICK;
  const dy = (dirY * fwd + dirX * side) * SPEED_PER_TICK;
  // One axis at a time, so a player slides along walls instead of sticking to them.
  if (!blocked(p.x + dx, p.y)) p.x += dx;
  if (!blocked(p.x, p.y + dy)) p.y += dy;
}

/** A shot: every pellet goes to the nearest thing on its line (a wall, or a player). Damage is applied later. */
function shoot(state: ArsemoddState, ids: string[], id: string, ctx: Ctx, hits: Hit[]): void {
  const p = state.players[id];
  const tick = state.tick;
  const w = WEAPONS[weaponIndexFor(p.kills)];
  p.cooldownUntil = tick + w.cooldown;
  p.firedAt = tick;
  if (p.protectedUntil > tick) p.protectedUntil = tick; // firing ends the spawn protection
  for (let i = 0; i < w.pellets; i++) {
    const a = w.spread > 0 ? p.angle + (ctx.rng() * 2 - 1) * w.spread : p.angle;
    const dx = Math.cos(a), dy = Math.sin(a);
    let reach = castRay(p.x, p.y, dx, dy, w.range).dist;
    let target: string | null = null;
    for (const oid of ids) {
      if (oid === id) continue;
      const o = state.players[oid];
      if (!o.alive) continue;
      const vx = o.x - p.x, vy = o.y - p.y;
      const along = vx * dx + vy * dy;
      if (along <= 0 || along >= reach) continue;
      const off = vx * dy - vy * dx;
      if (off > HIT_RADIUS || off < -HIT_RADIUS) continue;
      target = oid;
      reach = along;
    }
    // A protected player stops the shot but takes no damage.
    if (target !== null && state.players[target].protectedUntil <= tick) hits.push({ attacker: id, victim: target, amount: w.damage });
  }
}

/** All of a tick's damage at once, so the player with the lower id doesn't win every trade. */
function applyHits(state: ArsemoddState, hits: Hit[]): void {
  const tick = state.tick;
  const total: Record<string, number> = {};
  const by: Record<string, Record<string, number>> = {};
  for (const h of hits) {
    total[h.victim] = (total[h.victim] ?? 0) + h.amount;
    if (!by[h.victim]) by[h.victim] = {};
    by[h.victim][h.attacker] = (by[h.victim][h.attacker] ?? 0) + h.amount;
    state.players[h.attacker].hitAt = tick;
  }
  for (const vid of Object.keys(total).sort()) {
    const v = state.players[vid];
    v.hp -= total[vid];
    v.hurtAt = tick;
    if (v.hp > 0) continue;
    // The kill goes to whoever did the most damage this tick (the lowest id on a tie).
    let killerId = '';
    let most = -1;
    for (const aid of Object.keys(by[vid]).sort()) {
      if (by[vid][aid] > most) { most = by[vid][aid]; killerId = aid; }
    }
    const k = state.players[killerId];
    v.hp = 0;
    v.alive = false;
    v.deaths += 1;
    v.killedBy = k.name;
    v.respawnAt = tick + RESPAWN_TICKS;
    v.fire = false;
    k.kills += 1;
    k.killAt = tick;
    state.feed.push({ id: `${tick}:${vid}`, t: tick, killer: killerId, victim: vid, killerName: k.name, victimName: v.name, weapon: weaponIndexFor(k.kills - 1) });
    if (state.feed.length > 6) state.feed.shift();
  }
}

function endRound(state: ArsemoddState, ids: string[]): void {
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
  state.round.winners = winners;
  state.round.endsAt = state.tick + PAUSE_TICKS;
  for (const id of ids) state.players[id].fire = false;
}

function startRound(state: ArsemoddState, ids: string[], ctx: Ctx): void {
  state.round.phase = 'play';
  state.round.number += 1;
  state.round.endsAt = state.tick + ROUND_TICKS;
  state.round.winners = [];
  state.feed = [];
  for (const id of ids) {
    const p = state.players[id];
    p.kills = 0;
    p.deaths = 0;
    p.alive = false;
  }
  for (const id of ids) spawnPlayer(state, id, ctx);
}

export default defineSim({
  name: 'arsemodd',
  version: '1',
  tickRate: TICK_RATE,
  maxPlayers: 16,
  // move: [strafe, back] (-127..127); aim: the look angle, 0..65535 for a full turn; fire: held.
  input: { move: ['i8', 'i8'], aim: 'u16', buttons: { flags: ['fire'] } },

  init(): ArsemoddState {
    return { tick: 0, players: {}, feed: [], round: { phase: 'play', number: 1, endsAt: ROUND_TICKS, winners: [] } };
  },

  join(state, id, ctx, info) {
    const name = String(info?.name ?? 'Jogador').slice(0, 16) || 'Jogador';
    state.players[id] = newPlayer(name);
    spawnPlayer(state, id, ctx);
  },

  leave(state, id) {
    delete state.players[id];
  },

  onInput(state, id, input) {
    const p = state.players[id];
    if (!p) return;
    p.move = [clamp1(input.move[0] / 127), clamp1(input.move[1] / 127)];
    p.angle = (input.aim * TAU) / 65536;
    p.fire = !!input.buttons.fire;
  },

  // Prediction only has to agree on where I am and whether I'm alive; health and score come from the room.
  fingerprint(state, id) {
    const p = state.players[id];
    return p ? `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${p.alive ? 1 : 0}` : 'none';
  },

  step(state, ctx) {
    state.tick += 1;
    const tick = state.tick;
    const ids = Object.keys(state.players).sort();

    if (state.round.phase === 'play') {
      let top = 0;
      for (const id of ids) if (state.players[id].kills > top) top = state.players[id].kills;
      if (tick >= state.round.endsAt || top >= KILL_LIMIT) endRound(state, ids);
    } else if (tick >= state.round.endsAt) {
      startRound(state, ids, ctx);
    }
    // During the pause after a round nobody moves or shoots (they can still look around).
    if (state.round.phase !== 'play') return;

    for (const id of ids) {
      const p = state.players[id];
      if (!p.alive) {
        if (tick >= p.respawnAt) spawnPlayer(state, id, ctx);
        continue;
      }
      movePlayer(p);
    }

    const hits: Hit[] = [];
    for (const id of ids) {
      const p = state.players[id];
      if (p.alive && p.fire && tick >= p.cooldownUntil) shoot(state, ids, id, ctx, hits);
    }
    if (hits.length) applyHits(state, hits);
  },
});
