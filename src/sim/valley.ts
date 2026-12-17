import type { Terrain } from "./terrain";
import type { RoadNetwork, Route } from "./roads";
import { L_SPOIL, MATERIALS, Mat, newVolumes, totalVolume } from "./materials";
import { bedDeposit } from "./bedgrid";
import { follow, planTo, dumpLoad, reverseFollow, type TruckAI } from "./ai";
import { PLANT, drawSilo } from "./plant";
import { bladePass, groundPlane, planeY, DOZER_BLADE } from "./earthwork";
import { stepDrive, fwdOf, wrapAngle, type DriveCmd, type Env, type Vehicle } from "./vehicles";
import { VALLEY, axisAt, floorH, valleyPoint, toValley, platformHalf, valleyStatus, type ValleyGeom, type ValleyStatus } from "./valleyGeom";

export * from "./valleyGeom";

/**
 * Reject loadout silo and valley fill.
 *
 * Washery rejects ride the reject conveyors from the plant to a loadout silo standing over a truck lane
 * south of the dump pocket. A DT-20 runs a closed loop: it queues north of the silo, creeps under the
 * discharge chute in three stops while the gate fills the body front to back, then drives on south and
 * down the head of a valley. On the fill platform it swings round a U-turn, tips its load short of the
 * fill edge and climbs back up the other lane to the silo.
 *
 * The valley is filled in horizontal lifts. The current lift and the fill front are read straight off the
 * terrain each time (nothing to save): the lift is the lowest level that still has open ground below it,
 * and the front is the first station down the valley that is not yet filled to that level. A DZ-8 works
 * the platform between truck visits, pushing the tipped piles down the valley at the lift grade (blade on
 * machine control) so they fill the dips and go over the face, and the platform slowly grows down the
 * valley. Each lift is finished end to end before the next one starts.
 *
 * Coordinates: everything is laid out along the valley axis. `d` is the distance down the axis from the
 * valley head (negative d runs straight back north over the silo pad), `s` the offset to the right of the
 * down-valley direction. Trucks go down the left lane (s = -LANE) and come back up the right lane.
 */

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const STATION = 2;

// ---------------------------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------------------------
type P = { x: number; z: number; h: number };
const manoeuvre = (pts: P[]): Route => ({ nodeIds: [], pts, length: 0, laneFrom: pts.length });

/** Points along a lane from d0 to d1 at offset s. */
function lane(d0: number, d1: number, s: number, step = 1.5): P[] {
  const n = Math.max(1, Math.ceil(Math.abs(d1 - d0) / step));
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const p = valleyPoint(d0 + ((d1 - d0) * i) / n, s);
    out.push({ ...p, h: 0 });
  }
  return out;
}

/** Half circle of radius LANE about the axis at d, from the left lane to the right lane, bulging down-valley (dir +1) or up-valley (dir -1). */
function uturn(d: number, dir: 1 | -1): P[] {
  const R = VALLEY.lane;
  const out: P[] = [];
  for (let i = 1; i < 16; i++) {
    const th = (Math.PI * i) / 16;
    const s = dir > 0 ? -R * Math.cos(th) : R * Math.cos(th);
    out.push({ ...valleyPoint(d + dir * R * Math.sin(th), s), h: 0 });
  }
  return out;
}

/** From the up lane at d round the top loop to the queue point on the down lane. */
export function toQueuePath(x: number, z: number): P[] {
  const V = VALLEY;
  const here = toValley(x, z);
  const d0 = Math.max(V.loopD, Math.min(here.d, 120));
  return [{ x, z, h: 0 }, ...lane(d0 - 1.5, V.loopD, V.lane), ...uturn(V.loopD, -1), ...lane(V.loopD, V.queueD, -V.lane)];
}

/** Under the silo, down the left lane to the U-turn at uD, round onto the right lane facing up-valley. */
export function tipPath(x: number, z: number, uD: number): P[] {
  const here = toValley(x, z);
  return [{ x, z, h: 0 }, ...lane(here.d + 2, uD, -VALLEY.lane), ...uturn(uD, 1), ...lane(uD, uD - 4, VALLEY.lane)];
}

// ---------------------------------------------------------------------------------------------
// Reject truck (DT-20)
// ---------------------------------------------------------------------------------------------
export type RejectState =
  | "start" | "road" | "toQueue" | "queue" | "fill" | "waitClear" | "down" | "backIn" | "tip" | "up" | "refuel" | "full" | "noRoute";

