# Known issues

- **WebGPU backend not exercised in CI/sandbox.** Rendering was verified through the WebGL 2 fallback (`?renderer=webgl`). The software WebGPU adapter in the development sandbox fails to create buffers, so the real WebGPU path needs checking on a device.
- **Excavator face advance.** The autonomous excavator re-positions forward when its arc is exhausted and trucks follow to its new position off-road; this is crude. West of x≈-62 it reports "Face exhausted - reposition excavator" and idles. Drive it manually and set it to AUTO again.
- **Haul-truck turning on the pit floor can clip dug holes.** Trucks do not avoid terrain deeper than the road; steep cuts stop them (they then back up).
- **Kinematic vehicles.** No suspension, collisions between machines, or tip-overs; trucks stop for each other but machines do not collide with the player or with each other physically.
- **Terrain is a heightfield.** No overhangs or tunnels; the underground mine needs a separate structure.
- **No slope collapse.** Excavated walls stay vertical-ish indefinitely.
- **Wetness is global.** Rain wets all cells equally (roads drain faster); there are no puddles or runoff.
- **Pallets, crusher and GLB import from the earlier game were not ported.** Skid steer forks and telehandler have no cargo.
- **First-person camera** pitch uses the character's pitch; vehicles only have the orbit camera.
- **Save size.** Terrain delta is JSON+base64 in `localStorage` (~38 bytes per changed vertex); heavily excavated worlds may approach the 5 MB browser limit. Planned: IndexedDB.
- **Bundle size** ~1.1 MB (three/webgpu). Code splitting is planned.
- **Mobile performance is unmeasured on real devices.** Defaults to "low" quality on coarse-pointer devices with dynamic resolution on.
