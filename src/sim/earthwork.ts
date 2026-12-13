import { MATERIALS, Mat, addVolumes, dominantMaterial, newVolumes, type Volumes } from "./materials";
import type { Terrain } from "./terrain";

/**
 * Earth-moving tool physics shared by every machine (SRS 6: realistic excavation, material
 * retention and soil displacement).
 *
 * Two primitives:
 *  - {@link bladePass}: a straight cutting edge of real width (dozer blade, grader moldboard,
 *    loader bucket used as a blade). It strikes everything in its footprint off at the edge
 *    height, fills dips it passes over from what it is carrying, and shoves the rest forward
 *    along the blade normal, where it piles up against the blade and spills off the ends at its
 *    angle of repose. Nothing is created or destroyed.
 *  - {@link bucketCut}: the swept footprint of a bucket's teeth (excavator, backhoe, loader). It
 *    removes the material above the teeth inside the strip the bucket actually travelled through.
 *
 * Both work on the vertex grid with area-coverage weights, so a tool narrower than a grid cell
 * removes a volume-correct fraction of that cell instead of a whole cell.
 */

/** Fraction of a cell of width `C` centred at `d` that lies inside [a, b]. */
export function overlap(d: number, a: number, b: number, C: number): number {
  const lo = Math.max(d - C / 2, a);
  const hi = Math.min(d + C / 2, b);
  return hi > lo ? Math.min(1, (hi - lo) / C) : 0;
}

/** Ground plane under a machine's tracks/wheels: height = y0 + gu * u + gs * s (u forward, s right). */
export interface GroundPlane {
  x: number;
  z: number;
  fx: number;
  fz: number;
  y0: number;
  gu: number;
  gs: number;
}

/**
 * Fit the plane the machine is standing on from its ground contacts: `front`/`rear` are the
 * forward offsets of the contact lines and `halfW` the half gauge. The blade's height is set
 * relative to this plane, exactly as a blade is held by the machine frame.
 */
export function groundPlane(t: Terrain, x: number, z: number, yaw: number, front: number, rear: number, halfW: number): GroundPlane {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = fz;
  const rz = -fx;
  const h = (u: number, s: number) => t.heightAt(x + fx * u + rx * s, z + fz * u + rz * s);
  const fl = h(front, -halfW);
  const fr = h(front, halfW);
  const bl = h(rear, -halfW);
  const br = h(rear, halfW);
  const gu = (fl + fr - bl - br) / (2 * (front - rear));
  const gs = (fr + br - fl - bl) / (4 * halfW);
  const y0 = (fl + fr + bl + br) / 4 - gu * (front + rear) / 2;
  return { x, z, fx, fz, y0, gu, gs };
}

export function planeY(p: GroundPlane, x: number, z: number): number {
  const dx = x - p.x;
  const dz = z - p.z;
  return p.y0 + p.gu * (dx * p.fx + dz * p.fz) + p.gs * (dx * p.fz - dz * p.fx);
}

/**
 * Blade grade hold (like a dozer's automatic blade control). When the operator sets the blade, the
 * edge height is anchored to the plane the machine is standing on at that moment and then held at
 * that world elevation and slope while the blade is working. Without it, a blade held even a few
 * centimetres below the tracks makes the machine follow its own cut down into an ever-steeper
 * hole. The anchor is released whenever the blade stops touching material or the lift changes,
 * so every new pass strips the next layer relative to where the machine now sits.
 */
export interface GradeHold {
  x: number;
  z: number;
  y: number;
  gx: number;
  gz: number;
  off: number;
}

export function anchorGrade(p: GroundPlane, x: number, z: number, off: number): GradeHold {
  // World gradient of the machine plane: forward slope along (fx, fz), side slope along (fz, -fx).
  return { x, z, y: planeY(p, x, z), gx: p.gu * p.fx + p.gs * p.fz, gz: p.gu * p.fz - p.gs * p.fx, off };
}

/** Held edge height at a point, limited to what the lift linkage can reach from the machine plane. */
export function heldEdgeY(h: GradeHold, p: GroundPlane, x: number, z: number, lo: number, hi: number): number {
  const target = h.y + h.gx * (x - h.x) + h.gz * (z - h.z) + h.off;
  const base = planeY(p, x, z);
  return Math.min(base + hi, Math.max(base + lo, target));
}

