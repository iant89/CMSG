import * as THREE from "three/webgpu";
import { L_SPOIL, MATERIALS } from "../sim/materials";
import { TERRAIN_FLOOR, type Terrain } from "../sim/terrain";
import { createTerrainMaterial, loadTerrainTextures, type TerrainMaterialHandles } from "./terrainMaterial";
import { valueNoise } from "../sim/rng";

/**
 * Chunked terrain meshes with distance LOD.
 *
 * Three detail levels: chunks within `nearDistance` of the camera use `nearSubdiv` x the
 * simulation grid on each axis, chunks within `detailDistance` use `subdiv` x, the rest the plain
 * grid. New vertices are placed with a clamped Catmull-Rom surface plus micro relief that grows
 * on steep cut faces, so faces read as rough broken rock rather than facets. Vertices on chunk
 * borders are interpolated linearly along the border, which is exactly what a coarser neighbour
 * draws, so detail levels meet without cracks. Excavation marks chunks dirty and only those are
 * rebuilt.
 *
 * Colour comes from the shader in terrainMaterial.ts, which picks the stratum at each pixel's
 * height from per-vertex stratum tops. Those tops are the *original* geology: once a layer is dug
 * away the sim collapses its top onto the new surface, so the view remembers the last intact
 * value (and fills from the nearest intact vertex after a load). That is what lets a highwall
 * show its seams.
 */
export class TerrainView {
  readonly group = new THREE.Group();
  material: THREE.MeshStandardNodeMaterial;
  private handles: TerrainMaterialHandles;
  private chunks: (THREE.Mesh | null)[] = [];
  private level: Uint8Array;
  private tmp = new THREE.Color();
  private colorCache = MATERIALS.map((m) => new THREE.Color(m.color));
  private indexCache = new Map<string, THREE.BufferAttribute>();
  /** Remembered stratum tops (original geology) for layers 0..6, per simulation vertex. */
  private geo: Float32Array[];
  private texKey = "";
  private texLoad = 0;
  /** Subdivision used in the middle ring (1 disables terrain detail). */
  subdiv = 2;
  /** Subdivision used close to the camera. */
  nearSubdiv = 4;
  /** Chunks whose nearest point is within this many metres use `subdiv`. */
  detailDistance = 120;
  /** Chunks whose nearest point is within this many metres use `nearSubdiv`. */
  nearDistance = 40;
  private camX = 0;
  private camZ = 0;

  constructor(private t: Terrain) {
    const n = t.chunksPerSide * t.chunksPerSide;
    this.chunks = new Array(n).fill(null);
    this.level = new Uint8Array(n);
    this.geo = Array.from({ length: L_SPOIL }, () => new Float32Array(t.N * t.N));
    this.resetGeology();
    this.handles = createTerrainMaterial(null, { noise: true });
    this.material = this.handles.material;
    for (let i = 0; i < n; i++) this.build(i, 1);
    t.dirty.clear();
  }

  set snow(v: number) {
    this.handles.snow.value = v;
  }
  get snow(): number {
    return this.handles.snow.value;
  }
  /** Average surface wetness 0..1 (gloss and darkening). */
  setWet(v: number): void {
    this.handles.wet.value = v;
  }

  /**
   * Choose texture resolution and shader features for a quality tier. Textures load in the
   * background; until then the untextured shader (same strata and bedding) is used.
   */
  setTextureQuality(size: 512 | 1024, bump: boolean, noise: boolean): void {
    const key = `${size}/${bump}/${noise}`;
    if (key === this.texKey) return;
    this.texKey = key;
    const ticket = ++this.texLoad;
    loadTerrainTextures(size, bump)
      .then((tex) => {
        if (ticket !== this.texLoad) return;
        this.swapMaterial(createTerrainMaterial(tex, { noise }));
      })
      .catch((e) => console.warn("Terrain textures failed to load; using untextured terrain.", e));
  }

