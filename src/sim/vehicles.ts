import type { PlantState } from "./plant";
import type { ValleyGeom } from "./valleyGeom";
import { MATERIALS, Mat, MAT_COUNT, newVolumes, totalVolume, mass, dominantMaterial, type Volumes } from "./materials";
import type { Terrain } from "./terrain";
import { bedDeposit, type BedGrid } from "./bedgrid";
import { bucketCut, type GradeHold } from "./earthwork";
import type { WeatherState } from "./weather";

/**
 * Fleet catalogue, drive physics and digging implements (SRS 11).
 * Vehicle dynamics are kinematic with force limits (engine power, traction, grade, braking);
 * there is no rigid-body solver yet - see docs/IMPLEMENTATION_STATUS.md.
 */
export type VehicleCode =
  | "EX-350" | "HT-60" | "DZ-8" | "WL-980" | "MG-160" | "SS-75"
  | "TH-120" | "BH-420" | "LT-500" | "MT-450" | "DT-20";

export interface VehicleSpec {
  code: VehicleCode;
  name: string;
  role: string;
  tracked: boolean;
  massT: number;
  /** m/s */
  maxSpeed: number;
  halfW: number;
  halfL: number;
  wheelbase: number;
  powerKW: number;
  maxSteer: number;
  /** Bank m^3 the body/bucket carries. */
  capacity: number;
  /** Selectable control modes (first is default). */
  modes: string[];
  hauler: boolean;
}

export const SPECS: Record<VehicleCode, VehicleSpec> = {
  "EX-350": { code: "EX-350", name: "EX-350 Excavator", role: "Heavy Coal & Overburden Digger", tracked: true, massT: 35, maxSpeed: 3.2, halfW: 1.5, halfL: 2.2, wheelbase: 4, powerKW: 190, maxSteer: 1, capacity: 5.5, modes: ["DIG", "DRIVE"], hauler: false },
  "HT-60": { code: "HT-60", name: "HT-60 Haul Truck", role: "60t Off-Highway Coal Hauler", tracked: false, massT: 60, maxSpeed: 13.5, halfW: 1.85, halfL: 3.9, wheelbase: 5.5, powerKW: 560, maxSteer: 0.7, capacity: 24, modes: ["DRIVE"], hauler: true },
  "DZ-8": { code: "DZ-8", name: "DZ-8 Bulldozer", role: "Heavy Overburden Dozer", tracked: true, massT: 38, maxSpeed: 7.2, halfW: 1.9, halfL: 2.6, wheelbase: 3.5, powerKW: 300, maxSteer: 1, capacity: 0, modes: ["DRIVE"], hauler: false },
  "WL-980": { code: "WL-980", name: "WL-980 Wheel Loader", role: "High-Capacity Crusher & Truck Loader", tracked: false, massT: 32, maxSpeed: 11.5, halfW: 1.6, halfL: 2.8, wheelbase: 3.6, powerKW: 330, maxSteer: 0.6, capacity: 7, modes: ["DRIVE"], hauler: false },
  "MG-160": { code: "MG-160", name: "MG-160 Motor Grader", role: "Haul Road Smoothing & Rut Restoration", tracked: false, massT: 19, maxSpeed: 11, halfW: 1.55, halfL: 3.6, wheelbase: 6, powerKW: 200, maxSteer: 0.5, capacity: 0, modes: ["DRIVE"], hauler: false },
  "SS-75": { code: "SS-75", name: "SS-75 Skid Steer", role: "Compact Loader & Pallet Handler", tracked: false, massT: 4.5, maxSpeed: 9.5, halfW: 1.05, halfL: 1.45, wheelbase: 1.6, powerKW: 55, maxSteer: 1, capacity: 1, modes: ["BUCKET", "FORKS"], hauler: false },
  "TH-120": { code: "TH-120", name: "TH-120 Telehandler", role: "Telescoping Logistics Forklift", tracked: false, massT: 11, maxSpeed: 10.5, halfW: 1.3, halfL: 2.3, wheelbase: 2.9, powerKW: 100, maxSteer: 0.55, capacity: 0, modes: ["DRIVE", "BOOM"], hauler: false },
  "BH-420": { code: "BH-420", name: "BH-420 Backhoe Loader", role: "Utility Trencher & Front Loader", tracked: false, massT: 9.5, maxSpeed: 11.2, halfW: 1.3, halfL: 2.4, wheelbase: 2.2, powerKW: 85, maxSteer: 0.6, capacity: 1.2, modes: ["FRONT", "REAR"], hauler: false },
  "LT-500": { code: "LT-500", name: "LT-500 Lube Truck", role: "Mobile Fuel & Lubrication Service", tracked: false, massT: 14, maxSpeed: 13, halfW: 1.3, halfL: 3.3, wheelbase: 4.2, powerKW: 180, maxSteer: 0.55, capacity: 0, modes: ["DRIVE"], hauler: false },
  "MT-450": { code: "MT-450", name: "MT-450 Mechanic Truck", role: "Field Repair Crane & Overhaul Unit", tracked: false, massT: 11, maxSpeed: 13.5, halfW: 1.25, halfL: 3, wheelbase: 4, powerKW: 170, maxSteer: 0.55, capacity: 0, modes: ["DRIVE", "CRANE"], hauler: false },
  "DT-20": { code: "DT-20", name: "DT-20 Dump Truck", role: "Tri-Axle Gravel Hauler & Road Spreader", tracked: false, massT: 22, maxSpeed: 14.5, halfW: 1.35, halfL: 3.4, wheelbase: 5, powerKW: 300, maxSteer: 0.55, capacity: 12, modes: ["DRIVE"], hauler: true },
};
export const FLEET_CODES = Object.keys(SPECS) as VehicleCode[];

