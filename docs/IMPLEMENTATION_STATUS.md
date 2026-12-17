# Implementation status

Legend: ✅ operational and tested · 🟡 partial (limits noted) · ❌ not implemented. "Tested" means covered by `npm test` unless marked *manual*.

## Milestone 1 checklist (SRS 24)

| # | Requirement | Status | Notes |
|---|---|---|---|
| 1 | Realistic outdoor strip mine | 🟡 | Benched pit, highwalls, haul ramp trench, plant, shop, stock pile. Procedural low-poly art, not photoreal. |
| 2 | Geological terrain, multiple visible layers | ✅ | 7 strata + spoil, seam dip/thickness variation, fault. Layers show in highwalls/benches (screenshots *manual*). |
| 3 | Physically interactive excavation | ✅ | Excavator, backhoe, loaders and dozer modify terrain heights and collision. |
| 4 | Actual material removal | ✅ | Volume conserved and typed by material (tested). |
| 5 | Controllable player character | ✅ | Walk/run/crouch/jump, 1st/3rd person, enter/exit machines. No vehicle/building collision for the character. |
| 6 | Touchscreen character controls | ✅ *manual* | Virtual stick, drag-look, pinch zoom, jump/run/duck/enter buttons. |
| 7 | Functioning excavator | ✅ | Linkage kinematics, hydraulics rates, dig/curl/dump; also runs autonomously. |
| 8 | Touchscreen excavator controls | ✅ *manual* | Dual sticks (swing/stick, bucket/boom), DIG/DRIVE mode. |
| 9 | Functioning haul truck | ✅ | Power/traction/grade/brake dynamics, bed tipping, fuel. Gearbox is simplified (forward/reverse only). |
| 10 | Excavated material loading | ✅ | Bucket → truck bed with capacity and spill (tested). |
| 11 | Material transportation | ✅ | Typed load carried; coal trucks reverse onto the plant dump pocket and tip through the grizzly, overburden goes to the spoil dump. |
| 12 | Material dumping | ✅ | Tipped bed builds spoil piles on terrain; coal is delivered and counted. |
| 13 | Functional road network | ✅ | Road graph with graded road bed and 12% max grade; on the pit floor a loading bay (in-lane, queue point, reverse-in hook, exit lane) moves with the excavator. |
| 14 | Autonomous road-following navigation | ✅ | A* + pure pursuit, right-hand lanes, traffic stops, stuck/deadlock recovery, re-plan when an edge is blocked (tested). |
| 15 | Dynamic weather | 🟡 | 8 conditions, blending, wind, temperature, snow cover, lightning; wet ground lowers traction and darkens terrain. Rain does not yet create puddles, erosion or drainage. |
| 16 | Day/night cycle | ✅ | NOAA astronomical sun (lat/lon/date/tilt), twilight, moon/stars, time speed control. Sky is a colour model, not physical scattering. |
| 17 | Persistent terrain modifications | ✅ | Versioned save, terrain delta, autosave (round trip tested). |
| 18 | Responsive mobile interface | ✅ *manual* | Portrait + landscape. Menu system (2026-12-17): animated title screen, loading screen with progress, pause menu (Esc / Start / HUD button; freezes the sim), full-screen tabbed Settings, Operations panel (Mine/Fleet/Map, LB/RB or [ ] to switch). Keyboard and gamepad menu navigation (`src/ui/nav.ts`), synthesised UI clicks (`src/ui/sfx.ts`). Checked with headless WebGL screenshots at 390×844, 844×390 and 1280×720; not yet on a real iPhone or with a real controller. |

## Fleet (carried over from the previous game)

| Machine | Drive | Implement |
|---|---|---|
| EX-350 excavator | ✅ | ✅ full dig/load (cuts the 1.9 m strip the teeth sweep), autonomous operator |
| HT-60 haul truck | ✅ | ✅ bed, loading, dumping, autonomous hauling (queues, backs in beside the excavator, exits straight out; backs up to tip beside the spoil dump road), refuelling at shop |
| DZ-8 bulldozer | ✅ | ✅ 4.2 m blade cuts its real footprint at the set depth (grade hold), tilt cuts a side slope, cut material piles against the blade, spills off the ends as windrows and settles at its angle of repose; load slows/stalls the machine; cannot slice in-situ rock (hardness > 4) |
| WL-980 wheel loader | ✅ | ✅ bucket-width scoop from piles, loads trucks; a full bucket on the ground pushes like a blade |
| MG-160 motor grader | ✅ | ✅ angled 3.8 m moldboard between the axles: cuts high spots, fills dips from the roll, leaves a windrow off the trailing end, recompacts the finished strip to road surface (no material created) |
| SS-75 skid steer | ✅ | 🟡 bucket digs; forks mode is visual only (no pallets yet) |
| TH-120 telehandler | ✅ | 🟡 boom lift/extend animate; no pallet handling yet |
| BH-420 backhoe loader | ✅ | ✅ front loader and rear digging arm |
| LT-500 lube truck | ✅ | ✅ refuels nearby machines (costs cash) |
| MT-450 mechanic truck | ✅ | ✅ repairs wear on nearby machines (costs cash); crane is visual |
| DT-20 dump truck | ✅ | ✅ tips and spreads gravel as road surface; autonomous reject hauling (fills under the reject silo, backs down to tip at the valley fill face); no crusher loading station |
| Walk mode (foreman) | ✅ | ✅ |

