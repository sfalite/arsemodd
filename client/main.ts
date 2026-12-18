/**
 * Arsemodd's renderer and controls: a first-person 3D view built with three.js.
 *
 *   Desktop: WASD move, mouse look (click the game once to capture the mouse), left click fires,
 *            right click aims, Space jumps, R reloads, Tab shows the scoreboard, B opens the
 *            server list, Esc frees the mouse.
 *   Phone:   left thumb = stick, drag on the right half to look, FIRE / AIM / JUMP / RELOAD buttons.
 *
 * The page never changes the game state. It reads it, sends inputs (move, look, buttons) and draws.
 * Where you look is owned by the page (so turning has no delay) and is sent with every input.
 */
import { controls, mergeSelf, playInWorker } from '@moddio/client/browser';
import * as THREE from 'three';
import { EYE_OFFSET, TICK_RATE } from '../config';
import type { ArsemoddState, Player, Shot } from '../sim';
import { WEAPONS } from '../weapons';
import { Avatars, colorOf } from './avatars';
import { sfx } from './audio';
import { Fx } from './fx';
import { Hud, type HudData } from './hud';
import { loadSettings, saveSettings, settings } from './settings';
import { ServersPanel } from './servers';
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
world.scene.add(camera);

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
const dbg = { weapon: -1, aim: false, reload: -1, dead: false, over: false, fakes: {} as Record<string, Player> };

