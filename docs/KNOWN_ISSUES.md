# Known issues

- **WebGPU backend not exercised in CI/sandbox.** Rendering was verified through the WebGL 2 fallback (`?renderer=webgl`). The software WebGPU adapter in the development sandbox fails to create buffers, so the real WebGPU path needs checking on a device.
- **Auto haul cycle still stalls in later rows (~55 min, ~20 loads, ~545 t).** In row 2 the load spot lies inside the previous row's trench; trucks that drive down to it can pin each other and wedge on the trench rim. Trucks now queue behind a truck on the spot, but a proper loading bay or trench ramp is still needed.
- **Haul-truck turning on the pit floor can clip dug holes.** Trucks do not avoid terrain deeper than the road; steep cuts stop them (they then back up).
- **Kinematic vehicles.** No suspension, collisions between machines, or tip-overs; trucks stop for each other but machines do not collide with the player or with each other physically.
- **Terrain textures are WebP, not GPU-compressed.** About 7 MB of GPU memory with mipmaps on medium/high (under 2 MB on low). KTX2/Basis would cut this by ~4x but needs a transcoder; not done yet. A harmless `Vertex attribute "uv" not found` warning appears once since the terrain shader landed; source not yet traced.
- **Terrain geology memory is per session.** The view remembers the original stratum tops of dug columns; after loading a save it re-estimates them from the nearest intact column, so seams in old cuts can shift slightly.
- **Terrain is a heightfield.** No overhangs or tunnels; the underground mine needs a separate structure.
- **Slope collapse is approximate.** Angle-of-repose slumping runs on disturbed vertices only; no highwall failure events yet.
- **Wetness is global.** Rain wets all cells equally (roads drain faster); there are no puddles or runoff.
- **Pallets, crusher and GLB import from the earlier game were not ported.** Skid steer forks and telehandler have no cargo.
- **First-person camera** pitch uses the character's pitch; vehicles only have the orbit camera.
- **Save size.** Terrain delta is JSON+base64 in `localStorage` (~38 bytes per changed vertex); heavily excavated worlds may approach the 5 MB browser limit. Planned: IndexedDB.
- **Bundle size** ~1.1 MB (three/webgpu). Code splitting is planned.
- **Mobile performance is unmeasured on real devices.** Defaults to "low" quality on coarse-pointer devices with dynamic resolution on.
- **Trucks do not turn around and back in.** Loaded trucks still leave the load spot by looping around the excavator end of the pit. A real loading bay (return loop through the spot, or a reverse-in stage point) is needed so trucks queue, turn, and exit in a straight line.
- **Full haul cycle still deadlocks after ~45 sim-minutes in row 2+.** A loaded truck at the spot waits for the road node a queued truck occupies, while the queued truck waits for the spot to clear. The excavator itself no longer stalls (see `shovel-longrun.test.ts`); fix belongs with the loading-bay work.
- The excavator works 2 blocks of 4 rows (about 1800 m3, ~110 sim-min), then reports "Dig area mined out - reposition excavator". Rows beyond need more planned blocks; the floor south of z 5 is a wall.
