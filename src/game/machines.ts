import * as THREE from "three";
import { MAT } from "./materials";
import { scene } from "./renderer";

// 4. Ultra-poly part factories, kinematic solvers and two-phase hydraulics.

export const allHydraulics: HydraulicCylinder2Phase[] = [];

// A hydraulic cylinder whose barrel, sleeve and rod telescope between two pin points.
export class HydraulicCylinder2Phase {
  pinA: THREE.Object3D;
  pinB: THREE.Object3D;
  root: THREE.Group;
  outer: THREE.Mesh;
  mid: THREE.Mesh;
  rod: THREE.Mesh;
  capA: THREE.Mesh;
  capB: THREE.Mesh;
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private restLen: number | null = null;

  constructor(pinA: THREE.Object3D, pinB: THREE.Object3D, radius = 0.09, barrelMat: THREE.Material = MAT.steelDark) {
    this.pinA = pinA;
    this.pinB = pinB;
    this.root = new THREE.Group();
    scene.add(this.root);

    const gOuter = new THREE.CylinderGeometry(radius, radius, 1, 14);
    gOuter.translate(0, 0.5, 0);
    gOuter.rotateX(Math.PI / 2);
    this.outer = new THREE.Mesh(gOuter, barrelMat);
    this.outer.castShadow = true;

    const gMid = new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, 1, 14);
    gMid.translate(0, 0.5, 0);
    gMid.rotateX(Math.PI / 2);
    this.mid = new THREE.Mesh(gMid, MAT.midSleeve);

    const gRod = new THREE.CylinderGeometry(radius * 0.46, radius * 0.46, 1, 12);
    gRod.translate(0, 0.5, 0);
    gRod.rotateX(Math.PI / 2);
    this.rod = new THREE.Mesh(gRod, MAT.chrome);

    // End clevis caps.
    const gCap = new THREE.CylinderGeometry(radius * 1.15, radius * 1.15, radius * 1.6, 12);
    gCap.rotateZ(Math.PI / 2);
    this.capA = new THREE.Mesh(gCap, MAT.steel);
    this.capB = new THREE.Mesh(gCap, MAT.steel);

    this.root.add(this.outer, this.mid, this.rod, this.capA, this.capB);
    allHydraulics.push(this);
  }

  update(): void {
    this.pinA.getWorldPosition(this.vA);
    this.pinB.getWorldPosition(this.vB);
    const dist = this.vA.distanceTo(this.vB);
    if (!isFinite(dist) || dist < 0.05) return;
    if (this.restLen === null) this.restLen = dist;

    this.root.position.copy(this.vA);
    this.root.lookAt(this.vB);

    const baseBarrel = Math.min(dist * 0.52, this.restLen * 0.58);
    const maxStroke = Math.max(0.1, dist - baseBarrel);
    const extRatio = Math.max(0, Math.min(1, (dist - this.restLen * 0.72) / (this.restLen * 0.65)));

    // Phase 1 (0–50%): mid-sleeve extends. Phase 2 (50–100%): chrome rod telescopes out.
    const phase1 = Math.min(1, extRatio * 2);
    const midLen = Math.max(0.08, maxStroke * (0.35 + 0.35 * phase1));
    const rodStart = baseBarrel + midLen * 0.75;
    const rodLen = Math.max(0.06, dist - rodStart);

    this.outer.scale.set(1, 1, baseBarrel);
    this.mid.position.set(0, 0, baseBarrel * 0.85);
    this.mid.scale.set(1, 1, midLen);
    this.rod.position.set(0, 0, rodStart);
    this.rod.scale.set(1, 1, rodLen);
    this.capB.position.set(0, 0, dist);
  }
}

export function makePin(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
  const p = new THREE.Object3D();
  p.position.set(x, y, z);
  parent.add(p);
  return p;
}

export function createClevisEar(parent: THREE.Object3D, x: number, y: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const plateG = new THREE.BoxGeometry(0.08 * scale, 0.28 * scale, 0.28 * scale);
  const pL = new THREE.Mesh(plateG, MAT.steel);
  pL.position.x = -0.1 * scale;
  const pR = new THREE.Mesh(plateG, MAT.steel);
  pR.position.x = 0.1 * scale;
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * scale, 0.055 * scale, 0.34 * scale, 10), MAT.brass);
  bolt.rotation.z = Math.PI / 2;
  g.add(pL, pR, bolt);
  parent.add(g);
  return g;
}

