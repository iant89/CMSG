import * as THREE from "three/webgpu";
import { diggerDims, type Vehicle, type VehicleCode } from "../sim/vehicles";
import { EX_DIMS, BH_DIMS } from "../sim/vehicles";
import { DOZER_BLADE, GRADER_BLADE, dozerBladeOffset, dozerBladeTilt, graderBladeAngle, graderBladeOffset } from "../sim/earthwork";

/** Procedural low-poly models for the eleven machine types, articulated from simulation joint state. */
const mat = (color: number, rough = 0.7, metal = 0.2) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
export const M = {
  yellow: mat(0xf0b400, 0.55),
  yellowDark: mat(0xc58f00, 0.6),
  dark: mat(0x2a2c30, 0.8),
  steel: mat(0x6c7178, 0.5, 0.6),
  glass: new THREE.MeshStandardMaterial({ color: 0x1b2d3a, roughness: 0.15, metalness: 0.5 }),
  rubber: mat(0x141414, 0.95, 0),
  orange: mat(0xe0661a, 0.6),
  white: mat(0xe8e8e4, 0.6),
  blue: mat(0x2a5da8, 0.6),
  red: mat(0xb3261e, 0.6),
  load: new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.95 }),
};

const shadow = (m: THREE.Object3D) => {
  m.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return m;
};
function box(w: number, h: number, l: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);
  mesh.position.set(x, y, z);
  return mesh;
}
function cyl(rt: number, rb: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, axis: "x" | "y" | "z" = "y", seg = 14): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y, z);
  if (axis === "x") mesh.rotation.z = Math.PI / 2;
  if (axis === "z") mesh.rotation.x = Math.PI / 2;
  return mesh;
}
function wheel(r: number, w: number): THREE.Group {
  // Outer group steers (yaw); the inner group spins about the axle, so the spin axis turns with the steering.
  const g = new THREE.Group();
  const spin = new THREE.Group();
  const tyre = cyl(r, r, w, M.rubber, 0, 0, 0, "x", 20);
  const rim = cyl(r * 0.55, r * 0.55, w + 0.04, M.steel, 0, 0, 0, "x", 12);
  const lug = box(w + 0.02, r * 0.35, r * 0.35, M.dark);
  spin.add(tyre, rim, lug);
  g.add(spin);
  g.userData.spin = spin;
  return g;
}
function trackAssembly(len: number, w: number, h: number): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, h, len, M.rubber, 0, h / 2, 0));
  for (let i = -2; i <= 2; i++) g.add(cyl(h * 0.42, h * 0.42, w + 0.05, M.steel, 0, h / 2, (i * len) / 5.2, "x", 10));
  g.add(box(w * 0.7, 0.12, len * 0.9, M.dark, 0, h + 0.02, 0));
  return g;
}
function cab(w: number, h: number, l: number, body: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, h, l, body, 0, h / 2, 0));
  g.add(box(w * 1.02, h * 0.55, l * 0.7, M.glass, 0, h * 0.62, l * 0.12));
  g.add(box(w * 1.1, 0.08, l * 1.05, M.dark, 0, h + 0.02, 0));
  return g;
}

export interface VehicleView {
  root: THREE.Group;
  update(v: Vehicle, dt: number): void;
}

type Builder = () => VehicleView;

function rig(root: THREE.Group, v: Vehicle) {
  root.position.set(v.x, v.y, v.z);
  root.rotation.set(-v.pitch, v.yaw, v.roll, "YXZ");
}

function spinWheels(wheels: THREE.Group[], v: Vehicle, r: number, dt: number, steerFront = 0) {
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i]!;
    const spin = (w.userData.spin as THREE.Object3D | undefined) ?? w;
    spin.rotation.x += (v.speed * dt) / r;
    if (steerFront && w.userData.front) w.rotation.y = steerFront;
  }
}

