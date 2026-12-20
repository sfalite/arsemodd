/**
 * Arsemodd's renderer and controls: a first-person 3D view built with three.js.
 *
 *   Desktop: WASD move, Shift runs, Ctrl or C crouches, mouse look (click the game once to capture the
 *            mouse), left click fires, right click aims, Space jumps, R reloads, 1 / 2 / Q / the wheel
 *            switch between the gun and the knife, Tab shows the scoreboard, B opens the server list,
 *            Esc frees the mouse.
 *   Phone:   left thumb = stick, drag on the right half to look, FIRE / AIM / JUMP / RELOAD / RUN / CROUCH / KNIFE buttons.
 *
 * The page never changes the game state. It reads it, sends inputs (move, look, buttons) and draws.
 * Where you look is owned by the page (so turning has no delay) and is sent with every input.
 */
import { controls, mergeSelf, playInWorker } from '@moddio/client/browser';
import * as THREE from 'three';
import { CROUCH_EYE_OFFSET, EYE_OFFSET, PLAYER_CENTER_Y, TICK_RATE } from '../config';
import { BLOCK, CRATE, HOUSE, kindAt, MAP_SPACING, MAPS } from '../maps';
import { heldIndex, rocketAt, type ArsemoddState, type Blast, type Player, type Rocket, type Shot } from '../sim';
import { KNIFE_INDEX, WEAPONS } from '../weapons';
import { Avatars, colorOf } from './avatars';
import { sfx, type StepSurface } from './audio';
import { Fx, type RocketView } from './fx';
import { Hud, type HudData } from './hud';
import { loadSettings, saveSettings, settings } from './settings';
import { ServersPanel } from './servers';
import { THEMES } from './themes';
import { ViewModel } from './viewmodel';
import { createWorld } from './world';

const TAU = Math.PI * 2;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

loadSettings();
const hud = new Hud();
const canvas = $('c') as HTMLCanvasElement;

// ---------------------------------------------------------------------------------------------
// The renderer
// ---------------------------------------------------------------------------------------------
let renderer: any;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !touch, powerPreference: 'high-performance' });
} catch {
  hud.toast('Your browser could not start WebGL, which Arsemodd needs.', true);
  throw new Error('WebGL is not available');
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false;

const world = createWorld(renderer);
world.setShadows(settings.shadows);
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 600);
camera.rotation.order = 'YXZ';
const avatars = new Avatars(world.scene);
const fx = new Fx(world.scene);
const vm = new ViewModel(world.env);
world.onShow = (theme, env) => vm.setTheme(theme, env);
world.scene.add(camera);
// The first map is made while the game connects (it is the map a new server starts on).
void world.ensure(0);

function resize(): void {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  vm.resize(w / h);
  lastFov = -1;
}
let lastFov = -1;
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------------------------
// Looking around, buttons and the mouse
// ---------------------------------------------------------------------------------------------
let yaw = Math.random() * TAU;
let pitch = 0;
let recoilDebt = 0;
let kickGap = 0;
let lookDX = 0, lookDY = 0;
let zoomNow = 1;
let mouseFire = false, mouseAim = false;
let tabHeld = false;
/** Test hooks (see window.__arsemodd): force a weapon, aiming or a reload progress for screenshots. */
const dbg = { weapon: -1, aim: false, reload: -1, dead: false, over: false, rockets: [] as RocketView[], fakes: {} as Record<string, Player>, cam: null as null | { pos: number[]; yaw: number; pitch: number } };

// On a touch screen the moddio buttons hold the three actions that are used all the time; the other four
// (RELOAD, RUN, CROUCH, KNIFE) are small buttons of our own (#tbtns) just above them, so that the row
// never grows wide enough to cover the health and ammo.
const input = controls(canvas, {
  buttons: [{ key: 'f', label: 'FIRE' }, { key: 'v', label: 'AIM' }, { key: ' ', label: 'JUMP' }],
});
const touchBtn = { reload: false, run: false, crouch: false };

// Switching weapons: a key press holds the wish for a moment so that the next input the sim reads has it.
let slotWish = { slot: 0, until: 0 };
let heldSlot = 0;
function wishSlot(slot: number): void { slotWish = { slot, until: performance.now() + 170 }; }
function toggleSlot(): void {
  const cur = performance.now() < slotWish.until ? slotWish.slot : heldSlot;
  wishSlot(cur === 1 ? 0 : 1);
}

// The small touch buttons (RELOAD is held; RUN and CROUCH switch on and off; KNIFE swaps between the two weapons).
function setupTouchButtons(): void {
  const row = document.getElementById('tbtns');
  if (!row) return;
  document.body.classList.add('touch');
  for (const b of Array.from(row.querySelectorAll('button'))) {
    const act = b.dataset.act;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch { /* no such pointer */ }
      sfx.wake();
      if (act === 'reload') { touchBtn.reload = true; b.classList.add('on'); }
      else if (act === 'run') { touchBtn.run = !touchBtn.run; b.classList.toggle('on', touchBtn.run); }
      else if (act === 'crouch') { touchBtn.crouch = !touchBtn.crouch; b.classList.toggle('on', touchBtn.crouch); }
      else if (act === 'knife') { toggleSlot(); b.classList.add('on'); }
    });
    const lift = () => {
      if (act === 'reload') touchBtn.reload = false;
      if (act === 'reload' || act === 'knife') b.classList.remove('on');
    };
    b.addEventListener('pointerup', lift);
    b.addEventListener('pointercancel', lift);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  // Sit just above the moddio buttons, whatever number of rows they wrap into.
  let bar: HTMLElement | null = null;
  const place = () => {
    if (!bar) bar = Array.from(document.querySelectorAll<HTMLElement>('body div')).find((d) => d.style.flexWrap === 'wrap-reverse') ?? null;
    const top = bar ? window.innerHeight - bar.getBoundingClientRect().top : 80;
    row.style.bottom = `${Math.round(top + 10)}px`;
  };
  place();
  setInterval(place, 800);
  window.addEventListener('resize', place);
}
if (touch) setupTouchButtons();
let lastWheel = 0;
window.addEventListener('wheel', (e) => {
  if (!locked() || servers.isOpen || performance.now() - lastWheel < 220 || Math.abs(e.deltaY) < 1) return;
  lastWheel = performance.now();
  toggleSlot();
}, { passive: true });
const locked = () => document.pointerLockElement === canvas;
const servers = new ServersPanel(
  () => { try { document.exitPointerLock(); } catch { /* not locked */ } refreshPause(); },
  () => refreshPause(),
  (m, e) => hud.toast(m, e),
);
/** Whether the player is in control (mouse captured on a computer, always on a touch screen). */
const active = () => (touch || locked()) && !servers.isOpen;

