import * as THREE from "three";
import type { Ht60, Spawn, Unit, UnitConfig } from "./types";
import { MAT } from "./materials";
import { scene } from "./renderer";
import { getTerrainHeight } from "./terrain";
import {
  HydraulicCylinder2Phase, createClevisEar, createContouredDozerBlade, createContouredGraderMoldboard,
  createLinkBar, createSculptedBucket, createSculptedCab, createUltraPolyTrackAssembly,
  createUltraPolyWheel, makePin, solveCircleIntersection2D
} from "./machines";

// 6. Fleet builders: the 11 articulated machines plus walk mode.

export const units: Unit[] = [];
export const economy = { cash: 25000, totalCoal: 0 };

// Places a unit at its spawn point and registers it. Runtime state starts at rest with full fuel.
export function registerUnit(cfg: UnitConfig, spawn: Spawn): void {
  const unit = { ...cfg, speed: 0, fuel: 100, wear: 0, payload: 0 } as Unit;
  unit.root.position.set(spawn.x, getTerrainHeight(spawn.x, spawn.z), spawn.z);
  unit.root.rotation.y = spawn.yaw;
  scene.add(unit.root);
  units.push(unit);
}

// 1) EX-350 Excavator: live 4-bar bucket linkage with two-phase hydraulics.
(function buildEX350(): void {
  const root = new THREE.Group();
  const tL = createUltraPolyTrackAssembly(4.4, 0.92, 0.68); tL.position.x = -1.25;
  const tR = createUltraPolyTrackAssembly(4.4, 0.92, 0.68); tR.position.x = 1.25;
  const carbody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.45, 2.4), MAT.steelDark);
  carbody.position.y = 0.72;
  root.add(tL, tR, carbody);

  const house = new THREE.Group();
  house.position.y = 1.05;
  root.add(house);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.85, 3.8), MAT.yellow);
  deck.position.set(0, 0.55, -0.35); deck.castShadow = true;
  const cw = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.95, 0.9), MAT.steelDark);
  cw.position.set(0, 0.62, -2.25);
  const cab = createSculptedCab(1.18, 1.55, 1.65);
  cab.position.set(-0.72, 0.95, 0.35);
  house.add(deck, cw, cab);

  const boomPivot = new THREE.Group();
  boomPivot.position.set(0.32, 0.95, 0.95);
  boomPivot.rotation.x = -0.52;
  house.add(boomPivot);
  const boomMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 4.8), MAT.yellow);
  boomMesh.position.set(0, 0.25, 2.3); boomMesh.castShadow = true;
  boomPivot.add(boomMesh);

  const stickPivot = new THREE.Group();
  stickPivot.position.set(0, 0.25, 4.65);
  stickPivot.rotation.x = 1.15;
  boomPivot.add(stickPivot);
  const stickMesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.38, 3.4), MAT.yellow);
  stickMesh.position.set(0, 0, 1.65); stickMesh.castShadow = true;
  stickPivot.add(stickMesh);

  const bucketPivot = new THREE.Group();
  bucketPivot.position.set(0, 0, 3.35);
  bucketPivot.rotation.x = 0.55;
  stickPivot.add(bucketPivot);
  const bucket = createSculptedBucket(1.45, 1.15, 0.95, 5, true);
  bucket.position.set(0, -0.25, 0.45);
  bucketPivot.add(bucket);

  // Cast clevis ears, 4-bar H-link and dog-bone rocker.
  createClevisEar(house, 0.32, 0.48, 1.25, 1.1);
  createClevisEar(boomPivot, 0, 0.52, 2.1, 1.0);
  createClevisEar(stickPivot, 0, 0.25, 2.55, 0.9);
  const hLink = createLinkBar(0.75, 0.14, 0.14, MAT.steelDark);
  hLink.position.set(0, 0.12, 2.58);
  stickPivot.add(hLink);
  const powerLink = createLinkBar(0.72, 0.13, 0.13, MAT.steel);
  stickPivot.add(powerLink);

  // Pin-to-pin two-phase hydraulics.
  new HydraulicCylinder2Phase(makePin(house, 0.05, 0.5, 1.3), makePin(boomPivot, -0.25, 0.2, 2.05), 0.095);
  new HydraulicCylinder2Phase(makePin(house, 0.58, 0.5, 1.3), makePin(boomPivot, 0.25, 0.2, 2.05), 0.095);
  new HydraulicCylinder2Phase(makePin(boomPivot, 0, 0.58, 1.9), makePin(stickPivot, 0, 0.32, -0.45), 0.09);
  const pinHLinkTip = makePin(hLink, 0, 0, 0.72);
  new HydraulicCylinder2Phase(makePin(stickPivot, 0, 0.28, 0.5), pinHLinkTip, 0.08);

  const bucketTip = makePin(bucketPivot, 0, -0.35, 1.2);
  registerUnit({
    code: "EX-350", name: "EX-350 Excavator", role: "Heavy Coal & Overburden Digger",
    root, mode: "BOOM", maxSpeed: 5.5, mass: 35, tracked: true,
    halfW: 1.5, halfL: 2.2, capacity: 6,
    parts: { house, boomPivot, stickPivot, bucketPivot, hLink, powerLink, bucketTip },
    updateKinematics() {
      // Solve the 4-bar bucket linkage in the stick-local YZ plane.
      const bAng = bucketPivot.rotation.x;
      const bx = 3.35 + Math.cos(bAng + 1.2) * 0.42;
      const by = Math.sin(bAng + 1.2) * 0.42;
      const sol = solveCircleIntersection2D(2.58, 0.12, 0.75, bx, by, 0.72, 1);
      hLink.rotation.x = -Math.atan2(sol.y - 0.12, sol.x - 2.58);
      powerLink.position.set(0, sol.y, sol.x);
      powerLink.rotation.x = -Math.atan2(by - sol.y, bx - sol.x);
    }
  }, { x: 24, z: -14, yaw: -0.7 });
})();

