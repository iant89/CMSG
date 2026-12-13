"use strict";
// =========================================================================
// 2. MATERIALS & SHARED HIGH-POLY GEOMETRY CACHE
// =========================================================================
const MAT = {
  yellow: new THREE.MeshStandardMaterial({ color: 0xe6a117, roughness: 0.36, metalness: 0.25 }),
  yellowDark: new THREE.MeshStandardMaterial({ color: 0xb97b0b, roughness: 0.45, metalness: 0.3 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.42, metalness: 0.72 }),
  steelDark: new THREE.MeshStandardMaterial({ color: 0x22272e, roughness: 0.55, metalness: 0.65 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.12, metalness: 0.96 }),
  midSleeve: new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.28, metalness: 0.85 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xd4a024, roughness: 0.32, metalness: 0.82 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.88, metalness: 0.05 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x20364a, roughness: 0.12, metalness: 0.3, transparent: true, opacity: 0.72 }),
  white: new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.38, metalness: 0.15 }),
  red: new THREE.MeshStandardMaterial({ color: 0xc92a2a, roughness: 0.4, metalness: 0.25 }),
  blue: new THREE.MeshStandardMaterial({ color: 0x1d6fa5, roughness: 0.4, metalness: 0.25 }),
  green: new THREE.MeshStandardMaterial({ color: 0x2b8a3e, roughness: 0.45, metalness: 0.2 }),
  coal: new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.85, metalness: 0.12 }),
  gravel: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.92, metalness: 0.04 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x9c6f3e, roughness: 0.85, metalness: 0.02 }),
  beacon: new THREE.MeshStandardMaterial({ color: 0xff9f1c, emissive: 0xff7b00, emissiveIntensity: 0.9, roughness: 0.2 }),
  bark: new THREE.MeshStandardMaterial({ color: 0x4e3928, roughness: 0.92 }),
  foliage: new THREE.MeshStandardMaterial({ color: 0x2d5a2e, roughness: 0.82 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0x7b8085, roughness: 0.9 })
};

