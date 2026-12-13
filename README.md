# PROJECT: COAL OPERATIONS — Ultra-Poly 3D Mining Simulator

A self-contained, mobile-compatible HTML5 + Three.js (r128) 3D coal mining and heavy equipment simulator.

## Quick Start
Requires Node.js 22 or newer.

```bash
npm install
npm run dev        # local dev server
npm run build      # type-check, then build to dist/
npm run typecheck  # type-check only
```

The live game is deployed to GitHub Pages at `/CMSG/` by `.github/workflows/deploy.yml` on every push to `main`. Three.js r128 loads from `cdn.jsdelivr.net`, so an internet connection is required.

## Fleet (12 Playable Units)
1. **EX-350 Excavator** — Tracked digger with live-solved 4-bar bucket linkage, 5-tooth sculpted curved bucket, and pin-to-pin 2-phase hydraulics.
2. **HT-60 Haul Truck** — 6-wheel off-highway coal hauler with manual or `AUTO HAUL [H]` prep-plant delivery loop.
3. **DZ-8 Bulldozer** — Tracked dozer with 16-segment contoured semi-U blade, push-arms, and twin vertical lift cylinders.
4. **WL-980 Wheel Loader** — Live-solved Z-bar bellcrank linkage and 7-tooth sculpted bucket for loading trucks or feeding `CRUSHER-01`.
5. **MG-160 Motor Grader** — A-frame drawbar, circle-drive, contoured moldboard; smooths wheel/track ruts back into compacted gravel.
6. **SS-75 Skid Steer** — Quick-attach `BUCKET ↔ FORKS [M]` toggle for digging or moving supply pallets.
7. **TH-120 Telehandler** — Telescoping boom forklift (`DRIVE ↔ BOOM [M]`, `FORK GRAB / DROP [F]`).
8. **BH-420 Backhoe Loader** — Switchable `FRONT ↔ REAR BOOM [M]` loader and trenching backhoe.
9. **LT-500 Lube Truck** — Mobile refueling and lubrication (`[R]` within 13m).
10. **MT-450 Mechanic Truck** — Knuckle-boom service crane (`DRIVE ↔ CRANE [M]`) and full field overhaul (`[R]` within 13m).
11. **DT-20 Dump Truck** — Tri-axle dump truck with `LOAD AT CRUSHER [L]` and `SPREAD GRAVEL [G]` road resurfacing.
12. **Walk Mode** — On-foot foreman inspection (`[SPACE]` to board nearest machine).

## Controls
- **Mobile / Touch:** Dual virtual joysticks (Left: Drive/Swing, Right: Boom/Hydraulics), single-finger canvas drag to orbit camera, two-finger pinch to zoom, bottom-center context action bar for `[M]` Boom/Attachment mode switching.
- **Desktop Keyboard:**
  - `W A S D` — Left Joystick (Drive / Steer / Swing)
  - `I J K L` or `Arrow Keys` — Right Joystick (Boom / Stick / Bucket / Hoist)
  - `M` — Toggle Boom / Attachment / Crane Mode
  - `Space` — Primary Action (Dig / Dump / Grade / Bed / Board)
  - `Q` / `E` — Orbit Camera | `C` — Cycle Camera (`ORBIT` / `CHASE` / `CAB`)
  - `F` — Fork Grab / Drop Pallet | `R` — Repair / Refuel Nearby
  - `L` — Load Gravel at Crusher | `G` — Spread Road Gravel | `H` — HT-60 Auto Haul
  - `U` — Unstuck & Re-Ground | `Tab` — SCADA 2D Tactical Map | `1`–`9`, `0` — Quick Unit Switch

## Project Layout
```
index.html                      Vite entry page
src/main.tsx                    Renders the React HUD, then starts the game
src/boot.ts                     Early error trap for the boot-error overlay
src/styles.css                  All styles
src/state/store.ts              Small store shared by the game loop and the React HUD
src/state/controller.ts         Handlers the game registers for the HUD buttons
src/state/input.ts              Joystick axes and held keys
src/ui/                         React components: HUD, joysticks, action bar, fleet, map, GLB and error overlays
src/game/bootstrap.ts           Imports the game modules in order and starts the loop
src/game/renderer.ts            Renderer, scene, lighting and HDR environment
src/game/materials.ts           Shared materials
src/game/terrain.ts             Deformable 280m valley, ruts and gravel maps
src/game/machines.ts            Ultra-poly parts, linkage solvers and two-phase hydraulics
src/game/environment.ts         Prep plant, crusher, trees, pallets and drop zones
src/game/fleet.ts               The 12 playable units and walk mode
src/game/terrainAdherence.ts    Ground alignment and collisions
src/game/particles.ts           Gravel and spark particles
src/game/actions.ts             Unit selection, modes, loading, delivery, GLB loader
src/game/input.ts               Canvas orbit, pinch zoom and keyboard controls
src/game/scada.ts               2D SCADA tactical map
src/game/simulation.ts          Main simulation step and render loop
src/game/types.ts               Shared types, including a discriminated Unit union
```

Gameplay code is unchanged from the single-file version. Only the structure and language changed, so the scene and HUD render the same as before.