// 2) HT-60 haul truck: six grounded mining wheels, twin underbody hoists and auto haul.
(function buildHT60(): void {
  const root = new THREE.Group();
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.75, 7.6), MAT.steelDark);
  chassis.position.y = 1.45; chassis.castShadow = true;
  const hood = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.25, 2.2), MAT.yellow);
  hood.position.set(0, 2.35, 2.75); hood.castShadow = true;
  const cab = createSculptedCab(1.55, 1.45, 1.65);
  cab.position.set(-0.55, 2.95, 2.45);
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.6, 12), MAT.chrome);
  exhaust.position.set(1.38, 3.2, 1.85);
  root.add(chassis, hood, cab, exhaust);

  // Six grounded mining wheels (contact patch at y = 0).
  const wRad = 1.05;
  const wheels: THREE.Group[] = [];
  const wPos: [number, number, number][] = [
    [-1.55, wRad, 2.45], [1.55, wRad, 2.45],
    [-1.45, wRad, -1.2], [1.45, wRad, -1.2],
    [-1.45, wRad, -3.25], [1.45, wRad, -3.25]
  ];
  for (const [wx, wy, wz] of wPos) {
    const w = createUltraPolyWheel(wRad, 0.64);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }

  // Dump bed with rear hinge trunnion and twin two-phase hoists.
  const bedPivot = new THREE.Group();
  bedPivot.position.set(0, 1.95, -3.5);
  root.add(bedPivot);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.65, 5.4), MAT.yellow);
  bed.position.set(0, 0.92, 2.65); bed.castShadow = true;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, 1.6), MAT.yellowDark);
  canopy.position.set(0, 1.85, 5.4);
  const loadMesh = new THREE.Mesh(new THREE.ConeGeometry(1.45, 1.1, 10), MAT.coal);
  loadMesh.position.set(0, 1.4, 2.6); loadMesh.visible = false;
  bedPivot.add(bed, canopy, loadMesh);

  createClevisEar(root, -0.75, 1.5, -0.6, 1.1);
  createClevisEar(root, 0.75, 1.5, -0.6, 1.1);
  new HydraulicCylinder2Phase(makePin(root, -0.75, 1.5, -0.6), makePin(bedPivot, -0.75, 0.25, 3.2), 0.11);
  new HydraulicCylinder2Phase(makePin(root, 0.75, 1.5, -0.6), makePin(bedPivot, 0.75, 0.25, 3.2), 0.11);

  registerUnit({
    code: "HT-60", name: "HT-60 Haul Truck", role: "60t Off-Highway Coal Hauler",
    root, mode: "DRIVE", maxSpeed: 13.5, mass: 60, tracked: false,
    halfW: 1.85, halfL: 3.9, capacity: 60,
    autoHaul: false, autoLeg: 0,
    parts: { wheels, bedPivot, loadMesh }
  }, { x: 10, z: -6, yaw: 2.3 });
})();

