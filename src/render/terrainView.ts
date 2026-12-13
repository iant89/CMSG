import * as THREE from "three/webgpu";
import { L_SPOIL, MATERIALS } from "../sim/materials";
import type { Terrain } from "../sim/terrain";
import { valueNoise } from "../sim/rng";

/**
 * Chunked terrain meshes with distance LOD.
 *
 * Chunks near the camera are rendered at `subdiv` x the simulation grid on each axis (4x the
 * triangles at subdiv 2). New vertices are placed with a clamped Catmull-Rom surface plus a
 * little micro relief, so cut faces, berms and ruts read as rounded ground rather than facets.
 * Distant chunks use the plain simulation grid. Vertices on chunk borders are interpolated
 * linearly along the border, which is exactly what a coarse neighbour draws, so detail levels
 * meet without cracks. Excavation marks chunks dirty and only those are rebuilt.
 */
export class TerrainView {
  readonly group = new THREE.Group();
  readonly material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  private chunks: (THREE.Mesh | null)[] = [];
  private level: Uint8Array;
  private tmp = new THREE.Color();
  private colorCache = MATERIALS.map((m) => new THREE.Color(m.color));
  private roadColor = new THREE.Color(0x8a857b);
  private snowColor = new THREE.Color(0xeef2f6);
  private indexCache = new Map<string, THREE.BufferAttribute>();
  snow = 0;
  /** Subdivision used near the camera (1 disables terrain detail). */
  subdiv = 2;
  /** Chunks whose nearest point is within this many metres use the detailed level. */
  detailDistance = 120;
  private camX = 0;
  private camZ = 0;

  constructor(private t: Terrain) {
    const n = t.chunksPerSide * t.chunksPerSide;
    this.chunks = new Array(n).fill(null);
    this.level = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.build(i, 1);
    t.dirty.clear();
  }

  /** Detail level a chunk should have for the current camera position. */
  private wantLevel(id: number): number {
    if (this.subdiv <= 1) return 1;
    const t = this.t;
    const size = t.chunkCells * t.C;
    const cx = id % t.chunksPerSide;
    const cz = Math.floor(id / t.chunksPerSide);
    const x0 = cx * size - t.half;
    const z0 = cz * size - t.half;
    const dx = Math.max(x0 - this.camX, 0, this.camX - (x0 + size));
    const dz = Math.max(z0 - this.camZ, 0, this.camZ - (z0 + size));
    return Math.hypot(dx, dz) < this.detailDistance ? this.subdiv : 1;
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

  /** Base colour of a simulation vertex (material, variation, road, mud), without snow. */
  private baseColor(ix: number, iz: number, out: THREE.Color): THREE.Color {
    const t = this.t;
    const i = t.idx(ix, iz);
    out.copy(this.colorCache[t.surfaceMaterial(i)]!);
    const n = 0.82 + 0.36 * valueNoise(ix * 0.35, iz * 0.35, 5) * 0.5 + 0.18 * valueNoise(ix * 1.3, iz * 1.3, 9);
    out.multiplyScalar(n);
    if (t.road[i]) out.lerp(this.roadColor, 0.8);
    const w = t.wet[i]!;
    if (w > 0.6 && !t.road[i]) out.multiplyScalar(1 - (w - 0.6) * 0.5);
    return out;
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
    if (!t.road[i]) h += (valueNoise(gx * 0.9, gz * 0.9, 13) - 0.5) * 0.08;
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
      geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nx * nz * 3), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nx * nz * 3), 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nx * nz * 3), 3));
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
    // Heights with a one-vertex apron for normals.
    const ax = nx + 2;
    const hs = new Float32Array(ax * (nz + 2));
    const gx0 = x0 * S;
    const gz0 = z0 * S;
    for (let z = -1; z <= nz; z++) for (let x = -1; x <= nx; x++) hs[(z + 1) * ax + x + 1] = this.fineHeight(gx0 + x, gz0 + z, S);
    // Corner colours of the simulation cells this chunk covers.
    const cw = cnx + 1;
    const cc = new Float32Array(cw * (cnz + 1) * 3);
    for (let z = 0; z <= cnz; z++)
      for (let x = 0; x <= cnx; x++) {
        const c = this.baseColor(x0 + x, z0 + z, this.tmp);
        const o = (z * cw + x) * 3;
        cc[o] = c.r;
        cc[o + 1] = c.g;
        cc[o + 2] = c.b;
      }
    const step = t.C / S;
    const snowy = this.snow > 0.02;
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
        // Colour: bilinear blend of cell corners, with fine grain on sub-vertices.
        const fx = x / S;
        const fz = z / S;
        const ix = Math.min(cnx - 1, Math.floor(fx));
        const iz = Math.min(cnz - 1, Math.floor(fz));
        const tx = fx - ix;
        const tz = fz - iz;
        const o00 = (iz * cw + ix) * 3;
        const o10 = o00 + 3;
        const o01 = o00 + cw * 3;
        const o11 = o01 + 3;
        let r = 0;
        let g = 0;
        let b = 0;
        const w00 = (1 - tx) * (1 - tz);
        const w10 = tx * (1 - tz);
        const w01 = (1 - tx) * tz;
        const w11 = tx * tz;
        r = cc[o00]! * w00 + cc[o10]! * w10 + cc[o01]! * w01 + cc[o11]! * w11;
        g = cc[o00 + 1]! * w00 + cc[o10 + 1]! * w10 + cc[o01 + 1]! * w01 + cc[o11 + 1]! * w11;
        b = cc[o00 + 2]! * w00 + cc[o10 + 2]! * w10 + cc[o01 + 2]! * w01 + cc[o11 + 2]! * w11;
        const c = this.tmp.setRGB(r, g, b);
        if (S > 1 && (x % S !== 0 || z % S !== 0)) c.multiplyScalar(0.93 + 0.14 * valueNoise((gx0 + x) * 0.7, (gz0 + z) * 0.7, 21));
        if (snowy) c.lerp(this.snowColor, Math.min(1, this.snow * Math.max(0, (inv - 0.72) * 4)));
        col.setXYZ(k, c.r, c.g, c.b);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    col.needsUpdate = true;
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
  }

  /** Rebuild every chunk's colours (wetness changes etc.). */
  refreshAll(): void {
    for (let i = 0; i < this.chunks.length; i++) this.t.dirty.add(i);
  }
}

/** Catmull-Rom interpolation between p1 and p2. */
function cr(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}