  private swapMaterial(h: TerrainMaterialHandles): void {
    h.snow.value = this.handles.snow.value;
    h.wet.value = this.handles.wet.value;
    const old = this.material;
    this.handles = h;
    this.material = h.material;
    for (const m of this.chunks) if (m) m.material = h.material;
    old.dispose();
  }

  /** Detail level a chunk should have for the current camera position. */
  private wantLevel(id: number): number {
    if (this.subdiv <= 1 && this.nearSubdiv <= 1) return 1;
    const t = this.t;
    const size = t.chunkCells * t.C;
    const cx = id % t.chunksPerSide;
    const cz = Math.floor(id / t.chunksPerSide);
    const x0 = cx * size - t.half;
    const z0 = cz * size - t.half;
    const dx = Math.max(x0 - this.camX, 0, this.camX - (x0 + size));
    const dz = Math.max(z0 - this.camZ, 0, this.camZ - (z0 + size));
    const d = Math.hypot(dx, dz);
    if (d < this.nearDistance) return Math.max(this.nearSubdiv, this.subdiv, 1);
    return d < this.detailDistance ? Math.max(this.subdiv, 1) : 1;
  }

  /**
   * Rebuild at most `budget` dirty chunks, then switch at most `lodBudget` chunks to the level
   * their distance asks for (nearest first). Returns remaining dirty count.
   */
  update(budget = 6, camX = this.camX, camZ = this.camZ, lodBudget = 2): number {
    this.camX = camX;
    this.camZ = camZ;
    // Budget is in coarse-chunk units; a detailed chunk costs subdiv^2 of them.
    let n = 0;
    for (const id of this.t.dirty) {
      const lv = this.wantLevel(id);
      this.build(id, lv);
      this.t.dirty.delete(id);
      if ((n += lv * lv) >= budget) break;
    }
    if (lodBudget > 0) {
      const pending: [number, number][] = [];
      for (let id = 0; id < this.chunks.length; id++) {
        const want = this.wantLevel(id);
        if (want !== this.level[id]) pending.push([want > this.level[id]! ? 0 : 1, id]);
      }
      if (pending.length) {
        // Upgrades first (they are what the player is looking at), then downgrades.
        pending.sort((a, b) => a[0] - b[0]);
        for (let i = 0; i < Math.min(lodBudget, pending.length); i++) {
          const id = pending[i]![1];
          this.build(id, this.wantLevel(id));
          this.t.dirty.delete(id);
        }
      }
    }
    return this.t.dirty.size;
  }

  /** Total triangles currently drawn by terrain. */
  get triangles(): number {
    let n = 0;
    for (const m of this.chunks) if (m?.geometry.index) n += m.geometry.index.count / 3;
    return n;
  }

  private indices(nx: number, nz: number): THREE.BufferAttribute {
    const key = `${nx}x${nz}`;
    let a = this.indexCache.get(key);
    if (a) return a;
    const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
    let k = 0;
    for (let z = 0; z < nz - 1; z++)
      for (let x = 0; x < nx - 1; x++) {
        const v = z * nx + x;
        idx[k++] = v;
        idx[k++] = v + nx;
        idx[k++] = v + 1;
        idx[k++] = v + 1;
        idx[k++] = v + nx;
        idx[k++] = v + nx + 1;
      }
    a = new THREE.BufferAttribute(idx, 1);
    this.indexCache.set(key, a);
    return a;
  }

