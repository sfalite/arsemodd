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
screen, then counts down and starts; 4 big maps (with houses) rotate every round. The ladder is Pistol, Revolver,
SMG, Shotgun, Assault Rifle, Sniper Rifle, RPG-7 (then the Knife as secondary).

- `config.ts`: every tunable number (kill limit, round time, min players, countdown, hp, speeds, crouch,
  gravity, jump, respawn, protection, ladder on/off). The sim and the client both import it.
- `weapons.ts`: the weapon list (damage, spread, magazine, reload, zoom...; order: pistol 0, revolver 1, smg 2,
  shotgun 3, rifle 4, sniper 5, rpg 6, knife 7; the knife is the last entry, `KNIFE_INDEX`; `LADDER_LENGTH` = 7),
  `ROCKET` (speed, life, blast radius, damage, selfScale, knock) and `weaponIndexFor(kills)`. A weapon with
  `rocket: true` fires a rocket instead of a hitscan ray.
- `maps.ts`: the four arenas (tile maps at 2 m per tile, merged collision `boxes`, `spawns` in metres).
  All maps live in the ONE physics world side by side, `MAP_SPACING` (200 m) apart (`ox = index * 200`), so
  colliders are never added or removed. A player's position in the state is a world position (subtract
  `ox`). `round.map` is the map being played, `round.next` the one after it. Maps are 120x120, 140x96, 152x88 and
  128x128 m. Tile kinds: 1 outer wall, 2 wall, 3 tower, 4 block, 5 crate, `HOUSE` (6, a house footprint, no collider of its own),
  `HWALL` (7, 2.7 m high, 0.3 m thick wall) and `ROOF` (8, a slab from y 2.7 to 3.0). A `Box` may have `y0` (bottom,
  default 0) so doors/windows are gaps under/over a wall piece. Houses are `HouseSpec {x, z, w, d, openings, props?}`
  in metres (multiples of 2); `OPENING` gives the door (1.7 m wide, 2.2 m high), window (1.4 m, sill 0.9, top 2.2) and
  garage (3.2 m, 2.5 m high). Build with `Grid.house/house4/house2z/house2x` (the last ones mirror a house), and
  `Grid.autoSpawns(7, 3)` for the spawn lattice. Run a flood fill (0.25 m cells) after changing a map: every spawn
  and every house floor must connect to the main region.
- `sim.ts`: the rules, a 3D world with Rapier (`@moddio/sim/rapier`, `@dimforge/rapier3d-deterministic-compat`).
  Players are capsules (the collider shrinks when crouching); walls and the floor are static colliders.
  Input is `move` (strafe, back), `yaw`, `pitch` and `buttons` (`fire`, `aim`, `jump`, `reload`, `sprint`,
  `crouch`, `primary`, `melee`). The weapon slot switch is edge-detected in the sim, so the client holds a
  slot wish for about 170 ms. Round phases are `'wait'` (`endsAt === 0`: waiting for players; `> 0`:
  countdown), `'play'` and `'over'`; nobody takes damage in `'wait'`. Shots are hitscan Rapier ray casts, except
  the RPG-7: its rockets are in `state.rockets` (position = pure function `rocketAt(r, tick)`, so no per-tick
  drift) and move in `stepRockets`, which ray casts each step and calls `explode`. An explosion is pushed to
  `state.blasts` (kept `BLAST_TICKS` = 30 ticks so slow clients still draw it), damages with falloff
  (`ROCKET.damage`, radius `ROCKET.radius`, blocked by cover, `selfScale` on the shooter), knocks bodies back
  and lets the shooter rocket-jump. A death by your own rocket gives no kill (`killedBy` is empty, the feed shows
  killer == victim). A hit
  is matched by the player's collider handle (`col` in state), NOT by `collider.parent()`, which returns a
  wrong body for static colliders after a snapshot restore. Keep it deterministic; bump `version` when the
  rules change.
- Units: metres and radians. Forward is `(-sin yaw, -cos yaw)`; turning right lowers yaw; pitch > 0 looks up.
  Player `y` is the body centre; the feet are `PLAYER_CENTER_Y` (0.9 m) below it in both stances.
- `client/`: three.js renderer (`npm/` holds `three` and Rapier). `main.ts` is the entry (input, camera, frame
  loop, shots, sounds, footsteps, damage indicator, HUD data); `themes.ts` the per-map look (sky, fog, weather,
  surfaces incl. `house`/`roof`/`indoor`, footstep surface); `world.ts` + `textures.ts` the arenas (procedural PBR
  textures: albedo, normal from a height field, and an ORM map; generators include `boards`; `smokePuff()` for FX); `guns.ts` the 3D weapon models (the sight `lenses` are hidden while aiming so the player can see through them;
  the revolver has a swing-out cylinder, the RPG a rocket group `mag` that is hidden while the tube is empty); `viewmodel.ts` the first-person hands
  and gun; `avatars.ts` other players; `fx.ts` tracers (each is removed when its tail reaches the target),
  decals, particles, rockets (pooled models with a flame and smoke trail), `explosion()` (fireball, shock ring,
  sparks, smoke, light, scorch decal, camera shake) and `backblast()`; `audio.ts` synthesized sounds (revolver, rpg,
  `explosion(dist, pan)`) and footsteps; `hud.ts` + `index.html` the UI (minimap per
  map, FPS, ping, kill feed, scoreboard, waiting/countdown screens, damage arcs and numbers); `servers.ts` the
  **Servers** panel (modd.io rooms via `pageRooms` / `switchRoom`); `settings.ts` saved options.
  HUD and sound events are read from `game.inspect().confirmed.state` (not interpolated: numbers in the
  interpolated state are blended, so never read lists or ticks from it); the 3D scene uses the interpolated
  `state` and the local player from `self`. The map on screen is chosen from the camera's x (`floor(x / 200)`).
  Rockets and blasts: your own come from the predicted state (so there is no lag), the others' from the confirmed one.
- The whole UI and every text in the code are in English.
- Touch: stick on the left half, drag to look on the right half, FIRE / AIM / JUMP buttons from `controls`
  and our own RELOAD / RUN / CROUCH / KNIFE buttons (`#tbtns`, placed just above the moddio ones so the row
  never covers the health and ammo).
- Input: the weapon slot keys use `e.code` (`Digit1`/`Digit2`/`KeyQ`), so they also work while Shift (run) is held.
  Mouse buttons are read from `e.buttons` (`syncMouseButtons`), so firing keeps working while aiming (both buttons held).
- `window.__arsemodd` has local-only test hooks (look, weapon, aim, reload, fake players, effects, cam, ensure,
  hurtFrom, number, fxActive, explode, rocketAt). They never touch the game state. Input is ignored while the pointer is not
  locked (or on touch), so scripted tests use a touch viewport.
- `moddio.json`: `"name"` stays `blank` and `"game"` stays as it is; only `"title"` was changed to Arsemodd.