export function createLinkBar(len: number, w = 0.14, t = 0.12, mat: THREE.Material = MAT.steel): THREE.Group {
  const g = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.BoxGeometry(t, w, len), mat);
  bar.position.z = len / 2;
  bar.castShadow = true;
  const bossG = new THREE.CylinderGeometry(w * 0.62, w * 0.62, t * 1.15, 10);
  bossG.rotateZ(Math.PI / 2);
  const b0 = new THREE.Mesh(bossG, MAT.brass);
  const b1 = new THREE.Mesh(bossG, MAT.brass);
  b1.position.z = len;
  g.add(bar, b0, b1);
  return g;
}

// Clamped, NaN-safe 2D circle-circle intersection solver used by the linkage solvers.
export function solveCircleIntersection2D(
  x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, flip = 1
): { x: number; y: number } {
  const dx = x1 - x0, dy = y1 - y0;
  let d = Math.hypot(dx, dy);
  if (!isFinite(d) || d < 1e-4) return { x: x0 + r0, y: y0 };
  const maxR = r0 + r1 - 1e-4;
  const minR = Math.abs(r0 - r1) + 1e-4;
  d = Math.max(minR, Math.min(maxR, d));
  const a = (r0 * r0 - r1 * r1 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r0 * r0 - a * a));
  const xm = x0 + (a * dx) / Math.hypot(dx, dy);
  const ym = y0 + (a * dy) / Math.hypot(dx, dy);
  const rx = -(dy / Math.hypot(dx, dy)) * h * flip;
  const ry = (dx / Math.hypot(dx, dy)) * h * flip;
  return { x: xm + rx, y: ym + ry };
}

interface WheelGeometries {
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  hubGeo: THREE.BufferGeometry;
  lugGeo: THREE.BufferGeometry;
  boltGeo: THREE.BufferGeometry;
}

// Shared geometry is cached per wheel size.
const wheelCache = new Map<string, WheelGeometries>();

// Lathe tire, chevron lugs, deep-dish rim and lug bolts.
export function createUltraPolyWheel(radius = 0.65, width = 0.44): THREE.Group {
  const key = radius.toFixed(2) + "_" + width.toFixed(2);
  if (!wheelCache.has(key)) {
    const hw = width * 0.5;
    const pts = [
      new THREE.Vector2(radius * 0.54, -hw * 0.85),
      new THREE.Vector2(radius * 0.92, -hw),
      new THREE.Vector2(radius, -hw * 0.82),
      new THREE.Vector2(radius, hw * 0.82),
      new THREE.Vector2(radius * 0.92, hw),
      new THREE.Vector2(radius * 0.54, hw * 0.85)
    ];
    const tireGeo = new THREE.LatheGeometry(pts, 32);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 0.78, 24);
    rimGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(radius * 0.24, radius * 0.26, width * 0.92, 16);
    hubGeo.rotateZ(Math.PI / 2);
    const lugGeo = new THREE.BoxGeometry(width * 0.88, radius * 0.11, radius * 0.12);
    const boltGeo = new THREE.CylinderGeometry(radius * 0.04, radius * 0.04, width * 0.85, 6);
    boltGeo.rotateZ(Math.PI / 2);
    wheelCache.set(key, { tireGeo, rimGeo, hubGeo, lugGeo, boltGeo });
  }
  const c = wheelCache.get(key)!;
  const g = new THREE.Group();
  const tire = new THREE.Mesh(c.tireGeo, MAT.rubber);
  tire.castShadow = true;
  const rim = new THREE.Mesh(c.rimGeo, MAT.yellowDark);
  const hub = new THREE.Mesh(c.hubGeo, MAT.steelDark);
  g.add(tire, rim, hub);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const lug = new THREE.Mesh(c.lugGeo, MAT.rubber);
    lug.position.set(0, Math.cos(a) * (radius * 0.98), Math.sin(a) * (radius * 0.98));
    lug.rotation.x = a;
    g.add(lug);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bolt = new THREE.Mesh(c.boltGeo, MAT.chrome);
    bolt.position.set(0, Math.cos(a) * (radius * 0.38), Math.sin(a) * (radius * 0.38));
    g.add(bolt);
  }
  return g;
}

