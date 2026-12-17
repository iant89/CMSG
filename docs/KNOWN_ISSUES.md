# Known issues

- **WebGPU backend not exercised in CI/sandbox.** Rendering was verified through the WebGL 2 fallback (`?renderer=webgl`). The software WebGPU adapter in the development sandbox fails to create buffers, so the real WebGPU path needs checking on a device.
- **Haul-truck turning on the pit floor can clip dug holes.** Trucks do not avoid terrain deeper than the road; steep cuts stop them (they then back up).
- **Kinematic vehicles.** No suspension, collisions between machines, or tip-overs; trucks stop for each other but machines do not collide with the player or with each other physically.
- **Terrain textures are WebP, not GPU-compressed.** About 7 MB of GPU memory with mipmaps on medium/high (under 2 MB on low). KTX2/Basis would cut this by ~4x but needs a transcoder; not done yet. The `Vertex attribute "uv" not found` warning came from the particle sprites (a `map` on `PointsMaterial` sampled a missing uv, so every particle was fully transparent in the WebGL fallback); fixed by `pointUV` in `ParticleSystem`. Check on a real WebGPU device that dust, smoke and rain now look right.
- **Terrain geology memory is per session.** The view remembers the original stratum tops of dug columns; after loading a save it re-estimates them from the nearest intact column, so seams in old cuts can shift slightly.
- **Terrain is a heightfield.** No overhangs or tunnels; the underground mine needs a separate structure.
- **Slope collapse is approximate.** Angle-of-repose slumping runs on disturbed vertices only; no highwall failure events yet.
- **Wetness is global.** Rain wets all cells equally (roads drain faster); there are no puddles or runoff.
- **Pallets, crusher and GLB import from the earlier game were not ported.** Skid steer forks and telehandler have no cargo.
- **First-person camera** pitch uses the character's pitch; vehicles only have the orbit camera.
- **Save size.** Terrain delta is JSON+base64 in `localStorage` (~38 bytes per changed vertex); heavily excavated worlds may approach the 5 MB browser limit. Planned: IndexedDB.
- **Bundle size** ~1.1 MB (three/webgpu). Code splitting is planned.
- **Mobile performance is unmeasured on real devices.** Defaults to "low" quality on coarse-pointer devices with dynamic resolution on.
- The excavator works 5 north-south strips (about 1850 m3, ~150 sim-min with two trucks), then reports "Dig area mined out - reposition excavator" and the trucks wait in the bay. More faces need a second bench or the bay's ground once the strips are done.
- **Loading bay is tuned for two trucks.** Only one truck queues at the turn point; a third would wait on the in-lane behind the second. When the excavator moves to a new strip a queued truck backs a longer straight first; untested with more trucks.
- **Spoil dump windrow grows without a dozer.** Trucks tip beside the dump road and step outward as the windrow grows (up to ~12 m further out); over many hours piles reach the pad edge.
- **Pour stream and bucket grain are visual only.** The dump pour (`"pour"` fx, `grain` particles in `view.ts`) is spawned by `bucketStep` but is not simulated granular flow; material still lands as a smooth deposit that relaxes at repose. Grain on bucket and bed loads is a shader (`grainMaterial.ts`) plus 3-5 cm vertex relief. Checked with headless WebGL screenshots only, no phone perf check (the grain shader runs per fragment on near loads).
- **Valley fill is slow and simple.** Fill rate is set by reject production (~22 DT-20 loads per 90 sim-min); the valley takes many sim-hours to fill. One truck and one dozer only; the dozer spreads loose material in straight diagonal passes and does not compact. When the silo is full, rejects overflow to the refuse bin. The falling stream under the silo chute is a simple particle effect. Checked only with WebGL screenshots.