function refreshPause(): void {
  const show = !touch && !locked() && !servers.isOpen;
  $('pause').classList.toggle('hidden', !show);
  if (!show) { mouseFire = false; mouseAim = false; }
}
function capture(): void {
  sfx.wake();
  if (touch || locked()) return;
  try { void (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* not allowed here */ }
}
document.addEventListener('pointerlockchange', refreshPause);
canvas.addEventListener('pointerdown', (e) => {
  sfx.wake();
  if (e.pointerType === 'touch') return;
  if (!locked()) { capture(); return; }
  if (e.button === 0) mouseFire = true;
  if (e.button === 2) mouseAim = true;
});
window.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'touch') return;
  if (e.button === 0) mouseFire = false;
  if (e.button === 2) mouseAim = false;
});
// A second mouse button pressed while the first is still held (fire while aiming, aim while firing) sends no
// pointerdown or pointerup of its own; the old mouse events and the `buttons` bitmask do see it.
canvas.addEventListener('mousedown', (e) => {
  if (!locked()) return;
  if (e.button === 0) mouseFire = true;
  if (e.button === 2) mouseAim = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseFire = false;
  if (e.button === 2) mouseAim = false;
});
function syncMouseButtons(e: MouseEvent): void {
  if (!locked()) return;
  mouseFire = !!(e.buttons & 1);
  mouseAim = !!(e.buttons & 2);
}
window.addEventListener('blur', () => { mouseFire = false; mouseAim = false; tabHeld = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
$('btn-play').addEventListener('click', capture);

const MOUSE_SENS = 0.0021;
const TOUCH_SENS = 0.0052;
document.addEventListener('mousemove', (e) => {
  if (!locked() || servers.isOpen) return;
  syncMouseButtons(e);
  const k = MOUSE_SENS * settings.sens * zoomNow;
  yaw -= e.movementX * k;
  pitch = clamp(pitch - e.movementY * k, -1.5, 1.5);
  lookDX += e.movementX; lookDY += e.movementY;
});

// A finger on the right half of the screen looks around (the left half is the move stick).
let look: { id: number; x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || look) return;
  if (e.clientX >= window.innerWidth / 2) look = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', (e) => {
  if (!look || look.id !== e.pointerId) return;
  const dx = e.clientX - look.x, dy = e.clientY - look.y;
  const k = TOUCH_SENS * settings.sens * zoomNow;
  yaw -= dx * k; pitch = clamp(pitch - dy * k, -1.5, 1.5);
  lookDX += dx; lookDY += dy;
  look.x = e.clientX; look.y = e.clientY;
});
const lift = (e: PointerEvent) => { if (look && look.id === e.pointerId) look = null; };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);

document.addEventListener('keydown', (e) => {
  sfx.wake();
  if (e.ctrlKey && active() && e.key !== 'F5') e.preventDefault(); // Ctrl crouches: keep the browser's own shortcuts (save, bookmark...) out of the way
  if (e.key === 'Tab') { e.preventDefault(); tabHeld = true; }
  else if (e.key === 'b' || e.key === 'B') { if (!e.repeat) servers.toggle(); }
  else if (e.repeat) { /* the keys below act once per press */ }
  // The physical key (`code`), because with Shift held (running) `key` is '!' or '@' instead of '1' or '2'.
  else if (e.code === 'Digit1' || e.code === 'Numpad1') wishSlot(0);
  else if (e.code === 'Digit2' || e.code === 'Numpad2') wishSlot(1);
  else if (e.code === 'KeyQ') toggleSlot();
  else if (e.key === 'Escape' && servers.isOpen) servers.close();
  else if (e.key === ' ' || e.key.startsWith('Arrow')) e.preventDefault();
});
document.addEventListener('keyup', (e) => { if (e.key === 'Tab') { e.preventDefault(); tabHeld = false; } });

// ---- settings panel ----
function bindSetting(id: string, label: string, get: () => number, set: (v: number) => void, fmt: (v: number) => string): void {
  const inp = $(id) as HTMLInputElement;
  inp.value = String(get());
  $(label).textContent = fmt(get());
  inp.addEventListener('input', () => { set(Number(inp.value)); $(label).textContent = fmt(get()); saveSettings(); });
}
bindSetting('set-sens', 'v-sens', () => settings.sens, (v) => { settings.sens = v; }, (v) => v.toFixed(2));
bindSetting('set-fov', 'v-fov', () => settings.fov, (v) => { settings.fov = v; }, (v) => `${Math.round(v)}°`);
bindSetting('set-vol', 'v-vol', () => settings.volume, (v) => { settings.volume = v; sfx.setVolume(v); }, (v) => `${Math.round(v * 100)}%`);
for (const [id, key] of [['set-shadows', 'shadows'], ['set-bob', 'bob']] as const) {
  const c = $(id) as HTMLInputElement;
  c.checked = settings[key];
  c.addEventListener('change', () => { settings[key] = c.checked; if (key === 'shadows') world.setShadows(c.checked); saveSettings(); });
}