const buildExcavator: Builder = () => {
  const root = new THREE.Group();
  const dims = EX_DIMS;
  const tl = trackAssembly(4.6, 0.95, 1.0);
  tl.position.x = -1.25;
  const tr = trackAssembly(4.6, 0.95, 1.0);
  tr.position.x = 1.25;
  root.add(tl, tr, box(2.2, 0.5, 2.8, M.dark, 0, 0.85, 0));
  const house = new THREE.Group();
  house.position.y = 1.15;
  house.add(box(2.9, 0.9, 4.0, M.yellow, 0, 0.45, -0.3), box(2.9, 1.0, 0.9, M.dark, 0, 0.7, -2.1));
  const c = cab(1.3, 1.5, 1.5, M.yellow);
  c.position.set(-0.8, 0.9, 0.9);
  house.add(c);
  root.add(house);
  const boom = new THREE.Group();
  boom.position.set(0, dims.h - 1.15, dims.fwd);
  const boomMesh = box(0.7, 0.8, dims.Lb, M.yellow, 0, 0, dims.Lb / 2);
  boom.add(boomMesh);
  const stick = new THREE.Group();
  stick.position.z = dims.Lb;
  stick.add(box(0.5, 0.55, dims.Ls, M.yellowDark, 0, 0, dims.Ls / 2));
  const bucket = new THREE.Group();
  bucket.position.z = dims.Ls;
  const bk = new THREE.Group();
  bk.add(box(1.7, 0.2, dims.Lk * 0.9, M.steel, 0, 0.0, dims.Lk * 0.45), box(1.7, 0.9, 0.2, M.steel, 0, 0.45, dims.Lk * 0.1), box(0.1, 0.7, dims.Lk * 0.7, M.steel, 0.8, 0.35, dims.Lk * 0.4), box(0.1, 0.7, dims.Lk * 0.7, M.steel, -0.8, 0.35, dims.Lk * 0.4));
  bucket.add(bk);
  const loadMesh = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 8), M.load);
  loadMesh.position.set(0, 0.4, dims.Lk * 0.4);
  bucket.add(loadMesh);
  stick.add(bucket);
  boom.add(stick);
  house.add(boom);
  shadow(root);
  return {
    root,
    update(v) {
      rig(root, v);
      const d = v.digger!;
      house.rotation.y = d.swing;
      boom.rotation.x = -d.boom;
      stick.rotation.x = -d.stick;
      bucket.rotation.x = -d.bucket;
      loadMesh.visible = d.loadVol > 0.1;
      loadMesh.scale.setScalar(0.4 + Math.min(1, d.loadVol / dims.cap) * 0.8);
    },
  };
};

function buildHauler(code: "HT-60" | "DT-20"): VehicleView {
  const big = code === "HT-60";
  const W = big ? 3.7 : 2.7;
  const L = big ? 7.8 : 6.8;
  const root = new THREE.Group();
  const body = big ? M.yellow : M.orange;
  const wr = big ? 1.2 : 0.62;
  root.add(box(W * 0.8, 0.5, L * 0.95, M.dark, 0, wr + 0.2, 0));
  const c = cab(big ? 1.8 : 1.9, big ? 1.5 : 1.6, big ? 2.0 : 1.9, body);
  c.position.set(big ? -0.9 : 0, wr + 0.5, L * 0.36);
  root.add(c);
  const wheels: THREE.Group[] = [];
  const axles: [number, number][] = big ? [[1, L * 0.34], [-1, -L * 0.3]] : [[1, L * 0.34], [-1, -L * 0.2], [-1, -L * 0.38]];
  for (const [front, z] of axles) {
    for (const s of [-1, 1]) {
      const w = wheel(wr, big ? 0.9 : 0.5);
      w.position.set(s * (W / 2 - 0.15), wr, z);
      w.userData.front = front === 1;
      wheels.push(w);
      root.add(w);
    }
  }
  const bed = new THREE.Group();
  bed.position.set(0, wr + 0.75, -L * 0.45);
  const bedMesh = box(W * 0.95, big ? 1.8 : 1.2, L * 0.78, body, 0, big ? 0.9 : 0.6, L * 0.39);
  const bedFill = box(W * 0.85, 0.5, L * 0.7, M.load, 0, big ? 1.6 : 1.1, L * 0.39);
  bed.add(bedMesh, bedFill);
  root.add(bed);
  shadow(root);
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt, v.steer);
      bed.rotation.x = -v.j[0] * 0.95;
      const cap = v.spec.capacity;
      const vol = v.load.reduce((a, b) => a + b, 0);
      bedFill.visible = vol > 0.3;
      bedFill.scale.y = Math.max(0.1, Math.min(1.1, vol / cap));
      // Tint load by dominant material coal vs spoil.
      const coal = v.load[6]!;
      (bedFill.material as THREE.MeshStandardMaterial).color.setHex(coal > vol * 0.5 ? 0x1b1b1f : 0x7a6a50);
    },
  };
}

