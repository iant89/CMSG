import { MAT_COUNT } from "./materials";

/**
 * Heightfield of the material inside a haul truck's dump body.
 *
 * Buckets drop material where they are over the body, so it heaps there instead of forming a level
 * layer. Heaps slump toward their angle of repose, slide to the tailgate as the body is raised and
 * drain from the tailgate end, and the shovel can tamp them down with the closed bucket.
 * The aggregate `Vehicle.load` stays the source of truth for total volume; `syncBed` keeps this
 * distribution consistent with it.
 */
export interface BedSpec {
  /** Inside width (across) and length (along) of the load area, metres. */
  w: number;
  l: number;
  /** Position of the tailgate edge of the load area along the truck axis, from the truck origin. */
  z0: number;
  /** Floor height of the body above the truck's ground contact, metres (body down). */
  floorY: number;
  /** Wall height above the floor, and how far a full heap may stand above the walls. */
  rimH: number;
  heapH: number;
}

export const BED_SPECS: Record<string, BedSpec | undefined> = {
  "HT-60": { w: 3.2, l: 4.7, z0: -3.34, floorY: 2.44, rimH: 1.45, heapH: 0.45 },
  "DT-20": { w: 2.25, l: 3.15, z0: -3.0, floorY: 1.64, rimH: 1.1, heapH: 0.35 },
};

export const BED_NX = 6;
export const BED_NZ = 10;
const REPOSE = 0.62; // tan of the angle of repose for loose spoil

export interface BedGrid {
  /** Rated-capacity volume (m^3) in each cell, index = j * BED_NX + i; j = 0 is at the tailgate. */
  vol: Float32Array;
  /** Per-material volume in each cell, index = cell * MAT_COUNT + material. */
  mix: Float32Array;
  /** Nothing left to slump at this total with the body down (skips relaxBed until something changes). */
  settled?: boolean;
  settledTotal?: number;
}

export const newBedGrid = (): BedGrid => ({ vol: new Float32Array(BED_NX * BED_NZ), mix: new Float32Array(BED_NX * BED_NZ * MAT_COUNT) });

interface Ref { vehicle: { x: number; z: number; y: number; yaw: number; load: ArrayLike<number> & { [i: number]: number }; spec: { capacity: number; code: string }; bed: BedGrid | null; j: number[] } }
type Truck = Ref["vehicle"];

/** Rated m^3 per metre of heap height in one cell, so a full body stands about 15 cm over the rim. */
export function volPerMetre(s: BedSpec, cap: number): number {
  const cellsVolAtFull = cap / (BED_NX * BED_NZ);
  return cellsVolAtFull / (s.rimH + 0.15);
}
const maxHeight = (s: BedSpec) => s.rimH + s.heapH;

export const cellH = (g: BedGrid, k: number, vpm: number): number => g.vol[k]! / vpm;

export function bedTotal(g: BedGrid): number {
  let t = 0;
  for (let i = 0; i < g.vol.length; i++) t += g.vol[i]!;
  return t;
}

/** Height difference (m) past repose below which a heap is treated as at rest. */
const SLUMP_EPS = 0.01;

function moveCell(g: BedGrid, from: number, to: number, amount: number): void {
  const have = g.vol[from]!;
  if (amount <= 0 || have <= 1e-9) return;
  const f = Math.min(1, amount / have);
  for (let m = 0; m < MAT_COUNT; m++) {
    const dv = g.mix[from * MAT_COUNT + m]! * f;
    g.mix[from * MAT_COUNT + m]! -= dv;
    g.mix[to * MAT_COUNT + m]! += dv;
  }
  g.vol[from]! -= have * f;
  g.vol[to]! += have * f;
}

/** Make the distribution add up to the aggregate load: scale it, or spread evenly when it is empty. */
export function syncBed(v: Truck): BedGrid | null {
  const s = BED_SPECS[v.spec.code];
  if (!s) return null;
  if (!v.bed) v.bed = newBedGrid();
  const g = v.bed;
  let total = 0;
  const mats = new Float32Array(MAT_COUNT);
  for (let m = 0; m < MAT_COUNT; m++) {
    mats[m] = v.load[m] ?? 0;
    total += mats[m]!;
  }
  const have = bedTotal(g);
  if (total < 1e-4) {
    g.vol.fill(0);
    g.mix.fill(0);
    return g;
  }
  if (have < 1e-6) {
    // Unknown distribution (new game, loaded save, other load path): lay it evenly.
    const n = g.vol.length;
    for (let k = 0; k < n; k++) {
      g.vol[k] = total / n;
      for (let m = 0; m < MAT_COUNT; m++) g.mix[k * MAT_COUNT + m] = mats[m]! / n;
    }
    return g;
  }
  if (Math.abs(have - total) > 1e-3 * Math.max(1, total)) {
    const f = total / have;
    for (let i = 0; i < g.vol.length; i++) g.vol[i]! *= f;
    for (let i = 0; i < g.mix.length; i++) g.mix[i]! *= f;
  }
  return g;
}