// Crawler track assembly: frame, idlers, rollers and grouser pads.
export function createUltraPolyTrackAssembly(length = 4.2, height = 0.92, width = 0.62): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, height * 0.42, length * 0.84), MAT.steelDark);
  frame.position.y = height * 0.5;
  frame.castShadow = true;
  g.add(frame);

  const wheelG = new THREE.CylinderGeometry(height * 0.44, height * 0.44, width * 0.82, 20);
  wheelG.rotateZ(Math.PI / 2);
  const frontIdler = new THREE.Mesh(wheelG, MAT.steel);
  frontIdler.position.set(0, height * 0.5, length * 0.42);
  const rearSprocket = new THREE.Mesh(wheelG, MAT.steel);
  rearSprocket.position.set(0, height * 0.5, -length * 0.42);
  g.add(frontIdler, rearSprocket);

  const rollG = new THREE.CylinderGeometry(height * 0.14, height * 0.14, width * 0.85, 10);
  rollG.rotateZ(Math.PI / 2);
  for (let i = -3; i <= 3; i++) {
    const r = new THREE.Mesh(rollG, MAT.steel);
    r.position.set(0, height * 0.17, i * (length * 0.11));
    g.add(r);
  }
  // Steel grouser pads around the loop.
  const padG = new THREE.BoxGeometry(width, 0.08, 0.22);
  for (let i = 0; i < 10; i++) {
    const z = -length * 0.42 + (i / 9) * (length * 0.84);
    const pTop = new THREE.Mesh(padG, MAT.steelDark);
    pTop.position.set(0, height * 0.96, z);
    const pBot = new THREE.Mesh(padG, MAT.steelDark);
    pBot.position.set(0, 0.04, z);
    g.add(pTop, pBot);
  }
  return g;
}

// Sculpted ROPS cab.
export function createSculptedCab(w = 1.4, h = 1.65, d = 1.7, bodyMat: THREE.Material = MAT.yellow): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.34, d), bodyMat);
  base.position.y = h * 0.17;
  base.castShadow = true;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h * 0.56, d * 0.88), MAT.glass);
  glass.position.y = h * 0.62;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 1.04, h * 0.1, d * 1.04), MAT.steelDark);
  roof.position.y = h * 0.95;
  roof.castShadow = true;
  // Four ROPS pillars.
  const pilG = new THREE.BoxGeometry(0.09, h * 0.6, 0.09);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const p = new THREE.Mesh(pilG, MAT.steelDark);
    p.position.set(sx * w * 0.46, h * 0.62, sz * d * 0.45);
    g.add(p);
  }
  const seat = new THREE.Mesh(new THREE.BoxGeometry(w * 0.45, h * 0.42, d * 0.36), MAT.rubber);
  seat.position.set(0, h * 0.48, -d * 0.12);
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.18, 12), MAT.beacon);
  beacon.position.set(0, h * 1.08, -d * 0.25);
  g.add(base, glass, roof, seat, beacon);
  return g;
}

