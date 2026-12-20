/**
 * Arsemodd's weapons. All shots are instant (hitscan): a ray from the eyes along where the player
 * looks, to the first wall or player. With WEAPON_LADDER on, `weaponIndexFor(kills)` picks the primary
 * weapon a player holds: each kill moves them one step down the guns (a full magazine comes with it).
 * The knife (the last entry) is not on the ladder: every player carries it as a secondary weapon.
 *
 * Times are in sim ticks (config.ts TICK_RATE, 30 per second); angles in radians.
 */
import { WEAPON_LADDER } from './config';

export interface Weapon {
  id: string;
  /** Shown on the HUD. */
  name: string;
  /** Damage of one pellet (a player has 100 hp). */
  damage: number;
  /** Damage multiplier of a headshot. */
  headMult: number;
  pellets: number;
  /** Random aim error (radius of the cone) when firing from the hip / aiming down the sights. */
  hipSpread: number;
  adsSpread: number;
  /** Ticks between shots. */
  cooldown: number;
  /** Holding the trigger keeps firing. Otherwise one shot per click. */
  auto: boolean;
  /** Rounds in a magazine (0: no ammo, a melee weapon). Reserve ammo is unlimited. */
  mag: number;
  /** Ticks a reload takes. */
  reload: number;
  /** Ticks after it is taken out before it can fire. */
  draw: number;
  /** How far it reaches, in metres. */
  range: number;
  /** Walking speed multiplier while holding it, and while aiming with it. */
  moveMult: number;
  adsMoveMult: number;
  /** Aiming narrows the field of view by this factor. */
  zoom: number;
  /** Aiming looks through a scope (a full screen overlay). */
  scope: boolean;
  /** View kick per shot (the camera climbs and wanders a little). */
  kickPitch: number;
  kickYaw: number;
  melee: boolean;
  /** Fires a rocket (a projectile that flies and explodes) instead of a ray. */
  rocket?: boolean;
}

/**
 * The RPG-7's rocket. It flies straight at `speed` m/s for `life` ticks (then bursts in the air), and explodes on the
 * first wall or player it meets. The blast hurts everything within `radius` metres: `damage` at the centre, less
 * the farther away (a clear line to the player is needed), `selfScale` of that for the one who fired. `knock` is the
 * speed in m/s it throws a player at the centre (also the shooter: rocket jumps).
 */
export const ROCKET = { speed: 46, life: 100, radius: 5.5, damage: 140, selfScale: 0.5, knock: 10 };

export const WEAPONS: Weapon[] = [
  {
    id: 'pistol', name: 'Pistol', damage: 24, headMult: 2, pellets: 1, hipSpread: 0.014, adsSpread: 0.003,
    cooldown: 7, auto: false, mag: 12, reload: 42, draw: 10, range: 150, moveMult: 1, adsMoveMult: 0.85, zoom: 1.25,
    scope: false, kickPitch: 0.012, kickYaw: 0.004, melee: false,
  },
  {
    id: 'revolver', name: 'Revolver', damage: 52, headMult: 2.1, pellets: 1, hipSpread: 0.02, adsSpread: 0.002,
    cooldown: 15, auto: false, mag: 6, reload: 66, draw: 14, range: 170, moveMult: 1, adsMoveMult: 0.82, zoom: 1.35,
    scope: false, kickPitch: 0.034, kickYaw: 0.008, melee: false,
  },
  {
    id: 'smg', name: 'SMG', damage: 13, headMult: 1.8, pellets: 1, hipSpread: 0.036, adsSpread: 0.012,
    cooldown: 3, auto: true, mag: 30, reload: 54, draw: 10, range: 110, moveMult: 1.05, adsMoveMult: 0.8, zoom: 1.35,
    scope: false, kickPitch: 0.008, kickYaw: 0.006, melee: false,
  },
  {
    id: 'shotgun', name: 'Shotgun', damage: 12, headMult: 1.5, pellets: 8, hipSpread: 0.085, adsSpread: 0.055,
    cooldown: 26, auto: false, mag: 6, reload: 75, draw: 14, range: 40, moveMult: 0.97, adsMoveMult: 0.8, zoom: 1.15,
    scope: false, kickPitch: 0.05, kickYaw: 0.01, melee: false,
  },
  {
    id: 'rifle', name: 'Assault Rifle', damage: 21, headMult: 2, pellets: 1, hipSpread: 0.024, adsSpread: 0.005,
    cooldown: 4, auto: true, mag: 30, reload: 60, draw: 12, range: 200, moveMult: 0.95, adsMoveMult: 0.75, zoom: 1.6,
    scope: false, kickPitch: 0.011, kickYaw: 0.006, melee: false,
  },
  {
    id: 'sniper', name: 'Sniper Rifle', damage: 100, headMult: 1.5, pellets: 1, hipSpread: 0.07, adsSpread: 0,
    cooldown: 40, auto: false, mag: 5, reload: 78, draw: 18, range: 400, moveMult: 0.88, adsMoveMult: 0.55, zoom: 4,
    scope: true, kickPitch: 0.06, kickYaw: 0.01, melee: false,
  },
  {
    id: 'rpg', name: 'RPG-7', damage: ROCKET.damage, headMult: 1, pellets: 1, hipSpread: 0.012, adsSpread: 0.002,
    cooldown: 30, auto: false, mag: 1, reload: 90, draw: 24, range: ROCKET.speed * ROCKET.life / 30, moveMult: 0.9, adsMoveMult: 0.62, zoom: 1.6,
    scope: false, kickPitch: 0.05, kickYaw: 0.01, melee: false, rocket: true,
  },
  {
    id: 'knife', name: 'Knife', damage: 55, headMult: 1, pellets: 1, hipSpread: 0, adsSpread: 0,
    cooldown: 14, auto: true, mag: 0, reload: 0, draw: 8, range: 2.4, moveMult: 1.15, adsMoveMult: 1.15, zoom: 1,
    scope: false, kickPitch: 0.01, kickYaw: 0, melee: true,
  },
];

/** The knife is everyone's secondary weapon (slot 2); the ladder is the guns before it. */
export const KNIFE_INDEX = WEAPONS.length - 1;
export const LADDER_LENGTH = KNIFE_INDEX;

/** The index in WEAPONS of the primary weapon a player with this many kills holds. */
export function weaponIndexFor(kills: number): number {
  return WEAPON_LADDER ? kills % LADDER_LENGTH : WEAPONS.findIndex((w) => w.id === 'rifle');
}
