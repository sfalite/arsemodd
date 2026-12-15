/**
 * Arsemodd: the numbers that tune the game. The sim and the client both import this file, so a
 * change here (kill limit, round length, speeds) takes effect everywhere at once.
 */

/** Sim ticks per second. Every "ticks" value below is counted at this rate. */
export const TICK_RATE = 30;

export const MAX_HP = 100;

/** Walking speed, in map tiles per second. */
export const MOVE_SPEED = 4.2;
/** Half the width of a player for walls (a square box of this half-size). */
export const PLAYER_RADIUS = 0.25;
/** How far from the line of fire a player can be and still be hit (half the body width). */
export const HIT_RADIUS = 0.32;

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