/** Arm geometry for linkage-driven diggers (excavator and backhoe rear boom). */
export interface DiggerDims {
  fwd: number;
  h: number;
  Lb: number;
  Ls: number;
  Lk: number;
  boom: [number, number];
  stick: [number, number];
  bucket: [number, number];
  rates: { swing: number; boom: number; stick: number; bucket: number };
  cap: number;
  rate: number;
  rear: boolean;
  swingLimit: number;
  /** Bucket cutting-edge width, metres. */
  bucketW: number;
}
export const EX_DIMS: DiggerDims = {
  fwd: 0.9, h: 2.3, Lb: 5.9, Ls: 3.1, Lk: 1.7,
  boom: [-0.45, 1.15], stick: [-2.7, -0.35], bucket: [-2.4, 0.7],
  rates: { swing: 0.75, boom: 0.5, stick: 0.7, bucket: 1.0 },
  cap: 5.5, rate: 11, rear: false, swingLimit: Math.PI, bucketW: 1.9,
};
export const BH_DIMS: DiggerDims = {
  fwd: -2.3, h: 1.6, Lb: 3.3, Ls: 2.1, Lk: 0.95,
  boom: [-0.3, 1.2], stick: [-2.6, -0.3], bucket: [-2.3, 0.7],
  rates: { swing: 0.9, boom: 0.7, stick: 0.9, bucket: 1.2 },
  cap: 1.2, rate: 3.5, rear: true, swingLimit: 1.2, bucketW: 0.75,
};
/** A bucket is "open" (dumping) when its absolute angle is shallower than this. */
export const DUMP_ANGLE = -0.95;

export interface Digger {
  swing: number;
  boom: number;
  stick: number;
  bucket: number;
  load: Volumes;
  loadVol: number;
}
export const newDigger = (): Digger => ({ swing: 0, boom: 0.55, stick: -1.4, bucket: -1.2, load: newVolumes(), loadVol: 0 });

export type Mode = "idle" | "auto" | "player";

export interface Vehicle {
  id: string;
  spec: VehicleSpec;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  steer: number;
  throttle: number;
  fuel: number;
  wear: number;
  mode: Mode;
  /** Mode before the player took over, restored when they leave. */
  prevMode: Mode;
  /** Selected control mode (spec.modes[modeIdx]). */
  modeIdx: number;
  load: Volumes;
  /** Where the load sits inside a dump body (haulers only; kept in step with `load`). */
  bed: BedGrid | null;
  /** Joint values, meaning depends on the machine (see vehicles view). */
  j: [number, number, number, number];
  digger: Digger | null;
  /** Mechanical status 0..1; below 0.1 the engine is derated. */
  health: number;
  odometer: number;
  ai: unknown;
  msg: string;
  /** Resistance (N) from the implement this step: cutting and pushing soil. Set by the tool code. */
  toolDrag: number;
  /** Blade grade hold while a blade is working (dozer). */
  grade: GradeHold | null;
}

