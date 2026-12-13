import type { Terrain } from "../terrain";
import { L_SPOIL, Mat } from "../materials";

/** Make a level square of ordinary strata (topsoil, soil, clay over sandstone) centred on (x, z). */
export function flatten(t: Terrain, x: number, z: number, half: number, h0 = t.heightAt(x, z)): number {
  // Layer tops relative to the surface, bottom to top: limestone, coal, shale, sandstone, clay, soil, topsoil, spoil.
  const rel = [-30, -25, -20, -6, -2.5, -0.8, 0, 0];
  for (let iz = 0; iz < t.N; iz++)
    for (let ix = 0; ix < t.N; ix++) {
      if (Math.abs(t.vx(ix) - x) > half || Math.abs(t.vz(iz) - z) > half) continue;
      const i = t.idx(ix, iz);
      for (let l = 0; l <= L_SPOIL; l++) t.tops[l]![i] = h0 + rel[l]!;
      t.spoilMat[i] = Mat.Gravel;
      t.road[i] = 0;
      t.wet[i] = 0;
      t.markDirty(ix, iz);
    }
  t.unstable.clear();
  return h0;
}