// ---------------------------------------------------------------------------------------------
// The game connection
// ---------------------------------------------------------------------------------------------
const toI16 = (rad: number) => Math.round((clamp(rad, -1.5, 1.5) / (Math.PI / 2)) * 32767);
const toU16 = (rad: number) => Math.min(65535, Math.floor((((rad / TAU) % 1) + 1) % 1 * 65536));

refreshPause();
$('btn-play').textContent = 'Connecting…';
let game: Awaited<ReturnType<typeof playInWorker>>;
try {
  game = await playInWorker({
    input: () => {
      const on = active();
      const [mx, my] = on ? input.move() : [0, 0];
      const k = input.keys;
      return {
        move: [Math.round(clamp(mx, -1, 1) * 127), Math.round(clamp(my, -1, 1) * 127)],
        yaw: toU16(yaw),
        pitch: toI16(pitch),
        buttons: {
          fire: on && (mouseFire || k.has('f')),
          aim: on && (mouseAim || k.has('v')),
          jump: on && k.has(' '),
          reload: on && (k.has('r') || touchBtn.reload),
          sprint: on && (k.has('shift') || touchBtn.run),
          crouch: on && (k.has('control') || k.has('c') || touchBtn.crouch),
          primary: on && performance.now() < slotWish.until && slotWish.slot === 0,
          melee: on && performance.now() < slotWish.until && slotWish.slot === 1,
        },
      };
    },
  });
} catch (e) {
  $('btn-play').textContent = 'Could not connect';
  hud.toast(`Could not connect: ${(e as Error)?.message ?? e}`, true);
  throw e;
}
$('btn-play').textContent = touch ? 'Play' : 'Click to play';
const me = game.player;
vm.setColor(colorOf(me));

// ---------------------------------------------------------------------------------------------
// Per-frame state kept by the renderer (never sent to the sim)
// ---------------------------------------------------------------------------------------------
let lastTime = performance.now();
let clock = 0;
let fpsFrames = 0, fpsTime = 0;
let lastFired = -1, lastJumped = -1;
let lastHitAt = -1, lastHurtAt = -1, lastAlive: boolean | null = null, lastKills = -1;
let lastWeapon = -1, weaponChangedAt = 0;
let reloadStage = 0;
let lastY = 0, vy = 0, wasGrounded = true;
let stepAcc = 0;
let eyeOff = EYE_OFFSET;
let sprintFov = 1;
let lastCount = -1;
let warmed = false;
/** Where each other player was last frame, and how far they have walked since their last step. */
const walkers = new Map<string, { x: number; z: number; acc: number }>();
/** The damage indicator: who hurt you (their place, in case they are gone), how long the arc lasts, how hard it hit. */
const hurtArcs = new Map<string, { x: number; z: number; life: number; amount: number }>();
let lastMyHp = -1;
const lastHp = new Map<string, number>();
let lastEmpty = 0;
let lastPhase = '', lastRoundNo = 0;
let primed = false;
let lastTickSeen = 0;
let deathStart = 0;
const seenFeed = new Set<string>();
const seenShots = new Set<string>();
const seenBlasts = new Set<string>();
/** Rockets in flight this frame, and the offset (muzzle minus the eyes where the game launched them) that fades out as they fly. */
const rocketViews: RocketView[] = [];
const rocketOffsets = new Map<string, { x: number; y: number; z: number; at: number }>();
/** The tick on screen as a fraction, so that a rocket glides between game ticks. */
const selfSub = { tick: -1, at: 0 }, confSub = { tick: -1, at: 0 };
function subTick(st: { tick: number; at: number }, tick: number): number {
  const t = performance.now();
  if (tick !== st.tick) { st.tick = tick; st.at = t; }
  return tick + clamp((t - st.at) * TICK_RATE / 1000, 0, 1);
}
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3(), tmpN = new THREE.Vector3();
const ndc = new THREE.Vector3();

type Frame = ReturnType<typeof game.inspect>;

/** What the ground sounds like at a place: boxes you can stand on have their own sound, else the map's floor. */
function surfaceAt(mapIdx: number, x: number, y: number, z: number): StepSurface {
  const map = MAPS[mapIdx];
  const k = kindAt(map, x - map.ox, z);
  if (y - PLAYER_CENTER_Y > 0.25) {
    if (k === CRATE) return 'wood';
    if (k === BLOCK) return 'metal';
    // On a roof: boards in the desert, snow in the mountains, sheet metal elsewhere.
    if (k === HOUSE) return map.theme === 'dust' ? 'wood' : map.theme === 'frost' ? 'snow' : 'metal';
    if (k) return 'concrete';
  }
  // Inside a house: floorboards in the workshops and cabins.
  if (k === HOUSE && (map.theme === 'foundry' || map.theme === 'frost')) return 'wood';
  return THEMES[map.theme].steps;
}

/**
 * Damage in the confirmed state: the health you lost (an arc towards whoever hurt you) and the health others
 * lost to you (a number at the crosshair; it counts only players whose last attacker is you).
 */
function trackDamage(conf: ArsemoddState, cMe: Player, players: Record<string, Player>): void {
  if (lastMyHp >= 0 && cMe.alive !== undefined) {
    const lost = Math.max(0, lastMyHp) - Math.max(0, cMe.hp);
    const by = cMe.lastAttacker;
    if (lost > 0.5 && by && by !== me) {
      const a = players[by] ?? conf.players[by];
      const old = hurtArcs.get(by);
      hurtArcs.set(by, { x: a ? a.x : old?.x ?? cMe.x, z: a ? a.z : old?.z ?? cMe.z, life: 2.4, amount: Math.min(80, (old && old.life > 1.6 ? old.amount : 0) + lost) });
    }
  }
  lastMyHp = cMe.hp;
  for (const id of Object.keys(conf.players)) {
    if (id === me) continue;
    const p = conf.players[id];
    const prev = lastHp.get(id);
    lastHp.set(id, p.hp);
    if (prev === undefined) continue;
    const drop = Math.max(0, prev) - Math.max(0, p.hp);
    if (drop > 0.5 && p.lastAttacker === me) {
      const killed = !p.alive || p.hp <= 0;
      hud.damageNumber(drop, killed ? 'kill' : cMe.headAt === cMe.hitAt ? 'head' : 'hit');
    }
  }
  for (const id of lastHp.keys()) if (!conf.players[id]) lastHp.delete(id);
}

