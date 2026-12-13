# MEMORY.md

Notepad shared between sessions. Referenced from [CLAUDE.md](CLAUDE.md).

**Rule:** anything Ian mentions that is a bug, works incorrectly, needs investigation, or should be enhanced gets an entry here. Update entries as work happens (status, done date, why, PR). Newest entries go at the top of their section. Dates are YYYY-MM-DD.

Types: `bug`, `wrong-behavior`, `investigate`, `enhancement`. Status: `open`, `in-progress`, `done`, `unverified` (fix merged or opened but not checked in a browser).

## Open and in progress

| Type | Item | Status | Opened | Done | Why / notes | PR |
|---|---|---|---|---|---|---|
| enhancement | Truck beds empty unless loaded; load looks like the real material, heaps where the bucket lands, slumps, drains from tailgate; shovel tamps heaps level; buckets show real material and fill level | done, unverified | 2026-12-13 | 2026-12-13 | New `src/sim/bedgrid.ts` (6x10 cell heightfield per HT-60/DT-20 body, kept in step with `Vehicle.load` by `syncBed`), `src/render/bedLoad.ts` (separate attachable vertex-coloured mesh). Shovel AI has a `tamp` phase when the heap stands >0.2 m over the walls. Checked with WebGL screenshots only. Other loaders (WL-980, SS-75, BH-420) get the bucket fill but not a bed grid. | |
| bug | Auto haul cycle stalls after ~16-20 loads; trucks jam at the loading spot | open (partial fix) | 2026-12-13 | | Row 2 load spot is inside the previous trench; trucks pin each other on the rim. Queueing added, still stalls. 2026-12-13 seen again after excavator fix: a loaded truck sits at the spot (toDump, speed 0) while its route's first node is occupied by the next truck waiting in "loading" -> deadlock; spotTaken also blocks the waiting truck while the loaded one is within 7 m. Left for the loading-bay thread. | #5 |
| wrong-behavior | Loading bay: trucks should turn, queue, back in, and exit straight out of the pit | open | 2026-12-13 | | Loaded trucks loop around the excavator end. Needs a return loop or reverse-in stage point. | |
| bug | Auto excavator stops after ~35 min, and at "Face exhausted"/mined out | done, unverified | 2026-12-13 | 2026-12-13 | Cause 1: in the dump phase the bucket could not curl to the dump angle when a truck was parked close/skewed, and the tip test was too strict, so it hung forever (swingTo had the same no-timeout issue). Cause 2: only 3 rows x 10 m were ever planned. Now: dump over the whole bed, raise the arm until it can tip, timeouts, 4 rows x 2 blocks joined by a north lane (waypoints), wall/wedge watchdog. Pit floor only spans z 5..50, so rows south of z=6 do not exist. Long-run test shovel-longrun.test.ts. Whole pit is mined out after ~110 sim-min. Truck jams (below) still stop the full haul cycle after ~45 min. | this PR |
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
| wrong-behavior | Excavator should centre bucket over the truck bed before dumping | 2026-12-13 | 2026-12-13 | Dumps were landing off the bed. | #5 |
| bug | Excavator drove into its own dig hole; dumps must land in the truck | 2026-12-13 | 2026-12-13 | | #4 |
| bug | Tandem axle tyres touching (DT-20, LT-500, MT-450, MG-160) | 2026-12-13 | 2026-12-13 | Axles spaced apart in the detailed models. | #10 |
| bug | Haul truck front wheels wobble | 2026-12-13 | 2026-12-13 | Wheels now spin about the steered axle. | #6 |

## Notes to future sessions

- Truck load distribution lives in `Vehicle.bed` (`src/sim/bedgrid.ts`); `Vehicle.load` stays the source of truth for totals and `syncBed` rescales the grid to match. Any new code that adds material to a hauler should call `bedDeposit` too. Body geometry for the grid is in `BED_SPECS` and must match the model in `src/render/models.ts`.
- Shovel planning (`src/sim/ai.ts`): `BLOCK_X0`, `ROW_Z`, `LANE_Z`, `nextStation` return waypoint plans; `ai.skip` drops failed plans. Terrain check: the coal floor is x -75..-20, z 5..50 (rim/ramp elsewhere, walls south of z~2). To probe long runs, stand in for trucks by teleporting one onto `loadSpot()` (see shovel-longrun.test.ts).

- Ian merges PRs himself; do not merge.
- Models: `src/render/kit.ts` merges parts per material and has a `Ram` helper that keeps hydraulic rams attached each frame. Every machine builder takes `hi` and is built twice for LOD; LOD distances live in `QUALITY` in `view.ts`.
- Thread/session model preferences and review process are kept in the coordinator's project memory, not in this repo.
- `docs/KNOWN_ISSUES.md` holds the technical detail behind several entries above; keep the two consistent.
- Ian's spoken reports are often about how it feels on a phone. Prefer verifying with `?renderer=webgl` screenshots, and say plainly when something is not verified.