const buildDozer: Builder = () => {
  const root = new THREE.Group();
  for (const s of [-1, 1]) {
    const t = trackAssembly(4.0, 0.8, 0.95);
    t.position.x = s * 1.3;
    root.add(t);
  }
  root.add(box(2.4, 0.6, 3.0, M.yellow, 0, 1.0, -0.2), box(2.4, 0.9, 1.7, M.yellow, 0, 1.45, 0.7));
  const c = cab(1.6, 1.5, 1.6, M.yellow);
  c.position.set(0, 1.5, -0.7);
  root.add(c, box(2.2, 0.9, 0.8, M.dark, 0, 1.2, -1.9));
  const arm = new THREE.Group();
  arm.position.set(0, 0.75, 0.8);
  arm.add(box(0.2, 0.3, 2.6, M.steel, 1.5, 0, 1.2), box(0.2, 0.3, 2.6, M.steel, -1.5, 0, 1.2));
  const blade = new THREE.Group();
  blade.position.z = 2.6;
  const bw = DOZER_BLADE.halfWidth * 2;
  blade.add(box(bw, 1.2, 0.3, M.yellowDark, 0, 0.3, 0), box(bw, 0.15, 0.4, M.steel, 0, -0.3, 0.05));
  arm.add(blade);
  root.add(arm);
  shadow(root);
  return {
    root,
    update(v) {
      rig(root, v);
      // Put the cutting edge where the simulation cuts: lift offset from the track plane, and tilt.
      const edge = dozerBladeOffset(v.j[0]);
      arm.rotation.x = Math.asin(Math.max(-0.9, Math.min(0.9, (0.75 - 0.375 - edge) / 2.6)));
      blade.rotation.z = dozerBladeTilt(v.j[1]);
    },
  };
};

function loaderRig(kind: "WL" | "SS" | "BH"): VehicleView {
  const root = new THREE.Group();
  const s = kind === "WL" ? 1 : kind === "SS" ? 0.6 : 0.7;
  const wheels: THREE.Group[] = [];
  const wr = 0.8 * s + 0.1;
  const L = kind === "WL" ? 5.4 : kind === "SS" ? 2.6 : 4.2;
  const W = kind === "WL" ? 2.9 : kind === "SS" ? 1.7 : 2.3;
  root.add(box(W * 0.85, 0.8 * s, L * 0.8, kind === "BH" ? M.yellow : M.yellow, 0, wr + 0.4, 0));
  const c = cab(W * 0.6, 1.5 * s + 0.3, L * 0.3, M.yellow);
  c.position.set(0, wr + 0.8, -L * 0.12);
  root.add(c);
  root.add(box(W * 0.8, 0.9 * s, L * 0.25, M.dark, 0, wr + 0.5, -L * 0.36));
  const pos: [number, number][] = [[1, L * 0.3], [-1, -L * 0.3]];
  for (const [front, z] of pos) {
    for (const sd of [-1, 1]) {
      const w = wheel(wr, 0.55 * s + 0.15);
      w.position.set(sd * (W / 2 - 0.1), wr, z);
      w.userData.front = false;
      void front;
      wheels.push(w);
      root.add(w);
    }
  }
  const armLen = kind === "WL" ? 3.4 : kind === "SS" ? 2.2 : 2.6;
  const pivotY = wr + (kind === "WL" ? 0.9 : 0.8);
  const arm = new THREE.Group();
  arm.position.set(0, pivotY, L * 0.12);
  for (const sd of [-1, 1]) arm.add(box(0.2, 0.3, armLen, M.yellowDark, sd * W * 0.32, 0, armLen / 2));
  const bucket = new THREE.Group();
  bucket.position.z = armLen;
  const bw = W * 1.05;
  bucket.add(box(bw, 0.12, 1.5 * s + 0.4, M.steel, 0, -0.1, 0.5 * s + 0.1), box(bw, 0.9 * s + 0.2, 0.15, M.steel, 0, 0.3, 0), box(0.1, 0.8 * s + 0.2, 1.3 * s, M.steel, bw / 2, 0.25, 0.4 * s + 0.1), box(0.1, 0.8 * s + 0.2, 1.3 * s, M.steel, -bw / 2, 0.25, 0.4 * s + 0.1));
  const forks = new THREE.Group();
  forks.add(box(0.15, 0.1, 1.8, M.steel, 0.4, -0.1, 0.9), box(0.15, 0.1, 1.8, M.steel, -0.4, -0.1, 0.9), box(1.3, 0.8, 0.1, M.steel, 0, 0.2, 0));
  forks.visible = false;
  const loadMesh = new THREE.Mesh(new THREE.SphereGeometry(0.6 * s + 0.2, 10, 8), M.load);
  loadMesh.position.set(0, 0.35, 0.5 * s);
  bucket.add(loadMesh, forks);
  arm.add(bucket);
  root.add(arm);
  // Backhoe rear arm
  let rear: THREE.Group | null = null;
  let rBoom: THREE.Group | null = null;
  let rStick: THREE.Group | null = null;
  let rBucket: THREE.Group | null = null;
  let rLoad: THREE.Mesh | null = null;
  if (kind === "BH") {
    rear = new THREE.Group();
    rear.position.set(0, BH_DIMS.h, -L * 0.5);
    rear.rotation.y = Math.PI;
    rBoom = new THREE.Group();
    rBoom.add(box(0.35, 0.4, BH_DIMS.Lb, M.yellow, 0, 0, BH_DIMS.Lb / 2));
    rStick = new THREE.Group();
    rStick.position.z = BH_DIMS.Lb;
    rStick.add(box(0.28, 0.3, BH_DIMS.Ls, M.yellowDark, 0, 0, BH_DIMS.Ls / 2));
    rBucket = new THREE.Group();
    rBucket.position.z = BH_DIMS.Ls;
    rBucket.add(box(0.8, 0.1, BH_DIMS.Lk, M.steel, 0, 0, BH_DIMS.Lk / 2), box(0.8, 0.5, 0.1, M.steel, 0, 0.25, 0.05));
    rLoad = new THREE.Mesh(new THREE.SphereGeometry(0.38, 8, 6), M.load);
    rLoad.position.set(0, 0.25, 0.4);
    rBucket.add(rLoad);
    rStick.add(rBucket);
    rBoom.add(rStick);
    rear.add(rBoom);
    root.add(rear);
  }
  const armH = kind === "WL" ? 4.4 : 3.0;
  shadow(root);
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt);
      const mode = v.spec.modes[v.modeIdx];
      const tipY = 0.12 + v.j[0] * armH;
      const sinT = Math.max(-0.9, Math.min(0.95, (tipY - pivotY) / armLen));
      arm.rotation.x = -Math.asin(sinT);
      bucket.rotation.x = v.j[1] * 0.9 + arm.rotation.x * 0.6;
      forks.visible = kind === "SS" && mode === "FORKS";
      loadMesh.visible = !forks.visible && v.load.reduce((a, b) => a + b, 0) > 0.1;
      if (rear && rBoom && rStick && rBucket && v.digger) {
        const d = v.digger;
        rear.rotation.y = Math.PI + d.swing;
        rBoom.rotation.x = -d.boom;
        rStick.rotation.x = -d.stick;
        rBucket.rotation.x = -d.bucket;
        if (rLoad) rLoad.visible = d.loadVol > 0.05;
      }
    },
  };
}

