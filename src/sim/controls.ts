import { MATERIALS, Mat, MAT_COUNT, totalVolume } from "./materials";
import { relaxBed, syncBed } from "./bedgrid";
import { newShovelAI, newTruckAI, stepShovelAI, stepTruckAI, dumpLoad, type ShovelAI, type TruckAI } from "./ai";
import type { RoadNetwork } from "./roads";
import { newDozerAI, newRejectAI, stepDozerAI, stepRejectTruckAI, type DozerAI, type RejectAI } from "./valley";
import { anchorGrade, heldEdgeY, bladePass, groundPlane, planeY, dozerBladeOffset, dozerBladeTilt, graderBladeOffset, graderBladeAngle, DOZER_BLADE, GRADER_BLADE, type BladeResult } from "./earthwork";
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
  return v.spec.code === "HT-60" || v.spec.code === "EX-350" || v.spec.code === "DT-20" || v.spec.code === "DZ-8";
}
export function setMode(v: Vehicle, mode: "idle" | "auto"): void {
  if (mode === "auto" && !canAutomate(v)) return;
  v.mode = mode;
  if (mode === "auto") {
    if (v.spec.code === "DT-20") {
      // Reject silo truck: works out where it is and carries on from there.
      const ai = (v.ai as RejectAI | null)?.job === "reject" ? (v.ai as RejectAI) : newRejectAI();
      ai.state = "start";
      ai.route = null;
      ai.timer = 0;
      v.ai = ai;
    } else if (v.spec.code === "DZ-8") {
      const ai = (v.ai as DozerAI | null)?.job === "dozer" ? (v.ai as DozerAI) : newDozerAI();
      ai.state = "start";
      ai.route = null;
      ai.timer = 0;
      v.ai = ai;
    } else if (v.spec.code === "HT-60") {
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
  if (v.spec.hauler) {
    syncBed(v);
    relaxBed(v, dt);
  }
  if (v.mode === "auto" && v.spec.code === "HT-60") return stepTruckAI(v, env, roads, dt);
  if (v.mode === "auto" && v.spec.code === "EX-350") return stepShovelAI(v, env, dt);
  if (v.mode === "auto" && v.spec.code === "DT-20") return stepRejectTruckAI(v, env, roads, dt);
  if (v.mode === "auto" && v.spec.code === "DZ-8") return stepDozerAI(v, env, roads, dt);
  if (v.mode === "player") return stepPlayerVehicle(v, env, inp, dt);
  // Parked: brakes on, arms rest.
  v.toolDrag = 0;
  env.terrain.setWall(v.id);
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
      bucketStep(env, v, { load: d.load, cap: dims.cap, rate: dims.rate, width: dims.bucketW, dir: fwdOf(tip.dir), tip, prev, open: tip.a3 > DUMP_ANGLE, canDig: true }, dt);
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
        bucketStep(env, v, { load: d.load, cap: dims.cap, rate: dims.rate, width: dims.bucketW, dir: fwdOf(tip.dir), tip, prev, open: tip.a3 > DUMP_ANGLE, canDig: true }, dt);
        (v as unknown as { _tip?: typeof tip })._tip = tip;
        d.loadVol = totalVolume(d.load);
      } else loaderStep(v, env, inp, dt, 2.3);
      break;
    }
    case "WL-980":
      loaderStep(v, env, inp, dt, 3.4);
      break;
    case "SS-75":
      if (mode === "BUCKET") loaderStep(v, env, inp, dt, 2.0);
      else v.j[0] = clamp(v.j[0] + inp.ry * dt * 0.5, 0, 1);
      break;
    case "HT-60":
    case "DT-20":
      truckBody(v, env, inp, dt);
      break;
    case "DZ-8": {
      v.j[0] = clamp(v.j[0] - inp.ry * dt * 0.7, 0, 1);
      v.j[1] = clamp(v.j[1] + inp.rx * dt * 0.8, -1, 1);
      dozerBlade(v, env, dt);
      break;
    }
    case "MG-160": {
      v.j[0] = clamp(v.j[0] - inp.ry * dt * 0.7, 0, 1);
      v.j[1] = clamp(v.j[1] + inp.rx * dt * 0.8, -1, 1);
      graderBlade(v, env, dt);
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

/** Loader bucket (wheel loader, skid steer, backhoe front): digs into piles; a full bucket on the ground pushes like a blade. */
function loaderStep(v: Vehicle, env: Env, inp: VehicleInput, dt: number, width: number): void {
  v.j[0] = clamp(v.j[0] + inp.ry * dt * 0.6, 0, 1);
  v.j[1] = clamp(v.j[1] + inp.rx * dt * 1.2, -1, 1);
  const t = env.terrain;
  const armH = LOADER_ARM_H[v.spec.code] ?? 3;
  const [fx, fz] = fwdOf(v.yaw);
  const plane = groundPlane(t, v.x, v.z, v.yaw, v.spec.wheelbase / 2, -v.spec.wheelbase / 2, v.spec.halfW * 0.8);
  const f = v.spec.halfL + 1.2 + v.j[0] * 0.4;
  const tx = v.x + fx * f;
  const tz = v.z + fz * f;
  const tip = { x: tx, z: tz, y: planeY(plane, tx, tz) + v.j[0] * armH };
  const w = v as unknown as { _tip?: typeof tip };
  const prev = w._tip ?? tip;
  w._tip = tip;
  v.toolDrag = 0;
  t.setWall(v.id);
  const full = totalVolume(v.load) >= v.spec.capacity - 0.01;
  if (full && v.j[0] < 0.08 && v.j[1] < 0.2 && v.speed > 0.05) {
    const ey = tip.y;
    const res = bladePass(t, { x: tx, z: tz, nx: fx, nz: fz, halfWidth: width / 2, edgeY: () => ey, maxHardness: 3, thickness: 0.6, owner: v.id });
    applyBladeDrag(v, res, dt, 0.8);
    return;
  }
  bucketStep(env, v, { load: v.load, cap: v.spec.capacity, rate: v.spec.capacity * 1.4, width, dir: [fx, fz], tip, prev, open: v.j[1] > 0.35, canDig: v.j[1] < 0.2 && v.speed > 0.2 }, dt);
}

/**
 * Smoothed resistance from the blade. Everything above the cutting edge in front of the blade
 * (the bank about to be cut plus the pile being carried) has to be sheared and slid along the
 * ground; harder material shears harder.
 */
function applyBladeDrag(v: Vehicle, res: BladeResult, dt: number, scale: number): void {
  const F = scale * res.pile * 1800 * 9.81 * (0.5 + 0.06 * res.hardness);
  v.toolDrag += (F - v.toolDrag) * Math.min(1, dt * 5);
}

/**
 * Dozer blade. The cutting edge is a 4.2 m straight edge held by the frame at a height relative to
 * the plane the tracks sit on (lift) and tilted side to side (tilt). Everything above the edge in
 * the blade's footprint is shoved forward and rolls up into a pile against the blade; the pile
 * spills off the blade ends as windrows and settles at its angle of repose. Hold the blade below
 * grade and the dozer cuts down a ramp, exactly as a real machine follows its blade.
 */
function dozerBlade(v: Vehicle, env: Env, dt: number): void {
  const t = env.terrain;
  const off = dozerBladeOffset(v.j[0]);
  const tanT = Math.tan(dozerBladeTilt(v.j[1]));
  v.msg = off >= 0.005 ? `Blade +${off.toFixed(2)} m` : off > -0.005 ? "Blade at grade" : `Blade cutting ${(-off).toFixed(2)} m`;
  // Forward pushes; clearly reversing back-drags with the back of the blade; creeping does nothing.
  if (v.speed < 0.05 && v.speed > -0.3) {
    v.toolDrag *= 0.9;
    if (v.toolDrag < 1000) v.grade = null;
    if (v.speed <= 0.01) t.setWall(v.id);
    return;
  }
  const [fx, fz] = fwdOf(v.yaw);
  const rx = fz;
  const rz = -fx;
  const plane = groundPlane(t, v.x, v.z, v.yaw, 0.5, -(v.spec.halfL - 0.4), v.spec.halfW * 0.7);
  const u0 = v.spec.halfL + DOZER_BLADE.forward;
  const bx = v.x + fx * u0;
  const bz = v.z + fz * u0;
  const sign = v.speed > 0 ? 1 : -1;
  if (!v.grade || Math.abs(v.grade.off - off) > 1e-4) v.grade = anchorGrade(plane, bx, bz, off);
  const hold = v.grade;
  const res = bladePass(t, {
    x: bx, z: bz, nx: fx * sign, nz: fz * sign, halfWidth: DOZER_BLADE.halfWidth, maxHardness: DOZER_BLADE.maxHardness, owner: v.id,
    edgeY: (x, z) => heldEdgeY(hold, plane, x, z, dozerBladeOffset(1), dozerBladeOffset(0)) + ((x - bx) * rx + (z - bz) * rz) * tanT,
  });
  // Nothing on the blade: let the hold follow the machine again.
  if (res.cut <= 0 && res.pile <= 0.01 && res.filled <= 0) v.grade = null;
  applyBladeDrag(v, res, dt, 1);
  if (res.cut > 0.01 && env.rand() < dt * 8) env.fx("dust", bx + fx * 1.2, planeY(plane, bx, bz) + 0.6, bz + fz * 1.2, 1);
}

/**
 * Grader moldboard: a 3.8 m blade between the axles, angled so cut material rolls along it and
 * leaves as a windrow off the trailing end. Low spots under the blade are filled from the roll,
 * and because the blade hangs between the front and rear wheels it averages out bumps. The strip
 * it finishes at blade height is recompacted as road surface.
 */
function graderBlade(v: Vehicle, env: Env, dt: number): void {
  const t = env.terrain;
  const off = graderBladeOffset(v.j[0]);
  const ang = graderBladeAngle(v.j[1]);
  v.msg = off >= 0.005 ? `Moldboard +${off.toFixed(2)} m` : `Moldboard cutting ${(-off).toFixed(2)} m`;
  if (v.speed < 0.3) {
    v.toolDrag *= 0.9;
    t.setWall(v.id);
    return;
  }
  const [fx, fz] = fwdOf(v.yaw);
  const rx = fz;
  const rz = -fx;
  const plane = groundPlane(t, v.x, v.z, v.yaw, 2.7, -2.3, v.spec.halfW * 0.8);
  const bx = v.x + fx * GRADER_BLADE.forward;
  const bz = v.z + fz * GRADER_BLADE.forward;
  const nx = fx * Math.cos(ang) + rx * Math.sin(ang);
  const nz = fz * Math.cos(ang) + rz * Math.sin(ang);
  const edgeY = (x: number, z: number) => planeY(plane, x, z) + off;
  const res = bladePass(t, { x: bx, z: bz, nx, nz, halfWidth: GRADER_BLADE.halfWidth, maxHardness: GRADER_BLADE.maxHardness, edgeY, thickness: 0.6, owner: v.id });
  applyBladeDrag(v, res, dt, 0.7);
  for (const i of res.touched) {
    const ix = i % t.N;
    const iz = (i - ix) / t.N;
    if (Math.abs(t.surface(i) - edgeY(t.vx(ix), t.vz(iz))) > 0.1) continue;
    t.road[i] = 1;
    t.wet[i] = Math.max(0, t.wet[i]! - 0.2 * dt);
  }
  if (res.cut > 0.005 && env.rand() < dt * 3) env.fx("dust", bx, v.y + 0.3, bz, 1);
}
void MATERIALS;
