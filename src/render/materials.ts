import * as THREE from "three/webgpu";

/** Shared machine materials. */
export const mat = (color: number, rough = 0.7, metal = 0.2) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
export const M = {
  yellow: mat(0xf0b400, 0.55),
  yellowDark: mat(0xc58f00, 0.6),
  dark: mat(0x2a2c30, 0.8),
  steel: mat(0x6c7178, 0.5, 0.6),
  chrome: mat(0xd6dade, 0.2, 0.95),
  glass: new THREE.MeshStandardMaterial({ color: 0x1b2d3a, roughness: 0.15, metalness: 0.5 }),
  rubber: mat(0x141414, 0.95, 0),
  orange: mat(0xe0661a, 0.6),
  white: mat(0xe8e8e4, 0.6),
  blue: mat(0x2a5da8, 0.6),
  red: mat(0xb3261e, 0.6),
  lens: new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xfff0c8, emissiveIntensity: 0.6, roughness: 0.2 }),
  amber: new THREE.MeshStandardMaterial({ color: 0xff9a1a, emissive: 0xff7a00, emissiveIntensity: 0.5, roughness: 0.3 }),
  tail: new THREE.MeshStandardMaterial({ color: 0xa01010, emissive: 0x600000, emissiveIntensity: 0.4, roughness: 0.3 }),
  load: new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.95 }),
  // Close-up detail materials.
  /** Tinted glazing you can see the cab interior through (close-up models only). */
  glassClear: new THREE.MeshStandardMaterial({ color: 0x5a7388, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.38, depthWrite: false }),
  wear: mat(0x4a4d52, 0.45, 0.7),
  seat: mat(0x26282c, 0.95, 0),
  interior: mat(0x3a3d42, 0.85, 0.05),
  screen: new THREE.MeshStandardMaterial({ color: 0x0c1a24, emissive: 0x1c5a7a, emissiveIntensity: 0.35, roughness: 0.2 }),
  reflector: new THREE.MeshStandardMaterial({ color: 0xff6a00, emissive: 0x401800, roughness: 0.3 }),
  stripe: mat(0xe8e8e4, 0.4, 0.1),
  hazard: mat(0xd02818, 0.5),
  brass: mat(0xb08a3a, 0.35, 0.8),
};