export interface BladeDef {
  /** Centre of the cutting edge (world). */
  x: number;
  z: number;
  /** Horizontal unit vector the blade pushes material along (normal to the blade face). */
  nx: number;
  nz: number;
  halfWidth: number;
  /** Cutting-edge elevation at a world point (includes lift, tilt and machine pitch/roll). */
  edgeY: (x: number, z: number) => number;
  /** Hardest in-situ material the edge can break (spoil is always cuttable). */
  maxHardness: number;
  /** Depth of the blade's footprint behind the edge, metres. */
  thickness?: number;
  /** Most bank m^3 the edge may cut this step (engine/traction limit). */
  budget?: number;
  /** Machine id: the blade footprint is registered as a wall for slope relaxation until the next pass. */
  owner?: string;
}

export interface BladeResult {
  /** Bank m^3 cut from the ground under the blade this step. */
  cut: number;
  /** Bank m^3 dropped into dips under the blade. */
  filled: number;
  /** Bank m^3 shoved ahead of the blade. */
  pushed: number;
  /** Bank m^3 of material piled against the blade face (what it is carrying). */
  pile: number;
  /** Volume-weighted hardness of what was cut. */
  hardness: number;
  /** Vertices the blade footprint covered (for marking road / compaction). */
  touched: number[];
}

/** One blade step. Volume is conserved: cut = filled + pushed. */
export function bladePass(t: Terrain, b: BladeDef, out: Volumes = newVolumes()): BladeResult {
  const C = t.C;
  const area = C * C;
  const thick = b.thickness ?? 0.9;
  const hw = b.halfWidth;
  const lx = b.nz; // lateral axis (to the right of the push direction)
  const lz = -b.nx;
  const ahead = 3 * C;
  const reach = Math.max(hw + C, ahead + thick) + C;
  const gx0 = Math.max(0, Math.floor(t.gx(b.x - reach)));
  const gx1 = Math.min(t.N - 1, Math.ceil(t.gx(b.x + reach)));
  const gz0 = Math.max(0, Math.floor(t.gz(b.z - reach)));
  const gz1 = Math.min(t.N - 1, Math.ceil(t.gz(b.z + reach)));

  const cutI: number[] = [];
  const cutVol: number[] = [];
  const cutX: number[] = [];
  const cutZ: number[] = [];
  const cutMat: Mat[] = [];
  const defI: number[] = [];
  const defH: number[] = [];
  const touched: number[] = [];
  const region: number[] = [];
  const band: number[] = [];
  let carry = 0;
  let hardSum = 0;
  let pile = 0;
  let budget = b.budget ?? Infinity;
  const tmp = newVolumes();

  for (let iz = gz0; iz <= gz1; iz++) {
    for (let ix = gx0; ix <= gx1; ix++) {
      const px = t.vx(ix);
      const pz = t.vz(iz);
      const dx = px - b.x;
      const dz = pz - b.z;
      const un = dx * b.nx + dz * b.nz;
      const s = dx * lx + dz * lz;
      const i = t.idx(ix, iz);
      // Region the blade face holds: its footprint plus the pile in front, a little wider than the blade.
      if (un > 0 && un <= ahead + C && Math.abs(s) <= hw + 3 * C) region.push(i);
      const ws = overlap(s, -hw, hw, C);
      if (ws <= 0) continue;
      const h = t.surface(i);
      const ye = b.edgeY(px, pz);
      if (un > 0) {
        if (un <= ahead && h > ye) pile += (h - ye) * ws * area;
        continue;
      }
      const w = ws * overlap(un, -thick, 0, C);
      if (w <= 0) continue;
      touched.push(i);
      if (ws > 0.3) band.push(i);
      if (h > ye) {
        const floor = Math.max(ye, t.cutFloor(i, b.maxHardness));
        let amt = w * (h - floor);
        if (amt * area > budget) amt = budget / area;
        if (amt <= 1e-5) continue;
        tmp.fill(0);
        const got = t.excavateColumn(i, amt, tmp);
        if (got <= 0) continue;
        budget -= got * area;
        t.markDirty(ix, iz);
        addVolumes(out, tmp);
        for (let m = 0; m < tmp.length; m++) hardSum += tmp[m]! * MATERIALS[m]!.hardness;
        carry += got * area;
        // Shove it just past the edge along the blade normal.
        const push = -un + C * 0.85;
        cutI.push(i);
        cutVol.push(got * area);
        cutX.push(px + b.nx * push);
        cutZ.push(pz + b.nz * push);
        cutMat.push(dominantMaterial(tmp));
        t.road[i] = 0;
      } else if (h < ye - 0.005) {
        defI.push(i);
        defH.push(w * (ye - h));
      }
    }
  }

  // Dips under the blade fill first from what is being cut (the windrow rolls into them).
  let demand = 0;
  for (const d of defH) demand += d * area;
  let filled = 0;
  if (demand > 0 && carry > 0) {
    const f = Math.min(1, carry / demand);
    const mat = dominantMaterial(out);
    for (let k = 0; k < defI.length; k++) t.addSpoil(defI[k]!, defH[k]! * f, mat);
    filled = demand * f;
  }
  const keep = carry > 0 ? 1 - filled / carry : 0;
  for (let k = 0; k < cutI.length; k++) t.splat(cutX[k]!, cutZ[k]!, cutVol[k]! * keep, cutMat[k]!);

  // The blade face holds the pile: no slumping through the footprint, here or in the global pass.
  if (b.owner) t.setWall(b.owner, new Set(band));
  // Let the pile in front of the blade settle at its angle of repose (forward and off the ends).
  if (region.length && (carry > 0 || pile > 0)) {
    const set = new Set(region);
    t.relaxRegion(region, (j) => set.has(j), 2);
  }

  return { cut: carry, filled, pushed: carry - filled, pile, hardness: carry > 0 ? hardSum / carry : 0, touched };
}

