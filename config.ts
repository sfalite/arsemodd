/**
 * Arsemodd: the numbers that tune the game. The sim and the client both import this file, so a
 * change here (kill limit, round length, speeds) takes effect everywhere at once.
 * Distances are in metres, speeds in metres per second, times in seconds unless a name says "TICKS".
 */

/** Sim ticks per second. */
export const TICK_RATE = 30;

// ---- Rules ----------------------------------------------------------------------------------

export const MAX_HP = 100;
/** A round ends when a player reaches this many kills... */
export const KILL_LIMIT = 30;
/** ...or when this much time has passed. Whoever has the most kills then wins (free for all). */
export const ROUND_SECONDS = 300;
/** The pause on the winner screen before the next round starts. */
export const INTERMISSION_SECONDS = 10;
/** Time dead before coming back. */
export const RESPAWN_SECONDS = 3;
/** Time after spawning in which a player can't be hurt (ends early when they fire). */
export const PROTECT_SECONDS = 2;
/**
 * The Arsenal idea: every kill gives you the next weapon of the list in weapons.ts (and after the
 * last one it starts over). Set to false and everyone uses the same rifle all round.
 */
export const WEAPON_LADDER = true;

// ---- Physics and movement (Rapier 3D) ---------------------------------------------------------

/** Gravity, m/s². */
export const GRAVITY = 26;
/** Walking speed with a speed multiplier of 1 (see weapons.ts), m/s. */
export const WALK_SPEED = 6.5;
/** Upward speed of a jump, m/s. The jump reaches JUMP_SPEED² / (2 · GRAVITY) ≈ 1.36 m. */
export const JUMP_SPEED = 8.4;
/** How fast the horizontal speed follows the wanted one (0 to 1 per tick): on the ground, and in the air. */
export const GROUND_ACCEL = 0.4;
export const AIR_ACCEL = 0.07;

/** A player is a capsule: a cylinder of half height PLAYER_HALF_HEIGHT with a hemisphere of PLAYER_RADIUS at each end. */
export const PLAYER_RADIUS = 0.38;
export const PLAYER_HALF_HEIGHT = 0.52;
/** Height of the capsule's centre above the feet (the body's position is its centre). */
export const PLAYER_CENTER_Y = PLAYER_HALF_HEIGHT + PLAYER_RADIUS;
/** Total height of a player: 1.8 m. */
export const PLAYER_HEIGHT = 2 * PLAYER_CENTER_Y;
/** Height of the eyes (and of the gun's line of fire) above the feet. */
export const EYE_HEIGHT = 1.62;
/** Eyes above the body's centre. */
export const EYE_OFFSET = EYE_HEIGHT - PLAYER_CENTER_Y;
/** A hit above this height over the feet is a headshot. */
export const HEAD_HEIGHT = 1.45;