// 3) DZ-8 dozer: contoured semi-U blade, push arms, pitch struts and twin lift cylinders.
(function buildDZ8(): void {
  const root = new THREE.Group();
  const tL = createUltraPolyTrackAssembly(4.3, 1.05, 0.72); tL.position.x = -1.3;
  const tR = createUltraPolyTrackAssembly(4.3, 1.05, 0.72); tR.position.x = 1.3;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.25, 3.4), MAT.yellow);
  body.position.set(0, 1.35, 0.15); body.castShadow = true;
  const cab = createSculptedCab(1.45, 1.45, 1.55);
  cab.position.set(0, 1.95, -0.75);
  const radYoke = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.32, 0.42), MAT.steelDark);
  radYoke.position.set(0, 2.08, 1.85);
  root.add(tL, tR, body, cab, radYoke);

  const armPivot = new THREE.Group();
  armPivot.position.set(0, 0.58, -0.95);
  root.add(armPivot);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 3.55), MAT.yellowDark);
  armL.position.set(-1.55, 0, 1.75);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 3.55), MAT.yellowDark);
  armR.position.set(1.55, 0, 1.75);
  const blade = createContouredDozerBlade(4.2, 1.45);
  blade.position.set(0, 0.32, 3.65);
  armPivot.add(armL, armR, blade);

  new HydraulicCylinder2Phase(makePin(root, -0.7, 2.05, 1.88), makePin(armPivot, -0.95, 0.62, 3.48), 0.085);
  new HydraulicCylinder2Phase(makePin(root, 0.7, 2.05, 1.88), makePin(armPivot, 0.95, 0.62, 3.48), 0.085);

  registerUnit({
    code: "DZ-8", name: "DZ-8 Bulldozer", role: "Heavy Overburden Dozer",
    root, mode: "DRIVE", maxSpeed: 7.2, mass: 38, tracked: true,
    halfW: 1.9, halfL: 2.6, capacity: 0, bladeCutting: false,
    parts: { armPivot, blade }
  }, { x: 18, z: 4, yaw: -1.1 });
})();

