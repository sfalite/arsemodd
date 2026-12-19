# Arsemodd

A first-person 3D shooter for [modd.io](https://www.modd.io), inspired by Roblox's Arsenal.

**Current mode: FFA (free for all).** Kill the other players. A round ends when someone reaches
30 kills or after 5 minutes, and **whoever has the most kills wins**. A 10 s intermission shows the
winner and the final standings, then the next round starts on the **next map** with everyone reset.

**The game waits for people.** With fewer than 2 players the screen says **"Waiting for Players..."**
(you can still move, shoot and warm up, but nobody can be hurt). When the second player joins, a 5 s
countdown starts and the round begins. If players leave and only one is left, the game goes back to waiting.

Like in Arsenal, **every kill swaps your primary weapon** for the next one on the ladder:
Pistol → SMG → Shotgun → Assault Rifle → Sniper Rifle (and back to the Pistol).
Everybody also carries a **Knife as the secondary weapon** (`2` / `Q`).

## Controls

| | Desktop | Phone / tablet |
|---|---|---|
| Move | `W A S D` | stick on the left half of the screen |
| Run | hold `Shift` | **RUN** button (on/off) |
| Crouch | hold `Ctrl` (or `C`) | **CROUCH** button (on/off) |
| Look (yaw + pitch) | mouse (click the game once to capture it) | drag on the right half |
| Fire | left click or `F` | **FIRE** button |
| Aim down sights | right click or `V` | **AIM** button |
| Jump | `Space` | **JUMP** button |
| Reload | `R` | **RELOAD** button |
| Primary / knife | `1` / `2`, `Q` toggles, mouse wheel | **KNIFE** button |
| Scoreboard | hold `Tab` | – |
| Server list | `B` or the **Servers** button | the **Servers** button |
| Free the mouse / pause menu | `Esc` | – |

Browsers keep `Ctrl+W`, `Ctrl+T` and `Ctrl+N` for themselves, so `C` also crouches.
The pause menu also has mouse sensitivity, field of view, volume, shadows and view-bob settings
(saved in the browser when it allows it).

## What is in the game

- **4 maps** that rotate every round (all of them are in the one physics world, side by side, so the
  sim never adds or removes colliders; the client shows the one being played):

  | Map | Size | Look |
  |---|---|---|
  | Foundry | 72 × 72 m | brick and containers under a clear sky |
  | Dust Yard | 80 × 56 m | desert, sandstone, wind-blown dust |
  | Neon Docks | 88 × 52 m | night, wet asphalt, rain, neon lights |
  | Frostbite | 80 × 80 m | snow, frost-covered concrete, falling snow |

  Each map has its own sky, fog, lighting, weather, textures, footstep sounds and minimap colours
  (`client/themes.ts`). Low crates can be jumped onto; blocks and towers are reached by crate steps.
- **PBR materials everywhere**: floors, walls, towers, crates and every weapon use albedo + normal +
  ambient occlusion / roughness / metalness maps. They are generated in code when the page loads
  (`client/textures.ts`), so no image files are shipped. Image-based lighting per map, a
  shadow-casting sun, ambient occlusion on the level geometry, fog and ACES tone mapping.
- **True 3D**: look up and down, jump, run and crouch. Running is 45 % faster, crouching halves the
  speed, shrinks your hitbox and steadies your aim.
- **Physics with Rapier 3D** (`@dimforge/rapier3d-deterministic-compat`, through `@moddio/sim/rapier`):
  every player is a capsule, the arenas are static colliders, shots are Rapier ray casts.
  Everything runs in the deterministic sim, so rollback and late joiners stay in sync.
- **6 weapons, all modelled in 3D** (`client/guns.ts`) with detailed parts (rails, sights, magazines,
  stocks, a walnut-and-steel shotgun, a blade with a fuller on the knife) and shown both as a
  first-person view model and in the hands of other players. Each has its own damage, headshot
  multiplier, fire rate, spread, magazine, reload time, range, move speed and zoom (`weapons.ts`).
  - **Reload** (key `R`, automatic when the magazine is empty) with a per-weapon animation.
  - **Aim** zooms, tightens the spread, slows you down and brings the sights to the centre of the
    screen. The Sniper Rifle aims through a full-screen scope.
  - **Knife**: 55 damage, 2.4 m reach, fast, and you move faster with it.
  - Recoil, muzzle flash, tracers, bullet-hole decals, sparks and dust, hit markers, headshot bonus.
    Tracers fly to the point that was hit and are gone when they get there.
- **Footsteps** that depend on what you walk on (concrete, metal, wood, sand, snow, wet asphalt),
  louder when running and softer when crouching. Other players are heard in the right direction and
  at the right distance.
- **Damage indicator**: a red arc around the crosshair points to whoever is hurting you, and floating
  numbers show the damage you deal (orange for headshots, red for a kill).
- **UI**: health and kills, weapon and ammo with a ladder progress bar, weapon slots, stance, reload
  bar, dynamic crosshair, rotating **minimap** (drawn per map), live kill feed, top-players list,
  round timer, death screen with the killer's name, round-over screen with the next map, Tab
  scoreboard, toasts.
- **Top-left corner, next to the minimap**: the **Servers** button (lists modd.io rooms by region and
  lets you join one or start a new one), an **FPS** counter and a **Ping** (ms) readout.
- **Sounds** are synthesised with WebAudio, so no audio files are shipped.

## How it works

- Shots are instant (hitscan): a Rapier ray leaves the player's eyes along where they look, stops at
  the first wall and hits the first player in the way. Headshots are detected by hit height.
- Respawning takes 3 s, at the spawn point farthest from the living players, with 2 s of protection
  (protection ends when you fire).
- Damage from several shots in the same tick is applied together, so the lowest player id does not win every tie.
- Round tie-break: most kills, then fewest deaths. If still equal, all tied players win.
  A round with no kills has no winner.
- The first time a map is shown the client builds its textures (a short "Building arena" screen);
  the next map is prepared during the intermission.

## Repository layout

| Path | What it is |
|---|---|
| `config.ts` | Every tunable number (kill limit, round time, minimum players, countdown, hp, speeds, crouch, gravity, jump, respawn, protection, ladder on/off). |
| `weapons.ts` | The weapon list (the knife is the last entry) and `weaponIndexFor(kills)`. |
| `maps.ts` | The four arenas (tile maps, merged collision boxes, spawn points) and where each one sits in the world. |
| `sim.ts` | The deterministic rules (Rapier 3D). Bump `version` when the rules change. |
| `server.ts`, `moddio.json` | Platform glue. Keep `"name"` and `"game"` in `moddio.json` as they are. |
| `client/main.ts` | Entry point: renderer, input, camera, HUD feed, footsteps, damage tracking, test hooks. |
| `client/world.ts`, `themes.ts`, `textures.ts` | The arenas: sky, weather, lights, per-map themes, procedural PBR textures. |
| `client/guns.ts`, `viewmodel.ts`, `avatars.ts` | 3D weapons, first-person hands and gun, other players. |
| `client/fx.ts`, `audio.ts` | Tracers, decals, particles, muzzle flashes, sounds and footsteps. |
| `client/hud.ts`, `servers.ts`, `settings.ts`, `index.html` | The UI. |
| `npm/` | The game's npm packages: `three` and Rapier. Run `npm install` inside `npm/` after cloning. |

## Running it

```sh
cd npm && npm install && cd ..   # once: fetches three.js and Rapier
npx moddio dev                   # local server, open the printed URL (two tabs = two players)
npx moddio test                  # determinism check and rules
```

Open two tabs to leave the waiting screen. The browser console has a small `window.__arsemodd`
object with test hooks (turn the camera, preview weapons and maps, spawn fake players, show damage
indicators). It only changes what is drawn locally, never the game state.
