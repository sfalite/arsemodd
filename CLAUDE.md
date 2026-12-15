# "Beyond Us": a moddio game

This folder is a multiplayer game on modd.io. Its creator asks you for changes in plain words.
`llms.txt` in this folder is the whole SDK in one file: read it before writing code.

- `sim.ts` (and what it imports): the rules, deterministic (no Math.random, Date, timers or
  fetch: use ctx.rng(), ctx.frame and effects).
- `client/`: the renderer. It reads the state and sends inputs.
- `server.ts`: server-side hooks, if the game has any.
- `moddio.json`: keep "name" and "game" as they are.

The game frame may load files only from the game itself; don't fetch anything from the network.
Players also play on phones and tablets: keep the game playable by touch (llms.txt, client:
the stick and on-screen buttons of `controls`) and its HUD readable on a small screen.
npm packages: add one with `npx moddio add <name>[@version]` (`npx moddio remove <name>`), never
`npm install`. They go in `npm/`; import them as usual. They ship to players inside the game, so add
one only when it saves real work, and prefer small, well-known packages. The sim must stay
deterministic with them (no randomness, time or timers inside): `npx moddio test` checks.
Check your work with `npx moddio test` and keep going until it passes. For the last check, once
you have stopped changing files, run the `test_game` tool instead of `npx moddio test`: it is
the build and test the platform runs after you finish, and when it passes on your final files the
platform saves your change without testing it again. To see the game as
players do, run `npx moddio play` (headless Chromium, scripted input; llms.txt, Testing) and Read
the screenshots it prints. Don't edit anything outside this folder, and never touch node_modules.

## Arsemodd (what this game is)

First-person free-for-all shooter inspired by Roblox's Arsenal: most kills wins the round (kill limit or
time limit), and every kill moves the player to the next weapon of the ladder.

- `config.ts`: every tunable number (kill limit, round time, hp, speed, respawn, protection, ladder on/off).
  The sim and the client both import it.
- `weapons.ts`: the weapon list and `weaponIndexFor(kills)`. `map.ts`: the tile map and spawns.
  `raycast.ts`: ray against the map, used by the sim (shots) and the client (drawing walls).
- `sim.ts`: the rules, a 2D tile world. Input is `move` (strafe, back), `aim` (u16 angle) and `fire`.
  Shots are hitscan. Keep it deterministic; bump `version` when the rules change.
- `client/main.ts`: first person drawn with a raycaster on Canvas 2D, plus HUD, scoreboard and sounds.
  HUD and sound events are read from `game.inspect().confirmed.state` (not interpolated); the 3D scene
  uses the interpolated `state` and the local player from `self`.
- Touch: stick on the left half, drag to look on the right half, a FOGO button (key `f`).
- `moddio.json`: `"name"` stays `blank` and `"game"` stays as it is; only `"title"` was changed to Arsemodd.