// 4) WL-980 wheel loader: live-solved Z-bar bellcrank linkage with a sculpted 7-tooth bucket.
(function buildWL980(): void {
  const root = new THREE.Group();
  const wRad = 0.88;
  const wheels: THREE.Group[] = [];
  for (const [wx, wy, wz] of [[-1.35, wRad, 1.65], [1.35, wRad, 1.65], [-1.35, wRad, -1.65], [1.35, wRad, -1.65]] as [number, number, number][]) {
    const w = createUltraPolyWheel(wRad, 0.56);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.15, 4.4), MAT.yellow);
  body.position.set(0, 1.45, -0.2); body.castShadow = true;
  const cab = createSculptedCab(1.55, 1.5, 1.65);
  cab.position.set(0, 2.02, 0.15);
  root.add(body, cab);

  const armPivot = new THREE.Group();
  armPivot.position.set(0, 1.82, 1.25);
  root.add(armPivot);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.36, 2.85), MAT.yellow);
  armL.position.set(-0.78, -0.22, 1.35);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.36, 2.85), MAT.yellow);
  armR.position.set(0.78, -0.22, 1.35);
  const crossTube = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.6, 14), MAT.steelDark);
  crossTube.rotation.z = Math.PI / 2;
  crossTube.position.set(0, -0.05, 1.45);
  armPivot.add(armL, armR, crossTube);

  // Z-bar bellcrank and push rod.
  const bellcrank = new THREE.Group();
  bellcrank.position.set(0, -0.05, 1.45);
  const bcMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.15, 0.22), MAT.steelDark);
  bellcrank.add(bcMesh);
  armPivot.add(bellcrank);
  const pushRod = createLinkBar(1.45, 0.12, 0.12, MAT.steel);
  armPivot.add(pushRod);

  const bucketPivot = new THREE.Group();
  bucketPivot.position.set(0, -0.42, 2.75);
  armPivot.add(bucketPivot);
  const bucket = createSculptedBucket(2.65, 1.25, 1.15, 7, false);
  bucket.position.set(0, 0.15, 0.2);
  const loadMesh = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.65, 8), MAT.coal);
  loadMesh.position.set(0, 0.22, 0.65); loadMesh.visible = false;
  bucketPivot.add(bucket, loadMesh);

  new HydraulicCylinder2Phase(makePin(root, -0.78, 1.25, 1.1), makePin(armPivot, -0.78, -0.28, 1.5), 0.09);
  new HydraulicCylinder2Phase(makePin(root, 0.78, 1.25, 1.1), makePin(armPivot, 0.78, -0.28, 1.5), 0.09);
  new HydraulicCylinder2Phase(makePin(root, 0, 2.25, 1.25), makePin(bellcrank, 0, 0.52, 0), 0.09);

  registerUnit({
    code: "WL-980", name: "WL-980 Wheel Loader", role: "High-Capacity Crusher & Truck Loader",
    root, mode: "DRIVE", maxSpeed: 11.5, mass: 32, tracked: false,
    halfW: 1.6, halfL: 2.8, capacity: 12,
    parts: { wheels, armPivot, bucketPivot, bellcrank, pushRod, loadMesh },
    updateKinematics() {
      const tilt = bucketPivot.rotation.x;
      bellcrank.rotation.x = tilt * 0.85;
      const bx = 2.75 + Math.sin(tilt) * 0.45;
      const by = -0.42 + Math.cos(tilt) * 0.45;
      const cx = 1.45 - Math.sin(bellcrank.rotation.x) * 0.5;
      const cy = -0.05 - Math.cos(bellcrank.rotation.x) * 0.5;
      pushRod.position.set(0, cy, cx);
      pushRod.rotation.x = -Math.atan2(by - cy, bx - cx);
    }
  }, { x: -16, z: 16, yaw: -2.2 });
})();

// 5) MG-160 motor grader: A-frame drawbar, circle drive, contoured moldboard and lift/sideshift.
(function buildMG160(): void {
  const root = new THREE.Group();
  const wRad = 0.68;
  const wheels: THREE.Group[] = [];
  for (const [wx, wy, wz] of [[-1.15, wRad, 3.2], [1.15, wRad, 3.2], [-1.2, wRad, -1.5], [1.2, wRad, -1.5], [-1.2, wRad, -3.0], [1.2, wRad, -3.0]] as [number, number, number][]) {
    const w = createUltraPolyWheel(wRad, 0.42);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  const rear = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.1, 3.2), MAT.yellow);
  rear.position.set(0, 1.35, -2.0); rear.castShadow = true;
  const gooseneck = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 4.6), MAT.yellow);
  gooseneck.position.set(0, 1.72, 1.15); gooseneck.castShadow = true;
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.28, 0.45), MAT.steelDark);
  saddle.position.set(0, 1.85, 0.75);
  const cab = createSculptedCab(1.42, 1.5, 1.55);
  cab.position.set(0, 1.9, -0.7);
  root.add(rear, gooseneck, saddle, cab);

  const drawbar = new THREE.Group();
  drawbar.position.set(0, 1.0, 3.1);
  root.add(drawbar);
  const circle = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.16, 24), MAT.steelDark);
  circle.position.set(0, -0.22, -2.35);
  const moldboard = createContouredGraderMoldboard(3.9, 0.72);
  moldboard.position.set(0, -0.58, -2.35);
  moldboard.rotation.y = 0.35;
  drawbar.add(circle, moldboard);

  new HydraulicCylinder2Phase(makePin(root, -0.82, 1.82, 0.75), makePin(drawbar, -0.78, -0.22, -2.35), 0.07);
  new HydraulicCylinder2Phase(makePin(root, 0.82, 1.82, 0.75), makePin(drawbar, 0.78, -0.22, -2.35), 0.07);
  new HydraulicCylinder2Phase(makePin(root, 0.82, 1.78, 0.75), makePin(drawbar, -0.55, -0.22, -2.35), 0.065);

  registerUnit({
    code: "MG-160", name: "MG-160 Motor Grader", role: "Haul Road Smoothing & Rut Restoration",
    root, mode: "DRIVE", maxSpeed: 11.0, mass: 19, tracked: false,
    halfW: 1.55, halfL: 3.6, capacity: 0, grading: false,
    parts: { wheels, drawbar, moldboard }
  }, { x: -4, z: 6, yaw: 0.95 });
})();

