/**
 * Arsemodd's renderer: first person, drawn with a raycaster on a Canvas 2D (the sim is a 2D tile
 * map seen from above; this file turns it into what a player sees).
 *
 *   Desktop: WASD move, mouse look (click the game once to capture the mouse), click or F to fire,
 *            Q / E turn without a mouse, Tab shows the full scoreboard.
 *   Phone:   left thumb = stick, drag on the right half to look, FIRE button bottom right.
 *
 * The page never changes the state. It reads it, sends inputs (move, aim, fire) and draws.
 */
import { canvas2d, controls, mergeSelf, playInWorker, type WorkerGame } from '@moddio/client/browser';
import { KILL_LIMIT, MAX_HP, TICK_RATE } from '../config';
import { MAP, MAP_H, MAP_W } from '../map';
import { castRay } from '../raycast';
import { WEAPONS, weaponIndexFor } from '../weapons';
import type { ArsemoddState, FeedItem, Player } from '../sim';

const TAU = Math.PI * 2;
const canvas = document.getElementById('c') as HTMLCanvasElement;
const view = canvas2d(canvas);
const input = controls(canvas, { buttons: [{ key: 'f', label: 'FOGO' }] });

// ---------------------------------------------------------------------------------------------
// Looking around. The client owns where the player looks (so turning has zero delay) and sends it
// as `aim`; the sim stores it and shoots along it.
// ---------------------------------------------------------------------------------------------
let yaw = Math.random() * TAU;
let wasAlive = false;
const MOUSE_SENS = 0.0024; // radians per pixel
const TOUCH_SENS = 0.006;
const KEY_TURN = 2.4; // radians per second for Q / E

const locked = () => document.pointerLockElement === canvas;
let mouseFire = false;

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  if (e.button === 0) mouseFire = true;
  if (!locked()) { try { void (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* not allowed here */ } }
  wakeAudio();
});
window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch' && e.button === 0) mouseFire = false; });
window.addEventListener('blur', () => { mouseFire = false; });
document.addEventListener('mousemove', (e) => { if (locked()) yaw += e.movementX * MOUSE_SENS; });
document.addEventListener('keydown', (e) => { if (e.key === 'Tab') e.preventDefault(); wakeAudio(); });

// A finger on the right half of the screen looks around (the left half is the move stick).
let look: { id: number; x: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || look) return;
  wakeAudio();
  if (e.clientX >= canvas.getBoundingClientRect().left + canvas.clientWidth / 2) look = { id: e.pointerId, x: e.clientX };
});
canvas.addEventListener('pointermove', (e) => {
  if (!look || look.id !== e.pointerId) return;
  yaw += (e.clientX - look.x) * TOUCH_SENS;
  look.x = e.clientX;
});
const lift = (e: PointerEvent) => { if (look && look.id === e.pointerId) look = null; };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);

// ---------------------------------------------------------------------------------------------
// The game connection
// ---------------------------------------------------------------------------------------------
let game: WorkerGame;
game = await playInWorker({
  input: () => {
    const [mx, my] = input.move();
    const turns = (((yaw / TAU) % 1) + 1) % 1;
    return {
      move: [Math.round(mx * 127), Math.round(my * 127)],
      aim: Math.min(65535, Math.floor(turns * 65536)),
      buttons: { fire: mouseFire || input.keys.has('f') },
    };
  },
});
const me = game.player;
const confirmed = (): ArsemoddState | null => (game.inspect().confirmed?.state as ArsemoddState | null) ?? null;

