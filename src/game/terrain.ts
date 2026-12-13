import * as THREE from "three";
import type { TerrainMode } from "./types";
import { scene } from "./renderer";

// 3. 280m x 280m deformable valley with rutting and gravel maps.

export const TERRAIN_SIZE = 280;
export const SEG = 160; // 160x160 quads = 51,200 triangles
export const VERTS = SEG + 1;
export const CELL = TERRAIN_SIZE / SEG;

export const baseHeightMap = new Float32Array(VERTS * VERTS);
export const heightMap = new Float32Array(VERTS * VERTS);
export const wearMap = new Float32Array(VERTS * VERTS);
export const rutDepthMap = new Float32Array(VERTS * VERTS);
export const gravelMap = new Float32Array(VERTS * VERTS);
export const coalSeamMap = new Float32Array(VERTS * VERTS);

export function proceduralHeight(x: number, z: number): number {
  // Central pit around (34, -22), flat prep yard around (-52, 34), haul road connecting them.
  const distPit = Math.hypot(x - 34, z + 22);
  const distYard = Math.hypot(x + 52, z - 34);
  const distCrusher = Math.hypot(x + 26, z - 24);
  let h = Math.sin(x * 0.032) * 2.2 + Math.cos(z * 0.028) * 2.0 + Math.sin((x + z) * 0.018) * 3.1;
  // Outer Appalachian rim hills.
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge > 95) h += Math.pow((edge - 95) / 45, 1.8) * 14.0;
  // Flatten central operations valley.
  const valleyMask = Math.exp(-((x * x + z * z) / (78 * 78)));
  h *= 1 - valleyMask * 0.72;
  // Coal pit bench depression.
  if (distPit < 34) {
    const t = 1 - distPit / 34;
    h -= Math.pow(t, 1.5) * 4.2;
  }
  // Flatten yard and crusher pad.
  if (distYard < 28) h *= (distYard / 28) * 0.25;
  if (distCrusher < 18) h *= (distCrusher / 18) * 0.3;
  return h;
}

// Simple haul road corridor from Yard (-52, 34) -> Crusher (-26, 24) -> Pit (34, -22).
export function isRoadPoint(x: number, z: number): boolean {
  const segDist = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  };
  const d1 = segDist(x, z, -52, 34, -26, 24);
  const d2 = segDist(x, z, -26, 24, 34, -22);
  const d3 = segDist(x, z, -26, 24, 0, 0);
  return Math.min(d1, d2, d3) < 7.2;
}

export const terrainGeo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, SEG, SEG);
terrainGeo.rotateX(-Math.PI / 2);
const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
const tColors = new Float32Array(VERTS * VERTS * 3);

function computeVertexColor(idx: number): void {
  const h = heightMap[idx];
  const wear = wearMap[idx];
  const grav = gravelMap[idx];
  const coal = coalSeamMap[idx];

  // Base grass / Appalachian soil.
  let r = 0.27, g = 0.38, b = 0.21;
  if (h > 6.5) { r = 0.34; g = 0.36; b = 0.3; }
  if (coal > 0.1) {
    const c = Math.min(1, coal);
    r = r * (1 - c) + 0.09 * c;
    g = g * (1 - c) + 0.095 * c;
    b = b * (1 - c) + 0.11 * c;
  }
  if (grav > 0.05) {
    const gv = Math.min(1, grav);
    r = r * (1 - gv) + 0.62 * gv;
    g = g * (1 - gv) + 0.63 * gv;
    b = b * (1 - gv) + 0.65 * gv;
  }
  if (wear > 0.03) {
    const w = Math.min(1, wear);
    // Muddy brown ruts.
    r = r * (1 - w) + 0.3 * w;
    g = g * (1 - w) + 0.21 * w;
    b = b * (1 - w) + 0.13 * w;
  }
  tColors[idx * 3] = r;
  tColors[idx * 3 + 1] = g;
  tColors[idx * 3 + 2] = b;
}

for (let iz = 0; iz < VERTS; iz++) {
  for (let ix = 0; ix < VERTS; ix++) {
    const idx = iz * VERTS + ix;
    const x = -TERRAIN_SIZE / 2 + ix * CELL;
    const z = -TERRAIN_SIZE / 2 + iz * CELL;
    const h = proceduralHeight(x, z);
    baseHeightMap[idx] = h;
    heightMap[idx] = h;
    tPos.setY(idx, h);
    const distPit = Math.hypot(x - 34, z + 22);
    if (distPit < 25) coalSeamMap[idx] = Math.max(0, 1 - distPit / 25);
    if (isRoadPoint(x, z)) gravelMap[idx] = 0.78;
    computeVertexColor(idx);
  }
}
const colorAttr = new THREE.BufferAttribute(tColors, 3);
terrainGeo.setAttribute("color", colorAttr);
terrainGeo.computeVertexNormals();

const terrainMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.92,
  metalness: 0.04
});
export const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
terrainMesh.receiveShadow = true;
scene.add(terrainMesh);

function worldToGrid(x: number, z: number): [number, number] {
  return [(x + TERRAIN_SIZE / 2) / CELL, (z + TERRAIN_SIZE / 2) / CELL];
}