export const modeName = (v: Vehicle): string => v.spec.modes[v.modeIdx] ?? v.spec.modes[0]!;
export const loadVolume = (v: Vehicle): number => totalVolume(v.load);

export function createVehicle(id: string, code: VehicleCode, x: number, z: number, yaw: number, t: Terrain): Vehicle {
  const spec = SPECS[code];
  const hasDigger = code === "EX-350" || code === "BH-420";
  const v: Vehicle = {
    id, spec, x, y: t.heightAt(x, z), z, yaw, pitch: 0, roll: 0, speed: 0, steer: 0, throttle: 0,
    fuel: 100, wear: 0, mode: "idle", prevMode: "idle", modeIdx: 0, load: newVolumes(), bed: null,
    j: [0, 0, 0, 0], digger: hasDigger ? newDigger() : null, health: 1, odometer: 0, ai: null, msg: "", toolDrag: 0, grade: null,
  };
  if (code === "BH-420") v.digger!.swing = 0;
  return v;
}

export interface Stats {
  coalMinedT: number;
  overburdenM3: number;
  coalDeliveredT: number;
  spoilDumpedM3: number;
  loadsHauled: number;
  /** Reject loads tipped in the valley fill by the silo truck (not counted in loadsHauled). */
  rejectLoads: number;
  fuelUsed: number;
  cash: number;
}
export const newStats = (): Stats => ({ coalMinedT: 0, overburdenM3: 0, coalDeliveredT: 0, spoilDumpedM3: 0, loadsHauled: 0, rejectLoads: 0, fuelUsed: 0, cash: 25000 });

export type FxKind = "dust" | "rock" | "coal" | "mud" | "exhaust" | "spark" | "pour";
export interface Env {
  terrain: Terrain;
  vehicles: Vehicle[];
  weather: WeatherState;
  stats: Stats;
  /** Coal preparation plant (dump pocket hopper). Absent in bare test environments. */
  plant?: PlantState;
  /** Valley fill geometry (reject trucks and the valley dozer). Absent in bare test environments. */
  valley?: ValleyGeom;
  fx: (kind: FxKind, x: number, y: number, z: number, n: number, mat?: Mat, y2?: number) => void;
  rand: () => number;
}

export interface DriveCmd {
  throttle: number;
  brake: number;
  steer: number;
}

const G = 9.81;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const wrapAngle = (a: number): number => {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
};

export const fwdOf = (yaw: number): [number, number] => [Math.sin(yaw), Math.cos(yaw)];

