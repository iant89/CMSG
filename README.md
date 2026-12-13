# PROJECT: COAL OPERATIONS — Ultra-Poly 3D Mining Simulator

A self-contained, mobile-compatible HTML5 + Three.js (r128) 3D coal mining and heavy equipment simulator.

## Quick Start
1. Extract this ZIP archive.
2. Open `coal_operations_vertical_slice.html` in any modern desktop or mobile browser (Chrome, Edge, Firefox, Safari / iOS Safari).
   - *Note:* Requires an internet connection on first load to fetch Three.js r128 from `cdn.jsdelivr.net`.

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
index.html                  Page markup (HUD, modals, script/style includes)
css/styles.css              All styles
js/boot.js                  Early boot/runtime error trap (loads before Three.js)
js/game/01-renderer.js      Renderer, scene, lighting, HDR environment
js/game/02-materials.js     Shared materials and geometry cache
js/game/03-terrain.js       Deformable 280m valley, rutting and gravel maps
js/game/04-machine-factories.js  Ultra-poly parts, linkages, hydraulics, buckets
js/game/05-environment.js   Prep plant, crusher, trees, pallets, drop zones
js/game/06-fleet.js         The 12 playable units and walk mode
js/game/07-terrain-adherence.js  Ground alignment and collisions
js/game/08-particles.js     Gravel and spark particles
js/game/09-ui.js            HUD, action bar, fleet drawer, GLB loader
js/game/10-input.js         Joysticks, canvas orbit/pinch, keyboard
js/game/11-scada-map.js     2D SCADA tactical map
js/game/12-simulation.js    Main simulation step and render loop
```

The game scripts are plain (non-module) scripts loaded in numeric order from `index.html`. They share top-level bindings, so the load order matters: keep the numeric prefixes. Open `index.html` directly in a browser, or serve the folder with any static server (for example `python3 -m http.server`). Three.js r128 is still loaded from `cdn.jsdelivr.net`.
