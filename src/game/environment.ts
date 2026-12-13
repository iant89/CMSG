import * as THREE from "three";
import type { Collider, Crusher, DropZone, Pallet, Tree } from "./types";
import { MAT } from "./materials";
import { scene } from "./renderer";
import { getTerrainHeight, isRoadPoint } from "./terrain";

// 5. Environment props: prep plant, crusher, trees, pallets and drop zones.

export const colliders: Collider[] = [];
export const trees: Tree[] = [];

function buildPrepPlant(): void {
  const grp = new THREE.Group();
  const px = -56, pz = 40;
  grp.position.set(px, getTerrainHeight(px, pz), pz);
  const bldg = new THREE.Mesh(new THREE.BoxGeometry(16, 11, 12), MAT.steel);
  bldg.position.y = 5.5;
  bldg.castShadow = true;
  grp.add(bldg);
  for (const sx of [-11, -16]) {
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 14, 24), MAT.concrete);
    silo.position.set(sx, 7, 0);
    silo.castShadow = true;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3.1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), MAT.steelDark);
    dome.position.set(sx, 14, 0);
    grp.add(silo, dome);
  }
  const conv = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 18), MAT.steelDark);
  conv.position.set(-4, 7.5, -10);
  conv.rotation.x = 0.35;
  grp.add(conv);
  scene.add(grp);
  colliders.push({ x: px, z: pz, r: 10.5 });
}
buildPrepPlant();

// Interactive rock crusher (CRUSHER-01) at (-26, 24).
const CRUSHER_X = -26, CRUSHER_Z = 24;

function buildCrusher(): { rotor: THREE.Mesh; pileMesh: THREE.Mesh } {
  const grp = new THREE.Group();
  grp.position.set(CRUSHER_X, getTerrainHeight(CRUSHER_X, CRUSHER_Z), CRUSHER_Z);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.2, 9.2), MAT.steelDark);
  deck.position.y = 1.1;
  deck.castShadow = true;
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 1.3, 2.4, 4), MAT.yellowDark);
  hopper.rotation.y = Math.PI / 4;
  hopper.position.set(0, 3.3, -2.2);
  hopper.castShadow = true;
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 2.8), MAT.red);
  jaw.position.set(0, 2.5, 0.8);
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.4, 16), MAT.yellow);
  rotor.rotation.z = Math.PI / 2;
  rotor.position.set(1.8, 2.5, 0.8);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.4, 7.5), MAT.steel);
  belt.position.set(0, 2.4, 5.2);
  belt.rotation.x = -0.28;
  const pile = new THREE.Mesh(new THREE.ConeGeometry(3.2, 2.2, 18), MAT.gravel);
  pile.position.set(0, 1.0, 9.0);
  grp.add(deck, hopper, jaw, rotor, belt, pile);
  scene.add(grp);
  colliders.push({ x: CRUSHER_X, z: CRUSHER_Z, r: 4.6 });
  return { rotor, pileMesh: pile };
}

const crusherMeshes = buildCrusher();
export const crusher: Crusher = {
  x: CRUSHER_X,
  z: CRUSHER_Z,
  overburden: 0,
  gravelStock: 40, // 40t starter gravel
  rate: 4.0,       // 4 t/sec
  rotor: crusherMeshes.rotor,
  pileMesh: crusherMeshes.pileMesh
};

// 150 knockable high-poly trees with shared geometry.
function buildTrees(): void {
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 3.2, 10);
  trunkGeo.translate(0, 1.6, 0);
  const tier1 = new THREE.ConeGeometry(2.1, 3.2, 10);
  tier1.translate(0, 3.8, 0);
  const tier2 = new THREE.ConeGeometry(1.6, 2.7, 10);
  tier2.translate(0, 5.4, 0);
  const tier3 = new THREE.ConeGeometry(1.05, 2.1, 10);
  tier3.translate(0, 6.8, 0);

  let placed = 0;
  let seed = 4219;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  while (placed < 150) {
    const tx = (rand() - 0.5) * 245;
    const tz = (rand() - 0.5) * 245;
    if (Math.hypot(tx - 34, tz + 22) < 34) continue;
    if (Math.hypot(tx + 52, tz - 34) < 30) continue;
    if (Math.hypot(tx + 26, tz - 24) < 18) continue;
    if (Math.hypot(tx, tz) < 24) continue;
    if (isRoadPoint(tx, tz)) continue;

    const g = new THREE.Group();
    const s = 0.8 + rand() * 0.65;
    g.scale.setScalar(s);
    g.position.set(tx, getTerrainHeight(tx, tz), tz);
    const tMesh = new THREE.Mesh(trunkGeo, MAT.bark);
    const f1 = new THREE.Mesh(tier1, MAT.foliage);
    const f2 = new THREE.Mesh(tier2, MAT.foliage);
    const f3 = new THREE.Mesh(tier3, MAT.foliage);
    f1.castShadow = true;
    g.add(tMesh, f1, f2, f3);
    scene.add(g);
    trees.push({ mesh: g, x: tx, z: tz, fallen: false, fallAngle: 0, fallDir: 0 });
    placed++;
  }
}
buildTrees();

// Two glowing delivery drop zones.
export const dropZones: DropZone[] = [
  { name: "PREP PLANT DROP ZONE", x: -42, z: 36, r: 5.5 },
  { name: "SERVICE YARD DROP ZONE", x: -12, z: 34, r: 5.5 }
];
for (const dz of dropZones) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(dz.r - 0.45, dz.r, 32),
    new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(dz.x, getTerrainHeight(dz.x, dz.z) + 0.08, dz.z);
  scene.add(ring);
}

// Seven pickupable supply pallets.
const palletNames = [
  "Hydraulic Parts", "Diesel Drums", "Roof Bolts",
  "Mine Filter Pack", "Crusher Belts", "Spare Teeth", "Coal Samples"
];
export const pallets: Pallet[] = [];
palletNames.forEach((name, i) => {
  const px = -14 + (i % 4) * 3.4;
  const pz = 12 + Math.floor(i / 4) * 3.6;
  const g = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.16, 1.35), MAT.wood);
  deck.position.y = 0.08;
  const cargoMat = i % 2 === 0 ? MAT.blue : (i % 3 === 0 ? MAT.red : MAT.yellowDark);
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.82, 1.12), cargoMat);
  cargo.position.y = 0.57;
  cargo.castShadow = true;
  g.add(deck, cargo);
  g.position.set(px, getTerrainHeight(px, pz), pz);
  scene.add(g);
  pallets.push({ name, mesh: g, carriedBy: null, delivered: false });
});