export interface RejectAI {
  job: "reject";
  state: RejectState;
  route: Route | null;
  idx: number;
  dest: string;
  timer: number;
  /** Fill stop (0..2) under the chute; the truck creeps forward between stops. */
  stop: number;
  dumpN: number;
  loads: number;
  stuck: number;
  reverse: number;
  blockT: number;
  /** Seconds the silo has been empty while the truck waits under it. */
  dry: number;
  /** This trip: U-turn station, and where the truck backs up to tip (station and lane offset). */
  uD: number;
  tipD: number;
  tipS: number;
}

/**
 * Tipping spot: the truck backs up to just short of the fill edge, so the load lands on the lip and runs
 * down the face. It turns round well back from there, on solid fill clear of the fresh piles, and the
 * spot moves across the platform toward its low side from load to load.
 */
export function tipSpot(t: Terrain, g: ValleyGeom, st: ValleyStatus): { uD: number; tipD: number; tipS: number } {
  const tipD = Math.max(10, st.dFront - 5);
  const tipS = clamp(lowLane(t, g, st), -6, 6);
  return { uD: Math.max(2, tipD - 13), tipD, tipS };
}

export const newRejectAI = (): RejectAI => ({ job: "reject", state: "start", route: null, idx: 0, dest: "SILO", timer: 0, stop: 0, dumpN: 0, loads: 0, stuck: 0, reverse: 0, blockT: 0, dry: 0, uD: 0, tipD: 0, tipS: 0 });

/** Body offsets (along the truck, from its origin) that sit under the chute at each fill stop. */
const FILL_A = [-0.7, -1.55, -2.4];

const asTruck = (ai: RejectAI) => ai as unknown as TruckAI;

function setRoute(ai: RejectAI, pts: P[], state: RejectState): void {
  ai.route = manoeuvre(pts);
  ai.idx = 0;
  ai.timer = 0;
  ai.state = state;
}

/** Straight-line creep along the down lane to a target d, steering on the lane. */
function creepTo(v: Vehicle, targetD: number, cmd: DriveCmd): boolean {
  const here = toValley(v.x, v.z);
  const remain = targetD - here.d;
  const a = axisAt(here.d);
  const want = Math.atan2(a.fx, a.fz);
  // Steer back onto the lane centre and the lane heading.
  const err = wrapAngle(want - v.yaw) + clamp((-VALLEY.lane - here.s) * 0.12, -0.3, 0.3);
  cmd.steer = clamp(err * 2.5, -1, 1);
  if (remain <= 0.08) {
    cmd.throttle = 0;
    cmd.brake = 1;
    return Math.abs(v.speed) < 0.1;
  }
  const vt = Math.min(3, Math.sqrt(2 * 0.6 * remain) + 0.1);
  const e = vt - v.speed;
  cmd.throttle = clamp(e * 0.8, 0, 1);
  cmd.brake = e < -0.3 ? clamp(-e, 0, 1) : 0;
  return false;
}

const isReject = (o: Vehicle) => o.mode === "auto" && (o.ai as RejectAI | null)?.job === "reject";
const dozerAI = (env: Env) => env.vehicles.find((o) => o.mode === "auto" && (o.ai as DozerAI | null)?.job === "dozer")?.ai as DozerAI | undefined;