// Curved high-poly bucket with a 16-segment C-profile and pinned chisel teeth.
export function createSculptedBucket(
  width = 1.6, depth = 1.1, height = 1.0, teethCount = 5, inward = false
): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  const segs = 16;
  const thick = 0.09;
  // Outer C-curve.
  shape.moveTo(0, height * 0.5);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = Math.PI * 0.55 + t * Math.PI * 0.95;
    const x = Math.cos(a) * (depth * 0.55) + depth * 0.45;
    const y = Math.sin(a) * (height * 0.5);
    shape.lineTo(x, y);
  }
  shape.lineTo(depth, -height * 0.5);
  shape.lineTo(depth, -height * 0.5 + thick);
  // Inner C-curve.
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const a = Math.PI * 0.55 + t * Math.PI * 0.95;
    const x = Math.cos(a) * (depth * 0.55 - thick) + depth * 0.45;
    const y = Math.sin(a) * (height * 0.5 - thick);
    shape.lineTo(x, y);
  }
  shape.closePath();

  const shellGeo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
  shellGeo.translate(0, 0, -width / 2);
  shellGeo.rotateY(-Math.PI / 2); // Now extends along +Z (forward lip).
  const shell = new THREE.Mesh(shellGeo, MAT.steelDark);
  shell.castShadow = true;
  g.add(shell);

  // Side cheeks.
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(0, height * 0.5);
  cheekShape.quadraticCurveTo(-depth * 0.25, 0, 0, -height * 0.5);
  cheekShape.lineTo(depth, -height * 0.5);
  cheekShape.lineTo(depth * 0.72, height * 0.42);
  cheekShape.closePath();
  const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, { depth: 0.06, bevelEnabled: false });
  cheekGeo.rotateY(-Math.PI / 2);
  const cL = new THREE.Mesh(cheekGeo, MAT.steel);
  cL.position.x = -width / 2 + 0.06;
  const cR = new THREE.Mesh(cheekGeo, MAT.steel);
  cR.position.x = width / 2;
  g.add(cL, cR);

  // Top spill guard.
  const guard = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.14, 0.1), MAT.yellowDark);
  guard.position.set(0, height * 0.54, 0.05);
  g.add(guard);

  // Tapered chisel teeth with shank adapters and brass retention pins.
  for (let i = 0; i < teethCount; i++) {
    const tx = -width * 0.42 + (teethCount > 1 ? (i / (teethCount - 1)) * width * 0.84 : 0);
    const tGrp = new THREE.Group();
    tGrp.position.set(tx, -height * 0.46, depth);
    const adapter = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.16), MAT.steel);
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.28, 4), MAT.yellow);
    tooth.rotation.x = Math.PI / 2;
    tooth.rotation.y = Math.PI / 4;
    tooth.position.z = 0.2;
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 8), MAT.brass);
    pin.rotation.z = Math.PI / 2;
    pin.position.z = 0.08;
    tGrp.add(adapter, tooth, pin);
    g.add(tGrp);
  }

  if (inward) g.rotation.x = 0.25;
  return g;
}

// Contoured 16-segment semi-U dozer blade.
export function createContouredDozerBlade(width = 4.2, height = 1.45): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  const segs = 16;
  const thick = 0.12;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = -height / 2 + t * height;
    const x = Math.sin(t * Math.PI) * 0.38;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const y = -height / 2 + t * height;
    const x = Math.sin(t * Math.PI) * 0.38 - thick;
    shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width * 0.78, bevelEnabled: false });
  geo.translate(0, 0, -(width * 0.78) / 2);
  geo.rotateY(-Math.PI / 2);
  const face = new THREE.Mesh(geo, MAT.yellow);
  face.castShadow = true;
  g.add(face);

  // Semi-U angled side wings.
  const wingG = new THREE.BoxGeometry(width * 0.18, height * 0.96, 0.16);
  const wL = new THREE.Mesh(wingG, MAT.yellow);
  wL.position.set(-width * 0.44, 0, 0.22);
  wL.rotation.y = 0.36;
  const wR = new THREE.Mesh(wingG, MAT.yellow);
  wR.position.set(width * 0.44, 0, 0.22);
  wR.rotation.y = -0.36;
  // Bolted cutting edge, top spill rack and rear box ribs.
  const edge = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, 0.14, 0.12), MAT.steelDark);
  edge.position.set(0, -height * 0.48, 0.08);
  const rack = new THREE.Mesh(new THREE.BoxGeometry(width * 0.76, 0.24, 0.08), MAT.steelDark);
  rack.position.set(0, height * 0.56, -0.02);
  const ribG = new THREE.BoxGeometry(0.18, height * 0.82, 0.28);
  for (const rx of [-1.2, 0, 1.2]) {
    const rib = new THREE.Mesh(ribG, MAT.yellowDark);
    rib.position.set(rx, 0, -0.18);
    g.add(rib);
  }
  g.add(wL, wR, edge, rack);
  return g;
}

// Contoured 16-segment grader moldboard.
export function createContouredGraderMoldboard(width = 3.9, height = 0.72): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const y = -height / 2 + t * height;
    const x = Math.sin(t * Math.PI) * 0.22;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  for (let i = 16; i >= 0; i--) {
    const t = i / 16;
    const y = -height / 2 + t * height;
    const x = Math.sin(t * Math.PI) * 0.22 - 0.08;
    shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  const mb = new THREE.Mesh(geo, MAT.yellow);
  mb.castShadow = true;
  const edge = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.1, 0.09), MAT.steelDark);
  edge.position.set(0, -height * 0.48, 0.05);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, 0.14, 0.16), MAT.steel);
  rail.position.set(0, 0.08, -0.14);
  g.add(mb, edge, rail);
  return g;
}
