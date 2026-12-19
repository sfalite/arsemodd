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
or time limit), and every kill moves the player to the next primary weapon of the ladder. Everyone also
carries a knife (secondary weapon). Players look up and down, jump, run, crouch and aim down sights;
guns have magazines and reloads. The game waits for `MIN_PLAYERS` (2) with a "Waiting for Players..."
screen, then counts down and starts; 4 maps rotate every round.

- `config.ts`: every tunable number (kill limit, round time, min players, countdown, hp, speeds, crouch,
  gravity, jump, respawn, protection, ladder on/off). The sim and the client both import it.
- `weapons.ts`: the weapon list (damage, spread, magazine, reload, zoom...; the knife is the last entry,
  `KNIFE_INDEX`) and `weaponIndexFor(kills)` (ladder of the first `LADDER_LENGTH` guns).
- `maps.ts`: the four arenas (tile maps at 2 m per tile, merged collision `boxes`, `spawns` in metres).
  All maps live in the ONE physics world side by side, `MAP_SPACING` (130 m) apart (`ox = index * 130`), so
  colliders are never added or removed. A player's position in the state is a world position (subtract
  `ox`). `round.map` is the map being played, `round.next` the one after it.
- `sim.ts`: the rules, a 3D world with Rapier (`@moddio/sim/rapier`, `@dimforge/rapier3d-deterministic-compat`).
  Players are capsules (the collider shrinks when crouching); walls and the floor are static colliders.
  Input is `move` (strafe, back), `yaw`, `pitch` and `buttons` (`fire`, `aim`, `jump`, `reload`, `sprint`,
  `crouch`, `primary`, `melee`). The weapon slot switch is edge-detected in the sim, so the client holds a
  slot wish for about 170 ms. Round phases are `'wait'` (`endsAt === 0`: waiting for players; `> 0`:
  countdown), `'play'` and `'over'`; nobody takes damage in `'wait'`. Shots are hitscan Rapier ray casts. A hit
  is matched by the player's collider handle (`col` in state), NOT by `collider.parent()`, which returns a
  wrong body for static colliders after a snapshot restore. Keep it deterministic; bump `version` when the
  rules change.
- Units: metres and radians. Forward is `(-sin yaw, -cos yaw)`; turning right lowers yaw; pitch > 0 looks up.
  Player `y` is the body centre; the feet are `PLAYER_CENTER_Y` (0.9 m) below it in both stances.
- `client/`: three.js renderer (`npm/` holds `three` and Rapier). `main.ts` is the entry (input, camera, frame
  loop, shots, sounds, footsteps, damage indicator, HUD data); `themes.ts` the per-map look (sky, fog, weather,
  surfaces, footstep surface); `world.ts` + `textures.ts` the arenas (procedural PBR textures: albedo, normal
  from a height field, and an ORM map); `guns.ts` the 3D weapon models; `viewmodel.ts` the first-person hands
  and gun; `avatars.ts` other players; `fx.ts` tracers (each is removed when its tail reaches the target),
  decals, particles; `audio.ts` synthesized sounds and footsteps; `hud.ts` + `index.html` the UI (minimap per
  map, FPS, ping, kill feed, scoreboard, waiting/countdown screens, damage arcs and numbers); `servers.ts` the
  **Servers** panel (modd.io rooms via `pageRooms` / `switchRoom`); `settings.ts` saved options.
  HUD and sound events are read from `game.inspect().confirmed.state` (not interpolated: numbers in the
  interpolated state are blended, so never read lists or ticks from it); the 3D scene uses the interpolated
  `state` and the local player from `self`. The map on screen is chosen from the camera's x (`floor(x / 130)`).
- The whole UI and every text in the code are in English.
- Touch: stick on the left half, drag to look on the right half, FIRE / AIM / JUMP buttons from `controls`
  and our own RELOAD / RUN / CROUCH / KNIFE buttons (`#tbtns`, placed just above the moddio ones so the row
  never covers the health and ammo).
- `window.__arsemodd` has local-only test hooks (look, weapon, aim, reload, fake players, effects, cam, ensure,
  hurtFrom, number, fxActive). They never touch the game state. Input is ignored while the pointer is not
  locked (or on touch), so scripted tests use a touch viewport.
- `moddio.json`: `"name"` stays `blank` and `"game"` stays as it is; only `"title"` was changed to Arsemodd.