/** Wheeled/tracked ground dynamics: engine power, traction, grade, braking, steering, fuel. */
export function stepDrive(v: Vehicle, cmd: DriveCmd, env: Env, dt: number): void {
  const { terrain: t, weather } = env;
  const s = v.spec;
  const m = s.massT * 1000 + mass(v.load) + (v.digger ? mass(v.digger.load) : 0);
  const mu = t.frictionAt(v.x, v.z, weather.snowCover) * (s.tracked ? 1.15 : 1);
  const [fx, fz] = fwdOf(v.yaw);
  const d = Math.max(1.2, s.halfL);
  const grade = (t.heightAt(v.x + fx * d, v.z + fz * d) - t.heightAt(v.x - fx * d, v.z - fz * d)) / (2 * d);
  const hasFuel = v.fuel > 0;
  const derate = hasFuel ? 0.35 + 0.65 * Math.min(1, v.health * 4) : 0;
  const th = hasFuel ? clamp(cmd.throttle, -1, 1) : 0;
  const vmaxF = s.maxSpeed * derate;
  const vmaxR = s.maxSpeed * 0.35 * derate;
  let F = 0;
  if (th !== 0) {
    const vmax = th > 0 ? vmaxF : vmaxR;
    const sameDir = Math.sign(v.speed) === Math.sign(th) || Math.abs(v.speed) < 0.1;
    if (!sameDir || Math.abs(v.speed) < vmax) {
      const Fp = (s.powerKW * 1000 * 0.72) / Math.max(s.tracked ? 0.8 : 1.8, Math.abs(v.speed));
      const Ft = mu * m * G * (s.tracked ? 1 : 0.65);
      F = Math.sign(th) * Math.min(Fp * Math.abs(th), Ft);
    }
  }
  const soft = terrain_softness(t, v.x, v.z);
  const roll = (0.025 + (s.tracked ? 0.03 : 0.07) * soft) * m * G;
  const gravity = grade * m * G; // along +forward; opposes forward travel when positive
  const drag = 0.5 * 1.2 * 6 * v.speed * Math.abs(v.speed);
  let resist = Math.sign(v.speed) * roll + drag + gravity;
  if (Math.abs(v.speed) < 0.15 && th === 0) resist = 0;
  // Implement load (blade cutting / pushing a pile) opposes the direction of travel or of push.
  const pushDir = Math.sign(v.speed) || Math.sign(th);
  if (v.toolDrag > 0 && pushDir !== 0) resist += pushDir * v.toolDrag;
  const brakeCap = Math.min(mu * m * G, s.massT * 1000 * 5.5);
  const Fb = 0;
  const a = (F - resist) / m;
  const prev = v.speed;
  v.speed += a * dt;
  // Rolling resistance and engine drag alone cannot reverse the direction of travel.
  if (th === 0 && Math.sign(prev) !== 0 && Math.sign(v.speed) !== Math.sign(prev)) v.speed = 0;
  // A blade load can stall the machine but never shove it backwards.
  if (v.toolDrag > 0 && pushDir !== 0 && Math.sign(v.speed) === -pushDir && Math.sign(prev) !== -pushDir) v.speed = 0;
  // Service brakes remove speed down to zero and hold the machine unless the slope beats traction.
  if (cmd.brake > 0) {
    const dv = (clamp(cmd.brake, 0, 1) * brakeCap * dt) / m;
    if (Math.abs(v.speed) <= dv) v.speed = Math.abs(grade) < mu * 0.9 ? 0 : v.speed + a * dt;
    else v.speed -= Math.sign(v.speed) * dv;
  }
  if (th === 0 && cmd.brake === 0 && Math.abs(v.speed) < 0.2 && Math.abs(grade) < mu * 0.8) v.speed = 0;
  v.speed = clamp(v.speed, -vmaxR, vmaxF);
  v.throttle = th;

  // Steering
  if (s.tracked) {
    const turn = (s.code === "EX-350" ? 0.45 : 0.9) * Math.min(1, mu / 0.5);
    v.steer += (cmd.steer - v.steer) * Math.min(1, dt * 6);
    v.yaw += v.steer * turn * dt;
  } else {
    v.steer += (cmd.steer * s.maxSteer - v.steer) * Math.min(1, dt * 2.5);
    let yawRate = (v.speed / s.wheelbase) * Math.tan(v.steer);
    const lat = Math.abs(v.speed * yawRate);
    const limit = mu * G * 0.8;
    if (lat > limit) yawRate *= limit / lat;
    v.yaw += yawRate * dt;
  }
  v.yaw = wrapAngle(v.yaw);

  // Move
  const nx = v.x + Math.sin(v.yaw) * v.speed * dt;
  const nz = v.z + Math.cos(v.yaw) * v.speed * dt;
  const lim = t.half - 4;
  const ahead = t.heightAt(nx + Math.sin(v.yaw) * s.halfL, nz + Math.cos(v.yaw) * s.halfL) - t.heightAt(nx, nz);
  if (Math.abs(v.speed) > 0.01 && ahead / s.halfL > (s.tracked ? 1.6 : 1.1) && v.speed > 0) {
    v.speed = 0; // too steep a wall to climb
  } else {
    v.x = clamp(nx, -lim, lim);
    v.z = clamp(nz, -lim, lim);
    v.odometer += Math.abs(v.speed) * dt;
  }

  // Ground contact: ride height, pitch and roll from four sample points.
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const hf = t.heightAt(v.x + fx * s.halfL, v.z + fz * s.halfL);
  const hr = t.heightAt(v.x - fx * s.halfL, v.z - fz * s.halfL);
  const hl = t.heightAt(v.x - rx * s.halfW, v.z - rz * s.halfW);
  const hR = t.heightAt(v.x + rx * s.halfW, v.z + rz * s.halfW);
  const targetPitch = Math.atan2(hf - hr, 2 * s.halfL);
  const targetRoll = Math.atan2(hR - hl, 2 * s.halfW);
  const k = Math.min(1, dt * 8);
  v.pitch += (targetPitch - v.pitch) * k;
  v.roll += (targetRoll - v.roll) * k;
  v.y = (hf + hr + hl + hR) / 4;

  // Fuel and wear
  const burn = 0.003 + 0.02 * Math.abs(th) * (s.powerKW / 300 + 0.4);
  if (v.mode !== "idle" || Math.abs(th) > 0) {
    v.fuel = Math.max(0, v.fuel - burn * dt);
    env.stats.fuelUsed += burn * dt * 0.01 * 600; // litres, 600 L nominal tank
    v.wear = Math.min(1, v.wear + dt * 0.000012 * (0.3 + Math.abs(th)));
    v.health = Math.max(0, 1 - v.wear * 1.1);
  }
  if (Math.abs(v.speed) > 1.5 && mu < 0.7 && t.wet[t.nearestIndex(v.x, v.z)]! < 0.7 && !t.road[t.nearestIndex(v.x, v.z)]) {
    if (env.rand() < dt * Math.abs(v.speed) * 0.7) env.fx("dust", v.x - fx * s.halfL, v.y + 0.4, v.z - fz * s.halfL, 1);
  }
  if (v.mode !== "idle" && env.rand() < dt * 6) env.fx("exhaust", v.x - fx * (s.halfL - 0.6), v.y + s.halfW * 2.2, v.z - fz * (s.halfL - 0.6), 1);
  void a;
  void Fb;
}