export function getTerrainHeight(x: number, z: number): number {
  const [gx, gz] = worldToGrid(x, z);
  const ix = Math.max(0, Math.min(SEG - 1, Math.floor(gx)));
  const iz = Math.max(0, Math.min(SEG - 1, Math.floor(gz)));
  const fx = Math.max(0, Math.min(1, gx - ix));
  const fz = Math.max(0, Math.min(1, gz - iz));
  const h00 = heightMap[iz * VERTS + ix];
  const h10 = heightMap[iz * VERTS + ix + 1];
  const h01 = heightMap[(iz + 1) * VERTS + ix];
  const h11 = heightMap[(iz + 1) * VERTS + ix + 1];
  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fz;
}

function updateTerrainRegion(minX: number, maxX: number, minZ: number, maxZ: number): void {
  const [gx0, gz0] = worldToGrid(minX, minZ);
  const [gx1, gz1] = worldToGrid(maxX, maxZ);
  const ix0 = Math.max(1, Math.floor(gx0) - 1);
  const ix1 = Math.min(SEG - 1, Math.ceil(gx1) + 1);
  const iz0 = Math.max(1, Math.floor(gz0) - 1);
  const iz1 = Math.min(SEG - 1, Math.ceil(gz1) + 1);
  const norm = terrainGeo.attributes.normal as THREE.BufferAttribute;
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      const idx = iz * VERTS + ix;
      const hL = heightMap[idx - 1];
      const hR = heightMap[idx + 1];
      const hD = heightMap[idx - VERTS];
      const hU = heightMap[idx + VERTS];
      const nx = (hL - hR) / (2 * CELL);
      const nz = (hD - hU) / (2 * CELL);
      const len = Math.hypot(nx, 1, nz) || 1;
      norm.setXYZ(idx, nx / len, 1 / len, nz / len);
    }
  }
  tPos.needsUpdate = true;
  colorAttr.needsUpdate = true;
  norm.needsUpdate = true;
}

// Applies a dig, grade, gravel or rut operation around (wx, wz). Returns the coal yield for digging.
export function modifyTerrain(wx: number, wz: number, radius: number, deltaH: number, mode: TerrainMode): number {
  const [cgx, cgz] = worldToGrid(wx, wz);
  const rCells = Math.ceil(radius / CELL);
  const ix0 = Math.max(1, Math.floor(cgx - rCells));
  const ix1 = Math.min(SEG - 1, Math.ceil(cgx + rCells));
  const iz0 = Math.max(1, Math.floor(cgz - rCells));
  const iz1 = Math.min(SEG - 1, Math.ceil(cgz + rCells));
  let coalYield = 0;

  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      const x = -TERRAIN_SIZE / 2 + ix * CELL;
      const z = -TERRAIN_SIZE / 2 + iz * CELL;
      const d = Math.hypot(x - wx, z - wz);
      if (d > radius) continue;
      const falloff = 0.5 * (1 + Math.cos((Math.PI * d) / radius));
      const idx = iz * VERTS + ix;

      if (mode === "dig") {
        heightMap[idx] += deltaH * falloff;
        tPos.setY(idx, heightMap[idx]);
        wearMap[idx] = Math.min(1, wearMap[idx] + 0.25 * falloff);
        coalYield += (coalSeamMap[idx] > 0.15 ? 0.55 : 0.12) * falloff;
      } else if (mode === "grade") {
        // Smooth back to base height, clear ruts and wear, compact gravel.
        const target = baseHeightMap[idx];
        heightMap[idx] += (target - heightMap[idx]) * 0.42 * falloff;
        rutDepthMap[idx] *= 1 - 0.7 * falloff;
        wearMap[idx] = Math.max(0, wearMap[idx] - 0.65 * falloff);
        gravelMap[idx] = Math.min(0.95, gravelMap[idx] + 0.35 * falloff);
        tPos.setY(idx, heightMap[idx]);
      } else if (mode === "gravel") {
        const target = Math.max(heightMap[idx], baseHeightMap[idx] + 0.05);
        heightMap[idx] += (target - heightMap[idx]) * 0.5 * falloff;
        rutDepthMap[idx] = 0;
        wearMap[idx] = 0;
        gravelMap[idx] = Math.min(1, gravelMap[idx] + 0.85 * falloff);
        tPos.setY(idx, heightMap[idx]);
      } else if (mode === "rut") {
        const maxRut = -0.32;
        const add = deltaH * falloff;
        if (rutDepthMap[idx] > maxRut) {
          const nextRut = Math.max(maxRut, rutDepthMap[idx] + add);
          const diff = nextRut - rutDepthMap[idx];
          rutDepthMap[idx] = nextRut;
          heightMap[idx] += diff;
          tPos.setY(idx, heightMap[idx]);
        }
        wearMap[idx] = Math.min(1, wearMap[idx] + Math.abs(add) * 3.8);
        gravelMap[idx] = Math.max(0, gravelMap[idx] - Math.abs(add) * 1.6);
      }
      computeVertexColor(idx);
    }
  }
  updateTerrainRegion(wx - radius, wx + radius, wz - radius, wz + radius);
  return coalYield;
}
