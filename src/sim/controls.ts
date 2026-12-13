import { MATERIALS, Mat, MAT_COUNT, newVolumes, totalVolume } from "./materials";
import { newShovelAI, newTruckAI, stepShovelAI, stepTruckAI, dumpLoad, type ShovelAI, type TruckAI } from "./ai";
import type { RoadNetwork } from "./roads";
import {
  DUMP_ANGLE, bucketStep, diggerDims, diggerTip, modeName, stepDiggerJoints, stepDrive, fwdOf,
  type DriveCmd, type Env, type Vehicle,
} from "./vehicles";

/** Per-frame control input for the vehicle the player is operating. Sticks are -1..1, up/right positive. */
export interface VehicleInput {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  brake: boolean;
  /** Primary action is held (dump, grade, refuel...). */
  action: boolean;
  /** Edge-triggered: primary action pressed this frame. */
  actionPressed: boolean;
  action2: boolean;
  modeToggle: boolean;
}
export const emptyInput = (): VehicleInput => ({ lx: 0, ly: 0, rx: 0, ry: 0, brake: false, action: false, actionPressed: false, action2: false, modeToggle: false });

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Engage autonomous operation for a vehicle where one is implemented. */
export function canAutomate(v: Vehicle): boolean {
  return v.spec.code === "HT-60" || v.spec.code === "EX-350";
}
export function setMode(v: Vehicle, mode: "idle" | "auto"): void {
  if (mode === "auto" && !canAutomate(v)) return;
  v.mode = mode;
  if (mode === "auto") {
    if (v.spec.code === "HT-60") {
      const ai = (v.ai as TruckAI | null) ?? newTruckAI();
      ai.route = null;
      ai.idx = 0;
      ai.timer = 0;
      ai.stuck = 0;
      ai.reverse = 0;
      // Resume sensibly from wherever the player left the truck: a loaded truck delivers first
      // (coal to the stock yard, anything else to the spoil dump); an empty one heads for the pit.
      if (totalVolume(v.load) > 1) {
        const coalFrac = v.load[Mat.Coal]! / Math.max(1e-6, totalVolume(v.load));
        ai.cargoDest = coalFrac >= 0.5 ? "STOCK" : "DUMP";
        ai.state = "toDump";
      } else ai.state = "toLoad";
      v.ai = ai;
    } else v.ai = (v.ai as ShovelAI | null) ?? newShovelAI();
  }
}

export function stepVehicle(v: Vehicle, env: Env, roads: RoadNetwork, inp: VehicleInput, dt: number): void {
  if (v.mode === "auto" && v.spec.code === "HT-60") return stepTruckAI(v, env, roads, dt);
  if (v.mode === "auto" && v.spec.code === "EX-350") return stepShovelAI(v, env, dt);
  if (v.mode === "player") return stepPlayerVehicle(v, env, inp, dt);
  // Parked: brakes on, arms rest.
  stepDrive(v, { throttle: 0, brake: 1, steer: 0 }, env, dt);
  if (v.spec.hauler) v.j[0] = clamp(v.j[0] - dt * 0.2, 0, 1);
  v.msg = v.msg === "Parked" || v.mode === "idle" ? "Parked" : v.msg;
}

function driveFromSticks(v: Vehicle, inp: VehicleInput): DriveCmd {
  const ly = inp.ly;
  const movingAgainst = Math.abs(v.speed) > 0.4 && Math.sign(v.speed) !== Math.sign(ly) && Math.abs(ly) > 0.05;
  return {
    throttle: movingAgainst ? 0 : ly,
    brake: inp.brake ? 1 : movingAgainst ? Math.min(1, Math.abs(ly) * 1.2) : 0,
    steer: -inp.lx,
  };
}

const LOADER_ARM_H: Record<string, number> = { "WL-980": 4.4, "SS-75": 3.0, "BH-420": 3.0 };