function terrain_softness(t: Terrain, x: number, z: number): number {
  const i = t.nearestIndex(x, z);
  if (t.road[i]) return 0.1 * (1 + t.wet[i]!);
  const cls = MATERIALS[t.surfaceMaterial(i)]!.cls;
  const base = cls === "soil" ? 0.45 : cls === "aggregate" ? 0.2 : 0.1;
  return Math.min(1, base * (1 + t.wet[i]! * 1.2));
}

// ---------------------------------------------------------------------------------------------
// Digger kinematics (excavator, backhoe rear arm)
// ---------------------------------------------------------------------------------------------

export function diggerDims(v: Vehicle): DiggerDims {
  return v.spec.code === "BH-420" ? BH_DIMS : EX_DIMS;
}

export interface Tip {
  x: number;
  y: number;
  z: number;
  /** Absolute bucket angle in the arm plane. */
  a3: number;
  /** Horizontal distance from the swing axis. */
  reach: number;
  /** Heading of the arm plane (world yaw). */
  dir: number;
}

export function diggerTip(v: Vehicle, dims: DiggerDims = diggerDims(v)): Tip {
  const d = v.digger!;
  const a1 = d.boom;
  const a2 = a1 + d.stick;
  const a3 = a2 + d.bucket;
  const px = dims.Lb * Math.cos(a1) + dims.Ls * Math.cos(a2) + dims.Lk * Math.cos(a3);
  const py = dims.Lb * Math.sin(a1) + dims.Ls * Math.sin(a2) + dims.Lk * Math.sin(a3);
  const dir = v.yaw + d.swing + (dims.rear ? Math.PI : 0);
  const reach = dims.fwd * (dims.rear ? -1 : 1) + px;
  // `fwd` is the pivot offset along the arm direction; for the rear arm it is already behind the machine.
  const along = (dims.rear ? -dims.fwd : dims.fwd) + px;
  return { x: v.x + Math.sin(dir) * along, z: v.z + Math.cos(dir) * along, y: v.y + dims.h + py, a3, reach, dir };
}

