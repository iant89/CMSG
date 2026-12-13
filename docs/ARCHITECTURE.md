# Architecture

The game is split into a **pure simulation** (`src/sim`, no DOM or GPU dependencies, fully unit tested in Node) and a **presentation layer** (`src/render`, `src/ui`, `src/input`, `src/game`). The simulation never imports Three.js; the renderer only reads simulation state.

```
 input (touch / kbd / mouse / pad) ──► GameController ──► World.step(dt)
                                           │                  │
                                           ▼                  ▼
                                      GameView (Three)   Terrain, Roads, Weather,
                                      TerrainView        Vehicles, AI, Stats
                                      Particles          ▲
                                           ▲             │
                                           └── reads ────┘      React HUD polls snapshots (150 ms)
```

## Simulation (`src/sim`)

| Module | Responsibility |
| --- | --- |
| `materials.ts` | 10 materials with density, hardness, moisture, friction, cohesion, class; stratigraphic layer order; volume bookkeeping (`Volumes`). |
| `terrain.ts` | **Layered heightfield.** Each vertex owns a column of 8 layers (limestone, coal, shale, sandstone, clay, weathered soil, topsoil, spoil). `excavateColumn/Disc` remove material from the top down and return *what* was removed; `deposit` builds spoil piles; `gradeTo` cuts/fills. Wetness, road flags and per-cell spoil material live here. Chunk dirty tracking drives mesh rebuilds. |
| `generate.ts` | Deterministic world: regional dip, seam thickness variation, a normal fault (1.8 m throw), soil veneer, the existing benched strip pit, graded roads, pads, tree placement. |
| `roads.ts` | Road graph (nodes, directed/undirected edges with dense designed-elevation polylines), A* routing, blocked-edge detection from terrain changes. |
| `solar.ts` | NOAA solar position from latitude, longitude, date, time and axial tilt; day length; twilight/daylight factor. |
| `weather.ts` | Markov weather fronts blended into cloud, precipitation, fog, wind, temperature, snow cover, lightning; wetness rates. |
| `vehicles.ts` | 11-machine catalogue, drive dynamics (power, traction, grade, braking, steering, fuel, wear), arm kinematics with inverse kinematics, shared bucket dig/dump. |
| `earthwork.ts` | **Tool–soil interaction** shared by every machine: `bladePass` (straight cutting edge of real width: strike-off at edge height, fill dips, shove the rest forward along the blade normal, blade face acts as a wall for slope relaxation) and `bucketCut` (swept teeth strip). Area-coverage weights keep sub-cell tools volume-correct. Also blade offsets shared with the renderer. |
| `controls.ts` | Maps player input to each machine type (implements: blade, loader, grader, service trucks, bed tipping). |
| `ai.ts` | Haul-truck state machine with pure-pursuit road following, right-hand lanes, traffic/deadlock handling, route re-planning; shovel operator (IK dig → lift → swing → dump). |
| `world.ts` | Ties everything together, steps in fixed sub-steps, player character, fleet start layout. |
| `save.ts` | Versioned save (v1). Terrain is stored as a delta against the regenerated baseline. |

### Key design decisions

- **Terrain = layered columns, not voxels or a mesh edit.** This gives real material identity, cheap collision (`heightAt`), and compact persistence, at the cost of no overhangs/caves. Underground workings will need a separate volumetric structure (see roadmap).
- **Material conservation.** Bank volume is conserved from dig → bucket → truck → deposit; tests assert it.
- **Sim/render separation** keeps the simulation testable headless and lets a future worker run it off the main thread.

## Rendering (`src/render`)

- `three/webgpu` `WebGPURenderer`. `checkWebGPU()` runs before start; without WebGPU the UI shows a compatibility message and offers an explicit WebGL 2 fallback (same renderer class, `forceWebGL`).
- `TerrainView`: 32×32-cell chunks, vertex-coloured by surface material (+noise, roads, wetness, snow), rebuilt only when dirty.
- `models.ts`: procedural low-poly models for all 11 machines, articulated from simulation joint state.
- `view.ts`: sky/sun/moon/stars from the solar model, fog from visibility, rain/snow, instanced trees, camera rig, quality presets.
- `particles.ts`: pooled CPU particles (dust, debris, exhaust) driven by wind.

## UI / input

React renders the HUD, management sheet (Mine, Fleet, Map, Menu) and touch controls. The sim runs outside React; the HUD polls a snapshot. Input sources are merged by `InputManager`.