// 6) SS-75 skid steer: quick-attach bucket or forks, with twin lift and tilt hydraulics.
(function buildSS75(): void {
  const root = new THREE.Group();
  const wRad = 0.44;
  const wheels: THREE.Group[] = [];
  for (const [wx, wy, wz] of [[-0.86, wRad, 0.75], [0.86, wRad, 0.75], [-0.86, wRad, -0.75], [0.86, wRad, -0.75]] as [number, number, number][]) {
    const w = createUltraPolyWheel(wRad, 0.32);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.92, 2.05), MAT.yellow);
  body.position.set(0, 0.82, -0.1); body.castShadow = true;
  const cab = createSculptedCab(1.18, 1.05, 1.25);
  cab.position.set(0, 1.12, 0.15);
  root.add(body, cab);

  const armPivot = new THREE.Group();
  armPivot.position.set(0, 1.25, -0.85);
  root.add(armPivot);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 2.15), MAT.yellowDark);
  armL.position.set(-0.78, -0.35, 1.05);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 2.15), MAT.yellowDark);
  armR.position.set(0.78, -0.35, 1.05);
  armPivot.add(armL, armR);

  const attachPivot = new THREE.Group();
  attachPivot.position.set(0, -0.58, 2.05);
  armPivot.add(attachPivot);
  const bucket = createSculptedBucket(1.7, 0.78, 0.68, 6, false);
  const forks = new THREE.Group();
  const fBack = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.65, 0.1), MAT.steelDark);
  fBack.position.y = 0.22;
  const tineL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 1.15), MAT.steel);
  tineL.position.set(-0.36, -0.1, 0.58);
  const tineR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 1.15), MAT.steel);
  tineR.position.set(0.36, -0.1, 0.58);
  forks.add(fBack, tineL, tineR);
  forks.visible = false;
  attachPivot.add(bucket, forks);

  new HydraulicCylinder2Phase(makePin(root, -0.78, 0.78, -0.55), makePin(armPivot, -0.78, -0.32, 1.25), 0.06);
  new HydraulicCylinder2Phase(makePin(root, 0.78, 0.78, -0.55), makePin(armPivot, 0.78, -0.32, 1.25), 0.06);
  new HydraulicCylinder2Phase(makePin(armPivot, -0.68, -0.18, 1.35), makePin(attachPivot, -0.68, 0.25, 0.05), 0.05);
  new HydraulicCylinder2Phase(makePin(armPivot, 0.68, -0.18, 1.35), makePin(attachPivot, 0.68, 0.25, 0.05), 0.05);

  registerUnit({
    code: "SS-75", name: "SS-75 Skid Steer", role: "Compact Loader & Pallet Handler",
    root, mode: "BUCKET", maxSpeed: 9.5, mass: 4.5, tracked: false,
    halfW: 1.05, halfL: 1.45, capacity: 0, carriedPallet: null,
    parts: { wheels, armPivot, attachPivot, bucket, forks, forkTip: makePin(attachPivot, 0, 0.05, 0.85) }
  }, { x: -9, z: 18, yaw: -1.6 });
})();

