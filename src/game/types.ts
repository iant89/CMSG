import type * as THREE from "three";

// Every machine's movement and hydraulics state. Fields are shared by all units.
interface UnitCommon {
  name: string;
  role: string;
  root: THREE.Group;
  mode: string;
  speed: number;
  fuel: number;
  wear: number;
  payload: number;
  capacity: number;
  maxSpeed: number;
  mass: number;
  tracked: boolean;
  halfW: number;
  halfL: number;
  isWalk?: boolean;
  autoHaul?: boolean;
  updateKinematics?: () => void;
}

export interface Pallet {
  name: string;
  mesh: THREE.Group;
  carriedBy: Unit | null;
  delivered: boolean;
}

export interface Ex350 extends UnitCommon {
  code: "EX-350";
  parts: {
    house: THREE.Group;
    boomPivot: THREE.Group;
    stickPivot: THREE.Group;
    bucketPivot: THREE.Group;
    hLink: THREE.Group;
    powerLink: THREE.Group;
    bucketTip: THREE.Object3D;
  };
}

export interface Ht60 extends UnitCommon {
  code: "HT-60";
  autoHaul: boolean;
  autoLeg: number;
  bedRaised?: boolean;
  parts: {
    wheels: THREE.Group[];
    bedPivot: THREE.Group;
    loadMesh: THREE.Mesh;
  };
}

export interface Dz8 extends UnitCommon {
  code: "DZ-8";
  bladeCutting: boolean;
  parts: { armPivot: THREE.Group; blade: THREE.Group };
}

export interface Wl980 extends UnitCommon {
  code: "WL-980";
  parts: {
    wheels: THREE.Group[];
    armPivot: THREE.Group;
    bucketPivot: THREE.Group;
    bellcrank: THREE.Group;
    pushRod: THREE.Group;
    loadMesh: THREE.Mesh;
  };
}

export interface Mg160 extends UnitCommon {
  code: "MG-160";
  grading: boolean;
  parts: {
    wheels: THREE.Group[];
    drawbar: THREE.Group;
    moldboard: THREE.Group;
  };
}

export interface Ss75 extends UnitCommon {
  code: "SS-75";
  carriedPallet: Pallet | null;
  parts: {
    wheels: THREE.Group[];
    armPivot: THREE.Group;
    attachPivot: THREE.Group;
    bucket: THREE.Group;
    forks: THREE.Group;
    forkTip: THREE.Object3D;
  };
}

export interface Th120 extends UnitCommon {
  code: "TH-120";
  carriedPallet: Pallet | null;
  boomExt: number;
  parts: {
    wheels: THREE.Group[];
    boomPivot: THREE.Group;
    innerBoom: THREE.Mesh;
    carriage: THREE.Group;
    forkTip: THREE.Object3D;
  };
}

export interface Bh420 extends UnitCommon {
  code: "BH-420";
  parts: {
    wheels: THREE.Group[];
    frontArm: THREE.Group;
    fBucket: THREE.Group;
    rearSwing: THREE.Group;
    rearBoom: THREE.Group;
    rearStick: THREE.Group;
    rBucket: THREE.Group;
  };
}

export interface Lt500 extends UnitCommon {
  code: "LT-500";
  parts: { wheels: THREE.Group[] };
}

export interface Mt450 extends UnitCommon {
  code: "MT-450";
  parts: {
    wheels: THREE.Group[];
    craneSlew: THREE.Group;
    craneMain: THREE.Group;
    craneJib: THREE.Group;
    outL: THREE.Mesh;
    outR: THREE.Mesh;
  };
}

export interface Dt20 extends UnitCommon {
  code: "DT-20";
  spreading: boolean;
  bedTarget: number;
  parts: {
    wheels: THREE.Group[];
    bedPivot: THREE.Group;
    gravelMesh: THREE.Mesh;
  };
}

export interface Walk extends UnitCommon {
  code: "WALK";
  isWalk: true;
  parts: Record<string, never>;
}

export type Unit =
  | Ex350 | Ht60 | Dz8 | Wl980 | Mg160 | Ss75 | Th120 | Bh420 | Lt500 | Mt450 | Dt20 | Walk;

export type UnitCode = Unit["code"];

// Config passed when building a unit: everything except the runtime state filled in by registerUnit.
type RuntimeKeys = "speed" | "fuel" | "wear" | "payload";
export type UnitConfig = Unit extends infer U ? (U extends Unit ? Omit<U, RuntimeKeys> : never) : never;

export interface Spawn {
  x: number;
  z: number;
  yaw: number;
}

export interface Tree {
  mesh: THREE.Group;
  x: number;
  z: number;
  fallen: boolean;
  fallAngle: number;
  fallDir: number;
}

export interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

export interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface DropZone {
  name: string;
  x: number;
  z: number;
  r: number;
}

export interface Crusher {
  x: number;
  z: number;
  overburden: number;
  gravelStock: number;
  rate: number;
  rotor: THREE.Mesh;
  pileMesh: THREE.Mesh;
}

export type TerrainMode = "dig" | "grade" | "gravel" | "rut";
