import { MATERIALS, MAT_COUNT } from "../sim/materials";

/**
 * Pure maths for how a hauler's payload looks (no three.js, so it can be unit tested).
 * The renderer turns these into a vertex-coloured heightfield inside the dump body.
 */

/** Fraction of the body's rated capacity that is full, 0..1 (overfill is clamped). */
export function fillFraction(load: ArrayLike<number>, capacity: number): number {
  let v = 0;
  for (let i = 0; i < MAT_COUNT; i++) v += load[i] ?? 0;
  return capacity > 0 ? Math.max(0, Math.min(1, v / capacity)) : 0;
}

/** Below this fraction the body is drawn empty. */
export const EMPTY_FILL = 0.004;

/** Cumulative material shares, in material order, ending at exactly 1. Empty load gives []. */
export function materialShares(load: ArrayLike<number>): { mat: number; upTo: number }[] {
  let total = 0;
  for (let i = 0; i < MAT_COUNT; i++) total += Math.max(0, load[i] ?? 0);
  if (total <= 1e-9) return [];
  const out: { mat: number; upTo: number }[] = [];
  let acc = 0;
  for (let i = 0; i < MAT_COUNT; i++) {
    const v = Math.max(0, load[i] ?? 0);
    if (v <= 0) continue;
    acc += v / total;
    out.push({ mat: i, upTo: acc });
  }
  out[out.length - 1]!.upTo = 1;
  return out;
}

/** Which material a point of the heap is made of, given a 0..1 noise value. */
export function pickMaterial(shares: { mat: number; upTo: number }[], u: number): number {
  for (const s of shares) if (u < s.upTo) return s.mat;
  return shares.length ? shares[shares.length - 1]!.mat : 0;
}

/** Mean colour of a mix, weighted by volume, as 0..1 RGB. */
export function mixColor(load: ArrayLike<number>): [number, number, number] {
  let r = 0, g = 0, b = 0, t = 0;
  for (let i = 0; i < MAT_COUNT; i++) {
    const v = Math.max(0, load[i] ?? 0);
    if (v <= 0) continue;
    const c = MATERIALS[i]!.color;
    r += v * ((c >> 16) & 255);
    g += v * ((c >> 8) & 255);
    b += v * (c & 255);
    t += v;
  }
  return t > 0 ? [r / t / 255, g / t / 255, b / t / 255] : [0.16, 0.16, 0.18];
}

/** Size of surface lumps (metres) for a material: blasted rock is chunky, soil and mud smooth. */
export function lumpSize(mat: number): number {
  switch (MATERIALS[mat]!.cls) {
    case "rock": return 0.1;
    case "coal": return 0.07;
    case "aggregate": return 0.05;
    default: return 0.03;
  }
}

/**
 * Heap surface height above the body floor at a point of the bed, in metres.
 * `u`, `v` are -1..1 across the width and along the length (v = -1 at the tailgate).
 * `rimH` is the wall height above the floor; a full body is heaped `heapH` above it.
 * Height is linear in `f`, so the heap's volume is proportional to percent of capacity.
 * `tilt` (0..1) slides the material toward the tailgate as the body is raised.
 */
export function heapHeight(f: number, u: number, v: number, rimH: number, heapH: number, tilt = 0): number {
  if (f <= EMPTY_FILL) return 0;
  const vs = Math.max(-1, Math.min(1, v + tilt * 0.9));
  const top = rimH + heapH;
  const base = rimH / top;
  const dome = (1 - u * u) * (1 - vs * vs * vs * vs);
  // Tilting piles the load against the tailgate end.
  return f * top * (base + (1 - base) * dome);
}

/**
 * Fine granular relief in -0.5..0.5 for a point (a, b) in metres: two octaves of value noise at
 * grain scale (about 4 and 11 cm) so loose dirt or gravel reads as grains, not as rounded lumps.
 */
export function grainNoise(a: number, b: number): number {
  return valueNoise(a * 24, b * 24) * 0.45 + valueNoise(a * 9 + 40, b * 9 - 17) * 0.55 - 0.5;
}

/** Per-grain brightness multiplier: mostly mild variation with the odd dark or pale stone. */
export function grainShade(i: number, j: number): number {
  const h = hash2(i * 3 + 101, j * 5 + 7);
  const stone = hash2(i + 977, j + 313);
  return 0.72 + h * 0.5 + (stone > 0.9 ? -0.32 : stone < 0.06 ? 0.3 : 0);
}

/** Cheap deterministic hash noise in 0..1. */
export function hash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in 0..1 so mixed materials form blobs rather than per-vertex speckle. */
export function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