// 7) TH-120 telehandler: telescoping boom with pallet forks and two-phase hydraulics.
(function buildTH120(): void {
  const root = new THREE.Group();
  const wRad = 0.62;
  const wheels: THREE.Group[] = [];
  for (const [wx, wy, wz] of [[-1.15, wRad, 1.55], [1.15, wRad, 1.55], [-1.15, wRad, -1.55], [1.15, wRad, -1.55]] as [number, number, number][]) {
    const w = createUltraPolyWheel(wRad, 0.4);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.85, 3.8), MAT.yellow);
  body.position.set(0, 1.02, 0); body.castShadow = true;
  const cab = createSculptedCab(1.0, 1.35, 1.55);
  cab.position.set(-0.48, 1.45, 0.25);
  root.add(body, cab);

  const boomPivot = new THREE.Group();
  boomPivot.position.set(0.35, 1.55, -1.4);
  root.add(boomPivot);
  const outerBoom = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 3.6), MAT.yellow);
  outerBoom.position.set(0, 0, 1.8); outerBoom.castShadow = true;
  const innerBoom = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 3.4), MAT.steelDark);
  innerBoom.position.set(0, 0, 2.2);
  boomPivot.add(outerBoom, innerBoom);

  const carriage = new THREE.Group();
  carriage.position.set(0, -0.1, 1.75);
  innerBoom.add(carriage);
  const cPlate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.72, 0.12), MAT.steelDark);
  const tL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 1.25), MAT.steel); tL.position.set(-0.38, -0.32, 0.65);
  const tR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 1.25), MAT.steel); tR.position.set(0.38, -0.32, 0.65);
  carriage.add(cPlate, tL, tR);

  new HydraulicCylinder2Phase(makePin(root, 0.35, 0.98, 0.25), makePin(boomPivot, 0, -0.18, 2.3), 0.085);

  registerUnit({
    code: "TH-120", name: "TH-120 Telehandler", role: "Telescoping Logistics Forklift",
    root, mode: "DRIVE", maxSpeed: 10.5, mass: 11, tracked: false,
    halfW: 1.3, halfL: 2.3, capacity: 0, carriedPallet: null, boomExt: 0,
    parts: { wheels, boomPivot, innerBoom, carriage, forkTip: makePin(carriage, 0, -0.22, 0.85) }
  }, { x: -19, z: 10, yaw: 1.1 });
})();

// 8) BH-420 backhoe loader: front loader plus rear articulated backhoe boom.
(function buildBH420(): void {
  const root = new THREE.Group();
  const wheels: THREE.Group[] = [];
  for (const [wx, wy, wz] of [[-1.05, 0.52, 1.45], [1.05, 0.52, 1.45]] as [number, number, number][]) {
    const w = createUltraPolyWheel(0.52, 0.34);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  for (const [wx, wy, wz] of [[-1.12, 0.78, -1.25], [1.12, 0.78, -1.25]] as [number, number, number][]) {
    const w = createUltraPolyWheel(0.78, 0.46);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 3.2), MAT.yellow);
  body.position.set(0, 1.15, 0.15); body.castShadow = true;
  const cab = createSculptedCab(1.32, 1.48, 1.45);
  cab.position.set(0, 1.52, -0.35);
  root.add(body, cab);

  const frontArm = new THREE.Group();
  frontArm.position.set(0, 1.42, 0.55);
  root.add(frontArm);
  const fL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 2.2), MAT.yellow); fL.position.set(-0.68, -0.28, 1.05);
  const fR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 2.2), MAT.yellow); fR.position.set(0.68, -0.28, 1.05);
  const fBucket = createSculptedBucket(2.1, 0.9, 0.8, 6, false);
  fBucket.position.set(0, -0.5, 2.15);
  frontArm.add(fL, fR, fBucket);

  const rearSwing = new THREE.Group();
  rearSwing.position.set(0, 0.95, -1.7);
  root.add(rearSwing);
  const rearBoom = new THREE.Group();
  rearBoom.rotation.x = 0.65;
  rearSwing.add(rearBoom);
  const rbMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 2.5), MAT.yellowDark);
  rbMesh.position.set(0, 0.1, -1.25);
  rearBoom.add(rbMesh);
  const rearStick = new THREE.Group();
  rearStick.position.set(0, 0.1, -2.45);
  rearStick.rotation.x = -1.2;
  rearBoom.add(rearStick);
  const rsMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 1.9), MAT.steelDark);
  rsMesh.position.set(0, 0, -0.95);
  const rBucket = createSculptedBucket(0.85, 0.72, 0.62, 4, true);
  rBucket.rotation.y = Math.PI;
  rBucket.position.set(0, -0.15, -2.05);
  rearStick.add(rsMesh, rBucket);

  new HydraulicCylinder2Phase(makePin(root, -0.68, 1.05, 0.6), makePin(frontArm, -0.68, -0.28, 1.25), 0.065);
  new HydraulicCylinder2Phase(makePin(root, 0.68, 1.05, 0.6), makePin(frontArm, 0.68, -0.28, 1.25), 0.065);
  new HydraulicCylinder2Phase(makePin(rearSwing, 0, -0.2, -0.1), makePin(rearBoom, 0, 0.1, -1.1), 0.065);

  registerUnit({
    code: "BH-420", name: "BH-420 Backhoe Loader", role: "Utility Trencher & Front Loader",
    root, mode: "FRONT", maxSpeed: 11.2, mass: 9.5, tracked: false,
    halfW: 1.3, halfL: 2.4, capacity: 0,
    parts: { wheels, frontArm, fBucket, rearSwing, rearBoom, rearStick, rBucket }
  }, { x: 4, z: 14, yaw: -0.4 });
})();

