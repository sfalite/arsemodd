/**
 * Player settings. They live in memory and are saved to localStorage when the browser allows it
 * (the game runs in a sandboxed frame, where storage can throw or come back empty).
 */
export interface Settings {
  /** Mouse and touch look speed multiplier. */
  sens: number;
  /** Horizontal field of view in degrees. */
  fov: number;
  /** Master volume, 0 to 1. */
  volume: number;
  shadows: boolean;
  /** Weapon sway while walking. */
  bob: boolean;
}

export const settings: Settings = { sens: 1, fov: 90, volume: 0.7, shadows: true, bob: true };

const KEY = 'arsemodd.settings.v2';
const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

export function loadSettings(): void {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const o = JSON.parse(raw) as Partial<Settings>;
    settings.sens = num(o.sens, 0.2, 3, settings.sens);
    settings.fov = num(o.fov, 70, 110, settings.fov);
    settings.volume = num(o.volume, 0, 1, settings.volume);
    if (typeof o.shadows === 'boolean') settings.shadows = o.shadows;
    if (typeof o.bob === 'boolean') settings.bob = o.bob;
  } catch { /* storage is blocked: keep the defaults */ }
}

export function saveSettings(): void {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage is blocked: the settings last for this session */ }
}