/** Turns the stored attackers into arcs on screen, following your turning. */
function updateArcs(players: Record<string, Player>, selfP: Player, dt: number): void {
  const list: { angle: number; alpha: number }[] = [];
  for (const [id, a] of hurtArcs) {
    a.life -= dt;
    if (a.life <= 0) { hurtArcs.delete(id); continue; }
    const src = players[id];
    if (src && src.alive) { a.x = src.x; a.z = src.z; }
    const dx = a.x - selfP.x, dz = a.z - selfP.z;
    if (dx * dx + dz * dz < 0.04) continue;
    let rel = Math.atan2(-dx, -dz) - yaw;
    rel = ((rel + Math.PI) % TAU + TAU) % TAU - Math.PI;
    list.push({ angle: -rel, alpha: Math.min(1, a.life / 1.2) * clamp(0.55 + a.amount / 60, 0.55, 1) });
  }
  hud.setIndicators(list.slice(0, 6));
}

/** Footsteps of the other players: walked distance in strides, volume by distance, pan by side. */
function stepOthers(players: Record<string, Player>, frozen: boolean, mapIdx: number, dt: number): void {
  const right = tmpN.set(1, 0, 0).applyQuaternion(camera.quaternion);
  let played = 0;
  for (const id of Object.keys(players)) {
    if (id === me) continue;
    const p = players[id];
    let wk = walkers.get(id);
    if (!wk) { wk = { x: p.x, z: p.z, acc: 0 }; walkers.set(id, wk); }
    const d = Math.hypot(p.x - wk.x, p.z - wk.z);
    wk.x = p.x; wk.z = p.z;
    if (!p.alive || frozen || d > 2.5 || dt <= 0) { wk.acc = 0; continue; }   // a jump in position is a respawn, not a walk
    if (!p.grounded || d / dt < 1.2) continue;
    wk.acc += d;
    const stride = p.crouch ? 1.5 : p.sprinting ? 2.7 : 2.2;
    if (wk.acc < stride) continue;
    wk.acc = 0;
    const dx = p.x - camera.position.x, dz = p.z - camera.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 34 || played >= 4) continue;
    played++;
    const vol = Math.pow(Math.max(0, 1 - dist / 34), 1.7) * 0.9;
    const pan = dist > 0.5 ? (right.x * dx + right.z * dz) / dist : 0;
    sfx.step({ surface: surfaceAt(mapIdx, p.x, p.y, p.z), vol, pan: pan * 0.85, crouch: p.crouch, sprint: p.sprinting });
  }
  for (const id of walkers.keys()) if (!players[id]) walkers.delete(id);
}