function stepPlayerVehicle(v: Vehicle, env: Env, inp: VehicleInput, dt: number): void {
  const code = v.spec.code;
  const mode = modeName(v);
  if (inp.modeToggle) v.modeIdx = (v.modeIdx + 1) % v.spec.modes.length;
  const t = env.terrain;
  const park: DriveCmd = { throttle: 0, brake: 1, steer: 0 };
  let cmd: DriveCmd = driveFromSticks(v, inp);
  v.msg = mode;

  switch (code) {
    case "EX-350": {
      const d = v.digger!;
      if (mode === "DIG") {
        cmd = park;
        stepDiggerJoints(v, { swing: -inp.lx, stick: inp.ly, boom: inp.ry, bucket: inp.rx }, env, dt);
      } else stepDiggerJoints(v, { swing: 0, boom: 0, stick: 0, bucket: 0 }, env, dt);
      const dims = diggerDims(v);
      const tip = diggerTip(v, dims);
      const prev = ((v as unknown as { _tip?: typeof tip })._tip ?? tip);
      bucketStep(env, v, { load: d.load, cap: dims.cap, rate: dims.rate, radius: 1.3, tip, prev, open: tip.a3 > DUMP_ANGLE, canDig: true }, dt);
      (v as unknown as { _tip?: typeof tip })._tip = tip;
      d.loadVol = totalVolume(d.load);
      break;
    }
    case "BH-420": {
      const d = v.digger!;
      const dims = diggerDims(v);
      if (mode === "REAR") {
        cmd = park;
        stepDiggerJoints(v, { swing: -inp.lx, stick: inp.ly, boom: inp.ry, bucket: inp.rx }, env, dt);
        const tip = diggerTip(v, dims);
        const prev = ((v as unknown as { _tip?: typeof tip })._tip ?? tip);
        bucketStep(env, v, { load: d.load, cap: dims.cap, rate: dims.rate, radius: 0.8, tip, prev, open: tip.a3 > DUMP_ANGLE, canDig: true }, dt);
        (v as unknown as { _tip?: typeof tip })._tip = tip;
        d.loadVol = totalVolume(d.load);
      } else loaderStep(v, env, inp, dt, 0.9);
      break;
    }
    case "WL-980":
      loaderStep(v, env, inp, dt, 1.4);
      break;
    case "SS-75":
      if (mode === "BUCKET") loaderStep(v, env, inp, dt, 0.6);
      else v.j[0] = clamp(v.j[0] + inp.ry * dt * 0.5, 0, 1);
      break;
    case "HT-60":
    case "DT-20":
      truckBody(v, env, inp, dt);
      break;
    case "DZ-8": {
      v.j[0] = clamp(v.j[0] - inp.ry * dt * 0.7, 0, 1);
      v.j[1] = clamp(v.j[1] + inp.rx * dt * 0.8, -1, 1);
      bladePush(v, env, dt);
      break;
    }
    case "MG-160": {
      v.j[0] = clamp(v.j[0] - inp.ry * dt * 0.7, 0, 1);
      v.j[1] = clamp(v.j[1] + inp.rx * dt * 0.8, -1, 1);
      grade(v, env, dt);
      break;
    }
    case "TH-120":
      v.j[0] = clamp(v.j[0] + inp.ry * dt * 0.4, 0, 1);
      v.j[1] = clamp(v.j[1] + inp.rx * dt * 0.5, 0, 1);
      break;
    case "LT-500":
      v.msg = inp.action ? "Refuelling nearby units" : "Hold ACTION near a unit to refuel";
      if (inp.action) for (const o of env.vehicles) if (o !== v && Math.hypot(o.x - v.x, o.z - v.z) < 13 && o.fuel < 100) {
        const add = Math.min(100 - o.fuel, 14 * dt);
        o.fuel += add;
        env.stats.cash -= add * 0.9;
      }
      v.j[0] = clamp(v.j[0] + (inp.action ? dt : -dt), 0, 1);
      v.j[1] = clamp(v.j[1] + inp.rx * dt * 0.5, -1, 1);
      break;
    case "MT-450": {
      v.j[0] = clamp(v.j[0] + inp.ry * dt * 0.5, 0, 1);
      v.j[1] = clamp(v.j[1] + inp.rx * dt * 0.6, -1, 1);
      if (mode === "CRANE") cmd = park;
      v.msg = inp.action ? "Overhauling nearby units" : mode === "CRANE" ? "CRANE: hold ACTION to repair" : "Hold ACTION near a unit to repair";
      if (inp.action) for (const o of env.vehicles) if (o !== v && Math.hypot(o.x - v.x, o.z - v.z) < 13 && o.wear > 0) {
        const fix = Math.min(o.wear, 0.04 * dt);
        o.wear -= fix;
        o.health = Math.max(0, 1 - o.wear * 1.1);
        env.stats.cash -= fix * 4000;
        env.fx("spark", o.x, o.y + 1.5, o.z, 1);
      }
      break;
    }
  }
  void t;
  stepDrive(v, cmd, env, dt);
}

function truckBody(v: Vehicle, env: Env, inp: VehicleInput, dt: number): void {
  // Bed raises while ACTION is held and the truck is nearly stopped; lowers otherwise.
  const up = inp.action && Math.abs(v.speed) < 2;
  v.j[0] = clamp(v.j[0] + (up ? dt * 0.14 : -dt * 0.3), 0, 1);
  const ai = (v.ai as TruckAI | null) ?? null;
  if (v.j[0] > 0.75 && totalVolume(v.load) > 0.01) dumpLoad(v, env, ai, dt);
  if (v.spec.code === "DT-20" && inp.action2 && totalVolume(v.load) > 0.01 && v.speed > 0.8) spreadGravel(v, env, dt);
  v.msg = v.j[0] > 0.05 ? "Dumping" : "Hold ACTION to raise bed";
}