/** World point to body coordinates: column/row as fractions (0..1 across, 0..1 from the tailgate). */
export function bedLocal(v: Truck, s: BedSpec, wx: number, wz: number): { u: number; w: number; lx: number; lz: number } {
  const dx = wx - v.x;
  const dz = wz - v.z;
  const along = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw) - s.z0;
  const across = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
  return { u: across / s.w + 0.5, w: along / s.l, lx: across, lz: along };
}

/** Drop material where a bucket empties: heaps up around the point of impact. */
export function bedDeposit(v: Truck, wx: number, wz: number, mix: ArrayLike<number>, amount: number): void {
  const s = BED_SPECS[v.spec.code];
  if (!s || amount <= 0) return;
  const g = v.bed ?? (v.bed = newBedGrid());
  const p = bedLocal(v, s, wx, wz);
  // Material tossed outside the body still lands inside it: clamp to the nearest point.
  const cu = Math.min(0.97, Math.max(0.03, p.u));
  const cw = Math.min(0.97, Math.max(0.03, p.w));
  const cx = cu * BED_NX - 0.5;
  const cz = cw * BED_NZ - 0.5;
  const weights = new Float32Array(g.vol.length);
  let sum = 0;
  for (let j = 0; j < BED_NZ; j++) {
    for (let i = 0; i < BED_NX; i++) {
      const dx = (i - cx) * (s.w / BED_NX);
      const dz = (j - cz) * (s.l / BED_NZ);
      const w = Math.exp(-(dx * dx + dz * dz) / (2 * 0.55 * 0.55));
      weights[j * BED_NX + i] = w;
      sum += w;
    }
  }
  let tot = 0;
  for (let m = 0; m < MAT_COUNT; m++) tot += mix[m] ?? 0;
  if (tot <= 0 || sum <= 0) return;
  g.settled = false;
  for (let k = 0; k < weights.length; k++) {
    const w = weights[k]! / sum;
    if (w < 1e-4) continue;
    g.vol[k]! += amount * w;
    for (let m = 0; m < MAT_COUNT; m++) g.mix[k * MAT_COUNT + m]! += ((mix[m] ?? 0) / tot) * amount * w;
  }
}

/** Remove material from the tailgate end first, as when the body is tipped. */
export function bedDrain(v: Truck, amount: number): void {
  const g = v.bed;
  if (!g || amount <= 0) return;
  g.settled = false;
  let left = amount;
  for (let j = 0; j < BED_NZ && left > 1e-9; j++) {
    for (let i = 0; i < BED_NX && left > 1e-9; i++) {
      const k = j * BED_NX + i;
      const take = Math.min(left, g.vol[k]!);
      if (take <= 0) continue;
      const f = take / g.vol[k]!;
      for (let m = 0; m < MAT_COUNT; m++) g.mix[k * MAT_COUNT + m]! *= 1 - f;
      g.vol[k]! -= take;
      left -= take;
    }
  }
}

/**
 * Slump heaps toward the angle of repose, spill anything above the walls' heap limit sideways,
 * and slide material toward the tailgate while the body is raised.
 */
export function relaxBed(v: Truck, dt: number): void {
  const s = BED_SPECS[v.spec.code];
  const g = v.bed;
  if (!s || !g) return;
  const tilt = Math.tan((v.j[0] ?? 0) * 0.95);
  const total = bedTotal(g);
  // A settled heap with the body down stays settled until material is added, removed or tamped.
  if (g.settled && tilt < 1e-6 && Math.abs(total - (g.settledTotal ?? -1)) < 1e-4 * Math.max(1, total)) return;
  const vpm = volPerMetre(s, v.spec.capacity);
  const dxm = s.w / BED_NX;
  const dzm = s.l / BED_NZ;
  const maxH = maxHeight(s);
  const rate = Math.min(0.5, dt * 6);
  let moved = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < BED_NZ; j++) {
      for (let i = 0; i < BED_NX; i++) {
        const k = j * BED_NX + i;
        const h = g.vol[k]! / vpm;
        if (h <= 1e-4) continue;
        // Tallest-first: look at the four neighbours and push to the ones that are too far below.
        for (let n = 0; n < 4; n++) {
          const ni = n === 0 ? i - 1 : n === 1 ? i + 1 : i;
          const nj = n === 2 ? j - 1 : n === 3 ? j + 1 : j;
          if (ni < 0 || ni >= BED_NX || nj < 0 || nj >= BED_NZ) continue;
          const dist = n < 2 ? dxm : dzm;
          const bias = n === 2 ? tilt * dzm : n === 3 ? -tilt * dzm : 0;
          const nk = nj * BED_NX + ni;
          const diff = h - g.vol[nk]! / vpm + bias - REPOSE * dist;
          // 1 cm dead band so a heap actually comes to rest instead of trickling forever.
          if (diff <= SLUMP_EPS) continue;
          const amt = Math.min(g.vol[k]! * 0.25, diff * 0.5 * vpm * rate);
          if (amt > 0) {
            moveCell(g, k, nk, amt);
            moved += amt;
          }
        }
        // Over the heap limit: spill into whichever neighbour has the most room.
        const over = g.vol[k]! / vpm - maxH;
        if (over > 0) {
          let best = -1;
          let room = 0;
          for (let n = 0; n < 4; n++) {
            const ni = n === 0 ? i - 1 : n === 1 ? i + 1 : i;
            const nj = n === 2 ? j - 1 : n === 3 ? j + 1 : j;
            if (ni < 0 || ni >= BED_NX || nj < 0 || nj >= BED_NZ) continue;
            const nk = nj * BED_NX + ni;
            const r = maxH - g.vol[nk]! / vpm;
            if (r > room) {
              room = r;
              best = nk;
            }
          }
          if (best >= 0) {
            const amt = Math.min(over, room * 0.5) * vpm;
            moveCell(g, k, best, amt);
            moved += amt;
          }
        }
      }
    }
  }
  g.settled = moved < 1e-5 * Math.max(1, total);
  g.settledTotal = bedTotal(g);
}

