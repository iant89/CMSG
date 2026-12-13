# Coal Operations

A browser-based, mobile-first 3D coal mining simulation. You inherit your grandfather's strip mine: dig real, layered terrain, load haul trucks, and keep the autonomous haul cycle running.

The design is in [docs/SRS.md](docs/SRS.md). What is and is not built yet is in [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md).

## Run

Requires Node.js 22+.

```bash
npm install
npm run dev        # dev server
npm test           # simulation tests (vitest)
npm run build      # type-check and production build to dist/
```

`?renderer=webgl` in the URL forces the WebGL 2 compatibility backend (useful for headless testing).

Deployed to GitHub Pages at `/CMSG/` by `.github/workflows/deploy.yml` on pushes to `main`.

## Playing

- On foot: left stick / WASD to move, drag the view (or mouse) to look, Shift run, Space jump, X crouch, V first/third person.
- `E` (ENTER button) boards the nearest machine; EXIT leaves it.
- Excavator (EX-350), `DIG` mode: left stick swings the house and works the stick, right stick works the bucket and boom (keys: A/D swing, W/S stick, J/L bucket, I/K boom). Switch to `DRIVE` with `M` to move the tracks. Dig coal or overburden, then curl the bucket open over a truck bed to load it.
- Haul trucks (HT-60) and the excavator run on their own when set to AUTO (Fleet panel). Take control of any machine from the Fleet panel.
- Other machines: DZ-8 dozer (lower blade and push), WL-980 loader (scoop and load trucks), MG-160 grader (levels and recompacts roads), DT-20 dump truck (tip bed, `SPREAD` gravel), LT-500 lube truck (hold ACTION to refuel nearby units), MT-450 mechanic truck (hold ACTION to repair), BH-420 backhoe (`FRONT`/`REAR`), SS-75 skid steer, TH-120 telehandler.
- Menu: time speed, weather override, graphics quality, left-handed layout, control size, save and load. The game autosaves every minute and when the tab is hidden.

## Layout

```
src/sim/      Pure simulation (no rendering): terrain, geology, roads, weather, sun, vehicles, AI, save
src/render/   Three.js (WebGPU renderer): terrain chunks, machine models, sky, particles
src/input/    Touch, keyboard, mouse, gamepad
src/game/     Controller (frame loop), settings
src/ui/       React HUD, panels, touch controls
docs/         SRS, architecture, roadmap, status, known issues
```
