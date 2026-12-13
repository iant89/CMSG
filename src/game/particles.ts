import * as THREE from "three";
import type { Particle } from "./types";
import { scene } from "./renderer";

// 8. Particles: gravel streams and welding sparks.

export const particles: Particle[] = [];
const sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);

export function spawnParticles(x: number, y: number, z: number, colorHex: number, count = 14): void {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex });
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(sparkGeo, mat);
    m.position.set(x + (Math.random() - 0.5) * 0.8, y + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.8);
    scene.add(m);
    particles.push({
      mesh: m,
      vx: (Math.random() - 0.5) * 4.5,
      vy: 1.5 + Math.random() * 3.2,
      vz: (Math.random() - 0.5) * 4.5,
      life: 0.75 + Math.random() * 0.45
    });
  }
}