/** Inverse kinematics in the arm plane. Returns joint angles or null if unreachable (clamped). */
export function solveArm(dims: DiggerDims, tx: number, ty: number, a3: number): { boom: number; stick: number; bucket: number } {
  const wx = tx - dims.Lk * Math.cos(a3);
  const wy = ty - dims.Lk * Math.sin(a3);
  let dist = Math.hypot(wx, wy);
  const maxD = dims.Lb + dims.Ls - 0.05;
  const minD = Math.abs(dims.Lb - dims.Ls) + 0.1;
  const sc = dist > maxD ? maxD / dist : dist < minD ? minD / dist : 1;
  const ex = wx * sc;
  const ey = wy * sc;
  dist = Math.hypot(ex, ey);
  const cosg = clamp((dims.Lb * dims.Lb + dist * dist - dims.Ls * dims.Ls) / (2 * dims.Lb * dist), -1, 1);
  const a1 = Math.atan2(ey, ex) + Math.acos(cosg);
  const p1x = dims.Lb * Math.cos(a1);
  const p1y = dims.Lb * Math.sin(a1);
  const a2 = Math.atan2(ey - p1y, ex - p1x);
  return {
    boom: clamp(a1, dims.boom[0], dims.boom[1]),
    stick: clamp(a2 - a1, dims.stick[0], dims.stick[1]),
    bucket: clamp(a3 - a2, dims.bucket[0], dims.bucket[1]),
  };
}

export interface DiggerInput {
  swing: number;
  boom: number;
  stick: number;
  bucket: number;
}

/** Hydraulic motion of the arm; slower while the bucket is buried in hard material. */
export function stepDiggerJoints(v: Vehicle, inp: DiggerInput, env: Env, dt: number): void {
  const d = v.digger!;
  const dims = diggerDims(v);
  const tip = diggerTip(v, dims);
  const surf = env.terrain.heightAt(tip.x, tip.z);
  let slow = 1;
  if (tip.y < surf) slow = 1 / (1 + 0.1 * MATERIALS[env.terrain.surfaceMaterial(env.terrain.nearestIndex(tip.x, tip.z))]!.hardness);
  const hyd = v.health < 0.1 ? 0.4 : 1;
  const r = dims.rates;
  d.swing = clamp(d.swing + clamp(inp.swing, -1, 1) * r.swing * dt * hyd, -dims.swingLimit, dims.swingLimit);
  if (dims.swingLimit >= Math.PI) d.swing = wrapAngle(d.swing);
  d.boom = clamp(d.boom + clamp(inp.boom, -1, 1) * r.boom * dt * slow * hyd, dims.boom[0], dims.boom[1]);
  d.stick = clamp(d.stick + clamp(inp.stick, -1, 1) * r.stick * dt * slow * hyd, dims.stick[0], dims.stick[1]);
  d.bucket = clamp(d.bucket + clamp(inp.bucket, -1, 1) * r.bucket * dt * slow * hyd, dims.bucket[0], dims.bucket[1]);
}

// ---------------------------------------------------------------------------------------------
// Bucket / load handling shared by excavator, backhoe, loaders
// ---------------------------------------------------------------------------------------------

export interface BucketCtx {
  load: Volumes;
  cap: number;
  /** Max bank m^3 per second removed at hardness 1. */
  rate: number;
  /** Bucket (cutting edge) width, metres. */
  width: number;
  /** Horizontal direction the bucket faces (arm / machine heading). */
  dir: [number, number];
  /** World tip position and previous position (for movement detection). */
  tip: { x: number; y: number; z: number };
  prev: { x: number; y: number; z: number };
  /** True when the bucket is tilted open. */
  open: boolean;
  /** Bucket may dig this step (e.g. not while dumping). */
  canDig: boolean;
  /** Only release the load into a hauler; never onto the ground (autonomous operator). */
  requireTarget?: boolean;
}

export const bucketVolume = (b: { load: Volumes }): number => totalVolume(b.load);

/** Find a hauler whose body is below the given point (for loading by shovel or loader). */
export function haulerBelow(env: Env, x: number, y: number, z: number, exclude?: Vehicle): Vehicle | null {
  for (const h of env.vehicles) {
    if (!h.spec.hauler || h === exclude) continue;
    const [fx, fz] = fwdOf(h.yaw);
    const dx = x - h.x;
    const dz = z - h.z;
    const lf = dx * fx + dz * fz;
    const right = dx * Math.cos(h.yaw) - dz * Math.sin(h.yaw);
    if (Math.abs(right) < h.spec.halfW + 1.3 && lf > -h.spec.halfL - 0.6 && lf < h.spec.halfL * 0.6 && y > h.y + 1.2 && y < h.y + 8.5) return h;
  }
  return null;
}

