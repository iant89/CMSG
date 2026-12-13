# Roadmap

Development is incremental (SRS 23): each step is implemented, tested and integrated before dependants.

## Milestone 1 — first playable (SRS 24) — this release

Strip mine, layered geology, excavation, player character, touch controls, excavator, haul truck, loading/hauling/dumping, road network and autonomous road following, dynamic weather, day/night, persistent terrain, responsive mobile UI. All 11 machine types from the earlier game are carried over (see status for which have working implements).

## Milestone 2 — physics and ground

1. Slope stability / angle-of-repose collapse after excavation; highwall failure.
2. Tyre and track impressions, ruts, compaction; drainage and water accumulation (puddles, ponds, erosion).
3. Rigid-body vehicle suspension (replace kinematic ride height).
4. Terrain LOD, shadow cascades, GPU instancing for dense props, occlusion culling.
5. Audio (engines, hydraulics, rain, wind, backup alarms).

## Milestone 3 — mine operations

1. Hauling and loading for DZ/WL/SS/TH with pallets and the crusher.
2. Coal processing plant (crushing, screening, washing, quality: ash, sulfur, moisture, BTU).
3. Maintenance: parts, mechanics, failures (hydraulic, tyres, brakes, overheating).
4. Employees (hiring, shifts, fatigue) driving AI operators.

## Milestone 4 — underground

Volumetric/entries-based underground structure, room-and-pillar design, roof bolting, shuttle cars, belts, ventilation and gas monitoring.

## Milestone 5 — business and safety

MSHA inspections, finances, contracts, permits, property expansion, quality-based pricing, grandfather's records/map clues.