## SRS sections beyond milestone 1

| Area | Status |
|---|---|
| WebGPU check + compatibility message | ✅ (WebGPU renderer; explicit WebGL 2 fallback). The WebGPU backend itself could not be run in the dev sandbox; see KNOWN_ISSUES. |
| Graphics quality presets, dynamic resolution, particle scaling | ✅ |
| Model LOD | ✅ Every machine has a detailed model (rounded panels, track shoes, tyre tread, live hydraulic rams, rails, lights) and a simple far model; trees, plant and shop also switch detail by distance. Switch distances come from the quality preset (low 35 m, medium 80 m, high 160 m for machines). A third close-up model (about 9-10x the near model: bolts, hoses, grilles, access doors, tread-plate steps, wear plates, sprocket teeth, multi-piece rims, cab interiors behind clear glass) is used within 15 m on medium and 30 m on high, off on low. It is built the first time a machine comes that close, and machines of one type share its geometry. Tested in `src/render/__tests__/detail.test.ts`. |
| PBR materials, shadows, fog | 🟡 standard PBR + shadow map + exponential fog; no AO, volumetric fog or water |
| Terrain LOD, occlusion culling, streaming | 🟡 Three terrain rings: near the camera 3-4x grid resolution per axis (up to 16x triangles), a middle ring at 2-3x, far chunks at the sim grid (distances per quality tier in `QUALITY`). Sub-vertices are smoothed, cut faces get blocky relief, borders are crack-free. No occlusion culling or streaming. |
| Terrain materials | ✅ Per-pixel strata shader (`src/render/terrainMaterial.ts`): each pixel picks its layer from its height against the remembered stratum tops, so highwalls show every seam. CC0 Poly Haven textures packed into two WebP maps (sources in `public/textures/terrain/SOURCES.md`), triplanar, banded glossy coal, bedded sandstone/shale/limestone, bump on medium/high, 512 px and no bump on low. Snow and wetness are shader uniforms. A second 0.55 m top-down detail layer (fades out beyond ~70 m) breaks up the 3.2 m texture repeat. |
| Ground deformation, ruts, drainage | ❌ (slope stability: partial, angle-of-repose slumping) |
| Heavy-equipment categories: rope shovel, scraper, water truck, drill, compactor, ATD, underground fleet | ❌ |
| Underground mine, ventilation, gas monitoring | ❌ |
| Employees, shifts, fatigue | ❌ |
| MSHA inspections | ❌ |
| Economy | 🟡 cash, coal sales at $85/t, fuel/repair costs only |
| Coal processing plant & quality tracking | 🟡 Dump pocket hopper (160 t) → underground vibrating feeder → tunnel/gallery belt → crush/screen/wash (86% yield) → clean coal stockpile and refuse (src/sim/plant.ts). Feeder start/stop on the Mine tab. Refuse rides reject belts to a 900 t silo; the DT-20 hauls it to a valley fill that the DZ-8 spreads in lifts (`src/sim/valley.ts`); overflow goes to the refuse bin. Clean coal is sold as produced. No coal quality (ash/sulfur), product shipping or plant breakdowns yet. |
| Maintenance (failures, parts) | 🟡 wear → derate; no failures or parts |
| Audio | ❌ |
| Property expansion, contracts, finance screens | ❌ |
| Game controller | 🟡 basic mapping, untested on hardware |
| Save/load | 🟡 covers terrain, fleet, weather, clock, stats; not employees/inspections (do not exist yet) |

## Truck bed and bucket loads
- HT-60 and DT-20 bodies hold a cell heightfield of the real material (`src/sim/bedgrid.ts`). Empty bodies draw nothing. Buckets heap material where they land, heaps slump to repose, slide to the tailgate when the body is raised, and drain tailgate-first when tipped.
- The shovel AI tamps a heap that stands over the walls with the closed bucket (`tamp` phase) so the next bucket fits.
- Load meshes are separate attachable pieces (`src/render/bedLoad.ts`), vertex-coloured from the material mix. Bucket loads on the excavator, backhoe and loaders use the same look. Verified only with WebGL screenshots.
