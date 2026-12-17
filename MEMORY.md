# MEMORY.md

Notepad shared between sessions. Referenced from [CLAUDE.md](CLAUDE.md).

**Rule:** anything Ian mentions that is a bug, works incorrectly, needs investigation, or should be enhanced gets an entry here. Update entries as work happens (status, done date, why, PR). Newest entries go at the top of their section. Dates are YYYY-MM-DD.

Types: `bug`, `wrong-behavior`, `investigate`, `enhancement`. Status: `open`, `in-progress`, `done`, `unverified` (fix merged or opened but not checked in a browser).

## Open and in progress

| Type | Item | Status | Opened | Done | Why / notes | PR |
|---|---|---|---|---|---|---|
| enhancement | Equipment looks horrible until you are right on top of it, then snaps to the high-quality model (LOD pop) | done, unverified | 2026-12-13 | 2026-12-17 | On low (phone default) the near model only started inside 35 m, so normal camera distances showed the blocky far model. Near-model distances now 80 / 140 / 240 m (low / medium / high); far model rounder (cylinder/sphere segments n/1.6 instead of n/2.6; excavator far model ~8.8k tris vs near ~16.8k). Headless WebGL shots only, no phone perf check. Far model is still box-based (no rounded panels, no glass); a true mid tier or cross-fade is not done. Ian's other points in the same message (bucket facing, dump arc through bed, plant conveyor belts) are separate threads. | #18 |
| enhancement | Reject belts to a huge silo; DT-20 ("lizard truck") drives under and auto-fills, hauls down into a valley and tips; dozers spread so the valley slowly fills | done, unverified | 2026-12-13 | 2026-12-17 | Read as plant reject/refuse (not clean coal). Reject belts from the refuse bin over a transfer tower to a 900 t silo over a drive-through lane NE of the plant; DT-20 queues, creeps under the chute in three stops, waits for the dozer to clear, turns at the top of the valley and backs down to tip at the fill face; DZ-8 spreads loose rejects in lifts (6.5/4/1.5 m below rim). Fill rate is limited by reject production (~22 loads in 90 min). WebGL screenshots only. | this PR |
| enhancement | Truck beds empty unless loaded; load looks like the real material, heaps where the bucket lands, slumps, drains from tailgate; shovel tamps heaps level; buckets show real material and fill level | done, unverified | 2026-12-13 | 2026-12-13 | New `src/sim/bedgrid.ts` (6x10 cell heightfield per HT-60/DT-20 body, kept in step with `Vehicle.load` by `syncBed`), `src/render/bedLoad.ts` (separate attachable vertex-coloured mesh). Shovel AI has a `tamp` phase when the heap stands >0.2 m over the walls. Checked with WebGL screenshots only. Other loaders (WL-980, SS-75, BH-420) get the bucket fill but not a bed grid. | |
| enhancement | Another 5-10x polygons and fine detail on all equipment | done, unverified | 2026-12-13 | 2026-12-13 | New close-up LOD level (~9-10x the near model) on medium/high only, within 15/30 m. Needs a real-device perf check. Truck bed load visuals were left to another thread. | #15 |
| enhancement | Terrain should look like its material: coal like coal, dirt like dirt, layered highwalls; more polygons; better textures | done, unverified | 2026-12-13 | 2026-12-13 | Per-pixel strata shader + CC0 Poly Haven textures; terrain tris ~2.7x on high (295k to 790k), 3 LOD rings. Needs real-device perf check, especially medium on phones. | #16 |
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

