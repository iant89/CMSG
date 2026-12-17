import * as THREE from "three/webgpu";
import { MATERIALS, MAT_COUNT } from "../sim/materials";
import { BED_NX, BED_NZ, BED_SPECS, volPerMetre, type BedGrid } from "../sim/bedgrid";
import type { Vehicle } from "../sim/vehicles";
import { createGrainMaterial } from "./grainMaterial";
import { EMPTY_FILL, fillFraction, grainNoise, grainShade, hash2, heapHeight, lumpSize, materialShares, pickMaterial, valueNoise } from "./loadShape";

/** Placement of the load area in the parent's local space; y is the floor surface. */
export interface LoadBox {
  w: number;
  l: number;
  cx: number;
  cy: number;
  cz: number;
  /** Wall height above the floor, and extra heap height above it at 100% full (used by buckets). */
  rimH: number;
  heapH: number;
}

/**
 * A payload as a separate attachable mesh: a vertex-coloured heightfield. For a dump body the
 * heights come from the simulation's bed grid, so heaps form where buckets land, slump, slide to
 * the tailgate and get tamped flat. For buckets it is a simple heap whose height follows percent of
 * capacity. Colours follow the actual material mix (coal black, topsoil olive, sandstone buff...).
 * Add `mesh` to the parent group and call `updateBed` / `updateMix` each frame; it only rebuilds
 * its geometry when the load changes.
 */
let grainMat: THREE.MeshStandardNodeMaterial | null = null;
const grainMaterial = (): THREE.MeshStandardNodeMaterial => (grainMat ??= createGrainMaterial());

export class BedLoad {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private nx: number;
  private nz: number;
  private key = "";
  private col3 = new THREE.Color();