  /**
   * Rebuild the remembered geology for the whole map from the current columns: intact stratum
   * tops are taken as they are, dug-away ones are filled from the nearest intact vertex. Used at
   * start and after loading a save.
   */
  resetGeology(): void {
    const t = this.t;
    const N = t.N;
    const n = N * N;
    const top = topLayers(t);
    const dist = new Float32Array(n);
    const D = Math.SQRT2;
    for (let l = 0; l < L_SPOIL; l++) {
      const g = this.geo[l]!;
      const src = t.tops[l]!;
      for (let i = 0; i < n; i++) {
        if (intact(top[i]!, l)) {
          g[i] = src[i]!;
          dist[i] = 0;
        } else {
          g[i] = src[i]!;
          dist[i] = Infinity;
        }
      }
      // Two-pass chamfer propagation of the nearest intact value.
      const relax = (i: number, j: number, c: number) => {
        const dj = dist[j]! + c;
        if (dj < dist[i]!) {
          dist[i] = dj;
          g[i] = g[j]!;
        }
      };
      for (let z = 0; z < N; z++)
        for (let x = 0; x < N; x++) {
          const i = z * N + x;
          if (x > 0) relax(i, i - 1, 1);
          if (z > 0) {
            relax(i, i - N, 1);
            if (x > 0) relax(i, i - N - 1, D);
            if (x < N - 1) relax(i, i - N + 1, D);
          }
        }
      for (let z = N - 1; z >= 0; z--)
        for (let x = N - 1; x >= 0; x--) {
          const i = z * N + x;
          if (x < N - 1) relax(i, i + 1, 1);
          if (z < N - 1) {
            relax(i, i + N, 1);
            if (x < N - 1) relax(i, i + N + 1, D);
            if (x > 0) relax(i, i + N - 1, D);
          }
        }
    }
    for (let i = 0; i < n; i++) this.settleGeology(i);
  }

  /** Update remembered geology for one vertex after the columns changed. */
  private touchGeology(i: number, top: number): void {
    const t = this.t;
    for (let l = 0; l < L_SPOIL; l++) if (intact(top, l)) this.geo[l]![i] = t.tops[l]![i]!;
    this.settleGeology(i);
  }

  /** Keep remembered tops at or above the real ones (material that is there stays visible) and in order. */
  private settleGeology(i: number): void {
    const t = this.t;
    let prev = -Infinity;
    for (let l = 0; l < L_SPOIL; l++) {
      const g = this.geo[l]!;
      const v = Math.max(g[i]!, t.tops[l]![i]!, prev);
      g[i] = v;
      prev = v;
    }
  }

  /** Spoil tint (linear) and texture mix for a simulation vertex. */
  private spoilLook(i: number, ix: number, iz: number, out: THREE.Color): { rock: number; coal: number } {
    const t = this.t;
    const m = t.spoilMat[i]!;
    out.copy(this.colorCache[m]!);
    // Spoil textures already carry the material's grain; keep only gentle tone variation.
    out.multiplyScalar(0.8 + 0.18 * valueNoise(ix * 0.35, iz * 0.35, 5));
    const cls = MATERIALS[m]!.cls;
    if (cls === "aggregate") out.multiplyScalar(0.85);
    return { rock: cls === "rock" ? 1 : 0, coal: cls === "coal" ? 1 : 0 };
  }

