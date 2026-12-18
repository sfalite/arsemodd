/**
 * The interface: everything that is drawn as HTML on top of the 3D view. The markup is in
 * index.html; this file fills it in from the game state, and only touches the page when a value
 * actually changed.
 */
import { KILL_LIMIT, MAX_HP, TICK_RATE } from '../config';
import { KIND_HEIGHT, MAP, MAP_H, MAP_W, OUTER, TILE, TOWER, WALL, WORLD_H, WORLD_W, BLOCK, CRATE } from '../map';
import type { FeedItem, Player, Round } from '../sim';
import { WEAPONS } from '../weapons';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

function el(tag: string, cls = '', text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

const fmtTime = (s: number) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Players ranked by kills, then fewer deaths, then name. */
export function ranked(players: Record<string, Player>): { id: string; p: Player }[] {
  return Object.keys(players).map((id) => ({ id, p: players[id] }))
    .sort((a, b) => b.p.kills - a.p.kills || a.p.deaths - b.p.deaths || (a.id < b.id ? -1 : 1));
}

export interface HudData {
  me: Player | null;
  meId: string;
  players: Record<string, Player>;
  round: Round;
  /** The tick the HUD counts from (fractional, from the interpolated state). */
  tick: number;
  /** Your predicted state: ammo, reload and so on. */
  self: Player | null;
  reload: number;
  /** Extra gap of the crosshair in pixels (movement, firing). */
  spread: number;
  scoped: boolean;
  aimT: number;
  killerName: string;
  touch: boolean;
}

export class Hud {
  private last = new Map<string, string>();
  private hurtLevel = 0;
  private bannerTimer = 0;
  private lastPhase = '';
  private lastRound = 0;
  private mapCanvas: HTMLCanvasElement;
  private mm: CanvasRenderingContext2D;
  private mmCanvas: HTMLCanvasElement;
  private mmFrame = 0;
  private hitTimer = 0;

  readonly fpsEl = $('fps'); readonly pingEl = $('ping');

  constructor() {
    this.mmCanvas = $('minimap') as unknown as HTMLCanvasElement;
    this.mm = this.mmCanvas.getContext('2d')!;
    this.mapCanvas = this.paintMap();
    $('mm-n').style.display = 'none';
    $('roundinfo').textContent = `Free for all · first to ${KILL_LIMIT}`;
    const ladder = $('ladder');
    for (let i = 0; i < WEAPONS.length; i++) ladder.appendChild(el('i'));
  }

  /** Sets text only if it changed. */
  private text(id: string, v: string): void {
    if (this.last.get(id) === v) return;
    this.last.set(id, v);
    $(id).textContent = v;
  }
  private cls(id: string, name: string, on: boolean): void {
    const key = `${id}.${name}`;
    const s = on ? '1' : '0';
    if (this.last.get(key) === s) return;
    this.last.set(key, s);
    $(id).classList.toggle(name, on);
  }
  private show(id: string, on: boolean): void { this.cls(id, 'hidden', !on); }

  setFps(n: number): void { this.text('fps', String(n)); }
  setPing(ms: number | null): void {
    this.text('ping', ms === null ? '--' : String(Math.round(ms)));
    const c = ms === null ? '' : ms < 70 ? 'good' : ms < 140 ? 'mid' : 'bad';
    const e = this.pingEl;
    if (e.dataset.c !== c) { e.dataset.c = c; e.className = `num ${c}`; }
  }

  toast(msg: string, err = false): void {
    const t = el('div', `toast${err ? ' err' : ''}`, msg);
    $('toasts').appendChild(t);
    setTimeout(() => t.remove(), 3600);
  }

  banner(title: string, sub: string): void {
    $('banner-title').textContent = title;
    $('banner-sub').textContent = sub;
    $('banner').classList.add('on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => $('banner').classList.remove('on'), 3200);
  }

  hitMarker(kind: 'hit' | 'head' | 'kill'): void {
    const h = $('hitmarker');
    h.className = kind === 'hit' ? '' : kind;
    h.style.transition = 'none';
    h.style.opacity = '1';
    void h.offsetWidth;
    h.style.transition = `opacity ${kind === 'kill' ? 0.6 : 0.3}s ease-out`;
    h.style.opacity = '0';
  }

  hurt(amount: number): void { this.hurtLevel = Math.min(1, this.hurtLevel + 0.25 + amount / 80); }

  addFeed(item: FeedItem, meId: string): void {
    const row = el('div', 'feed-item');
    if (item.killer === meId) row.classList.add('mine');
    if (item.victim === meId) row.classList.add('me-dead');
    row.append(el('span', 'nm', item.killerName), el('span', 'wp', WEAPONS[item.weapon]?.name ?? ''));
    if (item.head) row.append(el('span', 'hs', 'HEADSHOT'));
    row.append(el('span', 'nm', item.victimName));
    const feed = $('feed');
    feed.appendChild(row);
    while (feed.children.length > 5) feed.firstElementChild!.remove();
    setTimeout(() => row.classList.add('old'), 5200);
    setTimeout(() => row.remove(), 5900);
  }

  /** Per-frame update. */
  update(d: HudData, dt: number): void {
    const me = d.me, self = d.self;
    const playing = d.round.phase === 'play';
    const secs = (d.round.endsAt - d.tick) / TICK_RATE;

    // ---- round ----
    this.text('timer', playing ? fmtTime(secs) : '0:00');
    this.cls('timer', 'low', playing && secs <= 30);
    const rows = ranked(d.players);
    const lead = rows[0];
    this.text('leader', lead && lead.p.kills > 0 ? `Leader: ${lead.p.name} · ${lead.p.kills}` : '');
    if (d.round.phase !== this.lastPhase || d.round.number !== this.lastRound) {
      if (d.round.phase === 'play') this.banner(`ROUND ${d.round.number}`, `Free for all · first to ${KILL_LIMIT} kills`);
      this.lastPhase = d.round.phase; this.lastRound = d.round.number;
    }

    // ---- leaderboard (top five, and you if you are further down) ----
    const lb = $('leaderboard');
    const key = rows.slice(0, 6).map((r) => `${r.id}:${r.p.kills}`).join(',') + d.meId + rows.length;
    if (this.last.get('lb') !== key) {
      this.last.set('lb', key);
      lb.replaceChildren(el('div', 'hd', 'TOP PLAYERS'));
      const shown = rows.slice(0, 5);
      const mine = rows.findIndex((r) => r.id === d.meId);
      if (mine >= 5) shown.push(rows[mine]);
      for (const r of shown) {
        const row = el('div', `row${r.id === d.meId ? ' me' : ''}`);
        row.append(el('span', 'rk', String(rows.indexOf(r) + 1)), el('span', 'nm', r.p.name), el('span', 'num', String(r.p.kills)));
        lb.appendChild(row);
      }
    }

    // ---- health and score ----
    if (me) {
      const hp = Math.max(0, Math.ceil(me.hp));
      this.text('hp-num', String(hp));
      const fill = $('hp-fill');
      fill.style.width = `${Math.max(0, Math.min(100, (hp / MAX_HP) * 100))}%`;
      this.cls('hp-fill', 'mid', hp <= 60 && hp > 30);
      this.cls('hp-fill', 'low', hp <= 30);
      this.text('kills', String(me.kills));
      this.text('deaths', String(me.deaths));
    }

    // ---- weapon ----
    if (self) {
      const w = WEAPONS[self.weapon];
      this.text('wname', w.name);
      this.text('mag', w.melee ? '—' : String(self.ammo));
      this.text('reserve', w.melee ? '' : '∞');
      this.cls('mag', 'low', !w.melee && self.ammo <= Math.ceil(w.mag * 0.25));
      const reloading = d.reload >= 0;
      this.cls('reload-bar', 'on', reloading);
      if (reloading) $('reload-fill').style.width = `${Math.round(d.reload * 100)}%`;
      const lad = $('ladder').children;
      const ladderKey = `${self.weapon}`;
      if (this.last.get('lad') !== ladderKey) {
        this.last.set('lad', ladderKey);
        for (let i = 0; i < lad.length; i++) lad[i].className = i < self.weapon ? 'done' : i === self.weapon ? 'cur' : '';
        const next = WEAPONS[(self.weapon + 1) % WEAPONS.length];
        this.text('ladder-next', `Next kill: ${next.name}`);
      }
      let msg = '', tone = '';
      if (me && me.alive && playing) {
        if (reloading) { msg = 'Reloading'; tone = 'warn'; }
        else if (!w.melee && self.ammo === 0) { msg = d.touch ? 'Reload' : 'Reload  [R]'; tone = 'bad'; }
        else if (!w.melee && self.ammo <= Math.ceil(w.mag * 0.25)) { msg = 'Low ammo'; tone = 'warn'; }
      }
      this.text('center-msg', msg);
      const cm = $('center-msg');
      cm.className = tone;
    }
    this.show('shield-msg', !!me && me.alive && me.protectedUntil > d.tick && playing);

    // ---- crosshair ----
    const ch = $('crosshair');
    const down = !me || !me.alive || !playing;
    const hide = down || d.scoped;
    this.cls('crosshair', 'off', hide);
    this.cls('scope', 'on', d.scoped && !down);
    if (!hide) {
      const gap = (3 + d.spread) * (1 - d.aimT * 0.4);
      const k = `${Math.round(gap * 2)}`;
      if (this.last.get('gap') !== k) {
        this.last.set('gap', k);
        const set = (c: string, tf: string) => { (ch.querySelector(`.ch.${c}`) as HTMLElement).style.transform = tf; };
        set('t', `translateY(${-gap - 9}px)`); set('b', `translateY(${gap}px)`);
        set('l', `translateX(${-gap - 9}px)`); set('r', `translateX(${gap}px)`);
      }
    }

    // ---- screen effects ----
    this.hurtLevel = Math.max(0, this.hurtLevel - dt * 1.6);
    const hurtEl = $('hurt');
    hurtEl.style.opacity = String(this.hurtLevel);
    const lowEl = $('lowhp');
    const hp = me && me.alive ? me.hp : MAX_HP;
    lowEl.style.opacity = hp < 35 ? String(0.35 + 0.25 * Math.sin(performance.now() / 160)) : '0';

    // ---- overlays ----
    const dead = !!me && !me.alive && playing;
    this.show('death', dead);
    if (dead && me) {
      this.text('death-by', d.killerName ? `Killed by ${d.killerName}` : 'You were eliminated');
      this.text('death-rs', `Respawning in ${Math.max(0, (me.respawnAt - d.tick) / TICK_RATE).toFixed(1)} s`);
    }
    const over = d.round.phase === 'over';
    this.show('roundover', over);
    if (over) this.roundOver(d, rows, secs);
  }

  private roundOver(d: HudData, rows: { id: string; p: Player }[], secs: number): void {
    const winners = d.round.winners;
    const names = winners.map((id) => d.players[id]?.name ?? '?');
    const iWon = winners.includes(d.meId);
    this.text('ro-winner', winners.length === 0 ? 'No winner this round' : winners.length === 1 ? `${names[0]} wins` : `${names.join(' & ')} tie`);
    this.text('ro-res', winners.length === 0 ? '' : iWon ? (winners.length > 1 ? 'You tied for the win' : 'Victory') : 'Defeat');
    $('ro-res').className = `res ${iWon ? 'win' : 'lose'}`;
    this.text('next-round', `Next round in ${Math.max(0, Math.ceil(secs))} s`);
    const key = rows.slice(0, 8).map((r) => `${r.id}:${r.p.kills}:${r.p.deaths}`).join(',') + d.meId;
    if (this.last.get('st') === key) return;
    this.last.set('st', key);
    const box = $('standings');
    box.replaceChildren();
    rows.slice(0, 8).forEach((r, i) => {
      const row = el('div', `st-row${r.id === d.meId ? ' me' : ''}`);
      row.append(el('span', 'rk', String(i + 1)), el('span', 'nm', r.p.name), el('span', 'kd num', `${r.p.kills} / ${r.p.deaths}`));
      box.appendChild(row);
    });
  }

  setScoreboard(visible: boolean, d?: HudData): void {
    this.show('scoreboard', visible);
    if (!visible || !d) return;
    const rows = ranked(d.players);
    const key = rows.map((r) => `${r.id}:${r.p.kills}:${r.p.deaths}:${r.p.weapon}:${r.p.alive}`).join(',') + d.meId + Math.ceil((d.round.endsAt - d.tick) / TICK_RATE);
    if (this.last.get('sb') === key) return;
    this.last.set('sb', key);
    const box = $('scoreboard');
    box.replaceChildren();
    const head = el('h3');
    head.append(el('span', '', 'Scoreboard'), el('span', 'num', `Round ${d.round.number} · first to ${KILL_LIMIT}`));
    box.appendChild(head);
    const hd = el('div', 'sb-row head');
    hd.append(el('span', '', '#'), el('span', '', 'Player'), el('span', 'r', 'Kills'), el('span', 'r', 'Deaths'), el('span', 'r', 'K/D'), el('span', 'r', 'Weapon'));
    box.appendChild(hd);
    rows.forEach((r, i) => {
      const row = el('div', `sb-row num${r.id === d.meId ? ' me' : ''}${r.p.alive ? '' : ' dead'}`);
      const kd = r.p.deaths ? (r.p.kills / r.p.deaths).toFixed(2) : r.p.kills.toFixed(2);
      row.append(el('span', '', String(i + 1)), el('span', 'nm', r.p.name), el('span', 'r', String(r.p.kills)), el('span', 'r', String(r.p.deaths)), el('span', 'r', kd), el('span', 'r', WEAPONS[r.p.weapon].name));
      box.appendChild(row);
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Minimap: the map seen from above, turning with you. Enemies only show while they fire (or
  // when they are right next to you), so it is a radar for gunfire and not a wallhack.
  // ---------------------------------------------------------------------------------------------
  private paintMap(): HTMLCanvasElement {
    const S = 4;
    const c = document.createElement('canvas'); c.width = MAP_W * TILE * S; c.height = MAP_H * TILE * S;
    const x = c.getContext('2d')!;
    x.fillStyle = '#26303b'; x.fillRect(0, 0, c.width, c.height);
    const colors: Record<number, string> = { [OUTER]: '#10151c', [WALL]: '#9a6552', [TOWER]: '#3f9aa3', [BLOCK]: '#b99a5c', [CRATE]: '#7b5a33' };
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      const k = MAP[ty * MAP_W + tx];
      if (!k) {
        // A faint checker so movement is easy to read.
        if ((tx + ty) % 2 === 0) { x.fillStyle = 'rgba(255,255,255,.035)'; x.fillRect(tx * TILE * S, ty * TILE * S, TILE * S, TILE * S); }
        continue;
      }
      x.fillStyle = colors[k] ?? '#777';
      x.fillRect(tx * TILE * S, ty * TILE * S, TILE * S, TILE * S);
      if (k !== OUTER) {
        const h = KIND_HEIGHT[k];
        x.fillStyle = `rgba(255,255,255,${0.04 * h})`;
        x.fillRect(tx * TILE * S, ty * TILE * S, TILE * S, 3);
        x.fillStyle = 'rgba(0,0,0,.35)';
        x.fillRect(tx * TILE * S, (ty + 1) * TILE * S - 3, TILE * S, 3);
      }
    }
    return c;
  }

  drawMinimap(me: Player | null, players: Record<string, Player>, meId: string, tick: number, yawNow: number): void {
    if (++this.mmFrame % 2) return;
    const c = this.mm, W = this.mmCanvas.width, H = this.mmCanvas.height;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#0b1118'; c.fillRect(0, 0, W, H);
    if (!me) return;
    const scale = (W / 2) / 34; // pixels per metre: the radius shows 34 m
    const fx = -Math.sin(yawNow), fz = -Math.cos(yawNow);
    const theta = -Math.PI / 2 - Math.atan2(fz, fx);
    c.save();
    c.translate(W / 2, H / 2);
    c.rotate(theta);
    c.scale(scale, scale);
    c.translate(-me.x, -me.z);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.mapCanvas, 0, 0, WORLD_W, WORLD_H);
    // Other players: only when they fire or are close.
    for (const id of Object.keys(players)) {
      if (id === meId) continue;
      const p = players[id];
      if (!p.alive) continue;
      const since = tick - p.firedAt;
      const close = (p.x - me.x) ** 2 + (p.z - me.z) ** 2 < 8 * 8;
      if (since > 75 && !close) continue;
      const a = since > 75 ? 0.55 : 1 - since / 90;
      c.fillStyle = `rgba(255,70,70,${a})`;
      c.beginPath(); c.arc(p.x, p.z, 1.0, 0, 7); c.fill();
      c.strokeStyle = `rgba(255,70,70,${a})`; c.lineWidth = 0.35;
      c.beginPath(); c.moveTo(p.x, p.z); c.lineTo(p.x + p.fx * 2.4, p.z + p.fz * 2.4); c.stroke();
      if (since < 40) { c.lineWidth = 0.3; c.beginPath(); c.arc(p.x, p.z, 1.5 + since * 0.08, 0, 7); c.stroke(); }
    }
    c.restore();
    // You, always in the middle and pointing up, with your field of view.
    c.save();
    c.translate(W / 2, H / 2);
    const g = c.createRadialGradient(0, 0, 0, 0, -0, W * 0.4);
    g.addColorStop(0, 'rgba(56,214,255,.32)'); g.addColorStop(1, 'rgba(56,214,255,0)');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, W * 0.4, -Math.PI / 2 - 0.78, -Math.PI / 2 + 0.78); c.closePath(); c.fill();
    c.fillStyle = '#ffb020'; c.strokeStyle = '#1a1004'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, -10); c.lineTo(7, 8); c.lineTo(0, 4); c.lineTo(-7, 8); c.closePath(); c.fill(); c.stroke();
    // North marker on the rim.
    const nx = Math.sin(theta), ny = -Math.cos(theta);
    c.fillStyle = '#ffb020'; c.font = '700 22px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', nx * (W / 2 - 16), ny * (W / 2 - 16));
    c.restore();
  }
}