// ---------------------------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------------------------
const FOG: [number, number, number] = [14, 20, 28];
const WALLS: Record<number, [number, number, number]> = {
  1: [104, 118, 138], // outer wall: steel
  2: [186, 108, 84], // clay
  3: [76, 150, 160], // teal
  4: [200, 168, 88], // sand
};
const LEVELS = 28;
/** wallStyle[tile][side][edge][level]: every wall colour a column can have, built once. */
const wallStyle: string[][][][] = [];
for (let t = 1; t <= 4; t++) {
  wallStyle[t] = [];
  for (let side = 0; side < 2; side++) {
    wallStyle[t][side] = [];
    for (let edge = 0; edge < 2; edge++) {
      wallStyle[t][side][edge] = [];
      for (let l = 0; l < LEVELS; l++) {
        const fog = Math.pow(l / (LEVELS - 1), 1.15);
        const light = (side === 1 ? 0.74 : 1) * (edge ? 0.7 : 1);
        const c = WALLS[t].map((v, i) => Math.round(v * light * (1 - fog) + FOG[i] * fog));
        wallStyle[t][side][edge][l] = `rgb(${c[0]},${c[1]},${c[2]})`;
      }
    }
  }
}
const hue = (id: string): number => {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
};

// ---------------------------------------------------------------------------------------------
// Sound: tiny synthesised effects (no files to load).
// ---------------------------------------------------------------------------------------------
let audio: AudioContext | null = null;
function wakeAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    audio ??= new AC();
    if (audio.state === 'suspended') void audio.resume();
  } catch { /* no sound */ }
}
function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo = freq): void {
  if (!audio || audio.state !== 'running' || vol <= 0.001) return;
  try {
    const t = audio.currentTime;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch { /* ignore */ }
}
function noise(dur: number, vol: number): void {
  if (!audio || audio.state !== 'running' || vol <= 0.001) return;
  try {
    const n = Math.floor(audio.sampleRate * dur);
    const buf = audio.createBuffer(1, n, audio.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = audio.createBufferSource(), g = audio.createGain();
    src.buffer = buf; g.gain.value = vol;
    src.connect(g).connect(audio.destination);
    src.start();
  } catch { /* ignore */ }
}
const gunshot = (weapon: number, vol: number): void => {
  const w = WEAPONS[weapon];
  if (w.id === 'knife') { noise(0.08, vol * 0.5); tone(900, 0.08, 'triangle', vol * 0.25, 300); return; }
  noise(w.id === 'shotgun' || w.id === 'sniper' ? 0.22 : 0.1, vol * 0.7);
  tone(w.id === 'sniper' ? 110 : 190, 0.12, 'square', vol * 0.35, 60);
};

/** Plays what changed since the last frame, from the room's (confirmed) state. */
const seen = { fired: new Map<string, number>(), hit: -1, kill: -1, hurt: -1, alive: true, phase: 'play', round: 0 };
function sounds(cs: ArsemoddState): void {
  const mine = cs.players[me];
  for (const id of Object.keys(cs.players)) {
    const p = cs.players[id];
    const before = seen.fired.get(id);
    seen.fired.set(id, p.firedAt);
    if (before === undefined || before === p.firedAt) continue;
    if (id === me) { gunshot(weaponIndexFor(p.kills), 0.5); continue; }
    if (!mine) continue;
    const d = Math.hypot(p.x - mine.x, p.y - mine.y);
    gunshot(weaponIndexFor(p.kills), 0.5 / (1 + d * 0.45));
  }
  if (!mine) return;
  if (seen.hit !== -1 && mine.hitAt !== seen.hit) tone(1500, 0.05, 'square', 0.18);
  if (seen.kill !== -1 && mine.killAt !== seen.kill) { tone(700, 0.12, 'triangle', 0.3, 1400); tone(1400, 0.2, 'triangle', 0.25, 2100); }
  if (seen.hurt !== -1 && mine.hurtAt !== seen.hurt) tone(120, 0.15, 'sawtooth', 0.3, 60);
  if (seen.alive && !mine.alive) tone(300, 0.5, 'sawtooth', 0.3, 50);
  if (seen.phase === 'play' && cs.round.phase === 'over') { tone(520, 0.25, 'triangle', 0.3); setTimeout(() => tone(780, 0.4, 'triangle', 0.3), 200); }
  seen.hit = mine.hitAt; seen.kill = mine.killAt; seen.hurt = mine.hurtAt; seen.alive = mine.alive; seen.phase = cs.round.phase;
}

// ---------------------------------------------------------------------------------------------
// Drawing the world
// ---------------------------------------------------------------------------------------------
let zbuf = new Float32Array(0);
let skyKey = '', sky: CanvasGradient | null = null, floor: CanvasGradient | null = null;

interface Cam { x: number; y: number; dx: number; dy: number; P: number; f: number; W: number; H: number }

function drawWorld(ctx: CanvasRenderingContext2D, cam: Cam, players: Record<string, Player>, cs: ArsemoddState | null): void {
  const { W, H, f, P } = cam;
  const horizon = H / 2;
  const key = `${W}x${H}`;
  if (key !== skyKey) {
    skyKey = key;
    sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#16202e'); sky.addColorStop(1, '#31445c');
    floor = ctx.createLinearGradient(0, horizon, 0, H);
    floor.addColorStop(0, '#3e434b'); floor.addColorStop(1, '#1a1d22');
  }
  ctx.fillStyle = sky!; ctx.fillRect(0, 0, W, horizon);
  ctx.fillStyle = floor!; ctx.fillRect(0, horizon, W, H - horizon);

  const cols = Math.max(80, Math.min(Math.floor(W), 520));
  const colW = W / cols;
  if (zbuf.length !== cols) zbuf = new Float32Array(cols);
  const MAXD = 40;
  for (let c = 0; c < cols; c++) {
    const cx = ((c + 0.5) / cols) * 2 - 1;
    const rx = cam.dx - cam.dy * P * cx, ry = cam.dy + cam.dx * P * cx;
    const hit = castRay(cam.x, cam.y, rx, ry, MAXD);
    zbuf[c] = hit.dist;
    if (hit.tile === 0) continue;
    const lineH = f / hit.dist;
    const level = Math.min(LEVELS - 1, Math.floor((hit.dist / 26) * (LEVELS - 1)));
    const edge = hit.u < 0.035 || hit.u > 0.965 ? 1 : 0;
    ctx.fillStyle = wallStyle[hit.tile][hit.side][edge][level];
    const x0 = Math.floor(c * colW), x1 = Math.floor((c + 1) * colW);
    ctx.fillRect(x0, horizon - lineH / 2, Math.max(1, x1 - x0), lineH);
  }

  // Other players, far to near, each hidden behind walls column by column.
  const list: { id: string; p: Player; depth: number; lat: number }[] = [];
  for (const id of Object.keys(players)) {
    if (id === me) continue;
    const p = players[id];
    if (!p.alive) continue;
    const dx = p.x - cam.x, dy = p.y - cam.y;
    const depth = dx * cam.dx + dy * cam.dy;
    if (depth < 0.15) continue;
    list.push({ id, p, depth, lat: dx * -cam.dy + dy * cam.dx });
  }
  list.sort((a, b) => b.depth - a.depth);
  for (const s of list) drawPlayer(ctx, cam, s.id, s.p, s.depth, s.lat, cols, colW, cs);
}

function drawPlayer(ctx: CanvasRenderingContext2D, cam: Cam, id: string, p: Player, depth: number, lat: number, cols: number, colW: number, cs: ArsemoddState | null): void {
  const { W, H, f, P } = cam;
  const sx = (W / 2) * (1 + lat / (P * depth));
  const unit = f / depth; // one tile, in pixels, at this distance
  const hh = unit * 0.86;
  const foot = H / 2 + unit * 0.5;
  const halfW = unit * 0.3;
  const c0 = Math.max(0, Math.floor((sx - halfW) / colW)), c1 = Math.min(cols - 1, Math.floor((sx + halfW) / colW));
  if (c1 < c0) return;
  // The columns where this player is in front of the wall.
  ctx.save();
  ctx.beginPath();
  let run = -1;
  for (let c = c0; c <= c1 + 1; c++) {
    const vis = c <= c1 && depth < zbuf[c];
    if (vis && run < 0) run = c;
    if (!vis && run >= 0) { ctx.rect(Math.floor(run * colW), 0, Math.ceil((c - run) * colW) + 1, H); run = -1; }
  }
  ctx.clip();

  const fog = Math.min(1, depth / 26);
  const h = hue(id);
  const lum = (v: number) => Math.round(v * (1 - fog * 0.7));
  const shielded = cs ? p.protectedUntil > cs.tick : false;
  if (shielded) ctx.globalAlpha = 0.55;
  const skin = `hsl(28 45% ${lum(62)}%)`;
  const shirt = `hsl(${h} 62% ${lum(48)}%)`;
  const dark = `hsl(${h} 45% ${lum(28)}%)`;
  const pants = `hsl(220 18% ${lum(24)}%)`;
  const x = sx;
  const w = halfW;
  // legs
  ctx.fillStyle = pants;
  ctx.fillRect(x - w * 0.8, foot - hh * 0.46, w * 0.74, hh * 0.46);
  ctx.fillRect(x + w * 0.06, foot - hh * 0.46, w * 0.74, hh * 0.46);
  // torso and arms
  ctx.fillStyle = shirt;
  ctx.fillRect(x - w, foot - hh * 0.8, w * 2, hh * 0.36);
  ctx.fillStyle = dark;
  ctx.fillRect(x - w * 1.28, foot - hh * 0.78, w * 0.26, hh * 0.3);
  ctx.fillRect(x + w * 1.02, foot - hh * 0.78, w * 0.26, hh * 0.3);
  // gun held in front
  ctx.fillStyle = '#20242a';
  ctx.fillRect(x - w * 0.22, foot - hh * 0.72, w * 0.44, hh * 0.2);
  // head with a visor
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(x, foot - hh * 0.9, hh * 0.115, 0, TAU); ctx.fill();
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(x, foot - hh * 0.93, hh * 0.118, Math.PI, TAU); ctx.fill();
  if (cs && cs.tick - p.firedAt < 3) {
    ctx.fillStyle = '#ffe9a0';
    ctx.beginPath(); ctx.arc(x, foot - hh * 0.64, Math.max(2, hh * 0.09), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // name and health above the head
  const tagY = foot - hh * 1.08;
  const bw = Math.max(26, w * 2.4);
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.fillRect(x - bw / 2, tagY, bw, 5);
  ctx.fillStyle = p.hp > MAX_HP * 0.35 ? '#6bdc7a' : '#ff5a4d';
  ctx.fillRect(x - bw / 2, tagY, bw * Math.max(0, Math.min(1, p.hp / MAX_HP)), 5);
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${Math.max(11, Math.min(15, hh * 0.1))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(p.name, x, tagY - 4);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Weapon in hand (seen from behind) and the HUD
// ---------------------------------------------------------------------------------------------
function drawGun(ctx: CanvasRenderingContext2D, W: number, H: number, weapon: number, kick: number, bob: number, flash: boolean): void {
  const w = WEAPONS[weapon];
  const s = Math.max(0.55, Math.min(1.4, H / 620));
  ctx.save();
  ctx.translate(W * 0.64 + Math.sin(bob) * 6 * s, H - 30 * s + Math.abs(Math.cos(bob)) * 7 * s + kick * 22 * s);
  ctx.rotate(-0.05 - kick * 0.05);
  const barrel = (len: number, wd: number, col: string) => { ctx.fillStyle = col; ctx.fillRect(-wd / 2, -len, wd, len); };
  const skin = '#d8a98a';
  if (w.id === 'knife') {
    ctx.rotate(0.35);
    ctx.fillStyle = '#cfd6dd';
    ctx.beginPath(); ctx.moveTo(-14 * s, -60 * s); ctx.lineTo(14 * s, -60 * s); ctx.lineTo(6 * s, -210 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7d8793'; ctx.fillRect(-4 * s, -190 * s, 3 * s, 130 * s);
    ctx.fillStyle = '#3a2b22'; ctx.fillRect(-12 * s, -64 * s, 24 * s, 60 * s);
    ctx.fillStyle = skin; ctx.fillRect(-20 * s, -34 * s, 40 * s, 50 * s);
  } else {
    const body: Record<string, { len: number; wd: number; col: string; mag?: boolean; scope?: boolean; stock?: number }> = {
      pistol: { len: 120, wd: 30, col: '#3b4350' },
      smg: { len: 150, wd: 34, col: '#2f3640', mag: true },
      shotgun: { len: 220, wd: 38, col: '#5b4636' },
      rifle: { len: 230, wd: 30, col: '#2c3a2f', mag: true, stock: 60 },
      sniper: { len: 290, wd: 24, col: '#232a33', scope: true, stock: 60 },
    };
    const g = body[w.id];
    barrel(g.len * s, g.wd * s, g.col);
    ctx.fillStyle = '#14181d'; ctx.fillRect(-g.wd * 0.28 * s, -g.len * s - 6 * s, g.wd * 0.56 * s, 8 * s);
    ctx.fillStyle = g.col; ctx.fillRect(-g.wd * 0.85 * s, -g.len * 0.38 * s, g.wd * 1.7 * s, g.len * 0.38 * s);
    if (g.mag) { ctx.fillStyle = '#1a1e24'; ctx.fillRect(-g.wd * 0.3 * s, -g.len * 0.1 * s, g.wd * 0.6 * s, g.len * 0.28 * s); }
    if (g.scope) { ctx.fillStyle = '#11151a'; ctx.fillRect(-g.wd * 0.5 * s, -g.len * 0.78 * s, g.wd * 1.0 * s, g.len * 0.3 * s); ctx.fillStyle = '#4fa3ff'; ctx.fillRect(-g.wd * 0.38 * s, -g.len * 0.78 * s, g.wd * 0.76 * s, 4 * s); }
    ctx.fillStyle = skin; ctx.fillRect(-g.wd * 0.7 * s, -g.len * 0.2 * s, g.wd * 1.4 * s, 70 * s);
    if (flash) {
      ctx.fillStyle = '#fff1b0';
      ctx.beginPath();
      const ty = -g.len * s - 6 * s;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU, r = (i % 2 ? 11 : 28) * s;
        ctx.lineTo(Math.cos(a) * r, ty + Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color = '#fff', align: CanvasTextAlign = 'left', weight = 600): void {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = 'rgba(0,0,0,.6)';
  ctx.fillText(s, x + 1, y + 1);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

const clock = (ticks: number): string => {
  const sec = Math.max(0, Math.ceil(ticks / TICK_RATE));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

function ranking(cs: ArsemoddState): { id: string; p: Player }[] {
  return Object.keys(cs.players).map((id) => ({ id, p: cs.players[id] }))
    .sort((a, b) => (b.p.kills !== a.p.kills ? b.p.kills - a.p.kills : a.p.deaths !== b.p.deaths ? a.p.deaths - b.p.deaths : a.id < b.id ? -1 : 1));
}

function drawMinimap(ctx: CanvasRenderingContext2D, W: number, cam: Cam): void {
  const size = W < 520 ? 84 : 120;
  const k = size / MAP_W;
  const ox = 10, oy = 10;
  ctx.save();
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = '#0b1016'; ctx.fillRect(ox - 3, oy - 3, size + 6, size * (MAP_H / MAP_W) + 6);
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const t = MAP[y * MAP_W + x];
    if (!t) continue;
    const c = WALLS[t];
    ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
    ctx.fillRect(ox + x * k, oy + y * k, Math.ceil(k), Math.ceil(k));
  }
  const px = ox + cam.x * k, py = oy + cam.y * k;
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255,255,255,.25)';
  ctx.beginPath(); ctx.moveTo(px, py);
  const a = Math.atan2(cam.dy, cam.dx);
  ctx.arc(px, py, size * 0.2, a - 0.7, a + 0.7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#4fc3f7';
  ctx.beginPath(); ctx.arc(px, py, 3, 0, TAU); ctx.fill();
  ctx.restore();
}

function drawHud(ctx: CanvasRenderingContext2D, W: number, H: number, cs: ArsemoddState, cam: Cam | null, bob: number): void {
  const mine = cs.players[me];
  const small = W < 520;
  const fs = small ? 12 : 15;
  const over = cs.round.phase === 'over';

  // Weapon, crosshair, hit markers
  if (mine && mine.alive && !over && cam) {
    const wi = weaponIndexFor(mine.kills);
    const since = cs.tick - mine.firedAt;
    drawGun(ctx, W, H, wi, Math.max(0, 1 - since / 6), bob, since < 2);
  }
  if (mine && mine.alive && !over) {
    const cx = W / 2, cy = H / 2;
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy); ctx.lineTo(cx - 4, cy); ctx.moveTo(cx + 4, cy); ctx.lineTo(cx + 12, cy);
    ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy - 4); ctx.moveTo(cx, cy + 4); ctx.lineTo(cx, cy + 12);
    ctx.stroke();
    const sinceKill = cs.tick - mine.killAt, sinceHit = cs.tick - mine.hitAt;
    if (sinceKill < 14 || sinceHit < 5) {
      ctx.strokeStyle = sinceKill < 14 ? '#ffd54f' : '#ff5a4d'; ctx.lineWidth = 3;
      const r = sinceKill < 14 ? 14 : 10;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx - 5, cy - 5); ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx + 5, cy - 5);
      ctx.moveTo(cx - r, cy + r); ctx.lineTo(cx - 5, cy + 5); ctx.moveTo(cx + r, cy + r); ctx.lineTo(cx + 5, cy + 5);
      ctx.stroke();
    }
  }

  // Damage vignette
  if (mine && cs.tick - mine.hurtAt < 12) {
    const a = 0.55 * (1 - (cs.tick - mine.hurtAt) / 12);
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(200,0,0,0)'); g.addColorStop(1, `rgba(200,0,0,${a})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  // Health and weapon (bottom centre: the corners belong to the touch controls)
  if (mine) {
    const bw = Math.min(260, W * 0.42), bx = (W - bw) / 2, by = H - (small ? 30 : 38);
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(bx - 2, by - 2, bw + 4, 16);
    const hp = mine.alive ? mine.hp : 0;
    ctx.fillStyle = hp > MAX_HP * 0.35 ? '#6bdc7a' : '#ff5a4d';
    ctx.fillRect(bx, by, bw * Math.max(0, Math.min(1, hp / MAX_HP)), 12);
    text(ctx, `${Math.max(0, Math.ceil(hp))}`, W / 2, by + 11, 12, '#0b1016', 'center', 800);
    const wi = weaponIndexFor(mine.kills);
    text(ctx, `${WEAPONS[wi].name}  ·  ${wi + 1}/${WEAPONS.length}`, W / 2, by - 8, fs, '#ffe08a', 'center');
  }

  // Timer and goal (top centre)
  const left = cs.round.endsAt - cs.tick;
  text(ctx, over ? 'FIM DA RODADA' : clock(left), W / 2, small ? 22 : 28, small ? 20 : 26, '#fff', 'center', 800);
  text(ctx, `Rodada ${cs.round.number} · primeiro a ${KILL_LIMIT} abates`, W / 2, small ? 38 : 47, small ? 10 : 12, '#b8c4d2', 'center', 500);
  if (mine && mine.alive && mine.protectedUntil > cs.tick && !over) text(ctx, 'PROTEGIDO', W / 2, small ? 54 : 66, 12, '#7fd1ff', 'center', 700);

  // Leaderboard (top right) and kill feed under it
  const rank = ranking(cs);
  const rows = Math.min(rank.length, small ? 3 : 5);
  const lx = W - 10, lw = small ? 130 : 170;
  ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(lx - lw, 8, lw, 12 + rows * (fs + 4) + 4);
  text(ctx, 'ABATES', lx - lw + 8, 8 + fs, fs - 2, '#8fa0b3', 'left', 700);
  for (let i = 0; i < rows; i++) {
    const r = rank[i], y = 8 + fs + 6 + (i + 1) * (fs + 4) - 4;
    const color = r.id === me ? '#4fc3f7' : '#fff';
    text(ctx, `${i + 1}. ${r.p.name.slice(0, small ? 9 : 13)}`, lx - lw + 8, y, fs - 1, color, 'left', r.id === me ? 800 : 600);
    text(ctx, `${r.p.kills}`, lx - 8, y, fs - 1, color, 'right', 800);
  }
  const myRank = rank.findIndex((r) => r.id === me);
  if (myRank >= rows && mine) text(ctx, `Você: ${myRank + 1}º · ${mine.kills}`, lx - 8, 8 + 12 + rows * (fs + 4) + fs + 4, fs - 1, '#4fc3f7', 'right', 800);
  const feedTop = 8 + 12 + rows * (fs + 4) + (myRank >= rows ? fs + 12 : 12) + 8;
  const recent = cs.feed.filter((f: FeedItem) => cs.tick - f.t < 6 * TICK_RATE).slice(-5);
  recent.forEach((f: FeedItem, i: number) => {
    const y = feedTop + i * (fs + 6);
    const mineKill = f.killer === me, mineDeath = f.victim === me;
    const s = `${f.killerName.slice(0, 10)}  ›  ${f.victimName.slice(0, 10)}`;
    ctx.font = `600 ${fs - 1}px system-ui, sans-serif`;
    const tw = ctx.measureText(s).width + 14;
    ctx.fillStyle = mineKill || mineDeath ? 'rgba(180,40,40,.65)' : 'rgba(0,0,0,.45)';
    ctx.fillRect(W - 10 - tw, y - fs + 2, tw, fs + 5);
    text(ctx, s, W - 17, y, fs - 1, '#fff', 'right', 600);
  });

  // Death
  if (mine && !mine.alive && !over) {
    ctx.fillStyle = 'rgba(30,0,0,.45)'; ctx.fillRect(0, 0, W, H);
    text(ctx, mine.killedBy ? `Você foi abatido por ${mine.killedBy}` : 'Você foi abatido', W / 2, H * 0.42, small ? 20 : 30, '#fff', 'center', 800);
    text(ctx, `Volta em ${Math.max(1, Math.ceil((mine.respawnAt - cs.tick) / TICK_RATE))}…`, W / 2, H * 0.42 + (small ? 28 : 40), small ? 15 : 20, '#ffd2cc', 'center');
  }

  // Round over: the winner and the final table
  if (over) {
    ctx.fillStyle = 'rgba(5,10,16,.72)'; ctx.fillRect(0, 0, W, H);
    const winners = cs.round.winners;
    const names = winners.map((id) => cs.players[id]?.name).filter(Boolean) as string[];
    const title = winners.length === 0 ? 'Ninguém pontuou' : winners.length === 1 ? `${names[0]} venceu!` : `Empate: ${names.join(', ')}`;
    const iWon = winners.includes(me);
    text(ctx, title, W / 2, H * 0.2, small ? 24 : 40, iWon ? '#ffd54f' : '#fff', 'center', 800);
    text(ctx, `Próxima rodada em ${Math.max(0, Math.ceil((cs.round.endsAt - cs.tick) / TICK_RATE))}s`, W / 2, H * 0.2 + (small ? 24 : 34), small ? 13 : 17, '#b8c4d2', 'center', 500);
    table(ctx, W, H * 0.2 + (small ? 44 : 60), cs, rank, small);
  }
}

/** The full scoreboard (also held open with Tab). */
function table(ctx: CanvasRenderingContext2D, W: number, top: number, cs: ArsemoddState, rank: { id: string; p: Player }[], small: boolean): void {
  const rowH = small ? 20 : 26;
  const tw = Math.min(W - 24, 460);
  const x = (W - tw) / 2;
  const n = Math.min(rank.length, small ? 10 : 16);
  ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(x, top, tw, rowH * (n + 1) + 8);
  const fs = small ? 12 : 15;
  text(ctx, '#  JOGADOR', x + 10, top + rowH - 5, fs - 2, '#8fa0b3', 'left', 700);
  text(ctx, 'ABATES', x + tw - 84, top + rowH - 5, fs - 2, '#8fa0b3', 'right', 700);
  text(ctx, 'MORTES', x + tw - 10, top + rowH - 5, fs - 2, '#8fa0b3', 'right', 700);
  for (let i = 0; i < n; i++) {
    const r = rank[i], y = top + rowH * (i + 2) - 5;
    const c = r.id === me ? '#4fc3f7' : '#fff';
    text(ctx, `${i + 1}  ${r.p.name.slice(0, 18)}`, x + 10, y, fs, c, 'left', r.id === me ? 800 : 600);
    text(ctx, `${r.p.kills}`, x + tw - 84, y, fs, c, 'right', 800);
    text(ctx, `${r.p.deaths}`, x + tw - 10, y, fs, '#b8c4d2', 'right', 600);
  }
}

// ---------------------------------------------------------------------------------------------
// Every screen frame
// ---------------------------------------------------------------------------------------------
let lastNow = performance.now();
let bobPhase = 0;

game.onFrame(({ state, self }) => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastNow) / 1000);
  lastNow = now;
  const W = view.width, H = view.height;
  const ctx = view.begin('#0e141b');
  const cs = confirmed();
  if (cs) sounds(cs);

  const s = mergeSelf(state as ArsemoddState | null, self as ArsemoddState | null, 'players', me) as ArsemoddState | null;
  const mine = s?.players?.[me];
  if (!s || !mine || !cs) {
    text(ctx, 'Entrando na partida…', W / 2, H / 2, 20, '#b8c4d2', 'center');
    return;
  }

  // Q / E turn (for anyone without a mouse); coming back from the dead faces the middle of the map.
  yaw += ((input.keys.has('e') ? 1 : 0) - (input.keys.has('q') ? 1 : 0)) * KEY_TURN * dt;
  const alive = cs.players[me]?.alive ?? false;
  if (alive && !wasAlive) yaw = Math.atan2(MAP_H / 2 - mine.y, MAP_W / 2 - mine.x);
  wasAlive = alive;

  const f = Math.max(W / 1.8, H * 0.8);
  const cam: Cam = { x: mine.x, y: mine.y, dx: Math.cos(yaw), dy: Math.sin(yaw), P: W / 2 / f, f, W, H };
  const [mx, my] = input.move();
  if (alive && (mx || my)) bobPhase += dt * 11;
  drawWorld(ctx, cam, s.players, cs);
  drawMinimap(ctx, W, cam);
  drawHud(ctx, W, H, cs, cam, bobPhase);

  if (input.keys.has('tab') && cs.round.phase === 'play') {
    ctx.fillStyle = 'rgba(5,10,16,.6)'; ctx.fillRect(0, 0, W, H);
    table(ctx, W, Math.max(60, H * 0.14), cs, ranking(cs), W < 520);
  }
  if (!input.touch && !locked() && cs.round.phase === 'play') {
    text(ctx, 'Clique na tela para mirar com o mouse  ·  WASD mover  ·  Clique/F atirar  ·  Tab placar  ·  Q/E girar', W / 2, H - (W < 520 ? 56 : 66), W < 520 ? 11 : 13, '#c9d4e0', 'center', 500);
  }
});