/** Dig and dump for a bucket. Returns volume removed from the ground this step (bank m^3). */
export function bucketStep(env: Env, owner: Vehicle, b: BucketCtx, dt: number): number {
  const t = env.terrain;
  let removedTotal = 0;
  const moved = Math.hypot(b.tip.x - b.prev.x, b.tip.y - b.prev.y, b.tip.z - b.prev.z) / Math.max(dt, 1e-4);
  const surf = t.heightAt(b.tip.x, b.tip.z);
  const have = totalVolume(b.load);
  if (b.canDig && !b.open && b.tip.y < surf - 0.02 && have < b.cap - 1e-3 && moved > 0.06) {
    const idx = t.nearestIndex(b.tip.x, b.tip.z);
    const hardness = MATERIALS[t.surfaceMaterial(idx)]!.hardness;
    const budget = Math.min(b.cap - have, (b.rate * dt) / (0.35 + 0.65 * hardness));
    const out = newVolumes();
    const removed = bucketCut(t, { x: b.tip.x, y: b.tip.y, z: b.tip.z, px: b.prev.x, pz: b.prev.z, ax: b.dir[0], az: b.dir[1], width: b.width, maxStep: 0.45, budget }, out);
    if (removed > 0) {
      for (let i = 0; i < MAT_COUNT; i++) b.load[i]! += out[i]!;
      removedTotal = removed;
      const dom = dominantMaterial(out);
      env.fx(dom === Mat.Coal ? "coal" : "dust", b.tip.x, Math.max(b.tip.y, surf) + 0.2, b.tip.z, 2, dom);
      const s = env.stats;
      s.coalMinedT += (out[Mat.Coal]! * MATERIALS[Mat.Coal]!.density) / 1000;
      s.overburdenM3 += removed - out[Mat.Coal]!;
    }
  }
  if (b.open && have > 1e-4) {
    let rel = Math.min(have, 6 * dt + 0.02);
    const target = haulerBelow(env, b.tip.x, b.tip.y, b.tip.z, owner);
    if (!target && b.requireTarget) return removedTotal;
    // An autonomous operator stops tipping when the body is full instead of spilling over the side.
    if (target && b.requireTarget) rel = Math.min(rel, target.spec.capacity - totalVolume(target.load));
    if (rel <= 1e-5) return removedTotal;
    const f = rel / have;
    const mix = newVolumes();
    for (let i = 0; i < MAT_COUNT; i++) {
      mix[i] = b.load[i]! * f;
      b.load[i]! -= mix[i]!;
    }
    if (target) {
      const room = target.spec.capacity - totalVolume(target.load);
      const move = Math.min(room, rel);
      for (let i = 0; i < MAT_COUNT; i++) target.load[i]! += mix[i]! * (move / rel);
      bedDeposit(target, b.tip.x, b.tip.z, mix, move);
      const spill = rel - move;
      if (spill > 1e-4) for (let i = 0; i < MAT_COUNT; i++) if (mix[i]! > 0) t.deposit(b.tip.x + 2.5, b.tip.z, mix[i]! * (spill / rel), i as Mat, 2);
      env.fx("pour", b.tip.x, b.tip.y - 0.1, b.tip.z, Math.ceil(rel * 30), dominantMaterial(mix), target.y + 1.9);
      env.fx("dust", b.tip.x, target.y + 2, b.tip.z, 1, dominantMaterial(mix));
    } else {
      for (let i = 0; i < MAT_COUNT; i++) if (mix[i]! > 1e-4) t.deposit(b.tip.x, b.tip.z, mix[i]!, i as Mat, 1.8 + Math.cbrt(rel));
      const gy = t.heightAt(b.tip.x, b.tip.z);
      env.fx("pour", b.tip.x, b.tip.y - 0.1, b.tip.z, Math.ceil(rel * 30), dominantMaterial(mix), gy);
      env.fx("dust", b.tip.x, gy + 0.2, b.tip.z, 1);
    }
  }
  return removedTotal;
}