const buildGrader: Builder = () => {
  const root = new THREE.Group();
  const wheels: THREE.Group[] = [];
  const wr = 0.85;
  root.add(box(1.0, 0.5, 7.4, M.yellow, 0, 1.5, 0));
  const c = cab(2.0, 1.8, 2.2, M.yellow);
  c.position.set(0, 1.8, -2.4);
  root.add(c, box(2.2, 1.1, 1.6, M.dark, 0, 1.4, -3.2));
  for (const z of [-2.9, -1.7, 2.7]) for (const s of [-1, 1]) {
    const w = wheel(wr, 0.7);
    w.position.set(s * 1.35, wr, z);
    wheels.push(w);
    root.add(w);
  }
  const draw = new THREE.Group();
  // Moldboard between the axles, where the simulation cuts (GRADER_BLADE.forward).
  draw.position.set(0, 1.2, GRADER_BLADE.forward - 1.3);
  draw.add(box(0.2, 0.2, 2.2, M.steel, 0, 0, 1.0));
  const board = new THREE.Group();
  board.position.set(0, 0, 1.3);
  board.add(box(3.8, 0.9, 0.18, M.yellowDark, 0, -0.25, 0), box(3.8, 0.12, 0.3, M.steel, 0, -0.75, 0.05));
  draw.add(board);
  root.add(draw);
  shadow(root);
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt);
      // Moldboard edge sits at the simulated cutting height, angled so the right end trails.
      draw.position.y = graderBladeOffset(v.j[0]) + 0.81;
      board.rotation.y = graderBladeAngle(v.j[1]);
    },
  };
};

