import { colliders, trees } from "./environment";
import { getTerrainHeight, TERRAIN_SIZE } from "./terrain";
import type { Unit } from "./types";
import { units } from "./fleet";

// 7. Terrain adherence, anti-submersion clamp and collisions.

export function alignEquipmentToTerrain(u: Unit, alpha = 0.25, snap = false): void {
  const pos = u.root.position;
  if (u.isWalk) {
    const hy = getTerrainHeight(pos.x, pos.z);
    pos.y = snap ? hy : pos.y + (hy - pos.y) * Math.min(1, alpha * 2);
    u.root.rotation.x = 0;
    u.root.rotation.z = 0;
    return;
  }
  const sin = Math.sin(u.root.rotation.y);
  const cos = Math.cos(u.root.rotation.y);
  const hw = u.halfW, hl = u.halfL;
  const sample = (lx: number, lz: number): number =>
    getTerrainHeight(pos.x + lx * cos + lz * sin, pos.z - lx * sin + lz * cos);
  const hC = getTerrainHeight(pos.x, pos.z);
  const hFL = sample(-hw, hl), hFR = sample(hw, hl);
  const hRL = sample(-hw, -hl), hRR = sample(hw, -hl);

  // Anti-submersion crest clearance.
  const yTarget = Math.max(hC, (hFL + hFR + hRL + hRR) * 0.25) - 0.04;
  let nextY = snap ? yTarget : pos.y + (yTarget - pos.y) * alpha;
  if (nextY < yTarget - 0.12) nextY = yTarget;
  pos.y = isFinite(nextY) ? nextY : hC;

  const pitch = Math.atan2(((hRL + hRR) - (hFL + hFR)) * 0.5, hl * 2);
  const roll = Math.atan2(((hFL + hRL) - (hFR + hRR)) * 0.5, hw * 2);
  if (isFinite(pitch)) u.root.rotation.x = snap ? pitch : u.root.rotation.x + (pitch - u.root.rotation.x) * alpha;
  if (isFinite(roll)) u.root.rotation.z = snap ? roll : u.root.rotation.z + (roll - u.root.rotation.z) * alpha;
}

// Initial spawn snap for all units.
units.forEach((u) => alignEquipmentToTerrain(u, 1.0, true));

export function resolveCollisions(u: Unit): void {
  const p = u.root.position;
  const lim = TERRAIN_SIZE * 0.47;
  p.x = Math.max(-lim, Math.min(lim, p.x));
  p.z = Math.max(-lim, Math.min(lim, p.z));

  for (const c of colliders) {
    const dx = p.x - c.x, dz = p.z - c.z;
    const dist = Math.hypot(dx, dz);
    const minD = c.r + Math.max(u.halfW, u.halfL) * 0.7;
    if (dist > 0.01 && dist < minD) {
      const push = minD - dist;
      p.x += (dx / dist) * push;
      p.z += (dz / dist) * push;
    }
  }
  // Knockable trees for heavy machines.
  if (!u.isWalk) {
    for (const tr of trees) {
      if (tr.fallen) continue;
      const dx = p.x - tr.x, dz = p.z - tr.z;
      if (dx * dx + dz * dz < 4.5) {
        tr.fallen = true;
        tr.fallDir = Math.atan2(tr.x - p.x, tr.z - p.z);
      }
    }
  }
}
