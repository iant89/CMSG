import {
  LAYER_COUNT,
  LAYER_MATERIAL,
  L_SPOIL,
  MATERIALS,
  MAT_COUNT,
  Mat,
  newVolumes,
  type Volumes,
} from "./materials";

/**
 * Layered, excavatable heightfield.
 *
 * Every grid vertex owns a column of stratigraphic layers. `tops[l][i]` is the elevation of the
 * top of layer `l`; layers are ordered bottom to top and tops never decrease with l. Excavation
 * removes material from the top of the column downward and reports *which materials* came out,
 * so excavated material keeps its geological identity (SRS 6.2). The surface elevation is
 * `tops[L_SPOIL]`.
 */
export const TERRAIN_FLOOR = -60;
const NEIGH: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

export interface TerrainConfig {
  /** Vertices per side. */
  size: number;
  /** Cell size in metres. */
  cell: number;
  /** Chunk size in cells. */
  chunk: number;
}

export const DEFAULT_TERRAIN: TerrainConfig = { size: 193, cell: 1.5, chunk: 32 };

export class Terrain {
  readonly N: number;
  readonly C: number;
  readonly chunkCells: number;
  readonly chunksPerSide: number;
  /** Half extent of the world in metres. */
  readonly half: number;
  readonly tops: Float32Array[];
  readonly spoilMat: Uint8Array;
  /** 1 where a constructed haul/access road surface exists. */
  readonly road: Uint8Array;
  /** Surface wetness 0..1 (rain, mud). */
  readonly wet: Float32Array;
  /** Chunks whose mesh must be rebuilt. */
  readonly dirty = new Set<number>();
  /** Increments on every geometry change. */
  version = 0;
  /** Vertices that may violate their angle of repose and need relaxing. */
  readonly unstable = new Set<number>();

  constructor(cfg: TerrainConfig = DEFAULT_TERRAIN) {
    this.N = cfg.size;
    this.C = cfg.cell;
    this.chunkCells = cfg.chunk;
    this.chunksPerSide = Math.ceil((cfg.size - 1) / cfg.chunk);
    this.half = ((cfg.size - 1) * cfg.cell) / 2;
    const n = cfg.size * cfg.size;
    this.tops = Array.from({ length: LAYER_COUNT }, () => new Float32Array(n));
    this.spoilMat = new Uint8Array(n).fill(Mat.Gravel);
    this.road = new Uint8Array(n);
    this.wet = new Float32Array(n);
  }

  idx(ix: number, iz: number): number {
    return iz * this.N + ix;
  }
  inside(ix: number, iz: number): boolean {
    return ix >= 0 && iz >= 0 && ix < this.N && iz < this.N;
  }
  vx(ix: number): number {
    return ix * this.C - this.half;
  }
  vz(iz: number): number {
    return iz * this.C - this.half;
  }
  gx(x: number): number {
    return (x + this.half) / this.C;
  }
  gz(z: number): number {
    return (z + this.half) / this.C;
  }

  surface(i: number): number {
    return this.tops[L_SPOIL]![i]!;
  }

  /** Bilinear surface height at a world position (clamped to the world). */
  heightAt(x: number, z: number): number {
    const fx = Math.min(this.N - 1.001, Math.max(0, this.gx(x)));
    const fz = Math.min(this.N - 1.001, Math.max(0, this.gz(z)));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const s = this.tops[L_SPOIL]!;
    const i = iz * this.N + ix;
    const a = s[i]!;
    const b = s[i + 1]!;
    const c = s[i + this.N]!;
    const d = s[i + this.N + 1]!;
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }

  /** Unit surface normal at a world position (written into `out`). */
  normalAt(x: number, z: number, out: [number, number, number] = [0, 1, 0]): [number, number, number] {
    const e = this.C;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz);
    out[0] = -dx / l;
    out[1] = (2 * e) / l;
    out[2] = -dz / l;
    return out;
  }

  /** Nearest-vertex index for a world position. */
  nearestIndex(x: number, z: number): number {
    const ix = Math.min(this.N - 1, Math.max(0, Math.round(this.gx(x))));
    const iz = Math.min(this.N - 1, Math.max(0, Math.round(this.gz(z))));
    return iz * this.N + ix;
  }

  /** Material forming the surface of a column. */
  surfaceMaterial(i: number): Mat {
    const spoilTop = this.tops[L_SPOIL]![i]!;
    if (spoilTop - this.tops[L_SPOIL - 1]![i]! > 0.05) return this.spoilMat[i] as Mat;
    for (let l = L_SPOIL - 1; l >= 0; l--) {
      const bottom = l > 0 ? this.tops[l - 1]![i]! : TERRAIN_FLOOR;
      if (this.tops[l]![i]! - bottom > 0.02) return LAYER_MATERIAL[l]!;
    }
    return Mat.Limestone;
  }

  /** Material at a given elevation inside a column. */
  materialAt(i: number, y: number): Mat {
    for (let l = 0; l < LAYER_COUNT; l++) {
      if (y <= this.tops[l]![i]!) return l === L_SPOIL ? (this.spoilMat[i] as Mat) : LAYER_MATERIAL[l]!;
    }
    return this.spoilMat[i] as Mat;
  }

  markDirty(ix: number, iz: number): void {
    const cs = this.chunkCells;
    const cx0 = Math.max(0, Math.floor((ix - 1) / cs));
    const cx1 = Math.min(this.chunksPerSide - 1, Math.floor(ix / cs));
    const cz0 = Math.max(0, Math.floor((iz - 1) / cs));
    const cz1 = Math.min(this.chunksPerSide - 1, Math.floor(iz / cs));
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) this.dirty.add(cz * this.chunksPerSide + cx);
    this.unstable.add(iz * this.N + ix);
    this.version++;
  }

  /**
   * Remove up to `depth` metres from the top of one column. Material removed is added to `out`
   * (bank m^3, using the cell footprint `weight` 0..1). Returns the thickness removed.
   */
  excavateColumn(i: number, depth: number, out: Volumes, weight = 1): number {
    if (depth <= 0) return 0;
    let remaining = depth;
    const area = this.C * this.C * weight;
    for (let l = L_SPOIL; l >= 0 && remaining > 1e-6; l--) {
      const bottom = l > 0 ? this.tops[l - 1]![i]! : TERRAIN_FLOOR;
      const thick = this.tops[l]![i]! - bottom;
      if (thick <= 1e-6) continue;
      const take = Math.min(thick, remaining);
      out[l === L_SPOIL ? this.spoilMat[i]! : LAYER_MATERIAL[l]!]! += take * area;
      this.tops[l]![i]! -= take;
      for (let k = l + 1; k < LAYER_COUNT; k++) this.tops[k]![i] = this.tops[l]![i]!;
      remaining -= take;
    }
    return depth - remaining;
  }

  /**
   * Dig a disc: every column inside `radius` is lowered towards `floorY`, but by no more than
   * `maxStep` metres per call. Returns the volume removed (bank m^3) in `out`.
   */
  excavateDisc(x: number, z: number, radius: number, floorY: number, maxStep: number, out: Volumes, budget = Infinity): number {
    let removed = 0;
    const r = radius / this.C;
    const gx = this.gx(x);
    const gz = this.gz(z);
    const x0 = Math.max(0, Math.floor(gx - r));
    const x1 = Math.min(this.N - 1, Math.ceil(gx + r));
    const z0 = Math.max(0, Math.floor(gz - r));
    const z1 = Math.min(this.N - 1, Math.ceil(gz + r));
    const area = this.C * this.C;
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const d = Math.hypot(ix - gx, iz - gz);
        if (d > r) continue;
        const i = this.idx(ix, iz);
        const want = Math.min(maxStep, this.surface(i) - floorY);
        if (want <= 0) continue;
        const allowed = Math.min(want, (budget - removed) / area);
        if (allowed <= 0) return removed;
        const t = this.excavateColumn(i, allowed, out);
        if (t > 0) {
          removed += t * area;
          this.road[i] = 0;
          this.markDirty(ix, iz);
        }
      }
    }
    return removed;
  }

  /** Pile `volume` of `mat` around (x,z) as a smooth mound (bank m^3 conserved). */
  deposit(x: number, z: number, volume: number, mat: Mat, radius?: number): void {
    if (volume <= 0) return;
    const r = radius ?? Math.min(7, 1.6 + Math.cbrt(volume) * 0.9);
    const rc = r / this.C;
    const gx = this.gx(x);
    const gz = this.gz(z);
    const x0 = Math.max(0, Math.floor(gx - rc));
    const x1 = Math.min(this.N - 1, Math.ceil(gx + rc));
    const z0 = Math.max(0, Math.floor(gz - rc));
    const z1 = Math.min(this.N - 1, Math.ceil(gz + rc));
    let wsum = 0;
    for (let iz = z0; iz <= z1; iz++)
      for (let ix = x0; ix <= x1; ix++) {
        const w = 1 - Math.hypot(ix - gx, iz - gz) / rc;
        if (w > 0) wsum += w;
      }
    if (wsum <= 0) return;
    const area = this.C * this.C;
    const spoil = this.tops[L_SPOIL]!;
    const under = this.tops[L_SPOIL - 1]!;
    for (let iz = z0; iz <= z1; iz++)
      for (let ix = x0; ix <= x1; ix++) {
        const w = 1 - Math.hypot(ix - gx, iz - gz) / rc;
        if (w <= 0) continue;
        const add = (volume * w) / (wsum * area);
        const i = this.idx(ix, iz);
        const existing = spoil[i]! - under[i]!;
        if (existing < 0.05 || add >= existing) this.spoilMat[i] = mat;
        spoil[i]! += add;
        this.road[i] = this.road[i]! && add < 0.15 ? 1 : 0;
        this.markDirty(ix, iz);
      }
  }

  /**
   * Grade a column to exactly `target` elevation: cut if above, fill with gravel road base if
   * below. Used when building roads and pads.
   */
  gradeTo(i: number, target: number, out?: Volumes): void {
    const s = this.surface(i);
    if (s > target) this.excavateColumn(i, s - target, out ?? newVolumes());
    else if (s < target) {
      const spoil = this.tops[L_SPOIL]!;
      this.spoilMat[i] = Mat.Gravel;
      spoil[i] = target;
    }
  }

  /** Maximum stable slope (rise/run) of the surface material in a column; wet soil is weaker. */
  reposeSlope(i: number): number {
    const m = MATERIALS[this.surfaceMaterial(i)]!;
    const wet = this.wet[i]!;
    switch (m.cls) {
      // In-situ rock stands as a highwall; broken rock dumped as spoil (tipped loads, washery rejects)
      // runs out at its loose angle of repose, about 37 degrees.
      case "rock": return this.tops[L_SPOIL]![i]! - this.tops[L_SPOIL - 1]![i]! > 0.05 ? 0.75 : 3.0;
      case "coal": return 2.0;
      case "aggregate": return 0.72 * (1 - 0.2 * wet);
      default: return (m.name === "Mud" ? 0.35 : 0.8) * (1 - 0.35 * wet);
    }
  }

  /**
   * Lowest elevation a tool that can only break material up to `maxHardness` may cut to in a
   * column. Loose spoil (blasted rock, dumped fill) is always cuttable; in-situ strata harder than
   * the limit stop the tool, so a dozer blade rides on sandstone instead of slicing it.
   */
  cutFloor(i: number, maxHardness: number): number {
    if (maxHardness >= 10) return TERRAIN_FLOOR;
    for (let l = L_SPOIL - 1; l >= 0; l--) {
      const bottom = l > 0 ? this.tops[l - 1]![i]! : TERRAIN_FLOOR;
      if (this.tops[l]![i]! - bottom <= 1e-6) continue;
      if (MATERIALS[LAYER_MATERIAL[l]!]!.hardness > maxHardness) return this.tops[l]![i]!;
    }
    return TERRAIN_FLOOR;
  }

  /** Add `thickness` metres of loose `mat` on top of a column. */
  addSpoil(i: number, thickness: number, mat: Mat): void {
    if (thickness <= 0) return;
    const spoil = this.tops[L_SPOIL]!;
    const existing = spoil[i]! - this.tops[L_SPOIL - 1]![i]!;
    if (existing < 0.05 || thickness >= existing) this.spoilMat[i] = mat;
    spoil[i]! += thickness;
    if (thickness > 0.15) this.road[i] = 0;
    const ix = i % this.N;
    this.markDirty(ix, (i - ix) / this.N);
  }

  /** Place `volume` (bank m^3) of loose `mat` at a world point, split bilinearly over the 4 nearest vertices. */
  splat(x: number, z: number, volume: number, mat: Mat): void {
    if (volume <= 0) return;
    const fx = Math.min(this.N - 1.001, Math.max(0, this.gx(x)));
    const fz = Math.min(this.N - 1.001, Math.max(0, this.gz(z)));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const h = volume / (this.C * this.C);
    const i = iz * this.N + ix;
    this.addSpoil(i, h * (1 - tx) * (1 - tz), mat);
    this.addSpoil(i + 1, h * tx * (1 - tz), mat);
    this.addSpoil(i + this.N, h * (1 - tx) * tz, mat);
    this.addSpoil(i + this.N + 1, h * tx * tz, mat);
  }

  /**
   * Move material from the higher to the lower of two neighbouring columns if the slope between
   * them exceeds the angle of repose. `rate` is the fraction of the excess moved, `cap` the most
   * metres moved. Returns the volume moved (bank m^3).
   */
  relaxPair(a: number, b: number, run: number, rate = 0.35, cap = 0.6): number {
    if (this.walls.size && (this.isWalled(a) || this.isWalled(b))) return 0;
    const spoil = this.tops[L_SPOIL]!;
    const hi = spoil[a]! >= spoil[b]! ? a : b;
    const lo = hi === a ? b : a;
    const diff = spoil[hi]! - spoil[lo]!;
    const allowed = this.reposeSlope(hi) * run;
    if (diff <= allowed + 0.02) return 0;
    // Move enough to bring the pair back towards its stable slope (shared between the two columns).
    const amt = Math.min((diff - allowed) * rate, cap);
    const tmp = this.tmpVol;
    tmp.fill(0);
    const got = this.excavateColumn(hi, amt, tmp);
    if (got <= 0) return 0;
    let best = 0;
    for (let m = 1; m < MAT_COUNT; m++) if (tmp[m]! > tmp[best]!) best = m;
    const existing = spoil[lo]! - this.tops[L_SPOIL - 1]![lo]!;
    if (existing < 0.05 || got >= existing) this.spoilMat[lo] = best;
    spoil[lo]! += got;
    if (this.road[lo]) this.road[lo] = got < 0.05 ? 1 : 0;
    this.road[hi] = 0;
    const hx = hi % this.N;
    const lx = lo % this.N;
    this.markDirty(hx, (hi - hx) / this.N);
    this.markDirty(lx, (lo - lx) / this.N);
    return got * this.C * this.C;
  }
  private readonly tmpVol = newVolumes();

  /**
   * Columns currently held by a blade face, keyed by machine. Slumping into or out of them is
   * blocked, so the pile in front of a blade stands against it instead of leaking underneath.
   */
  readonly walls = new Map<string, Set<number>>();
  /** Replace (or with `cols` omitted, remove) a machine's wall; released columns are re-checked for slumping. */
  setWall(owner: string, cols?: Set<number>): void {
    const old = this.walls.get(owner);
    if (old) for (const i of old) if (!cols || !cols.has(i)) this.unstable.add(i);
    if (cols && cols.size) this.walls.set(owner, cols);
    else this.walls.delete(owner);
  }
  isWalled(i: number): boolean {
    for (const s of this.walls.values()) if (s.has(i)) return true;
    return false;
  }

  /**
   * Angle-of-repose relaxation (slope stability). Material slumps from the higher column to the
   * lower one whenever the slope between neighbours exceeds what the surface material can hold.
   * Volume is conserved and keeps its geological identity. Processes at most `budget` vertices.
   * Returns the volume moved (bank m^3).
   */
  relax(budget = 400): number {
    let moved = 0;
    let n = 0;
    for (const i of this.unstable) {
      this.unstable.delete(i);
      if (++n > budget) break;
      const ix = i % this.N;
      const iz = (i - ix) / this.N;
      for (const [dx, dz] of NEIGH) {
        const jx = ix + dx;
        const jz = iz + dz;
        if (!this.inside(jx, jz)) continue;
        moved += this.relaxPair(i, jz * this.N + jx, this.C * (dx && dz ? Math.SQRT2 : 1));
      }
    }
    return moved;
  }

  /**
   * Settle a local patch fully, e.g. the pile in front of a blade. Only pairs where both columns
   * pass `member` exchange material, so a blade face can act as a wall. Returns volume moved.
   */
  relaxRegion(verts: readonly number[], member: (i: number) => boolean, passes = 2): number {
    let moved = 0;
    for (let p = 0; p < passes; p++) {
      for (const i of verts) {
        const ix = i % this.N;
        const iz = (i - ix) / this.N;
        // Half the neighbourhood is enough: every pair is visited once from one side.
        for (let k = 0; k < NEIGH.length; k += 2) {
          const [dx, dz] = NEIGH[k]!;
          for (const sgn of [1, -1]) {
            const jx = ix + dx * sgn;
            const jz = iz + dz * sgn;
            if (!this.inside(jx, jz)) continue;
            const j = jz * this.N + jx;
            if (j < i || !member(j)) continue;
            moved += this.relaxPair(i, j, this.C * (dx && dz ? Math.SQRT2 : 1), 0.5, 0.8);
          }
        }
      }
    }
    return moved;
  }

  /** Mean wetness in the world (cheap, sampled). */
  averageWet(): number {
    let s = 0;
    let n = 0;
    for (let i = 0; i < this.wet.length; i += 37) {
      s += this.wet[i]!;
      n++;
    }
    return s / n;
  }

  /** Friction multiplier-aware surface friction at a world point. */
  frictionAt(x: number, z: number, snowCover = 0): number {
    const i = this.nearestIndex(x, z);
    const m = MATERIALS[this.surfaceMaterial(i)]!;
    const wet = this.wet[i]!;
    let mu = this.road[i] ? 0.72 : m.friction;
    const wetLoss = m.cls === "soil" ? 0.6 : m.cls === "aggregate" ? 0.35 : 0.25;
    mu *= 1 - wetLoss * wet;
    if (m.cls === "soil" && wet > 0.75) mu = Math.min(mu, 0.22);
    mu *= 1 - 0.55 * snowCover;
    return Math.max(0.08, mu);
  }
}