export function stepRejectTruckAI(v: Vehicle, env: Env, roads: RoadNetwork, dt: number): void {
  const ai = v.ai as RejectAI;
  const cmd: DriveCmd = { throttle: 0, brake: 0, steer: 0 };
  ai.timer += dt;
  const g = env.valley;
  const plant = env.plant;
  if (!g || !plant) {
    v.msg = "No reject silo";
    stepDrive(v, { throttle: 0, brake: 1, steer: 0 }, env, dt);
    return;
  }
  const V = VALLEY;
  switch (ai.state) {
    case "start": {
      const here = toValley(v.x, v.z);
      const onLoop = here.d > V.loopD - 12 && Math.abs(here.s) < 16;
      if (!onLoop) {
        ai.state = planTo(v, asTruck(ai), roads, "SILO") ? "road" : "noRoute";
        break;
      }
      if (totalVolume(v.load) > 1) ai.state = "waitClear";
      else setRoute(ai, toQueuePath(v.x, v.z), "toQueue");
      break;
    }
    case "noRoute":
      v.msg = "NO ROUTE - waiting";
      cmd.brake = 1;
      if (ai.timer > 3) {
        ai.timer = 0;
        roads.refreshBlocked(env.terrain);
        if (planTo(v, asTruck(ai), roads, "SILO")) ai.state = "road";
      }
      break;
    case "refuel":
      v.msg = "Refuelling";
      if (ai.route && !follow(v, asTruck(ai), env, cmd, true)) break;
      cmd.brake = 1;
      if (Math.abs(v.speed) < 0.3) {
        v.fuel = Math.min(100, v.fuel + dt * 6);
        if (v.fuel >= 99) {
          env.stats.cash -= 120;
          ai.state = planTo(v, asTruck(ai), roads, "SILO") ? "road" : "noRoute";
        }
      }
      break;
    case "road":
      v.msg = "Driving to reject silo";
      if (!ai.route || follow(v, asTruck(ai), env, cmd, true)) {
        const p = valleyPoint(V.loopD - V.lane, 0);
        setRoute(ai, [{ x: v.x, z: v.z, h: 0 }, { ...p, h: 0 }, ...uturn(V.loopD, -1).slice(8), ...lane(V.loopD, V.queueD, -V.lane)], "toQueue");
      }
      break;
    case "toQueue":
      v.msg = "Returning to reject silo";
      if (!ai.route || follow(v, asTruck(ai), env, cmd, true) || ai.timer > 120) {
        ai.route = null;
        ai.timer = 0;
        ai.state = "queue";
      }
      break;
    case "queue": {
      // (ai.timer counts the time spent waiting here.)
      cmd.brake = 1;
      if (Math.floor(ai.timer) !== Math.floor(ai.timer - dt) && valleyStatus(env.terrain, g).full) {
        ai.state = "full";
        break;
      }
      if (v.fuel < 15) {
        ai.timer = 0;
        ai.state = planTo(v, asTruck(ai), roads, "SHOP") ? "refuel" : "noRoute";
        break;
      }
      // One truck under the silo at a time.
      const busy = env.vehicles.some((o) => o !== v && isReject(o) && ["fill", "waitClear"].includes((o.ai as RejectAI).state));
      // Wait for a full load in the silo; after a long wait take what there is.
      const full = v.spec.capacity * PLANT.rejectDensity;
      const enough = plant.siloT >= full || (ai.timer > 240 && plant.siloT >= full * 0.4);
      v.msg = busy ? "Waiting for silo" : enough ? "Pulling under silo" : "Waiting for silo to fill";
      if (!busy && enough && Math.abs(v.speed) < 0.3) {
        ai.state = "fill";
        ai.stop = 0;
        ai.dry = 0;
        ai.timer = 0;
      }
      break;
    }
    case "fill": {
      // Creep to the next stop, then open the gate until this third of the body is loaded.
      const targetD = V.chuteD - FILL_A[ai.stop]!;
      if (!creepTo(v, targetD, cmd)) {
        v.msg = "Pulling under silo";
        break;
      }
      const cap = v.spec.capacity;
      const want = (cap * (ai.stop + 1)) / 3;
      const have = totalVolume(v.load);
      if (have < want - 0.05) {
        const tons = drawSilo(plant, Math.min(PLANT.siloGateTps * dt, (want - have) * PLANT.rejectDensity));
        if (tons > 0) {
          plant.siloGate = true;
          ai.dry = 0;
          const vol = tons / PLANT.rejectDensity;
          v.load[Mat.Shale]! += vol;
          const chute = valleyPoint(V.chuteD, -V.lane);
          const mix = newVolumes();
          mix[Mat.Shale] = vol;
          bedDeposit(v, chute.x, chute.z, mix, vol);
          if (env.rand() < dt * 6) env.fx("dust", chute.x, v.y + 3.2, chute.z, 1);
          v.msg = `Loading from silo ${Math.round((100 * have) / cap)}%`;
        } else {
          ai.dry += dt;
          v.msg = "Waiting: silo empty";
          // Go with what is on board rather than wait forever.
          if (ai.dry > 30 && have > cap * 0.4) ai.state = "waitClear";
        }
        break;
      }
      if (ai.stop < FILL_A.length - 1) ai.stop++;
      else ai.state = "waitClear";
      ai.timer = 0;
      break;
    }
    case "waitClear": {
      // Loaded: hold under the silo until the dozer has pulled back to its refuge between the lanes.
      cmd.brake = 1;
      const dz = dozerAI(env);
      v.msg = "Waiting for dozer to clear";
      if (!dz || dz.clear || ai.timer > 90) {
        const st = valleyStatus(env.terrain, g);
        Object.assign(ai, tipSpot(env.terrain, g, st));
        setRoute(ai, tipPath(v.x, v.z, ai.uD), "down");
      }
      break;
    }
    case "down": {
      v.msg = "Hauling rejects to valley";
      if (!ai.route || follow(v, asTruck(ai), env, cmd, true) || ai.timer > 150) {
        // Turned round: back up to the tipping spot near the edge.
        const here = toValley(v.x, v.z);
        setRoute(ai, [{ x: v.x, z: v.z, h: 0 }, ...lane(here.d + 1, ai.tipD - 5, VALLEY.lane).slice(1), ...lane(ai.tipD - 3, ai.tipD, ai.tipS)], "backIn");
        cmd.throttle = 0;
        cmd.brake = 1;
        break;
      }
      // Slow right down before the U-turn on the fill platform (and round it).
      const here = toValley(v.x, v.z);
      if (ai.uD - here.d < 22 || here.s > -VALLEY.lane + 1.5) {
        const cap = 3.2;
        if (v.speed > cap) {
          cmd.throttle = 0;
          cmd.brake = clamp((v.speed - cap) * 0.6, 0.2, 1);
        }
      }
      break;
    }
    case "backIn":
      v.msg = "Backing up to the tip edge";
      if (!ai.route || reverseFollow(v, asTruck(ai), cmd) || ai.timer > 90) {
        ai.route = null;
        ai.timer = 0;
        cmd.throttle = 0;
        cmd.brake = 1;
        ai.state = "tip";
      }
      break;
    case "tip": {
      v.msg = "Tipping rejects";
      cmd.brake = 1;
      const vol = totalVolume(v.load);
      const target = vol > 0.05 ? 1 : 0;
      v.j[0] = clamp(v.j[0] + (target - v.j[0]) * Math.min(1, dt * 0.5) + (target ? dt * 0.12 : -dt * 0.25), 0, 1);
      if (v.j[0] > 0.75 && vol > 0.01) {
        // Rejects are already counted as coal delivered to the plant: not overburden spoil.
        const before = env.stats.spoilDumpedM3;
        dumpLoad(v, env, asTruck(ai), dt);
        env.stats.spoilDumpedM3 = before;
      }
      if (vol <= 0.01 && v.j[0] <= 0.02) {
        ai.loads++;
        env.stats.rejectLoads = (env.stats.rejectLoads ?? 0) + 1;
        setRoute(ai, toQueuePath(v.x, v.z), "up");
      }
      break;
    }
    case "up":
      v.msg = "Returning to reject silo";
      if (!ai.route || follow(v, asTruck(ai), env, cmd, true) || ai.timer > 150) {
        ai.route = null;
        ai.timer = 0;
        ai.state = "queue";
      }
      break;
    case "full":
      v.msg = "Valley full";
      cmd.brake = 1;
      if (ai.timer > 30) {
        ai.timer = 0;
        if (!valleyStatus(env.terrain, g).full) ai.state = "queue";
      }
      break;
  }
  stepDrive(v, cmd, env, dt);
}