// 9) LT-500 lube and fuel truck.
(function buildLT500(): void {
  const root = new THREE.Group();
  const wRad = 0.58;
  const wheels: THREE.Group[] = [];
  for (const [wx, wy, wz] of [[-1.12, wRad, 2.2], [1.12, wRad, 2.2], [-1.12, wRad, -1.2], [1.12, wRad, -1.2], [-1.12, wRad, -2.5], [1.12, wRad, -2.5]] as [number, number, number][]) {
    const w = createUltraPolyWheel(wRad, 0.36);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 6.4), MAT.steelDark);
  frame.position.y = 0.95;
  const cab = createSculptedCab(1.85, 1.45, 1.75, MAT.white);
  cab.position.set(0, 1.15, 1.9);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 3.8, 20), MAT.white);
  tank.rotation.x = Math.PI / 2;
  tank.position.set(0, 1.98, -1.15); tank.castShadow = true;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.24, 3.82), MAT.red);
  stripe.position.set(0, 1.95, -1.15);
  root.add(frame, cab, tank, stripe);

  registerUnit({
    code: "LT-500", name: "LT-500 Lube Truck", role: "Mobile Fuel & Lubrication Service",
    root, mode: "DRIVE", maxSpeed: 13.0, mass: 14, tracked: false,
    halfW: 1.3, halfL: 3.3, capacity: 0,
    parts: { wheels }
  }, { x: -32, z: 32, yaw: 1.5 });
})();

// 10) MT-450 mechanic truck: knuckle-boom service crane, outriggers and repair/overhaul.
(function buildMT450(): void {
  const root = new THREE.Group();
  const wRad = 0.56;
  const wheels: THREE.Group[] = [];
  for (const [wx, wy, wz] of [[-1.08, wRad, 2.1], [1.08, wRad, 2.1], [-1.08, wRad, -1.5], [1.08, wRad, -1.5]] as [number, number, number][]) {
    const w = createUltraPolyWheel(wRad, 0.36);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.48, 5.8), MAT.steelDark);
  frame.position.y = 0.92;
  const cab = createSculptedCab(1.8, 1.4, 1.7, MAT.white);
  cab.position.set(0, 1.12, 1.85);
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.15, 3.3), MAT.white);
  body.position.set(0, 1.65, -0.85); body.castShadow = true;
  const outL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.95, 0.18), MAT.yellow);
  outL.position.set(-1.12, 0.72, -2.35);
  const outR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.95, 0.18), MAT.yellow);
  outR.position.set(1.12, 0.72, -2.35);
  root.add(frame, cab, body, outL, outR);

  // Knuckle-boom service crane.
  const craneSlew = new THREE.Group();
  craneSlew.position.set(0.68, 2.22, -2.15);
  root.add(craneSlew);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.7, 14), MAT.steelDark);
  ped.position.y = 0.35;
  craneSlew.add(ped);
  const craneMain = new THREE.Group();
  craneMain.position.set(0, 0.65, 0);
  craneMain.rotation.x = -0.6;
  craneSlew.add(craneMain);
  const cmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 2.3), MAT.yellow);
  cmMesh.position.set(0, 0, -1.15);
  craneMain.add(cmMesh);
  const craneJib = new THREE.Group();
  craneJib.position.set(0, 0, -2.25);
  craneJib.rotation.x = 1.0;
  craneMain.add(craneJib);
  const cjMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 2.0), MAT.steel);
  cjMesh.position.set(0, 0, -1.0);
  craneJib.add(cjMesh);

  new HydraulicCylinder2Phase(makePin(craneSlew, 0, 0.18, -0.12), makePin(craneMain, 0, -0.14, -1.05), 0.06);
  new HydraulicCylinder2Phase(makePin(craneMain, 0, 0.18, -0.7), makePin(craneJib, 0, 0.18, -0.55), 0.055);

  registerUnit({
    code: "MT-450", name: "MT-450 Mechanic Truck", role: "Field Repair Crane & Overhaul Unit",
    root, mode: "DRIVE", maxSpeed: 13.5, mass: 11, tracked: false,
    halfW: 1.25, halfL: 3.0, capacity: 0,
    parts: { wheels, craneSlew, craneMain, craneJib, outL, outR }
  }, { x: -24, z: 34, yaw: 1.9 });
})();