export interface BucketCutDef {
  /** Teeth position now and last step (world). */
  x: number;
  y: number;
  z: number;
  px: number;
  pz: number;
  /** Arm direction (horizontal unit vector), used when the bucket moves mostly vertically. */
  ax: number;
  az: number;
  width: number;
  /** Most metres a column can be lowered per step (bucket lip depth). */
  maxStep: number;
  budget: number;
}

/**
 * Remove the material above the bucket teeth inside the strip the teeth swept this step (bucket
 * width x distance travelled). Returns bank m^3 removed; materials go into `out`.
 */
export function bucketCut(t: Terrain, c: BucketCutDef, out: Volumes): number {
  const C = t.C;
  const area = C * C;
  let dx = c.x - c.px;
  let dz = c.z - c.pz;
  const travel = Math.hypot(dx, dz);
  let ux: number;
  let uz: number;
  if (travel > 0.02) {
    ux = dx / travel;
    uz = dz / travel;
  } else {
    ux = c.ax;
    uz = c.az;
    dx = dz = 0;
  }
  // Footprint: from last position to this one, plus the depth of the teeth/lip.
  const halfLen = travel / 2 + 0.35;
  const cx = c.x - dx / 2;
  const cz = c.z - dz / 2;
  const hw = c.width / 2;
  const lx = uz;
  const lz = -ux;
  const reach = halfLen + hw + C;
  const gx0 = Math.max(0, Math.floor(t.gx(cx - reach)));
  const gx1 = Math.min(t.N - 1, Math.ceil(t.gx(cx + reach)));
  const gz0 = Math.max(0, Math.floor(t.gz(cz - reach)));
  const gz1 = Math.min(t.N - 1, Math.ceil(t.gz(cz + reach)));
  let removed = 0;
  for (let iz = gz0; iz <= gz1; iz++) {
    for (let ix = gx0; ix <= gx1; ix++) {
      const ox = t.vx(ix) - cx;
      const oz = t.vz(iz) - cz;
      const w = overlap(ox * ux + oz * uz, -halfLen, halfLen, C) * overlap(ox * lx + oz * lz, -hw, hw, C);
      if (w <= 0) continue;
      const i = t.idx(ix, iz);
      const h = t.surface(i);
      if (h <= c.y) continue;
      let amt = w * Math.min(c.maxStep, h - c.y);
      if (amt * area > c.budget - removed) amt = (c.budget - removed) / area;
      if (amt <= 1e-5) {
        if (removed >= c.budget) return removed;
        continue;
      }
      const got = t.excavateColumn(i, amt, out);
      if (got > 0) {
        removed += got * area;
        t.road[i] = 0;
        t.markDirty(ix, iz);
      }
    }
  }
  return removed;
}

// ---------------------------------------------------------------------------------------------
// Implement settings shared by the sim and the renderer (so the model shows where the edge is).
// ---------------------------------------------------------------------------------------------

/** Dozer cutting-edge height above (+) or below (-) the track plane for lift joint j0 (0..1). */
export const dozerBladeOffset = (j0: number): number => 1.0 - 1.5 * j0;
/** Dozer blade tilt (rad, right end up) for tilt joint j1 (-1..1). */
export const dozerBladeTilt = (j1: number): number => j1 * 0.12;
/** Grader moldboard height relative to the wheel plane for lift joint j0 (0..1). */
export const graderBladeOffset = (j0: number): number => 0.45 - 0.7 * j0;
/** Grader moldboard angle (rad, right end trailing) for joint j1 (-1..1). */
export const graderBladeAngle = (j1: number): number => j1 * 0.6;

export const DOZER_BLADE = { forward: 0.9, halfWidth: 2.1, maxHardness: 4 };
export const GRADER_BLADE = { forward: 0.2, halfWidth: 1.9, maxHardness: 4 };