// ---------------------------------------------------------------------------------------------
// Valley dozer (DZ-8)
// ---------------------------------------------------------------------------------------------
export type DozerState = "start" | "road" | "travel" | "refuge" | "push" | "back" | "full";

export interface DozerAI {
  job: "dozer";
  state: DozerState;
  route: Route | null;
  idx: number;
  dest: string;
  timer: number;
  stuck: number;
  reverse: number;
  blockT: number;
  /** Current pass: lane offset at the start and the end, start and end stations, lift level. */
  s: number;
  s1: number;
  d0: number;
  d1: number;
  level: number;
  /** Stalled time during a push. */
  stall: number;
  /** True when parked at the refuge between the truck lanes: trucks may come down. */
  clear: boolean;
  passes: number;
  /** Cached fill state and seconds until it is rescanned (not saved). */
  status?: ValleyStatus | null;
  statusT: number;
}

export const newDozerAI = (): DozerAI => ({ job: "dozer", state: "start", route: null, idx: 0, dest: "SILO", timer: 0, stuck: 0, reverse: 0, blockT: 0, s: 0, s1: 0, d0: 0, d1: 0, level: 0, stall: 0, clear: false, passes: 0, status: null, statusT: 0 });

/** A truck is (or is about to be) on its way down: the platform must be clear of the dozer. */
function truckComing(env: Env, refugeD: number): boolean {
  return env.vehicles.some((o) => {
    if (!isReject(o)) return false;
    const st = (o.ai as RejectAI).state;
    if (st === "fill" || st === "waitClear" || st === "down" || st === "backIn" || st === "tip") return true;
    return st === "up" && toValley(o.x, o.z).d > refugeD - 4;
  });
}