function frame(s: ArsemoddState, selfState: ArsemoddState | null): void {
  const now = performance.now();
  const rawDt = (now - lastTime) / 1000;
  const dt = Math.min(0.05, rawDt);
  lastTime = now;
  clock += dt;

  const insp: Frame = game.inspect();
  const conf = (insp.confirmed?.state ?? null) as ArsemoddState | null;
  const cMe: Player | null = conf?.players[me] ?? null;
  const players = Object.keys(dbg.fakes).length ? { ...s.players, ...dbg.fakes } : s.players;
  const selfP: Player | undefined = players[me];
  if (!selfP) return;
  const tickNow = selfState?.tick ?? s.tick;
  lastTickSeen = tickNow;
  const hudTick = conf?.tick ?? s.tick;
  const weaponIdx = dbg.weapon >= 0 ? dbg.weapon : heldIndex(selfP);
  const w = WEAPONS[weaponIdx];
  heldSlot = selfP.slot;
  const alive = dbg.dead ? false : cMe ? cMe.alive : selfP.alive;
  /** Everyone can move and shoot except on the winner screen (while waiting for players nothing hurts). */
  const playing = s.round.phase !== 'over';
  const round = conf?.round ?? s.round;

  // ---- which map is on screen: the one the camera is standing on (so a teleport and the picture never disagree) ----
  const viewX = dbg.cam ? dbg.cam.pos[0] : selfP.x;
  const mapIdx = clamp(Math.floor(viewX / MAP_SPACING), 0, MAPS.length - 1);
  if (mapIdx !== world.shown) {
    if (world.isReady(mapIdx)) {
      world.show(mapIdx);
      fx.clear();
      if (!warmed) { warmed = true; vm.warm(renderer); }
      hud.loading(null);
      if (primed) { const f = $('fade'); f.style.transition = 'none'; f.style.opacity = '1'; void f.offsetWidth; f.style.transition = 'opacity .6s ease-out'; f.style.opacity = '0'; }
    } else {
      hud.loading(MAPS[mapIdx].name);
      void world.ensure(mapIdx);
    }
  }
  // Get the next map ready during the winner screen.
  if (round.phase === 'over' && round.next !== mapIdx) void world.ensure(round.next);
  const theme = THEMES[MAPS[mapIdx].theme];

  // ---- one-time priming: don't replay old events when joining ----
  if (!primed && conf) {
    primed = true;
    for (const f of conf.feed) seenFeed.add(f.id);
    lastHitAt = cMe?.hitAt ?? -1; lastHurtAt = cMe?.hurtAt ?? -1; lastKills = cMe?.kills ?? 0;
    lastFired = selfP.firedAt; lastJumped = selfP.jumpedAt;
    lastAlive = alive; lastWeapon = heldIndex(selfP); weaponChangedAt = now - 1000;
    lastPhase = s.round.phase; lastRoundNo = s.round.number;
    lastY = selfP.y;
    yaw = Math.atan2(-selfP.fx, -selfP.fz);
  }

  // ---- respawn and death ----
  if (lastAlive !== null && alive !== lastAlive) {
    if (alive) {
      yaw = Math.atan2(-selfP.fx, -selfP.fz); pitch = 0; recoilDebt = 0;
      weaponChangedAt = now; sfx.spawn(); lastY = selfP.y; vy = 0;
    } else { sfx.death(); deathStart = clock; mouseFire = false; }
  }
  lastAlive = alive;

  // ---- weapon changes ----
  const heldNow = heldIndex(selfP);
  if (heldNow !== lastWeapon) {
    if (lastWeapon >= 0) { weaponChangedAt = now; sfx.draw(heldNow === KNIFE_INDEX); }
    lastWeapon = heldNow; reloadStage = 0;
  }
  const drawProg = clamp((now - weaponChangedAt) / 330, 0, 1);

  // ---- your gun: shots, empty clicks, reload ----
  if (selfP.firedAt > lastFired && alive) {
    if (lastFired >= 0) {
      sfx.shot(w.id);
      vm.fire();
      if (w.rocket) fx.backblast(camera.position, tmpC.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)));
      pitch = clamp(pitch + w.kickPitch * (0.8 + Math.random() * 0.5) * (1 - vm.aimT * 0.4), -1.5, 1.5);
      yaw += (Math.random() - 0.5) * 2 * w.kickYaw;
      recoilDebt += w.kickPitch * 0.55;
      kickGap = Math.min(40, kickGap + 5 + w.kickPitch * 260);
    }
  }
  lastFired = selfP.firedAt;
  if (recoilDebt > 0 && !(mouseFire && w.auto)) {
    const back = Math.min(recoilDebt, dt * (0.1 + recoilDebt * 5));
    pitch -= back; recoilDebt -= back;
  }
  kickGap = Math.max(0, kickGap - dt * 70);
  const reloading = selfP.reloadEnd > tickNow && alive;
  const reloadProg = dbg.reload >= 0 ? dbg.reload : reloading ? clamp(1 - (selfP.reloadEnd - tickNow) / w.reload, 0, 1) : -1;
  if (reloading) {
    const stages: [number, 'out' | 'in' | 'rack' | 'shell' | 'slide' | 'latch'][] = w.id === 'shotgun'
      ? [[0.15, 'shell'], [0.3, 'shell'], [0.45, 'shell'], [0.6, 'shell'], [0.75, 'shell'], [0.88, 'rack']]
      : w.id === 'sniper' ? [[0.25, 'out'], [0.45, 'in'], [0.62, 'rack'], [0.8, 'rack']]
      : w.id === 'revolver' ? [[0.13, 'out'], [0.3, 'shell'], [0.42, 'shell'], [0.54, 'shell'], [0.66, 'shell'], [0.78, 'in'], [0.9, 'rack']]
      : w.id === 'rpg' ? [[0.18, 'out'], [0.42, 'slide'], [0.88, 'latch']]
      : [[0.28, 'out'], [0.66, 'in'], [0.9, 'rack']];
    while (reloadStage < stages.length && reloadProg >= stages[reloadStage][0]) sfx.reload(stages[reloadStage++][1]);
  } else reloadStage = 0;
  if ((mouseFire || input.keys.has('f')) && alive && playing && !w.melee && selfP.ammo === 0 && !reloading && now - lastEmpty > 320) { lastEmpty = now; sfx.empty(); }

  // ---- jumping, landing and steps ----
  if (selfP.jumpedAt > lastJumped) { if (lastJumped >= 0 && alive) sfx.jump(); }
  lastJumped = selfP.jumpedAt;
  if (dt > 0) vy = lerp(vy, (selfP.y - lastY) / dt, 0.5);
  lastY = selfP.y;
  if (selfP.grounded && !wasGrounded && alive) sfx.land(clamp(Math.abs(vy) / 9, 0.1, 1));
  wasGrounded = selfP.grounded;
  // Your footsteps: one per stride (shorter when crouched, longer when running), in the sound of the ground you stand on.
  if (alive && selfP.grounded && selfP.speed > 1.2) {
    stepAcc += dt * selfP.speed;
    const stride = selfP.crouch ? 1.5 : selfP.sprinting ? 2.7 : 2.2;
    if (stepAcc > stride) {
      stepAcc = 0;
      sfx.step({ surface: surfaceAt(mapIdx, selfP.x, selfP.y, selfP.z), crouch: selfP.crouch, sprint: selfP.sprinting });
    }
  } else stepAcc = Math.min(stepAcc, 1.4);
  // Other players' footsteps, from how far they have walked, quieter with distance and panned to their side.
  stepOthers(players, round.phase === 'over', mapIdx, dt);

  // ---- camera ----
  const aimWant = dbg.aim || (alive && playing && (mouseAim || input.keys.has('v')) && !reloading && !selfP.sprinting && active()) ? 1 : 0;
  // The eyes sink and rise smoothly when you crouch or stand up; running widens the view a little.
  eyeOff += ((selfP.crouch ? CROUCH_EYE_OFFSET : EYE_OFFSET) - eyeOff) * Math.min(1, dt * 14);
  sprintFov += ((selfP.sprinting && alive ? 1.07 : 1) - sprintFov) * Math.min(1, dt * 7);
  const eyeX = dbg.cam ? dbg.cam.pos[0] : selfP.x, eyeZ = dbg.cam ? dbg.cam.pos[2] : selfP.z;
  let eyeY = dbg.cam ? dbg.cam.pos[1] : selfP.y + eyeOff;
  let roll = 0;
  if (!alive) {
    const t = clamp((clock - deathStart) / 0.7, 0, 1);
    const e = 1 - (1 - t) * (1 - t);
    eyeY = lerp(eyeY, 0.45, e);
    roll = e * 0.55;
    const killer = cMe?.lastAttacker ? players[cMe.lastAttacker] : undefined;
    if (killer) {
      const want = Math.atan2(-(killer.x - selfP.x), -(killer.z - selfP.z));
      let d = want - yaw; d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI;
      yaw += d * Math.min(1, dt * 2.5);
      pitch += (0.1 - pitch) * Math.min(1, dt * 2);
    }
  }
  const aimT = vm.aimT;
  const zoom = lerp(1, w.zoom, aimT);
  zoomNow = 1 / zoom;
  const fovKey = settings.fov * 1000 + zoom * 100 + camera.aspect + Math.round(sprintFov * 500) * 1e-3;
  if (fovKey !== lastFov) {
    lastFov = fovKey;
    const tanH = Math.tan((settings.fov * Math.PI) / 360) * sprintFov / zoom;
    camera.fov = (2 * Math.atan(tanH / camera.aspect) * 180) / Math.PI;
    camera.updateProjectionMatrix();
  }
  camera.position.set(eyeX, eyeY, eyeZ);
  if (dbg.cam) camera.rotation.set(dbg.cam.pitch, dbg.cam.yaw, 0);
  else {
    // A blast nearby shakes the view.
    const shake = fx.shake(dt);
    camera.rotation.set(pitch + (Math.random() - 0.5) * 0.05 * shake, yaw + (Math.random() - 0.5) * 0.05 * shake, roll + (Math.random() - 0.5) * 0.08 * shake);
  }
  camera.updateMatrixWorld(true);

  // ---- viewmodel ----
  vm.update(dt, {
    weapon: weaponIdx,
    aiming: aimWant === 1,
    speed: selfP.speed, vy, grounded: selfP.grounded,
    reload: reloadProg, draw: drawProg,
    lookDX, lookDY, bob: settings.bob, alive: alive && playing && !dbg.cam || (!!dbg.cam && dbg.weapon >= 0),
    sprinting: selfP.sprinting && alive, ammo: selfP.ammo,
  });
  lookDX = 0; lookDY = 0;

  // ---- events from the confirmed state: hits, damage, kills, feed, rounds ----
  if (conf && cMe) {
    if (cMe.hitAt > lastHitAt) {
      const killed = cMe.kills > lastKills;
      const head = cMe.headAt === cMe.hitAt;
      hud.hitMarker(killed ? 'kill' : head ? 'head' : 'hit');
      if (killed) sfx.kill(); else sfx.hit(head);
    }
    lastHitAt = cMe.hitAt; lastKills = cMe.kills;
    if (cMe.hurtAt > lastHurtAt && cMe.alive) { hud.hurt(30); sfx.hurt(); }
    else if (cMe.hurtAt > lastHurtAt) hud.hurt(60);
    lastHurtAt = cMe.hurtAt;
    trackDamage(conf, cMe, players);
    for (const f of conf.feed) {
      if (seenFeed.has(f.id)) continue;
      seenFeed.add(f.id);
      hud.addFeed(f, me);
    }
    if (seenFeed.size > 200) { const keep = new Set(conf.feed.map((f) => f.id)); for (const id of seenFeed) if (!keep.has(id)) seenFeed.delete(id); }
  }
  if (s.round.phase !== lastPhase || s.round.number !== lastRoundNo) {
    if (s.round.phase === 'over') sfx.roundEnd(s.round.winners.includes(me));
    else if (lastPhase && s.round.phase === 'play') sfx.roundStart();
    lastPhase = s.round.phase; lastRoundNo = s.round.number;
  }
  // A tick for each second before the match starts.
  if (round.phase === 'wait' && round.endsAt > 0) {
    const n = Math.ceil((round.endsAt - hudTick) / TICK_RATE);
    if (n !== lastCount && n > 0 && n <= 9) { lastCount = n; sfx.countdown(n === 1); }
  } else lastCount = -1;

  // ---- bullets: yours from your own predicted world, everyone else's from the room ----
  const current = new Set<string>();
  const handle = (sh: Shot, own: boolean) => {
    current.add(sh.id);
    if (seenShots.has(sh.id)) return;
    seenShots.add(sh.id);
    if (tickNow - sh.t > 9) return;
    const sw = WEAPONS[sh.w];
    const to = tmpB.set(sh.hx, sh.hy, sh.hz);
    const from = tmpA;
    if (own) {
      vm.muzzleNdc(ndc);
      from.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(0.7).add(camera.position);
      if (sw.rocket) { /* the rocket itself is drawn (see below) */ }
      else if (!sw.melee) fx.tracer(from, to, true, sw.pellets > 1);
      else if (sh.k !== 0) sfx.stab(sh.k === 1);
    } else {
      if (!avatars.muzzle(sh.by, from)) from.set(sh.ox, sh.oy, sh.oz);
      if (!sw.melee && !sw.rocket) fx.tracer(from, to, false, sw.pellets > 1);
      if (sh.id.endsWith(':0')) {
        if (!sw.melee) fx.muzzleFlash(from, sw.pellets > 1 || sw.id === 'sniper' || !!sw.rocket);
        if (sw.rocket) fx.backblast(from, tmpC.set(sh.hx - sh.ox, sh.hy - sh.oy, sh.hz - sh.oz).normalize());
        tmpC.set(sh.ox - camera.position.x, 0, sh.oz - camera.position.z);
        const dist = tmpC.length();
        const right = tmpN.set(1, 0, 0).applyQuaternion(camera.quaternion);
        const pan = dist > 0.5 ? right.dot(tmpC.normalize()) : 0;
        sfx.shot(sw.id, dist, pan);
      }
    }
    if (sh.k === 1) { tmpN.set(sh.nx, sh.ny, sh.nz); if (tmpN.lengthSq() > 0.01) fx.impact(to, tmpN, 1); }
    else if (sh.k === 2) { tmpN.set(sh.ox - sh.hx, sh.oy - sh.hy, sh.oz - sh.hz).normalize(); fx.impact(to, tmpN, 2); }
  };
  for (const sh of selfState?.shots ?? []) if (sh.by === me) handle(sh, true);
  for (const sh of conf?.shots ?? []) if (sh.by !== me) handle(sh, false);
  if (seenShots.size > 60) for (const id of seenShots) if (!current.has(id)) seenShots.delete(id);

  // ---- rockets in flight and their blasts: yours from your own predicted world, everyone else's from the room ----
  rocketViews.length = 0;
  const seenRockets = new Set<string>();
  const addRocket = (r: Rocket, tf: number, own: boolean) => {
    seenRockets.add(r.id);
    const [rx, ry, rz] = rocketAt(r, Math.max(r.t0, tf));
    let off = rocketOffsets.get(r.id);
    if (!off) {
      // It leaves from the eyes in the game, but is drawn leaving the muzzle and joining its line within a moment.
      off = { x: 0, y: 0, z: 0, at: now };
      if (tf - r.t0 < 6) {
        let ok = true;
        if (own) { vm.muzzleNdc(ndc); tmpA.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(0.7).add(camera.position); }
        else ok = avatars.muzzle(r.by, tmpA);
        if (ok) off = { x: tmpA.x - r.ox, y: tmpA.y - r.oy, z: tmpA.z - r.oz, at: now };
      }
      rocketOffsets.set(r.id, off);
    }
    const k = Math.exp(-(now - off.at) / 1000 * 7);
    rocketViews.push({ id: r.id, x: rx + off.x * k, y: ry + off.y * k, z: rz + off.z * k, dx: r.dx, dy: r.dy, dz: r.dz });
  };
  if (selfState) { const tf = subTick(selfSub, selfState.tick); for (const r of selfState.rockets ?? []) if (r.by === me) addRocket(r, tf, true); }
  if (conf) { const tf = subTick(confSub, conf.tick); for (const r of conf.rockets ?? []) if (r.by !== me) addRocket(r, tf, false); }
  for (const id of rocketOffsets.keys()) if (!seenRockets.has(id)) rocketOffsets.delete(id);
  for (const r of dbg.rockets) rocketViews.push(r);
  fx.rockets(rocketViews, dt);
  const handleBlast = (b: Blast, tick: number) => {
    if (seenBlasts.has(b.id)) return;
    seenBlasts.add(b.id);
    if (tick - b.t > 40) return;
    const pos = tmpB.set(b.x, b.y, b.z);
    const dist = camera.position.distanceTo(pos);
    fx.explosion(pos, tmpN.set(b.nx, b.ny, b.nz), b.k, dist);
    tmpC.set(b.x - camera.position.x, 0, b.z - camera.position.z);
    const right = tmpA.set(1, 0, 0).applyQuaternion(camera.quaternion);
    sfx.explosion(dist, tmpC.lengthSq() > 0.25 ? right.dot(tmpC.normalize()) : 0);
  };
  for (const b of selfState?.blasts ?? []) if (b.by === me) handleBlast(b, tickNow);
  for (const b of conf?.blasts ?? []) if (b.by !== me) handleBlast(b, hudTick);
  if (seenBlasts.size > 80) { const live = new Set([...(selfState?.blasts ?? []), ...(conf?.blasts ?? [])].map((b) => b.id)); for (const id of seenBlasts) if (!live.has(id)) seenBlasts.delete(id); }

  // ---- the world ----
  avatars.update(players, me, tickNow, dt, camera.position);
  fx.update(dt);
  world.update(camera.position, clock, dt);

  renderer.clear();
  renderer.render(world.scene, camera);
  if ((alive && playing && !dbg.cam || (!!dbg.cam && dbg.weapon >= 0)) && !vm.scoped) vm.render(renderer);

  // ---- interface ----
  const moving = selfP.grounded ? clamp(selfP.speed / 6.5, 0, 1) : 1;
  const baseSpread = (aimT > 0.5 ? w.adsSpread : w.hipSpread) * (selfP.grounded ? 1 : 2.5) * (selfP.speed > 1.5 ? 1.5 : 1) * (selfP.sprinting ? 1.5 : selfP.crouch ? 0.7 : 1);
  const vfov = (camera.fov * Math.PI) / 360;
  const spreadPx = Math.min(70, (Math.tan(baseSpread) / Math.tan(vfov)) * (window.innerHeight / 2) + kickGap + moving * (w.melee ? 0 : 4));
  const hudData: HudData = {
    me: dbg.dead ? { ...(cMe ?? selfP), alive: false, respawnAt: hudTick + 70 } : (cMe ?? selfP), meId: me,
    players: dbg.fakes && Object.keys(dbg.fakes).length ? players : (conf?.players ?? players),
    round: dbg.over ? { phase: 'over', number: 1, endsAt: hudTick + 200, winners: [me], map: mapIdx, next: (mapIdx + 1) % MAPS.length } : round, tick: hudTick,
    self: selfP, reload: reloadProg, spread: spreadPx, scoped: vm.scoped, aimT,
    killerName: dbg.dead ? 'bot1' : (cMe?.killedBy ?? ''), touch,
    stance: selfP.crouch ? 'crouch' : selfP.sprinting ? 'run' : 'stand',
  };
  updateArcs(players, selfP, dt);
  hud.update(hudData, dt);
  hud.setScoreboard(tabHeld && !touch, hudData);
  hud.drawMinimap(cMe ?? selfP, players, me, tickNow, yaw, mapIdx);

  fpsFrames++; fpsTime += rawDt; // real time, so that a slow frame is not hidden by the clamp above
  if (fpsTime >= 0.5) {
    hud.setFps(Math.round(fpsFrames / fpsTime));
    const ping = (insp.report as { pingMs?: number | null } | undefined)?.pingMs;
    hud.setPing(typeof ping === 'number' ? ping : null);
    fpsFrames = 0; fpsTime = 0;
  }
}