function spreadGravel(v: Vehicle, env: Env, dt: number): void {
  const t = env.terrain;
  const [fx, fz] = fwdOf(v.yaw);
  const amount = Math.min(totalVolume(v.load), 0.9 * dt);
  const rx = fz;
  const rz = -fx;
  for (let s = -1; s <= 1; s += 0.5) {
    const x = v.x - fx * (v.spec.halfL + 1) + rx * s * 2.2;
    const z = v.z - fz * (v.spec.halfL + 1) + rz * s * 2.2;
    const i = t.nearestIndex(x, z);
    t.tops[7]![i]! += (amount / 5) / (t.C * t.C) * 0.7;
    t.spoilMat[i] = Mat.Gravel;
    t.road[i] = 1;
    t.markDirty(i % t.N, Math.floor(i / t.N));
  }
  for (let m = 0; m < MAT_COUNT; m++) v.load[m]! *= 1 - amount / Math.max(amount, totalVolume(v.load) + amount);
  if (totalVolume(v.load) < 0.02) v.load.fill(0);
}

function loaderStep(v: Vehicle, env: Env, inp: VehicleInput, dt: number, radius: number): void {
  v.j[0] = clamp(v.j[0] + inp.ry * dt * 0.6, 0, 1);
  v.j[1] = clamp(v.j[1] + inp.rx * dt * 1.2, -1, 1);
  const armH = LOADER_ARM_H[v.spec.code] ?? 3;
  const [fx, fz] = fwdOf(v.yaw);
  const f = v.spec.halfL + 1.2 + v.j[0] * 0.4;
  const tip = { x: v.x + fx * f, z: v.z + fz * f, y: v.y + 0.12 + v.j[0] * armH };
  const w = v as unknown as { _tip?: typeof tip };
  const prev = w._tip ?? tip;
  // Forward drive speed counts as bucket motion when it crowds into the pile.
  const crowd = { ...prev, x: tip.x - fx * Math.max(0, v.speed) * 0.2, z: tip.z - fz * Math.max(0, v.speed) * 0.2 };
  bucketStep(env, v, { load: v.load, cap: v.spec.capacity, rate: v.spec.capacity * 1.4, radius, tip, prev: crowd, open: v.j[1] > 0.35, canDig: v.j[1] < 0.2 && v.speed > 0.2 }, dt);
  w._tip = tip;
}

/** Dozer blade: cuts, carries and pushes material ahead of the machine. */
function bladePush(v: Vehicle, env: Env, dt: number): void {
  if (v.j[0] < 0.4 || v.speed < 0.2) return;
  const t = env.terrain;
  const [fx, fz] = fwdOf(v.yaw);
  const bx = v.x + fx * (v.spec.halfL + 0.9);
  const bz = v.z + fz * (v.spec.halfL + 0.9);
  const bladeY = v.y - 0.1 - (v.j[0] - 0.4) * 1.4;
  const out = newVolumes();
  const removed = t.excavateDisc(bx, bz, 1.9, bladeY, 0.12, out, 6 * dt + 0.5);
  if (removed > 0) {
    const px = bx + fx * 2.6;
    const pz = bz + fz * 2.6;
    for (let i = 0; i < MAT_COUNT; i++) if (out[i]! > 0) t.deposit(px, pz, out[i]!, i as Mat, 2.3);
    env.fx("dust", bx, v.y + 0.3, bz, 1);
  }
}

/** Grader moldboard: levels the strip under the machine and recompacts it as road surface. */
function grade(v: Vehicle, env: Env, dt: number): void {
  if (v.j[0] < 0.5 || Math.abs(v.speed) < 0.3) return;
  const t = env.terrain;
  const [fx, fz] = fwdOf(v.yaw);
  const cx = v.x + fx * 0.2;
  const cz = v.z + fz * 0.2;
  const r = 1.9 / t.C;
  const gx = t.gx(cx);
  const gz = t.gz(cz);
  const target = t.heightAt(cx, cz);
  let n = 0;
  for (let iz = Math.floor(gz - r); iz <= Math.ceil(gz + r); iz++) {
    for (let ix = Math.floor(gx - r); ix <= Math.ceil(gx + r); ix++) {
      if (!t.inside(ix, iz) || Math.hypot(ix - gx, iz - gz) > r) continue;
      const i = t.idx(ix, iz);
      const s = t.surface(i);
      const err = target - s;
      if (Math.abs(err) < 0.02 && t.road[i]) continue;
      const step = clamp(err, -0.08, 0.08) * Math.min(1, dt * 4);
      if (step < 0) t.excavateColumn(i, -step, newVolumes());
      else if (step > 0) {
        t.tops[7]![i]! += step;
        t.spoilMat[i] = Mat.Gravel;
      }
      t.road[i] = 1;
      t.wet[i] = Math.max(0, t.wet[i]! - 0.2 * dt);
      t.markDirty(ix, iz);
      n++;
    }
  }
  if (n && env.rand() < dt * 3) env.fx("dust", cx, v.y + 0.3, cz, 1);
}
void MATERIALS;