  /**
   * Height at fine-grid coordinate (gx, gz) for subdivision S. Border lines of chunks are linear
   * so neighbouring chunks at any level agree; interiors use clamped Catmull-Rom plus relief.
   */
  private fineHeight(gx: number, gz: number, S: number): number {
    const t = this.t;
    const N = t.N;
    const s = t.tops[L_SPOIL]!;
    const maxG = (N - 1) * S;
    gx = Math.max(0, Math.min(maxG, gx));
    gz = Math.max(0, Math.min(maxG, gz));
    const ix = Math.min(N - 2, Math.floor(gx / S));
    const iz = Math.min(N - 2, Math.floor(gz / S));
    const tx = gx / S - ix;
    const tz = gz / S - iz;
    const i = iz * N + ix;
    const a = s[i]!;
    const b = s[i + 1]!;
    const c = s[i + N]!;
    const d = s[i + N + 1]!;
    if (tx === 0 && tz === 0) return a;
    const cs = t.chunkCells * S;
    if (S === 1 || gx % cs === 0 || gz % cs === 0) return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
    const at = (x: number, z: number) => s[Math.max(0, Math.min(N - 1, z)) * N + Math.max(0, Math.min(N - 1, x))]!;
    const row = (z: number) => cr(at(ix - 1, z), at(ix, z), at(ix + 1, z), at(ix + 2, z), tx);
    let h = cr(row(iz - 1), row(iz), row(iz + 1), row(iz + 2), tz);
    const lo = Math.min(a, b, c, d);
    const hi = Math.max(a, b, c, d);
    h = Math.max(lo, Math.min(hi, h));
    if (!t.road[i]) {
      // Relief in world units (independent of S). Steep cells (cut faces) get blocky, larger
      // relief so highwalls look broken rather than smooth; gentle ground stays near smooth.
      const wx = ix + tx;
      const wz = iz + tz;
      const steep = Math.min(1, (hi - lo) / (t.C * 2.5));
      const amp = 0.04 + 0.3 * steep;
      const r = valueNoise(wx * 1.8, wz * 1.8, 13) - 0.5 + (valueNoise(wx * 4.1, wz * 4.1, 29) - 0.5) * 0.5 * steep;
      h = Math.max(lo - 0.05, Math.min(hi + 0.05, h + r * amp));
    }
    return h;
  }