// 11) DT-20 tri-axle dump truck with crusher loading and gravel spreader.
(function buildDT20(): void {
  const root = new THREE.Group();
  const wRad = 0.58;
  const wheels: THREE.Group[] = [];
  for (const [wx, wy, wz] of [[-1.12, wRad, 2.45], [1.12, wRad, 2.45], [-1.12, wRad, -0.85], [1.12, wRad, -0.85], [-1.12, wRad, -2.15], [1.12, wRad, -2.15]] as [number, number, number][]) {
    const w = createUltraPolyWheel(wRad, 0.38);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.48, 6.6), MAT.steelDark);
  frame.position.y = 0.94;
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.95, 1.45), MAT.blue);
  hood.position.set(0, 1.52, 2.75); hood.castShadow = true;
  const cab = createSculptedCab(1.85, 1.42, 1.55, MAT.blue);
  cab.position.set(0, 1.15, 1.35);
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 12), MAT.chrome);
  exhaust.position.set(1.02, 2.25, 0.75);
  root.add(frame, hood, cab, exhaust);

  const bedPivot = new THREE.Group();
  bedPivot.position.set(0, 1.25, -3.15);
  root.add(bedPivot);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.25, 3.9), MAT.steel);
  bed.position.set(0, 0.65, 1.95); bed.castShadow = true;
  const gravelMesh = new THREE.Mesh(new THREE.ConeGeometry(1.05, 0.72, 10), MAT.gravel);
  gravelMesh.position.set(0, 1.12, 1.95); gravelMesh.visible = false;
  bedPivot.add(bed, gravelMesh);

  new HydraulicCylinder2Phase(makePin(root, 0, 1.05, 0.45), makePin(bedPivot, 0, 1.15, 3.72), 0.085);

  registerUnit({
    code: "DT-20", name: "DT-20 Dump Truck", role: "Tri-Axle Gravel Hauler & Road Spreader",
    root, mode: "DRIVE", maxSpeed: 14.5, mass: 22, tracked: false,
    halfW: 1.35, halfL: 3.4, capacity: 20, spreading: false, bedTarget: 0,
    parts: { wheels, bedPivot, gravelMesh }
  }, { x: -34, z: 20, yaw: 0.4 });
})();

// 12) Walk mode: on-foot site foreman.
(function buildWalk(): void {
  const root = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.92, 12), MAT.yellow);
  torso.position.y = 1.08; torso.castShadow = true;
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.72, 10), MAT.blue);
  legs.position.y = 0.36;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), MAT.white);
  head.position.y = 1.72;
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), MAT.yellow);
  hat.position.y = 1.76;
  root.add(torso, legs, head, hat);
  registerUnit({
    code: "WALK", name: "Site Foreman (Walk)", role: "On-Foot Inspection & Unit Boarding",
    root, mode: "DRIVE", maxSpeed: 6.2, mass: 0.1, isWalk: true, tracked: false, capacity: 0,
    halfW: 0.45, halfL: 0.45, parts: {}
  }, { x: -6, z: 12, yaw: 0 });
})();

// Narrowed lookup for the HT-60, used by the auto-haul and delivery logic.
export function findHt60(): Ht60 | undefined {
  return units.find((x): x is Ht60 => x.code === "HT-60");
}

// Wheel groups for any unit that has wheels; empty for the rest (lube truck and walk mode have some or none).
export function wheelsOf(u: Unit): THREE.Group[] {
  if ("wheels" in u.parts) return (u.parts as { wheels: THREE.Group[] }).wheels;
  return [];
}
