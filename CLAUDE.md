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

First-person 3D free-for-all shooter inspired by Roblox's Arsenal: most kills wins the round (kill limit
or time limit), and every kill moves the player to the next weapon of the ladder. Players look up and
down, jump and aim down sights; weapons have magazines and reloads.

- `config.ts`: every tunable number (kill limit, round time, hp, speed, gravity, jump, respawn, protection,
  ladder on/off). The sim and the client both import it.
- `weapons.ts`: the weapon list (damage, spread, magazine, reload, zoom...) and `weaponIndexFor(kills)`.
  `map.ts`: the arena (tile map at 2 m per tile, merged collision `BOXES`, `SPAWNS` in metres).
- `sim.ts`: the rules, a 3D world with Rapier (`@moddio/sim/rapier`, `@dimforge/rapier3d-deterministic-compat`).
  Players are capsules; walls and the floor are static colliders. Input is `move` (strafe, back), `yaw`,
  `pitch` and `buttons` (`fire`, `aim`, `jump`, `reload`). Shots are hitscan Rapier ray casts. A hit is matched
  by the player's collider handle (`col` in state), NOT by `collider.parent()`, which returns a wrong body for
  static colliders after a snapshot restore. Keep it deterministic; bump `version` when the rules change.
- Units: metres and radians. Forward is `(-sin yaw, -cos yaw)`; turning right lowers yaw; pitch > 0 looks up.
- `client/`: three.js renderer (`npm/` holds `three` and Rapier). `main.ts` is the entry (input, camera, frame
  loop, shots, sounds, HUD data); `world.ts` + `textures.ts` the arena, sky and lights; `guns.ts` the 3D weapon
  models; `viewmodel.ts` the first-person hands and gun (reload/aim/recoil animations); `avatars.ts` other
  players; `fx.ts` tracers, decals, particles; `audio.ts` synthesized sounds; `hud.ts` + `index.html` the UI
  (minimap, FPS, ping, kill feed, scoreboard); `servers.ts` the **Servers** panel (modd.io rooms via
  `pageRooms` / `switchRoom`); `settings.ts` saved options.
  HUD and sound events are read from `game.inspect().confirmed.state` (not interpolated); the 3D scene uses the
  interpolated `state` and the local player from `self`.
- The whole UI and every text in the code are in English.
- Touch: stick on the left half, drag to look on the right half, FIRE / AIM / JUMP / RELOAD buttons.
- `window.__arsemodd` has local-only test hooks (look, weapon, aim, reload, fake players, effects). They never
  touch the game state.
- `moddio.json`: `"name"` stays `blank` and `"game"` stays as it is; only `"title"` was changed to Arsemodd.
