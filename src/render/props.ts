import * as THREE from "three/webgpu";
import { LAYOUT } from "../sim/generate";
import type { Terrain } from "../sim/terrain";
import { valueNoise } from "../sim/rng";
import { Kit } from "./kit";
import { M } from "./models";

/** Static site structures and vegetation, each with a high- and low-detail build. */
const steel = new THREE.MeshStandardMaterial({ color: 0x7b8088, roughness: 0.5, metalness: 0.6 });
const shedMat = new THREE.MeshStandardMaterial({ color: 0x8a949c, roughness: 0.8, metalness: 0.3 });
const roofMat = new THREE.MeshStandardMaterial({ color: 0x4d5560 });
const tankMat = new THREE.MeshStandardMaterial({ color: 0xc23b22, roughness: 0.6 });
const concrete = new THREE.MeshStandardMaterial({ color: 0xa8a49c, roughness: 0.95 });
const safety = new THREE.MeshStandardMaterial({ color: 0xf0b400, roughness: 0.6 });

const finish = (g: THREE.Group) => {
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
};

/** Maintenance shop: clad shed with roller doors and gable roof, fuel tank in a bund. */
export function buildShop(t: Terrain, hi: boolean): THREE.Group {
  const k = new Kit(hi);
  const { x, z } = LAYOUT.shopNode;
  const y = t.heightAt(x, z);
  const sx = x - 6;
  const sz = z + 19;
  const tx = x + 15;
  const tz = z + 18;
  if (!hi) {
    k.box(20, 7, 11, shedMat, sx, y + 3.5, sz);
    k.box(21, 0.5, 12, roofMat, sx, y + 7.2, sz);
    k.cyl(2, 2, 6, tankMat, tx, y + 3, tz, "y", 14);
    return finish(k.into(new THREE.Group()));
  }
  k.box(20.6, 0.4, 11.6, concrete, sx, y + 0.2, sz);
  k.box(20, 7, 11, shedMat, sx, y + 3.5, sz);
  for (const s of [-1, 1]) {
    k.slats(21, [sx - 9.8, y + 3.5, sz + s * 5.53], [sx + 9.8, y + 3.5, sz + s * 5.53], [0.1, 7, 0.06], roofMat);
    k.slats(11, [sx + s * 10.03, y + 3.5, sz - 5.3], [sx + s * 10.03, y + 3.5, sz + 5.3], [0.06, 7, 0.1], roofMat);
  }
  // Gable roof and gable ends.
  const pitch = 0.32;
  const half = 6.2;
  for (const s of [-1, 1]) k.box(21, 0.25, half / Math.cos(pitch), roofMat, sx, y + 7 + Math.tan(pitch) * half * 0.5, sz + (s * half) / 2, s * pitch);
  k.cyl(0.15, 0.15, 21, steel, sx, y + 7 + Math.tan(pitch) * half + 0.1, sz, "x", 8);
  for (const s of [-1, 1]) {
    const tri = new THREE.Shape([new THREE.Vector2(-5.5, 0), new THREE.Vector2(5.5, 0), new THREE.Vector2(0, Math.tan(pitch) * 5.5)]);
    const g = new THREE.ExtrudeGeometry(tri, { depth: 0.1, bevelEnabled: false });
    g.rotateY(Math.PI / 2);
    k.add(g, shedMat, sx + s * 9.95 - 0.05, y + 7, sz);
  }
  // Roller doors and personnel door on the yard side.
  for (const dx of [-5, 3]) {
    k.box(5, 5.5, 0.12, steel, sx + dx, y + 3.15, sz - 5.56);
    k.slats(14, [sx + dx, y + 0.6, sz - 5.64], [sx + dx, y + 5.6, sz - 5.64], [4.9, 0.05, 0.04], roofMat);
    k.box(5.6, 0.5, 0.5, roofMat, sx + dx, y + 6.2, sz - 5.75);
    for (const s of [-1, 1]) k.box(0.2, 0.9, 0.2, safety, sx + dx + s * 2.8, y + 0.85, sz - 5.75);
  }
  k.box(1.0, 2.2, 0.08, M.blue, sx + 8, y + 1.5, sz - 5.56);
  k.box(1.6, 0.08, 0.9, roofMat, sx + 8, y + 2.8, sz - 5.95);
  k.box(1.0, 0.25, 0.08, M.lens, sx + 8, y + 3.1, sz - 5.62);
  for (const dx of [-5, 3]) k.box(0.5, 0.25, 0.25, M.lens, sx + dx, y + 6.6, sz - 6.0);
  // Fuel tank with bands, ladder, top rail and bund wall.
  k.cyl(2, 2, 6, tankMat, tx, y + 3.4, tz, "y", 28);
  k.add(new THREE.SphereGeometry(2, k.seg(28), 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.25, 1), tankMat, tx, y + 6.4, tz);
  for (const by of [1.4, 3.4, 5.4]) k.add(new THREE.TorusGeometry(2.02, 0.05, 6, 32).rotateX(Math.PI / 2), steel, tx, y + by, tz);
  for (let i = 0; i < 8; i++) k.box(0.5, 0.06, 0.05, steel, tx + 2.15, y + 0.9 + i * 0.75, tz);
  for (const s of [-1, 1]) k.tube([tx + 2.15, y + 0.4, tz + s * 0.25], [tx + 2.15, y + 7.4, tz + s * 0.25], 0.03, steel);
  k.add(new THREE.TorusGeometry(1.8, 0.04, 6, 28).rotateX(Math.PI / 2), safety, tx, y + 7.4, tz);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    k.tube([tx + Math.cos(a) * 1.8, y + 6.5, tz + Math.sin(a) * 1.8], [tx + Math.cos(a) * 1.8, y + 7.4, tz + Math.sin(a) * 1.8], 0.03, safety);
  }
  k.box(6, 0.15, 6, concrete, tx, y + 0.08, tz);
  for (const s of [-1, 1]) {
    k.box(6, 0.8, 0.25, concrete, tx, y + 0.4, tz + s * 3);
    k.box(0.25, 0.8, 6, concrete, tx + s * 3, y + 0.4, tz);
  }
  k.rbox(1.0, 1.6, 0.8, steel, tx - 2.2, y + 0.8, tz - 4.2, 0.08);
  k.tube([tx - 1.8, y + 1.4, tz - 4.2], [tx - 1.2, y + 1.4, tz - 3.2], 0.05, M.dark);
  // Light pole.
  k.tube([x + 6, y, z + 8], [x + 6, y + 9, z + 8], 0.12, steel);
  k.beam([x + 6, y + 9, z + 8], [x + 6, y + 9, z + 6.6], 0.12, 0.12, steel);
  k.box(0.6, 0.2, 0.4, roofMat, x + 6, y + 8.9, z + 6.5);
  k.box(0.5, 0.05, 0.3, M.lens, x + 6, y + 8.78, z + 6.5);
  return finish(k.into(new THREE.Group()));
}