/** Highest point of the load above the floor, metres. */
export function bedPeak(v: Truck): number {
  const s = BED_SPECS[v.spec.code];
  const g = v.bed;
  if (!s || !g) return 0;
  const vpm = volPerMetre(s, v.spec.capacity);
  let m = 0;
  for (let k = 0; k < g.vol.length; k++) m = Math.max(m, g.vol[k]! / vpm);
  return m;
}

/** Height of the load above the floor at a world point, metres (nearest cell). */
export function bedHeightAt(v: Truck, wx: number, wz: number): number {
  const s = BED_SPECS[v.spec.code];
  const g = v.bed;
  if (!s || !g) return 0;
  const p = bedLocal(v, s, wx, wz);
  const i = Math.min(BED_NX - 1, Math.max(0, Math.floor(p.u * BED_NX)));
  const j = Math.min(BED_NZ - 1, Math.max(0, Math.floor(p.w * BED_NZ)));
  return g.vol[j * BED_NX + i]! / volPerMetre(s, v.spec.capacity);
}

/**
 * Press the closed bucket onto the load: anything above the bucket's height within its footprint is
 * pushed into lower cells nearby, which levels a heap and frees room for the next bucket.
 * Returns the volume moved.
 */
export function tampBed(v: Truck, wx: number, wy: number, wz: number, radius: number, dt: number): number {
  const s = BED_SPECS[v.spec.code];
  const g = v.bed;
  if (!s || !g) return 0;
  const vpm = volPerMetre(s, v.spec.capacity);
  const tipH = wy - (v.y + s.floorY);
  const p = bedLocal(v, s, wx, wz);
  let budget = 20 * dt;
  let moved = 0;
  const donors: number[] = [];
  for (let j = 0; j < BED_NZ; j++) {
    for (let i = 0; i < BED_NX; i++) {
      const cx = ((i + 0.5) / BED_NX - 0.5) * s.w;
      const cz = ((j + 0.5) / BED_NZ) * s.l;
      if (Math.hypot(cx - p.lx, cz - p.lz) <= radius && g.vol[j * BED_NX + i]! / vpm > tipH) donors.push(j * BED_NX + i);
    }
  }
  if (!donors.length) return 0;
  g.settled = false;
  const isDonor = new Set(donors);
  // Receivers: cells outside the footprint that are lower than the bucket, weighted by headroom.
  const recv: { k: number; w: number }[] = [];
  let wsum = 0;
  for (let k = 0; k < g.vol.length; k++) {
    if (isDonor.has(k)) continue;
    const room = Math.min(tipH + 0.05, maxHeight(s)) - g.vol[k]! / vpm;
    if (room <= 0.01) continue;
    const i = k % BED_NX;
    const j = (k / BED_NX) | 0;
    const d = Math.hypot(((i + 0.5) / BED_NX - 0.5) * s.w - p.lx, ((j + 0.5) / BED_NZ) * s.l - p.lz);
    const w = room / (1 + d * d);
    recv.push({ k, w });
    wsum += w;
  }
  if (wsum <= 0) return 0;
  for (const dk of donors) {
    const excess = (g.vol[dk]! / vpm - tipH) * vpm;
    const take = Math.min(excess, budget);
    if (take <= 0) continue;
    for (const r of recv) moveCell(g, dk, r.k, (take * r.w) / wsum);
    budget -= take;
    moved += take;
    if (budget <= 0) break;
  }
  return moved;
}
