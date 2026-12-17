import type { Terrain } from "./terrain";
import { fbm } from "./rng";
import { newVolumes } from "./materials";

/**
 * Geometry and fill state of the valley that the reject silo trucks fill (see valley.ts for the
 * trucks and the dozer). Kept free of AI imports so the world generator can carve the valley.
 */

export const VALLEY = {
  /** Valley head on the edge of the silo pad. The axis runs south from here, then bends south-west. */
  head: { x: 121, z: -46 },
  straight1: 46,
  arcR: 30,
  arcAng: (55 * Math.PI) / 180,
  straight2: 70,
  /** Half width of the valley bottom and the rise per metre of its side walls. */
  floorHalf: 10,
  sideSlope: 0.75,
  /** Deepest the valley bottom gets below the rim, and the grade of the valley head. */
  depth: 10,
  headGrade: 0.12,
  /** The fill stops here (d); beyond it the toe of the fill slopes off down the valley. */
  fillEnd: 104,
  /** Lift levels, metres below the rim, bottom lift first. */
  lifts: [6.5, 4, 1.5],
  /** Truck lane offset either side of the axis (also the U-turn radius). */
  lane: 8.5,
  /** The loop at the top of the silo pad: semicircle centre (d) joining the up lane to the down lane. */
  loopD: -24,
  /** Silo discharge chute over the down lane (d). */
  chuteD: -13,
  /** Where an empty truck waits for the silo (d, down lane). */
  queueD: -22.5,
};

export interface ValleyGeom {
  /** Rim elevation: the silo pad level at the valley head. */
  rimH: number;
}

/** Point on the axis at distance d with its down-valley heading. */
export function axisAt(d: number): { x: number; z: number; fx: number; fz: number } {
  const V = VALLEY;
  if (d <= V.straight1) return { x: V.head.x, z: V.head.z - d, fx: 0, fz: -1 };
  const arcLen = V.arcR * V.arcAng;
  const cx = V.head.x - V.arcR;
  const cz = V.head.z - V.straight1;
  if (d <= V.straight1 + arcLen) {
    const th = (d - V.straight1) / V.arcR;
    return { x: cx + V.arcR * Math.cos(th), z: cz - V.arcR * Math.sin(th), fx: -Math.sin(th), fz: -Math.cos(th) };
  }
  const ex = cx + V.arcR * Math.cos(V.arcAng);
  const ez = cz - V.arcR * Math.sin(V.arcAng);
  const fx = -Math.sin(V.arcAng);
  const fz = -Math.cos(V.arcAng);
  const r = d - V.straight1 - arcLen;
  return { x: ex + fx * r, z: ez + fz * r, fx, fz };
}

/** World point at (d, s). Right of the down-valley heading (fx, fz) is (fz, -fx). */
export function valleyPoint(d: number, s: number): { x: number; z: number } {
  const a = axisAt(d);
  return { x: a.x + a.fz * s, z: a.z - a.fx * s };
}

const AXIS_STEP = 0.5;
let axisCache: { x: number; z: number; d: number }[] | null = null;
function axisSamples(): { x: number; z: number; d: number }[] {
  if (axisCache) return axisCache;
  const V = VALLEY;
  const total = V.straight1 + V.arcR * V.arcAng + V.straight2;
  const out: { x: number; z: number; d: number }[] = [];
  for (let d = -60; d <= total; d += AXIS_STEP) out.push({ ...axisAt(d), d });
  return (axisCache = out);
}

/** Nearest axis station to a world point: (d, s). */
export function toValley(x: number, z: number): { d: number; s: number } {
  let best = 0;
  let bd = Infinity;
  const pts = axisSamples();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
    if (q < bd) {
      bd = q;
      best = i;
    }
  }
  const p = pts[best]!;
  const a = axisAt(p.d);
  const dx = x - a.x;
  const dz = z - a.z;
  return { d: p.d + dx * a.fx + dz * a.fz, s: dx * a.fz - dz * a.fx };
}

/** Valley bottom depth below the rim at d: the head falls at headGrade and eases out at full depth. */
export function depthAt(d: number): number {
  const V = VALLEY;
  if (d <= 0) return 0;
  const x = V.headGrade * d;
  const knee = V.depth - 1.8;
  return x < knee ? x : V.depth - 1.8 * Math.exp(-(x - knee) / 1.8);
}