game.onFrame(({ state, self }) => {
  const s = mergeSelf(state as ArsemoddState | null, self as ArsemoddState | null, 'players', me) as ArsemoddState | null;
  if (!s) return;
  frame(s, (self as ArsemoddState | null) ?? null);
});

// A hook for tests and the console: look somewhere without a mouse.
(window as unknown as Record<string, unknown>).__arsemodd = {
  look(y: number, p: number) { yaw = y; pitch = clamp(p, -1.5, 1.5); },
  weapon(i: number) { dbg.weapon = i; weaponChangedAt = performance.now() - 1000; },
  aim(on: boolean) { dbg.aim = on; },
  reload(p: number) { dbg.reload = p; },
  dead(on: boolean) { dbg.dead = on; },
  over(on: boolean) { dbg.over = on; },
  /** Puts stand-in players in the scene (renderer only; they don't exist in the game). */
  fake(list: { id: string; x: number; z: number; yaw?: number; pitch?: number; weapon?: number; speed?: number; hp?: number; dead?: number; fired?: boolean; shield?: boolean; crouch?: boolean; sprint?: boolean; knife?: boolean }[]) {
    dbg.fakes = {};
    for (const o of list) {
      const yawF = o.yaw ?? 0;
      dbg.fakes[o.id] = {
        name: o.id, body: -1, col: -1, x: o.x, y: 0.9, z: o.z, fx: -Math.sin(yawF), fz: -Math.cos(yawF), pitch: o.pitch ?? 0, move: [0, 0],
        speed: o.speed ?? 0, grounded: true, fire: false, aim: false, jump: false, reloadKey: false, sprintKey: false, crouchKey: false, primaryKey: false, meleeKey: false,
        crouch: !!o.crouch, sprinting: !!o.sprint, slot: o.knife ? 1 : 0, slotWant: -1, trigger: 0, reloadWanted: false,
        hp: o.hp ?? 100, alive: o.dead === undefined, kills: 0, deaths: 0, killedBy: '', lastAttacker: '', weapon: o.weapon ?? 0, ammo: 10,
        reloadEnd: 0, cooldownUntil: 0, respawnAt: 0, deadAt: o.dead === undefined ? -1000 : (lastTickSeen - o.dead * TICK_RATE), protectedUntil: o.shield ? lastTickSeen + 9999 : 0, jumpCd: 0,
        firedAt: o.fired ? lastTickSeen : -1000, hitAt: -1000, headAt: -1000, killAt: -1000, hurtAt: -1000, jumpedAt: -1000,
      } as Player;
    }
  },
  /** A tracer and impact at fixed points, to see the effects. */
  effect(from: number[], to: number[], normal: number[], kind: number) {
    fx.tracer(new THREE.Vector3(from[0], from[1], from[2]), new THREE.Vector3(to[0], to[1], to[2]), false, false);
    fx.impact(new THREE.Vector3(to[0], to[1], to[2]), new THREE.Vector3(normal[0], normal[1], normal[2]), kind);
  },
  /** Test: a rocket explodes at a point (kind 0 air, 1 wall with a normal, 2 player). */
  explode(at: number[], normal: number[] = [0, 1, 0], kind = 1) {
    fx.explosion(new THREE.Vector3(at[0], at[1], at[2]), new THREE.Vector3(normal[0], normal[1], normal[2]), kind, camera.position.distanceTo(tmpB.set(at[0], at[1], at[2])));
    sfx.explosion(camera.position.distanceTo(tmpB.set(at[0], at[1], at[2])), 0);
  },
  /** Test: a rocket flying from a point along a direction (it stays at that spot: the renderer draws it as given). */
  rocketAt(list: { id: string; x: number; y: number; z: number; dx: number; dy: number; dz: number }[] | null) { dbg.rockets = list ?? []; },
  position() { return [camera.position.x, camera.position.y, camera.position.z]; },
  /** A free camera (for looking at the maps): cam([x, y, z], yaw, pitch); cam(null) gives the view back. */
  cam(pos: number[] | null, y = 0, p = 0) { dbg.cam = pos ? { pos, yaw: y, pitch: p } : null; lastFov = -1; },
  /** How many tracers and bullet holes are alive. */
  fxActive() { return fx.active(); },
  /** Which map is on screen, the held slot, and which maps are built. */
  info() { return { shown: world.shown, slot: heldSlot, ready: MAPS.map((_, i) => world.isReady(i)), theme: world.theme.id }; },
  ensure(i: number) { return world.ensure(i); },
  /** Test: pretend someone at (x, z) hurt you, and a hit landed for `amount`. */
  hurtFrom(x: number, z: number, amount: number) { hurtArcs.set('test' + x + z, { x, z, life: 2.4, amount }); },
  number(amount: number, kind: 'hit' | 'head' | 'kill') { hud.damageNumber(amount, kind); },
  /** Shows the weapon alone in front of the camera: showcase({ yaw, pitch, dist, x, y }) or showcase(null). */
  showcase(o: { yaw?: number; pitch?: number; dist?: number; x?: number; y?: number } | null) { vm.showcase = o ? { yaw: o.yaw ?? 0, pitch: o.pitch ?? 0, dist: o.dist ?? 0.8, x: o.x ?? 0, y: o.y ?? 0 } : null; },
  sfx,
  get yaw() { return yaw; },
  get pitch() { return pitch; },
  game,
};