const input = controls(canvas, {
  buttons: [{ key: 'f', label: 'FIRE' }, { key: 'v', label: 'AIM' }, { key: ' ', label: 'JUMP' }, { key: 'r', label: 'RELOAD' }],
});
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
window.addEventListener('blur', () => { mouseFire = false; mouseAim = false; tabHeld = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
$('btn-play').addEventListener('click', capture);

const MOUSE_SENS = 0.0021;
const TOUCH_SENS = 0.0052;
document.addEventListener('mousemove', (e) => {
  if (!locked() || servers.isOpen) return;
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
  if (e.key === 'Tab') { e.preventDefault(); tabHeld = true; }
  else if (e.key === 'b' || e.key === 'B') { if (!e.repeat) servers.toggle(); }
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
          reload: on && k.has('r'),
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
let lastEmpty = 0;
let lastPhase = '', lastRoundNo = 0;
let primed = false;
let lastTickSeen = 0;
let deathStart = 0;
const seenFeed = new Set<string>();
const seenShots = new Set<string>();
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3(), tmpN = new THREE.Vector3();
const ndc = new THREE.Vector3();

type Frame = ReturnType<typeof game.inspect>;

function frame(s: ArsemoddState, selfState: ArsemoddState | null): void {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastTime) / 1000);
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
  const weaponIdx = dbg.weapon >= 0 ? dbg.weapon : selfP.weapon;
  const w = WEAPONS[weaponIdx];
  const alive = dbg.dead ? false : cMe ? cMe.alive : selfP.alive;
  const playing = s.round.phase === 'play';

  // ---- one-time priming: don't replay old events when joining ----
  if (!primed && conf) {
    primed = true;
    for (const f of conf.feed) seenFeed.add(f.id);
    lastHitAt = cMe?.hitAt ?? -1; lastHurtAt = cMe?.hurtAt ?? -1; lastKills = cMe?.kills ?? 0;
    lastFired = selfP.firedAt; lastJumped = selfP.jumpedAt;
    lastAlive = alive; lastWeapon = selfP.weapon; weaponChangedAt = now - 1000;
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
  if (selfP.weapon !== lastWeapon) {
    if (lastWeapon >= 0) { weaponChangedAt = now; sfx.draw(); }
    lastWeapon = selfP.weapon; reloadStage = 0;
  }
  const drawProg = clamp((now - weaponChangedAt) / 330, 0, 1);

  // ---- your gun: shots, empty clicks, reload ----
  if (selfP.firedAt > lastFired && alive) {
    if (lastFired >= 0) {
      sfx.shot(w.id);
      vm.fire();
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
    const stages: [number, 'out' | 'in' | 'rack' | 'shell'][] = w.id === 'shotgun'
      ? [[0.15, 'shell'], [0.3, 'shell'], [0.45, 'shell'], [0.6, 'shell'], [0.75, 'shell'], [0.88, 'rack']]
      : w.id === 'sniper' ? [[0.25, 'out'], [0.45, 'in'], [0.62, 'rack'], [0.8, 'rack']]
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
  if (alive && selfP.grounded && selfP.speed > 1.5) {
    stepAcc += dt * selfP.speed;
    if (stepAcc > 2.3) { stepAcc = 0; sfx.step(); }
  } else stepAcc = Math.min(stepAcc, 1.5);

  // ---- camera ----
  const aimWant = dbg.aim || (alive && playing && (mouseAim || input.keys.has('v')) && !reloading && active()) ? 1 : 0;
  const eyeX = selfP.x, eyeZ = selfP.z;
  let eyeY = selfP.y + EYE_OFFSET;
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
  const fovKey = settings.fov * 1000 + zoom * 100 + camera.aspect;
  if (fovKey !== lastFov) {
    lastFov = fovKey;
    const tanH = Math.tan((settings.fov * Math.PI) / 360) / zoom;
    camera.fov = (2 * Math.atan(tanH / camera.aspect) * 180) / Math.PI;
    camera.updateProjectionMatrix();
  }
  camera.position.set(eyeX, eyeY, eyeZ);
  camera.rotation.set(pitch, yaw, roll);
  camera.updateMatrixWorld(true);

  // ---- viewmodel ----
  vm.update(dt, {
    weapon: weaponIdx,
    aiming: aimWant === 1,
    speed: selfP.speed, vy, grounded: selfP.grounded,
    reload: reloadProg, draw: drawProg,
    lookDX, lookDY, bob: settings.bob, alive: alive && playing,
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
    for (const f of conf.feed) {
      if (seenFeed.has(f.id)) continue;
      seenFeed.add(f.id);
      hud.addFeed(f, me);
    }
    if (seenFeed.size > 200) { const keep = new Set(conf.feed.map((f) => f.id)); for (const id of seenFeed) if (!keep.has(id)) seenFeed.delete(id); }
  }
  if (s.round.phase !== lastPhase || s.round.number !== lastRoundNo) {
    if (s.round.phase === 'over') sfx.roundEnd(s.round.winners.includes(me));
    else if (lastPhase) sfx.roundStart();
    lastPhase = s.round.phase; lastRoundNo = s.round.number;
  }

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
      if (!sw.melee) fx.tracer(from, to, true, sw.pellets > 1);
    } else {
      if (!avatars.muzzle(sh.by, from)) from.set(sh.ox, sh.oy, sh.oz);
      if (!sw.melee) fx.tracer(from, to, false, sw.pellets > 1);
      if (sh.id.endsWith(':0')) {
        if (!sw.melee) fx.muzzleFlash(from, sw.pellets > 1 || sw.id === 'sniper');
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

  // ---- the world ----
  avatars.update(players, me, tickNow, dt, camera.position);
  fx.update(dt);
  world.update(camera.position, clock);

  renderer.clear();
  renderer.render(world.scene, camera);
  if (alive && playing && !vm.scoped) vm.render(renderer);

  // ---- interface ----
  const moving = selfP.grounded ? clamp(selfP.speed / 6.5, 0, 1) : 1;
  const baseSpread = (aimT > 0.5 ? w.adsSpread : w.hipSpread) * (selfP.grounded ? 1 : 2.5) * (selfP.speed > 1.5 ? 1.5 : 1);
  const vfov = (camera.fov * Math.PI) / 360;
  const spreadPx = Math.min(70, (Math.tan(baseSpread) / Math.tan(vfov)) * (window.innerHeight / 2) + kickGap + moving * (w.melee ? 0 : 4));
  const hudData: HudData = {
    me: dbg.dead ? { ...(cMe ?? selfP), alive: false, respawnAt: hudTick + 70 } : (cMe ?? selfP), meId: me,
    players: dbg.fakes && Object.keys(dbg.fakes).length ? players : (conf?.players ?? players),
    round: dbg.over ? { phase: 'over', number: 1, endsAt: hudTick + 200, winners: [me] } : (conf?.round ?? s.round), tick: hudTick,
    self: selfP, reload: reloadProg, spread: spreadPx, scoped: vm.scoped, aimT,
    killerName: dbg.dead ? 'bot1' : (cMe?.killedBy ?? ''), touch,
  };
  hud.update(hudData, dt);
  hud.setScoreboard(tabHeld && !touch, hudData);
  hud.drawMinimap(cMe ?? selfP, players, me, tickNow, yaw);

  fpsFrames++; fpsTime += dt;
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
  fake(list: { id: string; x: number; z: number; yaw?: number; pitch?: number; weapon?: number; speed?: number; hp?: number; dead?: number; fired?: boolean; shield?: boolean }[]) {
    dbg.fakes = {};
    for (const o of list) {
      const yawF = o.yaw ?? 0;
      dbg.fakes[o.id] = {
        name: o.id, body: -1, col: -1, x: o.x, y: 0.9, z: o.z, fx: -Math.sin(yawF), fz: -Math.cos(yawF), pitch: o.pitch ?? 0, move: [0, 0],
        speed: o.speed ?? 0, grounded: true, fire: false, aim: false, jump: false, reloadKey: false, trigger: 0, reloadWanted: false,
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
  position() { return [camera.position.x, camera.position.y, camera.position.z]; },
  get yaw() { return yaw; },
  get pitch() { return pitch; },
  game,
};