const buildTelehandler: Builder = () => {
  const root = new THREE.Group();
  const wheels: THREE.Group[] = [];
  const wr = 0.75;
  root.add(box(2.0, 0.9, 4.2, M.yellow, 0, 1.1, 0));
  const c = cab(1.2, 1.6, 1.4, M.yellow);
  c.position.set(0.7, 1.55, 0.3);
  root.add(c);
  for (const z of [1.3, -1.3]) for (const s of [-1, 1]) {
    const w = wheel(wr, 0.6);
    w.position.set(s * 1.1, wr, z);
    wheels.push(w);
    root.add(w);
  }
  const boom = new THREE.Group();
  boom.position.set(-0.3, 1.9, -1.8);
  const inner = box(0.6, 0.6, 4.2, M.yellowDark, 0, 0, 2.1);
  boom.add(box(0.7, 0.7, 4.0, M.yellow, 0, 0, 2.0), inner);
  const carriage = new THREE.Group();
  carriage.position.z = 4.2;
  carriage.add(box(1.2, 0.8, 0.12, M.steel, 0, 0.1, 0), box(0.12, 0.1, 1.2, M.steel, 0.35, -0.3, 0.6), box(0.12, 0.1, 1.2, M.steel, -0.35, -0.3, 0.6));
  boom.add(carriage);
  root.add(boom);
  shadow(root);
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt);
      boom.rotation.x = -(0.05 + v.j[0] * 1.0);
      inner.scale.z = 0.7 + v.j[1] * 0.9;
      inner.position.z = 2.1 * inner.scale.z;
      carriage.position.z = 4.2 * (0.8 + v.j[1] * 0.45);
    },
  };
};

function buildServiceTruck(kind: "LT" | "MT"): VehicleView {
  const root = new THREE.Group();
  const wheels: THREE.Group[] = [];
  const wr = 0.7;
  const body = kind === "LT" ? M.orange : M.blue;
  root.add(box(2.3, 0.4, 6.4, M.dark, 0, wr + 0.2, 0));
  const c = cab(2.2, 1.7, 1.9, body);
  c.position.set(0, wr + 0.5, 2.3);
  root.add(c);
  for (const [z, front] of [[2.2, 1], [-1.6, 0], [-2.9, 0]] as [number, number][]) for (const s of [-1, 1]) {
    const w = wheel(wr, 0.5);
    w.position.set(s * 1.15, wr, z);
    w.userData.front = front === 1;
    wheels.push(w);
    root.add(w);
  }
  let crane: THREE.Group | null = null;
  let cBoom: THREE.Group | null = null;
  let hose: THREE.Mesh | null = null;
  if (kind === "LT") {
    const tank = cyl(0.95, 0.95, 4.0, M.white, 0, wr + 1.5, -1.4, "z", 16);
    root.add(tank, box(1.9, 0.5, 0.8, M.dark, 0, wr + 0.6, -3.6));
    hose = cyl(0.06, 0.06, 2, M.dark, 0.9, wr + 0.9, -3.3, "y", 6);
    root.add(hose);
  } else {
    root.add(box(2.2, 1.3, 3.2, M.white, 0, wr + 1.0, -1.6));
    crane = new THREE.Group();
    crane.position.set(0, wr + 1.8, -2.7);
    crane.add(cyl(0.3, 0.3, 0.6, M.steel, 0, 0.3, 0));
    cBoom = new THREE.Group();
    cBoom.position.y = 0.6;
    cBoom.add(box(0.28, 0.28, 3.4, M.yellow, 0, 0, -1.7));
    crane.add(cBoom);
    root.add(crane);
  }
  shadow(root);
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt, v.steer);
      if (crane && cBoom) {
        crane.rotation.y = v.j[1] * 1.4;
        cBoom.rotation.x = -0.2 - v.j[0] * 0.9;
      }
      if (hose) hose.rotation.z = v.j[0] * 1.2;
    },
  };
}

const BUILDERS: Record<VehicleCode, Builder> = {
  "EX-350": buildExcavator,
  "HT-60": () => buildHauler("HT-60"),
  "DT-20": () => buildHauler("DT-20"),
  "DZ-8": buildDozer,
  "WL-980": () => loaderRig("WL"),
  "SS-75": () => loaderRig("SS"),
  "BH-420": () => loaderRig("BH"),
  "MG-160": buildGrader,
  "TH-120": buildTelehandler,
  "LT-500": () => buildServiceTruck("LT"),
  "MT-450": () => buildServiceTruck("MT"),
};
export const buildVehicleView = (code: VehicleCode): VehicleView => BUILDERS[code]();

export function buildPlayerFigure(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.5, 0.75, 0.28, mat(0xe86a10, 0.8), 0, 1.0, 0), box(0.18, 0.7, 0.22, mat(0x24324a), 0.14, 0.4, 0), box(0.18, 0.7, 0.22, mat(0x24324a), -0.14, 0.4, 0));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), mat(0xd9a77a));
  head.position.y = 1.55;
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xf5d90a));
  hat.position.y = 1.6;
  g.add(head, hat, box(0.12, 0.55, 0.14, mat(0xe86a10), 0.34, 1.05, 0), box(0.12, 0.55, 0.14, mat(0xe86a10), -0.34, 1.05, 0));
  shadow(g);
  return g;
}
export { diggerDims };
