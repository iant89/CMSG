import * as THREE from "three/webgpu";
import { MATERIALS } from "../sim/materials";
import type { Terrain } from "../sim/terrain";
import { valueNoise } from "../sim/rng";

/** Chunked terrain meshes. Excavation marks chunks dirty and only those are rebuilt. */
export class TerrainView {
  readonly group = new THREE.Group();
  readonly material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  private chunks: (THREE.Mesh | null)[] = [];
  private tmp = new THREE.Color();
  private colorCache = MATERIALS.map((m) => new THREE.Color(m.color));
  private roadColor = new THREE.Color(0x8a857b);
  private snowColor = new THREE.Color(0xeef2f6);
  snow = 0;

  constructor(private t: Terrain) {
    const n = t.chunksPerSide * t.chunksPerSide;
    this.chunks = new Array(n).fill(null);
    for (let i = 0; i < n; i++) this.build(i);
    t.dirty.clear();
  }

  /** Rebuild at most `budget` dirty chunks. Returns remaining dirty count. */
  update(budget = 6): number {
    let n = 0;
    for (const id of this.t.dirty) {
      this.build(id);
      this.t.dirty.delete(id);
      if (++n >= budget) break;
    }
    return this.t.dirty.size;
  }

  private build(id: number): void {
    const t = this.t;
    const cs = t.chunkCells;
    const cx = id % t.chunksPerSide;
    const cz = Math.floor(id / t.chunksPerSide);
    const x0 = cx * cs;
    const z0 = cz * cs;
    const nx = Math.min(cs, t.N - 1 - x0) + 1;
    const nz = Math.min(cs, t.N - 1 - z0) + 1;
    let mesh = this.chunks[id];
    let geo: THREE.BufferGeometry;
    if (!mesh) {
      geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nx * nz * 3), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nx * nz * 3), 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nx * nz * 3), 3));
      const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
      let k = 0;
      for (let z = 0; z < nz - 1; z++)
        for (let x = 0; x < nx - 1; x++) {
          const a = z * nx + x;
          idx[k++] = a;
          idx[k++] = a + nx;
          idx[k++] = a + 1;
          idx[k++] = a + 1;
          idx[k++] = a + nx;
          idx[k++] = a + nx + 1;
        }
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      mesh = new THREE.Mesh(geo, this.material);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.frustumCulled = true;
      this.chunks[id] = mesh;
      this.group.add(mesh);
    } else geo = mesh.geometry;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
    const col = geo.getAttribute("color") as THREE.BufferAttribute;
    const C = t.C;
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const ix = x0 + x;
        const iz = z0 + z;
        const i = t.idx(ix, iz);
        const h = t.surface(i);
        const k = z * nx + x;
        pos.setXYZ(k, t.vx(ix), h, t.vz(iz));
        const hl = t.surface(t.idx(Math.max(0, ix - 1), iz));
        const hr = t.surface(t.idx(Math.min(t.N - 1, ix + 1), iz));
        const hd = t.surface(t.idx(ix, Math.max(0, iz - 1)));
        const hu = t.surface(t.idx(ix, Math.min(t.N - 1, iz + 1)));
        const nxv = (hl - hr) / (2 * C);
        const nzv = (hd - hu) / (2 * C);
        const inv = 1 / Math.hypot(nxv, 1, nzv);
        nor.setXYZ(k, nxv * inv, inv, nzv * inv);
        const c = this.tmp.copy(this.colorCache[t.surfaceMaterial(i)]!);
        const n = 0.82 + 0.36 * valueNoise(ix * 0.35, iz * 0.35, 5) * 0.5 + 0.18 * valueNoise(ix * 1.3, iz * 1.3, 9);
        c.multiplyScalar(n);
        if (t.road[i]) c.lerp(this.roadColor, 0.8);
        if (this.snow > 0.02) c.lerp(this.snowColor, Math.min(1, this.snow * Math.max(0, (inv - 0.72) * 4)));
        // Mud: wet soil darkens locally.
        const w = t.wet[i]!;
        if (w > 0.6 && !t.road[i]) c.multiplyScalar(1 - (w - 0.6) * 0.5);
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
