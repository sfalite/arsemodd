/**
 * Sound effects, synthesised with the Web Audio API when the game starts (the game may only load
 * its own files, and this way there is nothing to download). Shots from other players are panned
 * and softened by distance.
 */
import { settings } from './settings';

type Ctx = AudioContext;

/** What the floor sounds like (client/themes.ts picks one per map; crates and blocks override it). */
export type StepSurface = 'concrete' | 'metal' | 'wood' | 'sand' | 'snow' | 'wet';

class Sfx {
  private ctx: Ctx | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private comp!: DynamicsCompressorNode;

  /** Browsers only allow sound after a click or key press. */
  wake(): void {
    try {
      if (!this.ctx) {
        const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!AC) return;
        const ctx: Ctx = new AC();
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.comp = ctx.createDynamicsCompressor();
        this.comp.threshold.value = -14; this.comp.ratio.value = 5; this.comp.attack.value = 0.002; this.comp.release.value = 0.12;
        this.master.connect(this.comp); this.comp.connect(ctx.destination);
        const len = ctx.sampleRate * 1.5;
        this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        let s = 12345;
        for (let i = 0; i < len; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = s / 2147483648 - 1; }
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this.master.gain.value = settings.volume;
    } catch { /* no audio available */ }
  }

  setVolume(v: number): void { if (this.ctx) this.master.gain.value = v; }