/** Refuge on the axis between the truck lanes, well behind the U-turn. */
function refugeD(st: ValleyStatus): number {
  return clamp(Math.min(st.dHead + 2, st.dFront - 24), -6, VALLEY.fillEnd);
}

/** Dumped (loose) material on top of the natural ground at a point, m. */
function looseAt(t: Terrain, x: number, z: number): number {
  const i = t.nearestIndex(x, z);
  return t.tops[L_SPOIL]![i]! - t.tops[L_SPOIL - 1]![i]!;
}

/** Natural ground (base of the loose material) at a point. */
function baseAt(t: Terrain, x: number, z: number): number {
  return t.tops[L_SPOIL - 1]![t.nearestIndex(x, z)]!;
}

/**
 * The tipped pile standing highest above the lift grade on the platform, as a push pass. Only loose
 * material counts (never the natural valley bottom), and a berm already sitting on the lip of the fill face
 * is left alone: the next truck load covers it.
 */
interface Pass {
  /** Lane offset at the start of the push and at its end: passes run diagonally toward the low side. */
  s: number;
  s1: number;
  d0: number;
  d1: number;
}

/** Lowest lane across the platform just past the fill front: where the next pile should go. */
function lowLane(t: Terrain, g: ValleyGeom, st: ValleyStatus): number {
  const d = Math.min(VALLEY.fillEnd, st.dFront + 1);
  const lim = Math.max(0, platformHalf(g, d, st.level) - 2.8);
  let best = Infinity;
  let lane = 0;
  for (const s of [-7, -3.5, 0, 3.5, 7]) {
    if (Math.abs(s) > lim) continue;
    const p = valleyPoint(d, s);
    const h = t.heightAt(p.x, p.z);
    if (h < best) {
      best = h;
      lane = s;
    }
  }
  return lane;
}

function pickPass(t: Terrain, g: ValleyGeom, st: ValleyStatus): Pass | null {
  let best = 0.35;
  let pass: Pass | null = null;
  const dMax = Math.min(VALLEY.fillEnd, st.dFront + 8);
  for (let d = Math.max(0, Math.ceil(st.dHead - 12)); d <= dMax; d += STATION) {
    const lim = Math.max(0, platformHalf(g, d, st.level) - 2.8);
    const grade = Math.max(st.level, floorH(g, d));
    for (const s of [-7, -3.5, 0, 3.5, 7]) {
      if (Math.abs(s) > lim) continue;
      let sum = 0;
      for (const o of [-1.5, 0, 1.5]) {
        const p = valleyPoint(d, s + o);
        sum += Math.min(t.heightAt(p.x, p.z) - grade, looseAt(t, p.x, p.z));
      }
      const ex = sum / 3;
      if (ex <= best) continue;
      const ahead = valleyPoint(d + 3, s);
      if (t.heightAt(ahead.x, ahead.z) < grade - 1) continue;
      best = ex;
      pass = { s, s1: s, d0: Math.max(st.dHead - 14, d - 7), d1: Math.max(d + 4, st.dFront + 5) };
    }
  }
  if (pass) {
    // Carry the pile across toward the low side of the front, at most about one lane per 3 m of push.
    const low = lowLane(t, g, st);
    const span = pass.d1 - pass.d0;
    pass.s1 = pass.s + clamp(low - pass.s, -span / 1.6, span / 1.6);
  }
  return pass;
}

/** Lane offset of a pass at station d. */
const passS = (ai: { s: number; s1: number; d0: number; d1: number }, d: number) => ai.s + (ai.s1 - ai.s) * clamp((d - ai.d0) / Math.max(1, ai.d1 - ai.d0), 0, 1);

