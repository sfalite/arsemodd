/**
 * Arsemodd's weapons. All of them fire while the button is held (once per `cooldown` ticks, at the
 * rate in config.ts) and hit instantly along the line of sight (hitscan). With WEAPON_LADDER on,
 * `weaponIndexFor(kills)` picks which one a player holds: each kill moves them one step down the list.
 */
import { WEAPON_LADDER } from './config';

export interface Weapon {
  id: string;
  /** Shown on the HUD. */
  name: string;
  /** Damage of one pellet (a player has 100 hp). */
  damage: number;
  pellets: number;
  /** Random aim error in radians, per pellet. */
  spread: number;
  /** Ticks between shots. */
  cooldown: number;
  /** How far it reaches, in tiles. */
  range: number;
}

export const WEAPONS: Weapon[] = [
  { id: 'pistol', name: 'Pistola', damage: 26, pellets: 1, spread: 0.01, cooldown: 9, range: 60 },
  { id: 'smg', name: 'Submetralhadora', damage: 11, pellets: 1, spread: 0.045, cooldown: 3, range: 60 },
  { id: 'shotgun', name: 'Escopeta', damage: 11, pellets: 8, spread: 0.1, cooldown: 24, range: 14 },
  { id: 'rifle', name: 'Rifle', damage: 19, pellets: 1, spread: 0.02, cooldown: 5, range: 60 },
  { id: 'sniper', name: 'Sniper', damage: 100, pellets: 1, spread: 0, cooldown: 42, range: 60 },
  { id: 'knife', name: 'Faca', damage: 55, pellets: 1, spread: 0, cooldown: 12, range: 1.5 },
];

/** The index in WEAPONS of the weapon a player with this many kills holds. */
export function weaponIndexFor(kills: number): number {
  return WEAPON_LADDER ? kills % WEAPONS.length : 3;
}