  private out(pan: number): AudioNode {
    const c = this.ctx!;
    if (!pan || !c.createStereoPanner) return this.master;
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.master);
    return p;
  }

  /** A burst of filtered noise. */
  private burst(dur: number, gain: number, pan: number, type: BiquadFilterType, f0: number, f1: number, q = 0.8, delay = 0): void {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.out(pan));
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  /** A pitched tone that slides. */
  private tone(f0: number, f1: number, dur: number, gain: number, pan: number, type: OscillatorType = 'sine', delay = 0): void {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out(pan));
    o.start(t); o.stop(t + dur + 0.05);
  }

  /** A gunshot. `dist` is the distance in metres (0 for your own gun). */
  shot(weapon: string, dist = 0, pan = 0): void {
    if (!this.ctx) return;
    const near = 1 / (1 + dist / 9);
    const g = (0.25 + 0.75 * near) * (dist > 0 ? 0.8 : 1);
    const dull = dist > 0 ? Math.max(0.25, 1 - dist / 70) : 1;
    switch (weapon) {
      case 'pistol':
        this.burst(0.14, 0.9 * g, pan, 'bandpass', 2400 * dull, 500, 0.9);
        this.tone(190, 55, 0.13, 0.6 * g, pan);
        break;
      case 'smg':
        this.burst(0.09, 0.75 * g, pan, 'bandpass', 3000 * dull, 800, 1.0);
        this.tone(170, 70, 0.08, 0.45 * g, pan);
        break;
      case 'shotgun':
        this.burst(0.4, 1.0 * g, pan, 'lowpass', 4200 * dull, 260, 0.7);
        this.tone(120, 34, 0.35, 0.9 * g, pan);
        this.burst(0.25, 0.4 * g, pan, 'bandpass', 1200, 300, 0.6, 0.05);
        break;
      case 'rifle':
        this.burst(0.12, 0.85 * g, pan, 'bandpass', 2000 * dull, 520, 0.9);
        this.tone(140, 48, 0.12, 0.55 * g, pan);
        break;
      case 'sniper':
        this.burst(0.55, 1.1 * g, pan, 'lowpass', 5200 * dull, 180, 0.6);
        this.tone(95, 26, 0.5, 1.0 * g, pan);
        this.burst(0.5, 0.35 * g, pan, 'lowpass', 1400, 200, 0.5, 0.14);
        break;
      case 'revolver':
        // A heavy magnum: a sharp crack on top of a deep boom, and a short echo.
        this.burst(0.22, 1.05 * g, pan, 'bandpass', 2300 * dull, 380, 0.8);
        this.tone(150, 36, 0.24, 0.95 * g, pan);
        this.tone(320, 90, 0.08, 0.3 * g, pan, 'sawtooth');
        this.burst(0.35, 0.3 * g, pan, 'lowpass', 900, 160, 0.6, 0.08);
        break;
      case 'rpg':
        // The launch: a thump, a long hissing whoosh as the rocket motor lights, and the crackle of the blast behind the tube.
        this.tone(110, 28, 0.45, 1.0 * g, pan);
        this.burst(0.18, 0.9 * g, pan, 'lowpass', 3200 * dull, 260, 0.7);
        this.burst(1.3, 0.8 * g, pan, 'bandpass', 500, 2600 * dull, 0.6, 0.03);
        this.burst(0.8, 0.5 * g, pan, 'highpass', 1800, 5200, 0.5, 0.05);
        break;
      case 'knife':
        this.burst(0.2, 0.35 * g, pan, 'bandpass', 500, 2600, 1.4);
        break;
    }
  }

  /**
   * A rocket explodes. `dist` is how far away it is (the sound arrives later and duller the farther it is) and `pan`
   * which side it is on. Close blasts are a loud crack with a deep boom, then a rumble that dies away.
   */
  explosion(dist = 0, pan = 0): void {
    if (!this.ctx) return;
    const near = 1 / (1 + dist / 14);
    const g = 0.3 + 0.7 * near;
    const dull = Math.max(0.2, 1 - dist / 90);
    const d = Math.min(0.7, dist / 340);
    this.burst(0.16, 1.0 * g, pan, 'bandpass', 3200 * dull, 500, 0.8, d);
    this.tone(78, 20, 1.0, 1.1 * g, pan, 'sine', d);
    this.burst(1.2, 1.0 * g, pan, 'lowpass', 2600 * dull, 90, 0.6, d);
    this.tone(48, 18, 1.3, 0.8 * g, pan, 'triangle', d + 0.04);
    this.burst(2.0, 0.55 * g, pan, 'lowpass', 650 * dull, 55, 0.5, d + 0.12);
    // Debris clattering down afterwards.
    for (let i = 0; i < 5; i++) this.burst(0.05, 0.12 * g * Math.random(), pan, 'bandpass', 1200 + Math.random() * 2600, 600, 2, d + 0.35 + Math.random() * 0.9);
  }

  /** The three clicks of a reload: magazine out, magazine in, charging handle. */
  reload(stage: 'out' | 'in' | 'rack' | 'shell' | 'slide' | 'latch'): void {
    switch (stage) {
      case 'out': this.burst(0.05, 0.5, 0, 'bandpass', 1800, 900, 2); this.tone(330, 180, 0.05, 0.2, 0, 'square'); break;
      case 'in': this.burst(0.06, 0.6, 0, 'bandpass', 1300, 700, 2); this.tone(220, 120, 0.07, 0.3, 0, 'square'); break;
      case 'rack': this.burst(0.08, 0.55, 0, 'bandpass', 2600, 1100, 2); this.tone(520, 260, 0.06, 0.2, 0, 'square', 0.05); break;
      case 'shell': this.burst(0.05, 0.45, 0, 'bandpass', 1500, 800, 2.5); this.tone(260, 150, 0.05, 0.15, 0, 'square'); break;
      // The RPG-7: the rocket slides down the tube (a scrape and a rattle) and the latch clicks.
      case 'slide': this.burst(0.42, 0.4, 0, 'bandpass', 700, 1800, 1.2); this.tone(150, 110, 0.4, 0.12, 0, 'sawtooth'); this.burst(0.05, 0.5, 0, 'bandpass', 900, 500, 2, 0.4); break;
      case 'latch': this.burst(0.06, 0.6, 0, 'bandpass', 2000, 900, 2.5); this.tone(260, 130, 0.12, 0.35, 0, 'square'); break;
    }
  }

  empty(): void { this.burst(0.03, 0.5, 0, 'bandpass', 2200, 1500, 3); this.tone(900, 500, 0.03, 0.12, 0, 'square'); }
  draw(knife = false): void {
    if (knife) { this.burst(0.16, 0.35, 0, 'highpass', 3200, 5200, 1.2); this.tone(2400, 3600, 0.14, 0.1, 0, 'sine'); this.burst(0.05, 0.3, 0, 'bandpass', 1800, 900, 2.5, 0.12); return; }
    this.burst(0.07, 0.35, 0, 'bandpass', 1000, 1900, 1.5); this.tone(280, 380, 0.05, 0.12, 0, 'square');
  }

  /** Hit confirmation: a short tick, higher for a headshot. */
  hit(head: boolean): void {
    if (head) { this.tone(1900, 1700, 0.09, 0.32, 0, 'sine'); this.tone(2800, 2600, 0.07, 0.15, 0, 'sine', 0.01); }
    else this.tone(1250, 1050, 0.05, 0.26, 0, 'triangle');
  }
  kill(): void { this.tone(660, 660, 0.1, 0.3, 0, 'triangle'); this.tone(990, 990, 0.16, 0.3, 0, 'triangle', 0.09); this.tone(1320, 1320, 0.22, 0.25, 0, 'triangle', 0.18); }
  hurt(): void { this.tone(120, 60, 0.18, 0.7, 0, 'sawtooth'); this.burst(0.12, 0.4, 0, 'lowpass', 900, 300, 0.7); }
  death(): void { this.tone(220, 40, 0.7, 0.55, 0, 'sawtooth'); this.burst(0.5, 0.3, 0, 'lowpass', 600, 80, 0.7); }
  jump(): void { this.burst(0.1, 0.18, 0, 'bandpass', 500, 900, 0.8); }
  land(power: number): void { this.burst(0.12, 0.2 + 0.4 * power, 0, 'lowpass', 500, 120, 0.8); this.tone(90, 45, 0.1, 0.25 * power, 0); }
  /**
   * One footstep. The sound depends on the ground (`surface`), how you move (running is louder and
   * harder, crouching is soft) and, for other players, how far away they are (`vol` 0..1) and on
   * which side (`pan`). Each step is a heel strike followed a moment later by the toe.
   */
  step(o: { surface: StepSurface; vol?: number; pan?: number; crouch?: boolean; sprint?: boolean }): void {
    if (!this.ctx) return;
    const pan = o.pan ?? 0;
    const k = (o.vol ?? 1) * (o.crouch ? 0.4 : o.sprint ? 1.45 : 1) * 0.55;
    if (k < 0.01) return;
    const r = 0.88 + Math.random() * 0.26;           // a little variation, so steps don't sound like a loop
    const hard = o.sprint ? 1.25 : 1;
    switch (o.surface) {
      case 'concrete':
        this.burst(0.07, 0.5 * k, pan, 'bandpass', 950 * r, 330, 0.9);
        this.tone(105 * r, 52, 0.09, 0.5 * k * hard, pan);
        this.burst(0.03, 0.22 * k, pan, 'highpass', 3200 * r, 2200, 0.7, 0.002);
        this.burst(0.045, 0.3 * k, pan, 'bandpass', 1500 * r, 700, 1.1, 0.07);
        break;
      case 'metal':
        this.burst(0.06, 0.5 * k, pan, 'bandpass', 1900 * r, 900, 2.2);
        this.tone(430 * r, 300, 0.12, 0.2 * k, pan, 'triangle');
        this.tone(1180 * r, 900, 0.08, 0.08 * k, pan, 'sine', 0.003);
        this.tone(88 * r, 50, 0.08, 0.35 * k * hard, pan);
        this.burst(0.04, 0.25 * k, pan, 'bandpass', 2300 * r, 1400, 2, 0.07);
        break;
      case 'wood':
        this.tone(170 * r, 105, 0.1, 0.5 * k * hard, pan, 'triangle');
        this.burst(0.06, 0.4 * k, pan, 'bandpass', 720 * r, 380, 1.4);
        this.burst(0.04, 0.22 * k, pan, 'bandpass', 900 * r, 500, 1.4, 0.07);
        break;
      case 'sand':
        this.burst(0.15, 0.42 * k, pan, 'lowpass', 1000 * r, 260, 0.6);
        this.burst(0.12, 0.16 * k, pan, 'highpass', 3600, 2200, 0.6, 0.012);
        this.tone(75 * r, 48, 0.08, 0.22 * k * hard, pan);
        this.burst(0.1, 0.25 * k, pan, 'lowpass', 900 * r, 300, 0.6, 0.08);
        break;
      case 'snow':
        for (let i = 0; i < 4; i++) this.burst(0.03 + Math.random() * 0.02, (0.34 - i * 0.04) * k, pan, 'highpass', 2600 + Math.random() * 1200, 1800, 0.9, i * 0.018 + Math.random() * 0.01);
        this.burst(0.12, 0.3 * k, pan, 'lowpass', 700 * r, 220, 0.6);
        this.tone(70 * r, 46, 0.09, 0.2 * k * hard, pan);
        break;
      case 'wet':
        this.burst(0.11, 0.42 * k, pan, 'bandpass', 650 * r, 1700, 1.0);
        this.burst(0.06, 0.3 * k, pan, 'highpass', 3000 * r, 2000, 0.8, 0.01);
        this.tone(98 * r, 50, 0.09, 0.4 * k * hard, pan);
        this.burst(0.08, 0.22 * k, pan, 'bandpass', 900 * r, 1900, 1.0, 0.075);
        break;
    }
  }
  /** The knife hits something: a flat thud for a body, a bright tick for a wall. */
  stab(wall: boolean): void {
    if (wall) { this.burst(0.05, 0.5, 0, 'bandpass', 2600, 1200, 2); this.tone(900, 620, 0.06, 0.15, 0, 'triangle'); }
    else { this.burst(0.1, 0.55, 0, 'lowpass', 1400, 300, 0.8); this.tone(120, 60, 0.12, 0.5, 0); }
  }
  /** A tick while the match is about to start (the last one is higher). */
  countdown(last: boolean): void { this.tone(last ? 1175 : 880, last ? 1175 : 880, last ? 0.22 : 0.09, 0.22, 0, 'square'); }
  spawn(): void { this.tone(300, 600, 0.25, 0.14, 0, 'triangle'); }
  click(): void { this.tone(800, 700, 0.03, 0.1, 0, 'square'); }
  roundStart(): void { this.tone(440, 440, 0.12, 0.25, 0, 'square'); this.tone(660, 660, 0.12, 0.25, 0, 'square', 0.14); this.tone(880, 880, 0.3, 0.25, 0, 'square', 0.28); }
  roundEnd(win: boolean): void {
    if (win) { for (let i = 0; i < 4; i++) this.tone([523, 659, 784, 1047][i], [523, 659, 784, 1047][i], 0.28, 0.25, 0, 'triangle', i * 0.13); }
    else { this.tone(392, 330, 0.3, 0.25, 0, 'triangle'); this.tone(330, 262, 0.5, 0.25, 0, 'triangle', 0.25); }
  }
}

export const sfx = new Sfx();