export const floorH = (g: ValleyGeom, d: number): number => g.rimH - depthAt(d);

/** Half width of a level platform at elevation y across the valley at d. */
export function platformHalf(g: ValleyGeom, d: number, y: number): number {
  return VALLEY.floorHalf + Math.max(0, y - floorH(g, d)) / VALLEY.sideSlope;
}

/** First d at which the valley bottom has dropped to y. */
export function headOf(g: ValleyGeom, y: number): number {
  const drop = g.rimH - y;
  let lo = 0;
  let hi = VALLEY.fillEnd + 40;
  if (depthAt(hi) < drop) return hi;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (depthAt(m) < drop) lo = m;
    else hi = m;
  }
  return hi;
}

/** Carve the natural valley into the generated terrain (before the roads are built). */
export function carveValley(t: Terrain, g: ValleyGeom, seed: number): void {
  const V = VALLEY;
  const tmp = newVolumes();
  const reach = V.floorHalf + V.depth / V.sideSlope + 8;
  for (let iz = 0; iz < t.N; iz++)
    for (let ix = 0; ix < t.N; ix++) {
      const x = t.vx(ix);
      const z = t.vz(iz);
      if (x < 40 || z > -30) continue;
      const { d, s } = toValley(x, z);
      if (d < 0 || Math.abs(s) > reach) continue;
      const wall = Math.max(0, Math.abs(s) - V.floorHalf);
      // Slightly dished bottom, uneven walls with gullies, and a few small benches of harder rock.
      const n = fbm(x / 18, z / 18, seed + 41, 3);
      const target = floorH(g, d) + 0.012 * s * s + wall * V.sideSlope * (1 + 0.25 * n) + Math.max(0, n) * 0.6 * Math.min(1, wall / 4);
      const i = t.idx(ix, iz);
      const cur = t.surface(i);
      if (cur > target) t.excavateColumn(i, cur - target, tmp);
    }
}

// ---------------------------------------------------------------------------------------------
// Fill state, read from the terrain
// ---------------------------------------------------------------------------------------------
export interface ValleyStatus {
  /** Current lift index and its elevation. */
  lift: number;
  level: number;
  /** Where the valley bottom meets the lift level (start of the platform). */
  dHead: number;
  /** First station down the valley not yet filled to the lift level. */
  dFront: number;
  full: boolean;
}

const FILL_TOL = 0.4;
const STATION = 2;

function lateralSpan(g: ValleyGeom, d: number, level: number): number {
  return Math.max(0, Math.min(13, platformHalf(g, d, level) - 3));
}

/** Station d is filled when the ground across the platform stands within tolerance of the lift level. */
function stationFilled(t: Terrain, g: ValleyGeom, d: number, level: number): boolean {
  const span = lateralSpan(g, d, level);
  for (let s = -span; s <= span + 1e-6; s += Math.max(1, span / 4)) {
    const p = valleyPoint(d, s);
    if (t.heightAt(p.x, p.z) < level - FILL_TOL) return false;
  }
  return true;
}

export function valleyStatus(t: Terrain, g: ValleyGeom): ValleyStatus {
  const V = VALLEY;
  for (let k = 0; k < V.lifts.length; k++) {
    const level = g.rimH - V.lifts[k]!;
    const dHead = headOf(g, level);
    for (let d = Math.max(0, Math.floor(dHead)); d <= V.fillEnd; d += STATION) {
      if (!stationFilled(t, g, d, level)) return { lift: k, level, dHead, dFront: d, full: false };
    }
  }
  const level = g.rimH - V.lifts[V.lifts.length - 1]!;
  return { lift: V.lifts.length - 1, level, dHead: headOf(g, level), dFront: V.fillEnd, full: true };
}

/** Volume still to place below the top lift (m3), for the HUD. */
export function valleyRoom(t: Terrain, g: ValleyGeom): number {
  const V = VALLEY;
  const top = g.rimH - V.lifts[V.lifts.length - 1]!;
  let vol = 0;
  for (let d = headOf(g, top); d <= V.fillEnd; d += STATION) {
    const span = platformHalf(g, d, top);
    for (let s = -span; s <= span; s += STATION) {
      const p = valleyPoint(d, s);
      vol += Math.max(0, top - t.heightAt(p.x, p.z)) * STATION * STATION;
    }
  }
  return vol;
}