- Truck load distribution lives in `Vehicle.bed` (`src/sim/bedgrid.ts`); `Vehicle.load` stays the source of truth for totals and `syncBed` rescales the grid to match. Any new code that adds material to a hauler should call `bedDeposit` too. Body geometry for the grid is in `BED_SPECS` and must match the model in `src/render/models.ts`.
- Terrain colour comes from `src/render/terrainMaterial.ts` (TSL). Per-vertex attributes `geoA`/`geoB` carry the 7 stratum tops; `TerrainView` remembers original tops after digging (sim collapses them). Texture channels: R rock, G dirt, B coal, A grass; sources and the packing script are in `public/textures/terrain/SOURCES.md`. Only use CC0 textures.
- Before/after screenshots: dig a box east of the pit (x 38..62, z -2..22) down to the coal with `excavateColumn` in the page, then place the camera; the start pit has no tall walls.
- Loading bay (PR #17): `src/sim/bay.ts` holds the pure geometry (stance, in-lane z 42, exit lane z 33, hook, exit turn). Truck states `bayIn` -> `bayQueue` -> `bayReverse` -> `loading` -> `toDump` (exit path joined to the road). The excavator sets `release` before moving to a new strip so the loaded truck leaves first, and `done` when every face is dug. Strip x positions and station z range live in ai.ts (`STRIP_X`, `STATION_Z0/Z1`); the bay needs ~14 m east of the stance for the exit turn, so strips cannot go further east than x -34.
- Spoil dump: trucks pull past the road end and back round to tip beside the road (`tipFwd`/`tipReverse`); tipping at the road end buries it and routes then report NO ROUTE.

- Shovel planning (`src/sim/ai.ts`): `BLOCK_X0`, `ROW_Z`, `LANE_Z`, `nextStation` return waypoint plans; `ai.skip` drops failed plans. Terrain check: the coal floor is x -75..-20, z 5..50 (rim/ramp elsewhere, walls south of z~2). To probe long runs, stand in for trucks by teleporting one onto `loadSpot()` (see shovel-longrun.test.ts).

- Reject silo and valley fill: belt/silo state in `src/sim/plant.ts` (`rejectBelt`, `siloT`, `drawSilo`, `siloGate` reset each substep in `world.ts`). Valley geometry and fill status in `src/sim/valleyGeom.ts` (no AI imports, avoids a generate->ai cycle); truck (`job: "reject"`) and dozer (`job: "dozer"`) AI in `src/sim/valley.ts`. Valley axis coords: d down-valley from the head, s to the right. Fill status is read from the terrain each time (no stored state). dt1 and dz1 start in auto at the valley. Render in `src/render/rejectView.ts`.
- Loose dumped rock (spoil layer > 5 cm) now settles at repose 0.75 instead of 3.0 (`reposeSlope` in terrain.ts), otherwise tipped rejects stood as spikes.
- `relaxBed` skips settled beds (`settled` flag); call sites that change a bed must clear it (bedDeposit/bedDrain/tampBed do). Slumping has a 1 cm dead band (`SLUMP_EPS`) so heaps really come to rest; without it beds trickled forever and were the top cost in the sim. CI runners are ~1.5x slower than the sandbox: give any test that runs more than a few sim-minutes an explicit timeout.
- HT-60 arrival at STOCK now brakes near the route end; it used to overshoot onto the silo loop.

- Ian merges PRs himself; do not merge.
- Models: `src/render/kit.ts` merges parts per material and has a `Ram` helper that keeps hydraulic rams attached each frame. Every machine builder takes `hi` and is built twice for LOD; LOD distances live in `QUALITY` in `view.ts` (`vehicleLod` = near model, `vehicleUltra` = close-up).
- Models have three detail levels (`Lod` 0/1/2 in `kit.ts`). Close-up (2) parts live in `src/render/detail.ts`; add them inside `if (k.ultra)` blocks. Builds are deterministic and `withSharedGeometry` reuses merged geometry by kit order, so never make a kit's parts depend on per-vehicle state. Don't dispose shared vehicle geometry.
- Thread/session model preferences and review process are kept in the coordinator's project memory, not in this repo.
- `docs/KNOWN_ISSUES.md` holds the technical detail behind several entries above; keep the two consistent.
- Ian's spoken reports are often about how it feels on a phone. Prefer verifying with `?renderer=webgl` screenshots, and say plainly when something is not verified.