/** Tracked steering toward a point ahead along a lane (forward) or behind (reverse). */
function trackTo(v: Vehicle, tx: number, tz: number, reverse: boolean, cmd: DriveCmd): void {
  let want = Math.atan2(tx - v.x, tz - v.z);
  if (reverse) want += Math.PI;
  cmd.steer = clamp(wrapAngle(want - v.yaw) * 2.2, -1, 1);
}

function speedTo(v: Vehicle, vt: number, cmd: DriveCmd): void {
  const e = vt - v.speed;
  if (vt >= 0) {
    cmd.throttle = clamp(e * 0.8, 0, 1);
    cmd.brake = e < -0.4 ? clamp(-e * 0.5, 0, 1) : 0;
  } else {
    cmd.throttle = clamp(e * 0.8, -1, 0);
    cmd.brake = e > 0.4 ? clamp(e * 0.5, 0, 1) : 0;
  }
}

const DRAG_K = 1800 * 9.81;

export function stepDozerAI(v: Vehicle, env: Env, roads: RoadNetwork, dt: number): void {
  const ai = v.ai as DozerAI;
  const cmd: DriveCmd = { throttle: 0, brake: 0, steer: 0 };
  const t = env.terrain;
  const g = env.valley;
  ai.timer += dt;
  v.toolDrag *= 0.9;
  if (!g) {
    v.msg = "No valley to work";
    stepDrive(v, { throttle: 0, brake: 1, steer: 0 }, env, dt);
    return;
  }
  // Fuelled on the job by the service truck.
  if (v.fuel < 15 && Math.abs(v.speed) < 0.2 && ai.state === "refuge") {
    v.fuel = Math.min(100, v.fuel + dt * 4);
    env.stats.cash -= dt * 2;
  }
  // The fill state changes slowly: rescan the terrain about once a second, not every step.
  ai.statusT -= dt;
  if (!ai.status || ai.statusT <= 0) {
    ai.status = valleyStatus(t, g);
    ai.statusT = 1;
  }
  const st = ai.status;
  const rD = refugeD(st);
  const here = toValley(v.x, v.z);
  ai.clear = false;
  switch (ai.state) {
    case "start": {
      if (here.d < VALLEY.loopD - 14 || Math.abs(here.s) > 20) {
        ai.state = planTo(v, ai as unknown as TruckAI, roads, "SILO") ? "road" : "refuge";
        break;
      }
      ai.state = "travel";
      ai.timer = 0;
      break;
    }
    case "road":
      v.msg = "Travelling to valley";
      if (!ai.route || follow(v, ai as unknown as TruckAI, env, cmd, true) || ai.timer > 400) {
        ai.route = null;
        ai.state = "travel";
        ai.timer = 0;
      }
      break;
    case "travel": {
      // Drive forward (down-valley) along the axis to the refuge.
      v.msg = "Moving to fill platform";
      const p = valleyPoint(rD, 0);
      const dist = Math.hypot(p.x - v.x, p.z - v.z);
      const ahead = valleyPoint(Math.min(rD, here.d + 5), 0);
      const behind = rD < here.d - 1;
      trackTo(v, behind ? p.x : ahead.x, behind ? p.z : ahead.z, behind, cmd);
      speedTo(v, behind ? -2 : Math.min(3, dist * 0.6 + 0.3), cmd);
      if (dist < 1.5 || ai.timer > 120) {
        ai.state = "refuge";
        ai.timer = 0;
      }
      break;
    }
    case "refuge": {
      cmd.brake = 1;
      // Square up on the axis facing down-valley.
      const a = axisAt(here.d);
      cmd.steer = clamp(wrapAngle(Math.atan2(a.fx, a.fz) - v.yaw) * 2, -1, 1);
      if (Math.abs(cmd.steer) > 0.05) cmd.brake = 0;
      ai.clear = Math.abs(here.s) < 3 && Math.abs(v.speed) < 0.2;
      if (st.full) {
        v.msg = "Valley full";
        break;
      }
      if (Math.abs(here.d - rD) > 6) {
        ai.state = "travel";
        ai.timer = 0;
        break;
      }
      if (truckComing(env, rD)) {
        v.msg = "Standing clear for truck";
        break;
      }
      const pass = pickPass(t, g, st);
      v.msg = pass ? "Starting push" : "Waiting for a load to spread";
      if (pass) {
        Object.assign(ai, pass);
        ai.level = st.level;
        ai.state = "back";
        ai.timer = 0;
      }
      break;
    }
    case "back": {
      // Get to the start of the pass facing down-valley: reverse if the start is behind, creep forward if ahead.
      const coming = truckComing(env, rD);
      const goal = coming ? valleyPoint(rD, 0) : valleyPoint(ai.d0, ai.s);
      const goalD = coming ? rD : ai.d0;
      v.msg = coming ? "Standing clear for truck" : "Backing up for next push";
      const dist = Math.hypot(goal.x - v.x, goal.z - v.z);
      const behind = goalD < here.d;
      // Aim through a point a little in front of / behind the goal on its lane so the blade lines up.
      const aim = valleyPoint(goalD + (behind ? -3 : 3), coming ? 0 : passS(ai, goalD + 3));
      trackTo(v, dist > 3 ? goal.x : aim.x, dist > 3 ? goal.z : aim.z, behind, cmd);
      speedTo(v, (behind ? -1 : 1) * Math.min(2.4, dist * 0.7 + 0.3), cmd);
      if (dist < 1.2 || ai.timer > 45) {
        ai.timer = 0;
        ai.stall = 0;
        v.grade = null;
        ai.state = coming ? "refuge" : "push";
      }
      break;
    }
    case "push": {
      v.msg = "Spreading rejects";
      const a = axisAt(here.d);
      const lanePt = valleyPoint(here.d + 4, passS(ai, here.d + 4));
      trackTo(v, lanePt.x, lanePt.z, false, cmd);
      speedTo(v, 1.6, cmd);
      const [fx, fz] = fwdOf(v.yaw);
      const plane = groundPlane(t, v.x, v.z, v.yaw, 0.5, -(v.spec.halfL - 0.4), v.spec.halfW * 0.7);
      const u0 = v.spec.halfL + DOZER_BLADE.forward;
      const bx = v.x + fx * u0;
      const bz = v.z + fz * u0;
      // Machine-control blade: the edge is held at the lift grade (never below the natural valley bottom
      // up at the head) within what the lift rams can reach.
      const grade = Math.max(ai.level, floorH(g, toValley(bx, bz).d));
      // Only loose material moves: the edge never drops below the natural ground under it.
      const edge = (x: number, z: number) => clamp(Math.max(grade, baseAt(t, x, z)), planeY(plane, x, z) - 0.5, planeY(plane, x, z) + 0.9);
      let pile = 0;
      if (v.speed > 0.05) {
        const res = bladePass(t, { x: bx, z: bz, nx: fx, nz: fz, halfWidth: DOZER_BLADE.halfWidth, maxHardness: DOZER_BLADE.maxHardness, owner: v.id, edgeY: edge });
        pile = res.pile;
        const F = res.pile * DRAG_K * (0.5 + 0.06 * res.hardness);
        v.toolDrag += (F - v.toolDrag) * Math.min(1, dt * 5);
        if (res.cut > 0.01 && env.rand() < dt * 8) env.fx("dust", bx + fx * 1.2, planeY(plane, bx, bz) + 0.6, bz + fz * 1.2, 1, Mat.Shale);
      }
      ai.stall = Math.abs(v.speed) < 0.15 ? ai.stall + dt : 0;
      // Stop at the edge of the fill face, at the end of the pass, when stalled, or when the blade has run empty.
      const lip = t.heightAt(bx + fx * 1.2, bz + fz * 1.2) < grade - 1.2;
      const ended = here.d >= ai.d1 || (pile < 0.05 && here.d > ai.d0 + 6 && here.d > st.dFront - 2);
      if (lip || ended || ai.stall > 4 || ai.timer > 45 || truckComing(env, rD)) {
        ai.passes++;
        ai.timer = 0;
        v.toolDrag = 0;
        t.setWall(v.id);
        ai.status = valleyStatus(t, g);
        const next = truckComing(env, rD) ? null : pickPass(t, g, ai.status);
        if (next) {
          Object.assign(ai, next);
          ai.level = st.level;
        }
        ai.state = next ? "back" : "travel";
        cmd.throttle = 0;
        cmd.brake = 1;
      }
      void a;
      break;
    }
    case "full":
      cmd.brake = 1;
      v.msg = "Valley full";
      break;
  }
  stepDrive(v, cmd, env, dt);
  if (ai.state !== "push") t.setWall(v.id);
}

/** Tonnes of reject per m3 in a bed, for the HUD. */
export const rejectTonnes = (vol: number): number => vol * PLANT.rejectDensity;
void MATERIALS;