/** Tree geometries with the base at y=0: [trunk, crown]. */
export function treeGeometries(hi: boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
  if (!hi) {
    const trunk = new THREE.CylinderGeometry(0.18, 0.28, 2.4, 6).translate(0, 1.2, 0);
    const crown = new THREE.ConeGeometry(1.7, 5.2, 8).translate(0, 4.6, 0);
    return [trunk, crown];
  }
  const tk = new Kit(true);
  tk.cyl(0.15, 0.3, 3.2, M.dark, 0, 1.6, 0, "y", 10);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    tk.add(new THREE.ConeGeometry(0.12, 0.7, 5).rotateZ(Math.PI * 0.4), M.dark, Math.cos(a) * 0.25, 0.15, Math.sin(a) * 0.25, 0, -a, 0);
  }
  const ck = new Kit(true);
  // Stacked, slightly jittered tiers read as a conifer rather than a single cone.
  const tiers: [number, number, number][] = [[1.75, 2.9, 3.3], [1.35, 2.5, 4.65], [0.9, 2.5, 6.0]];
  tiers.forEach(([r, h, cy], ti) => {
    const g = new THREE.ConeGeometry(r, h, 14, 3);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i);
      const pz = p.getZ(i);
      if (Math.hypot(px, pz) < 1e-3) continue;
      const a = Math.atan2(pz, px);
      const f = 1 + (valueNoise(Math.cos(a) * 2 + ti * 7, Math.sin(a) * 2 + p.getY(i), 41) - 0.5) * 0.35;
      p.setXYZ(i, px * f, p.getY(i) - (f - 1) * 0.4, pz * f);
    }
    g.computeVertexNormals();
    ck.add(g, M.dark, 0, cy, 0, 0, ti * 0.7, 0);
  });
  return [tk.geometry(), ck.geometry()];
}