  /** `fine` (buckets, medium/high) uses a grid dense enough for grain-scale relief. */
  constructor(private box: LoadBox, hi: boolean, private fine = false) {
    this.nx = fine ? 28 : hi ? 18 : 6;
    this.nz = fine ? 36 : hi ? 30 : 10;
    const n = (this.nx + 1) * (this.nz + 1);
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const idx: number[] = [];
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const a = j * (this.nx + 1) + i;
        const b = a + 1, c = a + this.nx + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    g.setAttribute("position", this.pos);
    g.setAttribute("color", this.col);
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, fine ? grainMaterial() : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  /** Dump body: heights and materials straight from the simulation's bed grid. */
  updateBed(v: Vehicle): void {
    const g = v.bed;
    const s = BED_SPECS[v.spec.code];
    const total = v.load.reduce((a, b) => a + b, 0);
    if (!g || !s || total / v.spec.capacity <= EMPTY_FILL) {
      this.mesh.visible = false;
      this.key = "";
      return;
    }
    this.mesh.visible = true;
    let sig = 0;
    for (let k = 0; k < g.vol.length; k++) sig += g.vol[k]! * (1 + (k % 11));
    for (let k = 0; k < g.mix.length; k++) sig += g.mix[k]! * (1 + (k % 13)) * 0.37;
    const key = sig.toFixed(3);
    if (key === this.key) return;
    this.key = key;
    this.build(g, volPerMetre(s, v.spec.capacity), total);
  }

  /** Bucket-style payload: one smooth heap sized by percent of capacity, coloured by the mix. */
  updateMix(load: ArrayLike<number>, capacity: number): void {
    const f = fillFraction(load, capacity);
    if (f <= EMPTY_FILL) {
      this.mesh.visible = false;
      this.key = "";
      return;
    }
    this.mesh.visible = true;
    const shares = materialShares(load);
    const key = `${Math.round(f * 200)}|${shares.map((s) => `${s.mat}:${Math.round(s.upTo * 50)}`).join(",")}`;
    if (key === this.key) return;
    this.key = key;
    const { w, l, cx, cy, cz, rimH, heapH } = this.box;
    const lump = lumpSize(pickMaterial(shares, 0.5));
    const p = this.pos.array as Float32Array;
    for (let j = 0; j <= this.nz; j++) {
      const v = (j / this.nz) * 2 - 1;
      for (let i = 0; i <= this.nx; i++) {
        const u = (i / this.nx) * 2 - 1;
        const k = j * (this.nx + 1) + i;
        const gx = (u * w) / 2, gz = (v * l) / 2;
        const n = this.fine ? grainNoise(gx, gz) : valueNoise(i * 0.9 + 7, j * 0.9) - 0.5 + (hash2(i, j) - 0.5) * 0.6;
        const edge = Math.abs(u) > 0.999 || Math.abs(v) > 0.999;
        const h = Math.max(0.02, heapHeight(f, u, v, rimH, heapH) + (edge ? 0 : n * lump * 1.2 * Math.min(1, f * 4)));
        p[k * 3] = cx + (u * w) / 2;
        p[k * 3 + 1] = cy + h;
        p[k * 3 + 2] = cz + (v * l) / 2;
        this.paint(k, i, j, n, pickMaterial(shares, valueNoise(i * 0.55 + 3, j * 0.55 + 11)));
      }
    }
    this.finish();
  }

  private paint(k: number, i: number, j: number, n: number, mat: number): void {
    const c = this.col.array as Float32Array;
    this.col3.setHex(MATERIALS[mat]!.color);
    const shade = this.fine ? grainShade(i, j) * (1 + n * 0.5) : 0.85 + hash2(i + 31, j + 17) * 0.3 + n * 0.15;
    c[k * 3] = this.col3.r * shade;
    c[k * 3 + 1] = this.col3.g * shade;
    c[k * 3 + 2] = this.col3.b * shade;
  }

  private finish(): void {
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.geometry.computeBoundingSphere();
  }

  private build(g: BedGrid, vpm: number, total: number): void {
    const { w, l, cx, cy, cz } = this.box;
    const p = this.pos.array as Float32Array;
    const hAt = (ci: number, cj: number) => g.vol[Math.min(BED_NZ - 1, Math.max(0, cj)) * BED_NX + Math.min(BED_NX - 1, Math.max(0, ci))]! / vpm;
    const lumpShares = materialShares(g.mix.length ? sumMix(g) : []);
    const lump = lumpShares.length ? lumpSize(pickMaterial(lumpShares, 0.5)) : 0.05;
    for (let j = 0; j <= this.nz; j++) {
      const w01 = j / this.nz;
      const fz = w01 * BED_NZ - 0.5;
      const j0 = Math.floor(fz), tz = fz - j0;
      for (let i = 0; i <= this.nx; i++) {
        const u01 = i / this.nx;
        const fx = u01 * BED_NX - 0.5;
        const i0 = Math.floor(fx), tx = fx - i0;
        const h = (hAt(i0, j0) * (1 - tx) + hAt(i0 + 1, j0) * tx) * (1 - tz) + (hAt(i0, j0 + 1) * (1 - tx) + hAt(i0 + 1, j0 + 1) * tx) * tz;
        const n = this.fine ? grainNoise((u01 - 0.5) * w, (w01 - 0.5) * l) : valueNoise(i * 0.9 + 7, j * 0.9) - 0.5 + (hash2(i, j) - 0.5) * 0.6;
        const edge = i === 0 || j === 0 || i === this.nx || j === this.nz;
        // Lumps only where there is material, so bare floor stays flat.
        const hh = h > 0.03 ? Math.max(0.02, h + (edge ? 0 : n * lump * (this.fine ? 1.2 : 1) * Math.min(1, h * 2))) : 0.01;
        const k = j * (this.nx + 1) + i;
        p[k * 3] = cx + (u01 - 0.5) * w;
        p[k * 3 + 1] = cy + hh;
        p[k * 3 + 2] = cz + (w01 - 0.5) * l;
        // Material of the nearest cell, with blotchy noise so mixed loads read as mixed.
        const ci = Math.min(BED_NX - 1, Math.max(0, Math.round(fx)));
        const cj = Math.min(BED_NZ - 1, Math.max(0, Math.round(fz)));
        const cell = cj * BED_NX + ci;
        const cellMix = g.mix.subarray(cell * MAT_COUNT, cell * MAT_COUNT + MAT_COUNT);
        const sh = materialShares(cellMix);
        const mat = sh.length ? pickMaterial(sh, valueNoise(i * 0.55 + 3, j * 0.55 + 11)) : 0;
        this.paint(k, i, j, n, mat);
      }
    }
    void total;
    this.finish();
  }
}

function sumMix(g: BedGrid): number[] {
  const out = new Array<number>(MAT_COUNT).fill(0);
  for (let k = 0; k < g.mix.length; k++) out[k % MAT_COUNT]! += g.mix[k]!;
  return out;
}