  private build(id: number, S: number): void {
    const t = this.t;
    const cs = t.chunkCells;
    const cx = id % t.chunksPerSide;
    const cz = Math.floor(id / t.chunksPerSide);
    const x0 = cx * cs;
    const z0 = cz * cs;
    const cnx = Math.min(cs, t.N - 1 - x0);
    const cnz = Math.min(cs, t.N - 1 - z0);
    const nx = cnx * S + 1;
    const nz = cnz * S + 1;
    let mesh = this.chunks[id];
    let geo: THREE.BufferGeometry;
    if (!mesh || this.level[id] !== S) {
      if (mesh) mesh.geometry.dispose();
      const nv = nx * nz;
      geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      geo.setAttribute("geoA", new THREE.BufferAttribute(new Float32Array(nv * 4), 4));
      geo.setAttribute("geoB", new THREE.BufferAttribute(new Float32Array(nv * 4), 4));
      geo.setAttribute("surf", new THREE.BufferAttribute(new Float32Array(nv * 4), 4));
      geo.setIndex(this.indices(nx, nz));
      if (!mesh) {
        mesh = new THREE.Mesh(geo, this.material);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        mesh.frustumCulled = true;
        this.chunks[id] = mesh;
        this.group.add(mesh);
      } else mesh.geometry = geo;
      this.level[id] = S;
    } else geo = mesh.geometry;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
    const col = geo.getAttribute("color") as THREE.BufferAttribute;
    const gA = geo.getAttribute("geoA") as THREE.BufferAttribute;
    const gB = geo.getAttribute("geoB") as THREE.BufferAttribute;
    const sf = geo.getAttribute("surf") as THREE.BufferAttribute;
    // Heights with a one-vertex apron for normals.
    const ax = nx + 2;
    const hs = new Float32Array(ax * (nz + 2));
    const gx0 = x0 * S;
    const gz0 = z0 * S;
    for (let z = -1; z <= nz; z++) for (let x = -1; x <= nx; x++) hs[(z + 1) * ax + x + 1] = this.fineHeight(gx0 + x, gz0 + z, S);
    // Per simulation corner: 16 floats (spoil tint rgb, geology 7, spoil depth, road, wet, rock, coal, pad).
    const cw = cnx + 1;
    const K = 16;
    const cc = new Float32Array(cw * (cnz + 1) * K);
    const N = t.N;
    for (let z = 0; z <= cnz; z++)
      for (let x = 0; x <= cnx; x++) {
        const ix = x0 + x;
        const iz = z0 + z;
        const i = iz * N + ix;
        this.touchGeology(i, topLayer(t, i));
        const look = this.spoilLook(i, ix, iz, this.tmp);
        const o = (z * cw + x) * K;
        cc[o] = this.tmp.r;
        cc[o + 1] = this.tmp.g;
        cc[o + 2] = this.tmp.b;
        for (let l = 0; l < L_SPOIL; l++) cc[o + 3 + l] = this.geo[l]![i]!;
        cc[o + 10] = t.tops[L_SPOIL]![i]! - t.tops[L_SPOIL - 1]![i]!;
        cc[o + 11] = t.road[i]!;
        cc[o + 12] = t.wet[i]!;
        cc[o + 13] = look.rock;
        cc[o + 14] = look.coal;
      }
    const step = t.C / S;
    const v = new Float32Array(K);
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const k = z * nx + x;
        const hi = (z + 1) * ax + x + 1;
        const h = hs[hi]!;
        pos.setXYZ(k, t.vx(x0) + x * step, h, t.vz(z0) + z * step);
        const nxv = (hs[hi - 1]! - hs[hi + 1]!) / (2 * step);
        const nzv = (hs[hi - ax]! - hs[hi + ax]!) / (2 * step);
        const inv = 1 / Math.hypot(nxv, 1, nzv);
        nor.setXYZ(k, nxv * inv, inv, nzv * inv);
        // Bilinear blend of the cell's corner data.
        const fx = x / S;
        const fz = z / S;
        const ix = Math.min(cnx - 1, Math.floor(fx));
        const iz = Math.min(cnz - 1, Math.floor(fz));
        const tx = fx - ix;
        const tz = fz - iz;
        const o00 = (iz * cw + ix) * K;
        const o10 = o00 + K;
        const o01 = o00 + cw * K;
        const o11 = o01 + K;
        const w00 = (1 - tx) * (1 - tz);
        const w10 = tx * (1 - tz);
        const w01 = (1 - tx) * tz;
        const w11 = tx * tz;
        for (let j = 0; j < 15; j++) v[j] = cc[o00 + j]! * w00 + cc[o10 + j]! * w10 + cc[o01 + j]! * w01 + cc[o11 + j]! * w11;
        col.setXYZ(k, v[0]!, v[1]!, v[2]!);
        gA.setXYZW(k, v[3]!, v[4]!, v[5]!, v[6]!);
        gB.setXYZW(k, v[7]!, v[8]!, v[9]!, v[10]!);
        sf.setXYZW(k, v[11]!, v[12]!, v[13]!, v[14]!);
      }
    }
    for (const a of [pos, nor, col, gA, gB, sf]) a.needsUpdate = true;
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
  }

  /** Rebuild every chunk (wetness changes etc.). */
  refreshAll(): void {
    for (let i = 0; i < this.chunks.length; i++) this.t.dirty.add(i);
  }

  /** The whole terrain was replaced (save loaded): rebuild remembered geology and every chunk. */
  reload(): void {
    this.resetGeology();
    this.refreshAll();
  }
}

/** Highest stratum (0..6) at vertex i that still has thickness, or -1. */
function topLayer(t: Terrain, i: number): number {
  for (let l = L_SPOIL - 1; l >= 0; l--) {
    const bottom = l > 0 ? t.tops[l - 1]![i]! : TERRAIN_FLOOR;
    if (t.tops[l]![i]! - bottom > 0.02) return l;
  }
  return -1;
}

function topLayers(t: Terrain): Int8Array {
  const out = new Int8Array(t.N * t.N);
  for (let i = 0; i < out.length; i++) out[i] = topLayer(t, i);
  return out;
}

/**
 * Whether stratum top `l` is still where geology put it: true if any stratum above it remains,
 * or (for topsoil, which has nothing above) if topsoil itself remains.
 */
function intact(top: number, l: number): boolean {
  return top > l || (l === L_SPOIL - 1 && top === l);
}

/** Catmull-Rom interpolation between p1 and p2. */
function cr(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}
