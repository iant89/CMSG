# MEMORY.md

Notepad shared between sessions. Referenced from [CLAUDE.md](CLAUDE.md).

**Rule:** anything Ian mentions that is a bug, works incorrectly, needs investigation, or should be enhanced gets an entry here. Update entries as work happens (status, done date, why, PR). Newest entries go at the top of their section. Dates are YYYY-MM-DD.

Types: `bug`, `wrong-behavior`, `investigate`, `enhancement`. Status: `open`, `in-progress`, `done`, `unverified` (fix merged or opened but not checked in a browser).

## Open and in progress

| Type | Item | Status | Opened | Done | Why / notes | PR |
|---|---|---|---|---|---|---|
| enhancement | Truck beds empty unless loaded; load looks like the real material, heaps where the bucket lands, slumps, drains from tailgate; shovel tamps heaps level; buckets show real material and fill level | done, unverified | 2026-12-13 | 2026-12-13 | New `src/sim/bedgrid.ts` (6x10 cell heightfield per HT-60/DT-20 body, kept in step with `Vehicle.load` by `syncBed`), `src/render/bedLoad.ts` (separate attachable vertex-coloured mesh). Shovel AI has a `tamp` phase when the heap stands >0.2 m over the walls. Checked with WebGL screenshots only. Other loaders (WL-980, SS-75, BH-420) get the bucket fill but not a bed grid. | |
| enhancement | Another 5-10x polygons and fine detail on all equipment | done, unverified | 2026-12-13 | 2026-12-13 | New close-up LOD level (~9-10x the near model) on medium/high only, within 15/30 m. Needs a real-device perf check. Truck bed load visuals were left to another thread. | #15 |
| enhancement | Terrain should look like its material: coal like coal, dirt like dirt, layered highwalls; more polygons; better textures | done, unverified | 2026-12-13 | 2026-12-13 | Per-pixel strata shader + CC0 Poly Haven textures; terrain tris ~2.7x on high (295k to 790k), 3 LOD rings. Needs real-device perf check, especially medium on phones. | #16 |
| wrong-behavior | Excavator bucket model faced away from the cab; bucket swung through the truck bed when dumping | done, unverified | 2026-12-13 | 2026-12-13 | Model: bucket shell spun 180 deg about the stick axis in `models.ts` (opening faces the cab, lip stays at the sim's tip; ram anchor moved to match). Sim: in `ai.ts` the shovel lifts the lip above the bed rim and heap (`clearHeight`, holding the swing until it is up, lip pulled in a little because reach drops with height) before swinging to the truck, and does the same leaving it (`swingBack`, bucket tilt held while climbing, `truckInReach` so a just-filled truck still counts). New `dump-clearance.test.ts`; 90-min haul still passes. Manual control (player moves the arm) is not constrained. WebGL screenshots only. | this PR |
| bug | Auto excavator stops after ~35 min, and at "Face exhausted"/mined out | done, unverified | 2026-12-13 | 2026-12-13 | Cause 1: in the dump phase the bucket could not curl to the dump angle when a truck was parked close/skewed, and the tip test was too strict, so it hung forever (swingTo had the same no-timeout issue). Cause 2: only 3 rows x 10 m were ever planned. Now: dump over the whole bed, raise the arm until it can tip, timeouts, 4 rows x 2 blocks joined by a north lane (waypoints), wall/wedge watchdog. Pit floor only spans z 5..50, so rows south of z=6 do not exist. Long-run test shovel-longrun.test.ts. Whole pit is mined out after ~110 sim-min. Truck jams (below) still stop the full haul cycle after ~45 min. | this PR |
| enhancement | Excavator dig area runs out after ~150 sim-min (5 strips, ~1850 m3), then trucks wait | open | 2026-12-13 | | Needs more planned faces (a second bench level, or the area the bay uses once the strips are done). | |
| wrong-behavior | Excavator tipped back and forth with the boom over the truck instead of centring over the bed | done, unverified | 2026-12-13 | 2026-12-13 | PR 13 fixed the dump hang; with trucks now standing square in the stance the bucket tips with median 0.2 m from bed centre (was 0.45), no back-and-forth, dump phase 12.6 s (was 18 s). | #17 |
| enhancement | Port pallets, crusher and GLB import from the old game | open | 2026-12-13 | | Skid steer forks and telehandler have no cargo until pallets exist. | |
| investigate | WebGPU never tested on a real device (only the WebGL fallback) | open | 2026-12-13 | | Sandbox software adapter fails. Ian to check on a phone/desktop. | |
| enhancement | Map: blocky past 4x zoom; double-click resets instead of zooming | open | 2026-12-13 | | Follow-ups to the pannable map. | #7 |
| unverified | Walk mode moved sideways relative to camera | unverified | 2026-12-13 | | Strafe fix made, not confirmed in a browser. | #4 |
| enhancement | Small haul truck (DT-20) should look like an articulated dump truck; big one (HT-60) like a rigid mine truck (777 class) | done, unverified | 2026-12-13 | 2026-12-13 | Ian sent reference photos. DT-20 now articulated (front unit yaws with steering), HT-60 has deck, stairway, cab left, canopy. No brand decals. | #10 |
| enhancement | 3.5x model detail plus LOD | done, unverified | 2026-12-13 | 2026-12-13 | Hi/lo model per machine, terrain 2x near camera. Near machines ~10x old tris; Ian said more is better. Needs real-device perf check. | #10 |
| enhancement | Realistic dozer/bucket digging | in-progress (other thread) | 2026-12-13 | | Dozer currently trenches and leaves pillars. | |
| enhancement | Coal plant graphics and underground feeder | in-progress (other thread) | 2026-12-13 | | Terrain is a heightfield, so underground needs a separate structure. | |
| enhancement | Haul truck auto start should check load and position | done, unverified | 2026-12-13 | 2026-12-13 | Auto mode resumes by load and position. | #7 |
| enhancement | Map not pannable | done | 2026-12-13 | 2026-12-13 | Pannable and zoomable map. | #7 |

## Done

| Type | Item | Opened | Done | Why / notes | PR |
|---|---|---|---|---|---|
| bug | Auto haul cycle stalls after ~16-20 loads; trucks jam at the loading spot | 2026-12-13 | 2026-12-13 | Root causes: load spot inside the previous row's trench, loaded and queued trucks sharing one road node, and the spoil dump burying its own road end (trucks then sat on "NO ROUTE" at the dump). Fixed by the loading bay (separate in-lane and exit lane, one truck backs in at a time) and by tipping beside the dump road. loading-bay.test.ts runs 150 sim-min: ~80 loads, no stall until the dig area is mined out. Sim only, not checked by Ian. | #17 |
| wrong-behavior | Loading bay: trucks should turn, queue, back in, and exit straight out of the pit | 2026-12-13 | 2026-12-13 | Excavator now works north-south strips facing south (steps back north, then moves a strip east), so trucks always stand on undug ground on its east side. Empty trucks run a westbound in-lane (z 42), stop turned at a queue point, back round a 9 m hook into the stance facing north; a second truck waits 18 m back. Loaded trucks drive straight north and turn east on the exit lane (z 33) to the ramp. Geometry in src/sim/bay.ts. Unverified on a real device. | #17 |
| wrong-behavior | Excavator should centre bucket over the truck bed before dumping | 2026-12-13 | 2026-12-13 | Dumps were landing off the bed. | #5 |
| bug | Excavator drove into its own dig hole; dumps must land in the truck | 2026-12-13 | 2026-12-13 | | #4 |
| bug | Tandem axle tyres touching (DT-20, LT-500, MT-450, MG-160) | 2026-12-13 | 2026-12-13 | Axles spaced apart in the detailed models. | #10 |
| bug | Haul truck front wheels wobble | 2026-12-13 | 2026-12-13 | Wheels now spin about the steered axle. | #6 |

## Notes to future sessions

- Excavator bucket model: `bucketShell` is modelled opening +y with the lip at +z; the excavator wraps it in `bucketFlip` (rotation.z = PI) so the opening faces the cab. Loader and backhoe buckets are unflipped. Dump heights in ai.ts: `dumpHeight` (4.4 above truck ground, the most the arm tips reliably) and `clearHeight` (travel height over the bed).

- Truck load distribution lives in `Vehicle.bed` (`src/sim/bedgrid.ts`); `Vehicle.load` stays the source of truth for totals and `syncBed` rescales the grid to match. Any new code that adds material to a hauler should call `bedDeposit` too. Body geometry for the grid is in `BED_SPECS` and must match the model in `src/render/models.ts`.
- Terrain colour comes from `src/render/terrainMaterial.ts` (TSL). Per-vertex attributes `geoA`/`geoB` carry the 7 stratum tops; `TerrainView` remembers original tops after digging (sim collapses them). Texture channels: R rock, G dirt, B coal, A grass; sources and the packing script are in `public/textures/terrain/SOURCES.md`. Only use CC0 textures.
- Before/after screenshots: dig a box east of the pit (x 38..62, z -2..22) down to the coal with `excavateColumn` in the page, then place the camera; the start pit has no tall walls.
- Loading bay (PR #17): `src/sim/bay.ts` holds the pure geometry (stance, in-lane z 42, exit lane z 33, hook, exit turn). Truck states `bayIn` -> `bayQueue` -> `bayReverse` -> `loading` -> `toDump` (exit path joined to the road). The excavator sets `release` before moving to a new strip so the loaded truck leaves first, and `done` when every face is dug. Strip x positions and station z range live in ai.ts (`STRIP_X`, `STATION_Z0/Z1`); the bay needs ~14 m east of the stance for the exit turn, so strips cannot go further east than x -34.
- Spoil dump: trucks pull past the road end and back round to tip beside the road (`tipFwd`/`tipReverse`); tipping at the road end buries it and routes then report NO ROUTE.

- Shovel planning (`src/sim/ai.ts`): `BLOCK_X0`, `ROW_Z`, `LANE_Z`, `nextStation` return waypoint plans; `ai.skip` drops failed plans. Terrain check: the coal floor is x -75..-20, z 5..50 (rim/ramp elsewhere, walls south of z~2). To probe long runs, stand in for trucks by teleporting one onto `loadSpot()` (see shovel-longrun.test.ts).

- Ian merges PRs himself; do not merge.
- Models: `src/render/kit.ts` merges parts per material and has a `Ram` helper that keeps hydraulic rams attached each frame. Every machine builder takes `hi` and is built twice for LOD; LOD distances live in `QUALITY` in `view.ts`.
- Models have three detail levels (`Lod` 0/1/2 in `kit.ts`). Close-up (2) parts live in `src/render/detail.ts`; add them inside `if (k.ultra)` blocks. Builds are deterministic and `withSharedGeometry` reuses merged geometry by kit order, so never make a kit's parts depend on per-vehicle state. Don't dispose shared vehicle geometry.
- Thread/session model preferences and review process are kept in the coordinator's project memory, not in this repo.
- `docs/KNOWN_ISSUES.md` holds the technical detail behind several entries above; keep the two consistent.
- Ian's spoken reports are often about how it feels on a phone. Prefer verifying with `?renderer=webgl` screenshots, and say plainly when something is not verified.
