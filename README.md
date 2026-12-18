# Arsemodd

A first-person 3D shooter for [modd.io](https://www.modd.io), inspired by Roblox's Arsenal.

**Current mode: FFA (free for all).** Kill the other players. A round ends when someone reaches
30 kills or after 5 minutes, and **whoever has the most kills wins**. A 10 s intermission shows the
winner and the final standings, then a new round starts with everyone reset.

Like in Arsenal, **every kill swaps your weapon** for the next one on the ladder:
Pistol → SMG → Shotgun → Assault Rifle → Sniper Rifle → Knife (and back to the Pistol).

## Controls

| | Desktop | Phone / tablet |
|---|---|---|
| Move | `W A S D` | stick on the left half of the screen |
| Look (yaw + pitch) | mouse (click the game once to capture it) | drag on the right half |
| Fire | left click or `F` | **FIRE** button |
| Aim down sights | right click or `V` | **AIM** button |
| Jump | `Space` | **JUMP** button |
| Reload | `R` | **RELOAD** button |
| Scoreboard | hold `Tab` | – |
| Server list | `B` or the **Servers** button | the **Servers** button |
| Free the mouse / pause menu | `Esc` | – |

The pause menu also has mouse sensitivity, field of view, volume, shadows and view-bob settings
(saved in the browser when it allows it).

## What is in the game

- **True 3D**: look up and down and jump (about 1.3 m: enough to hop onto the low crates, not onto
  blocks or towers). The arena is a 36 × 36 tile map (`map.ts`, 2 m per tile) built from merged boxes.
- **Physics with Rapier 3D** (`@dimforge/rapier3d-deterministic-compat`, through `@moddio/sim/rapier`):
  every player is a capsule, the arena is static colliders, shots are Rapier ray casts.
  Everything runs in the deterministic sim, so rollback and late joiners stay in sync.
- **6 weapons, all modelled in 3D** (`client/guns.ts`) and shown both as a first-person view model and
  in the hands of other players. Each has its own damage, headshot multiplier, fire rate, spread,
  magazine, reload time, range, move speed and zoom (`weapons.ts`).
  - **Reload** (key `R`, automatic when the magazine is empty) with a per-weapon animation: magazine
    swap, shotgun pump, sniper bolt.
  - **Aim** (right click) zooms, tightens the spread, slows you down and brings the sights to the
    centre of the screen. The Sniper Rifle aims through a full-screen scope.
  - Recoil, muzzle flash, tracers, bullet-hole decals, sparks and dust, hit markers, headshot bonus.
- **Graphics**: sky shader with clouds and sun, image-based lighting, a shadow-casting sun, baked-look
  ambient occlusion, fog, procedural textures with bump maps, ACES tone mapping.
- **UI**: health and kills, weapon and ammo with a ladder progress bar, reload bar, dynamic crosshair,
  rotating **minimap**, live kill feed, top-players list, round timer, death screen with the killer's
  name, round-over screen, Tab scoreboard, toasts.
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

## Repository layout

| Path | What it is |
|---|---|
| `config.ts` | Every tunable number (kill limit, round time, hp, speed, gravity, jump, respawn, protection, ladder on/off). |
| `weapons.ts` | The weapon list and `weaponIndexFor(kills)`. |
| `map.ts` | The arena (tile map, merged collision boxes, spawn points). |
| `sim.ts` | The deterministic rules (Rapier 3D). Bump `version` when the rules change. |
| `server.ts`, `moddio.json` | Platform glue. Keep `"name"` and `"game"` in `moddio.json` as they are. |
| `client/main.ts` | Entry point: renderer, input, camera, HUD feed, test hooks. |
| `client/world.ts`, `textures.ts` | The arena scene: sky, lights, materials, procedural textures. |
| `client/guns.ts`, `viewmodel.ts`, `avatars.ts` | 3D weapons, first-person hands and gun, other players. |
| `client/fx.ts`, `audio.ts` | Tracers, decals, particles, muzzle flashes, sounds. |
| `client/hud.ts`, `servers.ts`, `settings.ts`, `index.html` | The UI. |
| `npm/` | The game's npm packages: `three` and Rapier. Run `npm install` inside `npm/` (or `npx moddio add`) after cloning. |

## Running it

```sh
cd npm && npm install && cd ..   # once: fetches three.js and Rapier
npx moddio dev                   # local server, open the printed URL (two tabs = two players)
npx moddio test                  # determinism check and rules
```

The browser console has a small `window.__arsemodd` object with test hooks (turn the camera, preview
weapons, spawn fake players). It only changes what is drawn locally, never the game state.
