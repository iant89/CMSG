import type { Terrain } from "./terrain";
import { LAYOUT } from "./generate";
import type { RoadNetwork, Route } from "./roads";
import { L_LIMESTONE, MATERIALS, Mat, MAT_COUNT, newVolumes, totalVolume, mass } from "./materials";
import {
  DUMP_ANGLE, diggerDims, diggerTip, solveArm, stepDiggerJoints, stepDrive, bucketStep, wrapAngle, fwdOf,
  type DriveCmd, type Env, type Vehicle, type DiggerInput,
} from "./vehicles";
import { BED_SPECS, bedDrain, bedPeak, tampBed } from "./bedgrid";
import { visibility } from "./weather";
import { hopperRoom, receiveCoal, receiveReject } from "./plant";
import { BAY, bayFor, exitPath, inPath, reversePath, type Bay } from "./bay";

/** Autonomous operators: road-following haul trucks and a shovel operator (SRS 12). */
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------------------------------------
// Haul truck
// ---------------------------------------------------------------------------------------------
export type TruckState =
  | "park" | "toLoad" | "toSpot" | "loading" | "toDump" | "dumping" | "noRoute" | "refuel"
  /** Loading bay: running along the in-lane, waiting turned at the queue point, backing in beside the excavator. */
  | "bayIn" | "bayQueue" | "bayReverse"
  /** Spoil dump: pulling forward past the road end, then backing round to tip beside the road. */
  | "tipFwd" | "tipReverse"
  /** Coal plant: waiting at the staging point, reversing onto the dump pocket, pulling out after tipping. */
  | "hopperWait" | "toHopper" | "pullOut";

export interface TruckAI {
  state: TruckState;
  route: Route | null;
  idx: number;
  dest: string;
  timer: number;
  replanTimer: number;
  dumpN: number;
  /** Destination chosen at the end of loading: "STOCK" for coal, "DUMP" for overburden. */
  cargoDest: string;
  loads: number;
  stuck: number;
  reverse: number;
  blockT: number;
  /** Spoil dump approach: the road heading on arrival and the point the reversing hook starts from. */
  tip?: { hx: number; hz: number; ax: number; az: number } | null;
}

export const newTruckAI = (): TruckAI => ({ state: "park", route: null, idx: 0, dest: "LOAD", timer: 0, replanTimer: 0, dumpN: 0, cargoDest: "DUMP", loads: 0, stuck: 0, reverse: 0, blockT: 0 });

export function planTo(v: Vehicle, ai: TruckAI, roads: RoadNetwork, dest: string, ahead = false): boolean {
  let from = roads.nearestNode(v.x, v.z);
  if (ahead) {
    // Leaving a loading spot: join the road at the node in front of the truck so it drives straight out
    // instead of turning around inside the pit.
    const [fx, fz] = fwdOf(v.yaw);
    const near = Math.hypot(from.x - v.x, from.z - v.z);
    if ((from.x - v.x) * fx + (from.z - v.z) * fz < 0) {
      let best = Infinity;
      for (const n of roads.nodes.values()) {
        const dx = n.x - v.x;
        const dz = n.z - v.z;
        const d = Math.hypot(dx, dz);
        if (dx * fx + dz * fz > 0.5 * d && d < near + 30 && d < best) {
          best = d;
          from = n;
        }
      }
    }
  }
  const route = roads.findRoute(from.id, dest);
  if (!route) {
    ai.route = null;
    return false;
  }
  // Start from the vehicle itself so it joins the road smoothly.
  const first = route.pts[0]!;
  ai.route = { ...route, pts: [{ x: v.x, z: v.z, h: 0 }, ...(Math.hypot(first.x - v.x, first.z - v.z) > 3 ? [first] : []), ...route.pts.slice(1)] };
  ai.idx = 0;
  ai.dest = dest;
  return true;
}

/** Pure-pursuit road following. Returns true when the end of the route has been reached. */
export function follow(v: Vehicle, ai: TruckAI, env: Env, cmd: DriveCmd, stopAtEnd: boolean): boolean {
  const pts = ai.route!.pts;
  const mu = env.terrain.frictionAt(v.x, v.z, env.weather.snowCover);
  // Progress along the route
  let best = ai.idx;
  let bd = Infinity;
  for (let i = ai.idx; i < Math.min(pts.length, ai.idx + 14); i++) {
    const d = Math.hypot(pts[i]!.x - v.x, pts[i]!.z - v.z);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  ai.idx = best;
  const ld = 5 + Math.abs(v.speed) * 0.7;
  let ti = ai.idx;
  let acc = 0;
  while (ti < pts.length - 1 && acc < ld) {
    acc += Math.hypot(pts[ti + 1]!.x - pts[ti]!.x, pts[ti + 1]!.z - pts[ti]!.z);
    ti++;
  }
  const tp = pts[ti]!;
  // Right-hand traffic: aim at a lane centre 2.4 m right of the road centreline (fades out at dead ends).
  const nxt = pts[Math.min(pts.length - 1, ti + 1)]!;
  const prv = pts[Math.max(0, ti - 1)]!;
  let tgx = nxt.x - prv.x;
  let tgz = nxt.z - prv.z;
  const tl = Math.hypot(tgx, tgz) || 1;
  tgx /= tl;
  tgz /= tl;
  let remainToEnd = 0;
  for (let i = ti; i < pts.length - 1; i++) remainToEnd += Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.z - pts[i]!.z);
  // Bay paths are laid out as lane centres already; the road part of a route gets the right-hand offset.
  const lane = ti < (ai.route!.laneFrom ?? 0) ? 0 : 2.4 * clamp(remainToEnd / 14, 0, 1) * clamp(ai.idx / 6, 0, 1);
  const dx = tp.x + tgz * lane - v.x;
  const dz = tp.z - tgx * lane - v.z;
  const alpha = wrapAngle(Math.atan2(dx, dz) - v.yaw);
  const dist = Math.max(2, Math.hypot(dx, dz));
  const wb = v.spec.wheelbase;
  // When the path lies behind the truck, commit to a full-lock turn (pure pursuit is undefined there).
  const steerAngle = Math.abs(alpha) > 1.3 ? Math.sign(alpha) * v.spec.maxSteer : Math.atan2(2 * wb * Math.sin(alpha), dist);
  cmd.steer = clamp(steerAngle / v.spec.maxSteer, -1, 1);
  // Remaining distance to the end
  let remain = Math.hypot(pts[ai.idx]!.x - v.x, pts[ai.idx]!.z - v.z);
  for (let i = ai.idx; i < pts.length - 1; i++) remain += Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.z - pts[i]!.z);
  // Target speed
  const loaded = totalVolume(v.load) > 1;
  let vt = v.spec.maxSpeed * (loaded ? 0.62 : 0.78);
  const curv = Math.abs(2 * Math.sin(alpha)) / dist;
  if (curv > 1e-3) vt = Math.min(vt, Math.sqrt((mu * 9.81 * 0.3) / curv));
  const weatherF = 1 - env.weather.precip * 0.3 - (1 - visibility(env.weather) / 1600) * 0.3;
  vt *= clamp(weatherF, 0.45, 1);
  if (Math.abs(alpha) > 1.0) vt = Math.min(vt, 2.5);
  if (stopAtEnd) vt = Math.min(vt, Math.sqrt(2 * 1.6 * Math.max(0, remain - 1.2)) + 0.4);
  // Traffic: stop behind any vehicle in front; yield (back up) if two trucks deadlock nose to nose.
  const [fx, fz] = fwdOf(v.yaw);
  let blocker: Vehicle | null = null;
  for (const o of env.vehicles) {
    if (o === v || o.spec.code === "EX-350") continue;
    const ox = o.x - v.x;
    const oz = o.z - v.z;
    const ahead = ox * fx + oz * fz;
    const side = Math.abs(ox * fz - oz * fx);
    if (ahead > 0 && ahead < 18 && side < 3.4) {
      if (ahead < 9) {
        vt = 0;
        blocker = o;
      } else vt = Math.min(vt, o.speed * 0.8 + 1);
    }
  }
  if (blocker && Math.abs(v.speed) < 0.3) {
    ai.blockT += 1 / 10;
    const bl = totalVolume(blocker.load) > 1;
    const yieldsTo = (!loaded && bl) || (loaded === bl && v.id > blocker.id) || !blocker.spec.hauler;
    if (ai.blockT > 8 && yieldsTo) {
      ai.reverse = 4;
      ai.blockT = -6;
    }
  } else ai.blockT = Math.min(0, ai.blockT);
  // Stuck recovery: back up with opposite lock when wedged against a bank.
  if (ai.reverse > 0) {
    ai.reverse -= 1 / 10;
    cmd.throttle = -0.8;
    cmd.brake = 0;
    cmd.steer = -cmd.steer;
    return false;
  }
  if (vt > 1 && Math.abs(v.speed) < 0.15) ai.stuck += 1 / 10;
  else ai.stuck = 0;
  if (ai.stuck > 5) {
    ai.stuck = 0;
    ai.reverse = 4;
  }
  const err = vt - v.speed;
  cmd.throttle = clamp(err * 0.6, 0, 1);
  cmd.brake = err < -0.6 ? clamp(-err * 0.3, 0, 1) : 0;
  if (vt === 0) {
    cmd.throttle = 0;
    cmd.brake = 0.8;
  }
  return stopAtEnd && remain < 2.2 && Math.abs(v.speed) < 1.2;
}

export function stepTruckAI(v: Vehicle, env: Env, roads: RoadNetwork, dt: number): void {
  const ai = v.ai as TruckAI;
  const cmd: DriveCmd = { throttle: 0, brake: 0, steer: 0 };
  ai.timer += dt;
  ai.replanTimer += dt;
  const bed = v.j[0];
  const [fx, fz] = fwdOf(v.yaw);
  // Only break off for fuel while driving on the road network, never in the middle of a bay or plant manoeuvre.
  if (v.fuel < 12 && (ai.state === "toLoad" || ai.state === "toDump" || ai.state === "noRoute")) {
    // Low fuel: head to the shop to be serviced (fuel truck or shop pump).
    ai.state = "refuel";
    planTo(v, ai, roads, "SHOP");
  }
  switch (ai.state) {
    case "park":
      cmd.brake = 1;
      v.msg = "Parked";
      break;
    case "refuel": {
      v.msg = "Refuelling";
      if (ai.route && !follow(v, ai, env, cmd, true)) break;
      cmd.brake = 1;
      if (Math.abs(v.speed) < 0.3) {
        v.fuel = Math.min(100, v.fuel + dt * 6);
        if (v.fuel >= 99) {
          env.stats.cash -= 180;
          ai.route = null;
          ai.state = totalVolume(v.load) > 1 ? "toDump" : "toLoad";
        }
      }
      break;
    }
    case "toLoad":
    case "toDump": {
      v.msg = ai.state === "toLoad" ? "Heading to excavator" : ai.cargoDest === "STOCK" ? "Hauling coal" : "Hauling overburden";
      if (!ai.route && !planTo(v, ai, roads, ai.state === "toLoad" ? "LOAD" : ai.cargoDest)) {
        ai.state = "noRoute";
        break;
      }
      if (ai.replanTimer > 2 && ai.route) {
        ai.replanTimer = 0;
        roads.refreshBlocked(env.terrain);
        if (routeBlocked(ai.route, roads)) {
          if (!planTo(v, ai, roads, ai.dest)) {
            ai.state = "noRoute";
            break;
          }
        }
      }
      if (ai.state === "toLoad") {
        // At the ramp foot (or already on the pit floor): leave the road and run the loading bay.
        const bay = currentBay(env);
        const end = ai.route!.pts[ai.route!.pts.length - 1]!;
        // Switch before the road's lane offset fades out at its dead end, so the truck stays in its own lane.
        if (bay && (Math.hypot(end.x - v.x, end.z - v.z) < 22 || onPitFloor(v))) {
          enterBay(v, ai, bay);
          break;
        }
        if (follow(v, ai, env, cmd, true)) {
          v.msg = "Waiting: no excavator working";
          cmd.brake = 1;
        }
        break;
      }
      let arrived = follow(v, ai, env, cmd, true);
      if (!arrived && ai.cargoDest === "STOCK") {
        // Pull up at the staging point instead of running past it onto the silo pad and circling back.
        const end = ai.route!.pts[ai.route!.pts.length - 1]!;
        if (ai.idx > ai.route!.pts.length - 6 && Math.hypot(end.x - v.x, end.z - v.z) < 3.5) {
          cmd.throttle = 0;
          cmd.brake = 1;
          arrived = Math.abs(v.speed) < 0.5;
        }
      }
      if (arrived) {
        ai.route = null;
        ai.timer = 0;
        if (ai.cargoDest === "STOCK" && env.plant) ai.state = "hopperWait";
        else if (ai.dest === "DUMP") startTip(v, ai);
        else ai.state = "dumping";
      }
      break;
    }
    case "bayIn": {
      v.msg = "Entering loading bay";
      const bay = currentBay(env);
      if (!bay || !ai.route) {
        cmd.brake = 1;
        break;
      }
      // The excavator moved on to a new strip: re-aim at the new queue point.
      const end = ai.route.pts[ai.route.pts.length - 1]!;
      if (Math.abs(end.x - bay.qx) > 1) {
        if (v.x < bay.qx + 2) {
          ai.route = null;
          ai.state = "bayQueue";
          break;
        }
        enterBay(v, ai, bay);
      }
      // One truck at a time at the queue point: a second one holds back on the in-lane, clear of the hook.
      if (bayHolder(v, env) && v.x - bay.qx < BAY.queueGap) {
        v.msg = "Waiting in line for excavator";
        cmd.brake = 1;
        break;
      }
      if (follow(v, ai, env, cmd, true)) {
        ai.route = null;
        ai.timer = 0;
        ai.state = "bayQueue";
      }
      break;
    }
    case "bayQueue": {
      v.msg = (workingShovel(env)?.ai as ShovelAI | undefined)?.done ? "Waiting: excavator has no face to dig" : "Queued for excavator";
      cmd.brake = 1;
      const bay = currentBay(env);
      if (bay && Math.abs(v.speed) < 0.3 && canBackIn(v, env, bay)) {
        ai.route = bayRoute(reversePath(v.x, v.z, bay));
        ai.idx = 0;
        ai.timer = 0;
        ai.state = "bayReverse";
      }
      break;
    }
    case "bayReverse": {
      v.msg = "Backing in to excavator";
      if (!ai.route || reverseFollow(v, ai, cmd) || ai.timer > 120) {
        ai.route = null;
        ai.timer = 0;
        cmd.throttle = 0;
        cmd.brake = 1;
        ai.state = "loading";
      }
      break;
    }
    case "hopperWait": {
      // Staging point beside the dump pocket: one truck on the pocket at a time, and only when the
      // hopper has room for the load.
      cmd.brake = 1;
      const tons = (v.load[Mat.Coal]! * MATERIALS[Mat.Coal]!.density) / 1000;
      const busy = pocketBusy(v, env);
      const room = env.plant ? hopperRoom(env.plant) : Infinity;
      v.msg = busy ? "Waiting for dump pocket" : room < tons * 0.9 ? "Waiting: hopper full" : "Reversing to dump pocket";
      if (!busy && room >= tons * 0.9 && Math.abs(v.speed) < 0.3) {
        ai.route = { nodeIds: [], pts: hookPath(v.x, v.z), length: 0 };
        ai.idx = 0;
        ai.timer = 0;
        ai.state = "toHopper";
      }
      break;
    }
    case "toHopper": {
      v.msg = "Reversing to dump pocket";
      if (!ai.route || reverseFollow(v, ai, cmd) || ai.timer > 60) {
        ai.route = null;
        ai.timer = 0;
        cmd.throttle = 0;
        cmd.brake = 1;
        ai.state = "dumping";
      }
      break;
    }
    case "pullOut": {
      v.msg = "Pulling out of dump pocket";
      if (!ai.route || follow(v, ai, env, cmd, false) || ai.idx >= ai.route.pts.length - 3) {
        ai.route = null;
        ai.state = "toLoad";
        planTo(v, ai, roads, "LOAD");
      }
      break;
    }
    case "toSpot": {
      // The excavator stepped back along its strip: pull forward to the new stance.
      v.msg = "Positioning at excavator";
      if (!ai.route || follow(v, ai, env, cmd, true) || ai.timer > 40) {
        ai.route = null;
        ai.timer = 0;
        ai.state = "loading";
      }
      break;
    }
    case "loading": {
      v.msg = "Waiting for excavator";
      cmd.brake = 1;
      const shovel = workingShovel(env);
      const sai = shovel?.ai as ShovelAI | undefined;
      const full = totalVolume(v.load) >= v.spec.capacity * 0.93;
      // Leave when full, when the excavator needs the ground to move to its next strip, or after a long wait.
      const some = totalVolume(v.load) > 0.5;
      if (full || sai?.release || !shovel || (sai?.done && some) || (ai.timer > 300 && some)) {
        leaveBay(v, ai, roads);
        break;
      }
      if (sai?.phase === "relocate") break; // wait for the shovel to settle before positioning
      const bay = bayFor(shovel);
      const dx = bay.sx - v.x;
      const dz = bay.sz - v.z;
      if (Math.hypot(dx, dz) > 2.6) {
        if (dz > 0 && dz < 9 && Math.abs(dx) < 2) {
          ai.route = bayRoute(line(v.x, v.z, bay.sx, bay.sz));
          ai.idx = 0;
          ai.timer = 0;
          ai.state = "toSpot";
        } else if (ai.timer > 20) leaveBay(v, ai, roads);
      }
      break;
    }
    case "tipFwd": {
      v.msg = "Hauling overburden";
      if (!ai.route || follow(v, ai, env, cmd, true) || ai.timer > 40) {
        const tp = ai.tip!;
        ai.route = bayRoute(tipHook(v.x, v.z, tp.hx, tp.hz, ai.dumpN));
        ai.idx = 0;
        ai.timer = 0;
        ai.state = "tipReverse";
      }
      break;
    }
    case "tipReverse": {
      v.msg = "Backing up to tip";
      if (!ai.route || reverseFollow(v, ai, cmd) || ai.timer > 60) {
        ai.route = null;
        ai.timer = 0;
        cmd.throttle = 0;
        cmd.brake = 1;
        ai.state = "dumping";
      }
      break;
    }
    case "dumping": {
      v.msg = "Dumping";
      cmd.brake = 1;
      const vol = totalVolume(v.load);
      const target = vol > 0.05 ? 1 : 0;
      v.j[0] = clamp(v.j[0] + (target - v.j[0]) * Math.min(1, dt * 0.5) + (target ? dt * 0.12 : -dt * 0.25), 0, 1);
      if (bed > 0.75 && vol > 0.01) dumpLoad(v, env, ai, dt);
      if (vol <= 0.01 && v.j[0] <= 0.02) {
        ai.loads++;
        env.stats.loadsHauled++;
        ai.state = "toLoad";
        ai.route = null;
        if (atPocket(v)) {
          // Drive forward out of the pocket and swing west onto the plant road.
          ai.route = { nodeIds: [], pts: pullOutPath(v.x, v.z), length: 0 };
          ai.idx = 0;
          ai.state = "pullOut";
        } else if (ai.tip) {
          // Pull forward off the tip and swing back onto the dump road, heading for the pit.
          ai.route = tipOutRoute(v, ai.tip, roads);
          ai.idx = 0;
          ai.tip = null;
        }
      }
      break;
    }
    case "noRoute":
      v.msg = "NO ROUTE - waiting";
      cmd.brake = 1;
      if (ai.replanTimer > 3) {
        ai.replanTimer = 0;
        roads.refreshBlocked(env.terrain);
        const dest = totalVolume(v.load) > 1 ? ai.cargoDest : "LOAD";
        if (planTo(v, ai, roads, dest)) ai.state = totalVolume(v.load) > 1 ? "toDump" : "toLoad";
      }
      break;
  }
  void fx;
  void fz;
  stepDrive(v, cmd, env, dt);
}

function line(x0: number, z0: number, x1: number, z1: number): { x: number; z: number; h: number }[] {
  const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.5));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n, h: 0 }));
}

const bayRoute = (pts: { x: number; z: number; h: number }[]): Route => ({ nodeIds: [], pts, length: 0, laneFrom: pts.length });

/** The auto excavator, if one is working. */
function workingShovel(env: Env): Vehicle | null {
  return env.vehicles.find((o) => o.spec.code === "EX-350" && o.mode === "auto" && !!o.ai) ?? null;
}

/** Loading bay of the working excavator. */
export function currentBay(env: Env): Bay | null {
  const ex = workingShovel(env);
  return ex ? bayFor(ex) : null;
}

/** Where a truck stands to be loaded: beside the working excavator, on its east side, facing north. */
export function loadSpot(env: Env): { x: number; z: number; yaw: number } | null {
  const bay = currentBay(env);
  return bay ? { x: bay.sx, z: bay.sz, yaw: bay.yaw } : null;
}

/** West of the ramp foot, on the pit floor: the truck is already inside the working area. */
function onPitFloor(v: Vehicle): boolean {
  return v.x < LAYOUT.rampFoot.x - 6 && v.z > 0 && v.z < 48;
}

function enterBay(v: Vehicle, ai: TruckAI, bay: Bay): void {
  ai.route = bayRoute(inPath(v.x, v.z, bay));
  ai.idx = 0;
  ai.timer = 0;
  ai.state = "bayIn";
}

const truckState = (o: Vehicle) => (o.mode === "auto" && o.spec.hauler ? ((o.ai as TruckAI | null)?.state ?? null) : null);

/** Another truck already holds the queue point or is backing in. */
function bayHolder(v: Vehicle, env: Env): boolean {
  return env.vehicles.some((o) => o !== v && (truckState(o) === "bayQueue" || truckState(o) === "bayReverse"));
}

/**
 * The queued truck may back in once the stance is free: nobody else is backing in or being loaded, the last
 * loaded truck has driven clear of the hook, and the excavator is not about to move.
 */
function canBackIn(v: Vehicle, env: Env, bay: Bay): boolean {
  const ex = workingShovel(env);
  const sai = ex?.ai as ShovelAI | undefined;
  if (!sai || sai.phase === "relocate" || sai.release) return false;
  for (const o of env.vehicles) {
    if (o === v || !o.spec.hauler) continue;
    const st = truckState(o);
    if (st === "bayReverse" || st === "loading" || st === "toSpot") return false;
    if (Math.hypot(o.x - bay.sx, o.z - bay.sz) < 9 || Math.hypot(o.x - bay.hx, o.z - bay.hz) < 10) return false;
  }
  return true;
}

/** Drive straight out of the stance and onto the exit lane, then by road to the dump or the plant. */
function leaveBay(v: Vehicle, ai: TruckAI, roads: RoadNetwork): void {
  const vol = totalVolume(v.load);
  const coalFrac = v.load[Mat.Coal]! / Math.max(1e-6, vol);
  ai.cargoDest = vol > 1 && coalFrac >= 0.5 ? "STOCK" : "DUMP";
  ai.state = "toDump";
  ai.timer = 0;
  ai.replanTimer = 0;
  const road = roads.findRoute("LOAD", ai.cargoDest);
  if (!road) {
    ai.route = null;
    return;
  }
  ai.route = joinRoad(exitPath(v.x, v.z), road);
  ai.idx = 0;
  ai.dest = ai.cargoDest;
}

// ---------------------------------------------------------------------------------------------
// Spoil dump. Tipping where the road ends would bury the road (and block it for every later truck), so the
// truck pulls a little past the road end, backs round a hook to stand side-on to the road, and tips away
// from it. Successive loads step along the road and then further out, building a windrow beside the pad.
// ---------------------------------------------------------------------------------------------
const TIP_R = 8;

function startTip(v: Vehicle, ai: TruckAI): void {
  const [hx, hz] = fwdOf(v.yaw);
  const k = ai.dumpN % 4;
  const ax = v.x + hx * 4 * k;
  const az = v.z + hz * 4 * k;
  ai.tip = { hx, hz, ax, az };
  ai.route = bayRoute(line(v.x, v.z, ax, az));
  ai.idx = 0;
  ai.timer = 0;
  ai.state = "tipFwd";
}

/** Reverse from the hook start (facing along h) round to the right until the tail points away from the road. */
export function tipHook(x0: number, z0: number, hx: number, hz: number, n: number): { x: number; z: number; h: number }[] {
  const rx = hz;
  const rz = -hx;
  const out = 3 + 3 * Math.min(3, Math.floor(n / 12));
  const pts: { x: number; z: number; h: number }[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI / 2) * (i / steps);
    // Centre at start + right * R; moving backwards (-h) and turning so that the motion ends along +right.
    pts.push({ x: x0 + rx * TIP_R * (1 - Math.cos(a)) - hx * TIP_R * Math.sin(a), z: z0 + rz * TIP_R * (1 - Math.cos(a)) - hz * TIP_R * Math.sin(a), h: 0 });
  }
  const e = pts[pts.length - 1]!;
  pts.push({ x: e.x + rx * out, z: e.z + rz * out, h: 0 });
  return pts;
}

/** Forward out of the tipping stance, a left swing back onto the road line heading back up it, then the road to the pit. */
function tipOutRoute(v: Vehicle, tp: { hx: number; hz: number }, roads: RoadNetwork): Route {
  const [fx, fz] = fwdOf(v.yaw); // facing away from the tip (= -right)
  const pts: { x: number; z: number; h: number }[] = [{ x: v.x, z: v.z, h: 0 }];
  const sx = v.x + fx * 3;
  const sz = v.z + fz * 3;
  pts.push({ x: sx, z: sz, h: 0 });
  // Turn left from facing f to facing -h: centre = s + left * R, left of f = (-fz, fx).
  const cx = sx - fz * TIP_R;
  const cz = sz + fx * TIP_R;
  for (let i = 1; i <= 12; i++) {
    const a = (Math.PI / 2) * (i / 12);
    // Rotate (s - c) by +a (left turn, counter-clockwise seen from above with x east, z north).
    const ox = sx - cx;
    const oz = sz - cz;
    pts.push({ x: cx + ox * Math.cos(a) - oz * Math.sin(a), z: cz + ox * Math.sin(a) + oz * Math.cos(a), h: 0 });
  }
  void tp;
  const road = roads.findRoute("DUMP", "LOAD");
  return road ? joinRoad(pts, road) : bayRoute(pts);
}

/** A manoeuvre path (lane centres) followed by a road route, joined at the road point just ahead of the path's end. */
function joinRoad(pts: { x: number; z: number; h: number }[], road: Route): Route {
  const e = pts[pts.length - 1]!;
  let j = 0;
  let bd = Infinity;
  road.pts.forEach((p, i) => {
    const d = Math.hypot(p.x - e.x, p.z - e.z);
    if (d < bd) {
      bd = d;
      j = i;
    }
  });
  const rest = road.pts.slice(Math.min(road.pts.length - 1, j + 2));
  return { nodeIds: road.nodeIds, edges: road.edges, pts: [...pts, ...rest], length: road.length, laneFrom: pts.length };
}

function routeBlocked(r: Route, _roads: RoadNetwork): boolean {
  return (r.edges ?? []).some((e) => e.blocked || e.closed);
}

// ---------------------------------------------------------------------------------------------
// Dump pocket manoeuvre. The truck stops at the staging point heading east, reverses round a hook
// into the stance (facing south, tail over the grizzly), tips, then pulls forward and swings west.
// ---------------------------------------------------------------------------------------------
const PL = LAYOUT.plant;

/** Reversing path from the truck's position to the tipping stance. */
export function hookPath(x0: number, z0: number): { x: number; z: number; h: number }[] {
  const S = PL.stance;
  const R = PL.hookR;
  // Quarter circle from the road (heading east) to 3 m short of the stance (heading north), then straight.
  const cx = S.x + R;
  const cz = S.z - 3;
  const pts: { x: number; z: number; h: number }[] = [{ x: x0, z: z0, h: 0 }];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const a = (Math.PI / 2) * (i / n); // 0: south of centre, PI/2: west of centre
    pts.push({ x: cx - R * Math.sin(a), z: cz - R * Math.cos(a), h: 0 });
  }
  pts.push({ x: S.x, z: S.z - 1.5, h: 0 }, { x: S.x, z: S.z, h: 0 });
  return pts;
}

/** Forward path out of the stance: south, then a right-hand swing to head west along the plant road. */
export function pullOutPath(x0: number, z0: number): { x: number; z: number; h: number }[] {
  const R = PL.hookR;
  const cx = PL.stance.x - R;
  const cz = PL.stance.z - 3;
  const pts: { x: number; z: number; h: number }[] = [{ x: x0, z: z0, h: 0 }, { x: PL.stance.x, z: cz, h: 0 }];
  const n = 12;
  for (let i = 1; i <= n; i++) {
    const a = (Math.PI / 2) * (i / n);
    pts.push({ x: cx + R * Math.cos(a), z: cz - R * Math.sin(a), h: 0 });
  }
  return pts;
}

/** True when the truck is standing in (or near) the tipping stance. */
export function atPocket(v: Vehicle): boolean {
  return Math.hypot(v.x - PL.stance.x, v.z - PL.stance.z) < 4.5;
}

/** Another truck is reversing onto, tipping at, or still standing on the dump pocket. */
function pocketBusy(v: Vehicle, env: Env): boolean {
  return env.vehicles.some((o) => {
    if (o === v || !o.spec.hauler) return false;
    const st = (o.ai as TruckAI | null)?.state;
    if (st === "toHopper" || (st === "pullOut" && Math.hypot(o.x - PL.stance.x, o.z - PL.stance.z) < 9)) return true;
    return Math.hypot(o.x - PL.stance.x, o.z - PL.stance.z) < 6;
  });
}

/** Pure pursuit while reversing along ai.route. Returns true once stopped at the end. */
export function reverseFollow(v: Vehicle, ai: TruckAI, cmd: DriveCmd): boolean {
  const pts = ai.route!.pts;
  let best = ai.idx;
  let bd = Infinity;
  for (let i = ai.idx; i < Math.min(pts.length, ai.idx + 8); i++) {
    const d = Math.hypot(pts[i]!.x - v.x, pts[i]!.z - v.z);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  ai.idx = best;
  const ld = 3.2;
  let ti = ai.idx;
  let acc = 0;
  while (ti < pts.length - 1 && acc < ld) {
    acc += Math.hypot(pts[ti + 1]!.x - pts[ti]!.x, pts[ti + 1]!.z - pts[ti]!.z);
    ti++;
  }
  const end = pts[pts.length - 1]!;
  let remain = Math.hypot(pts[ai.idx]!.x - v.x, pts[ai.idx]!.z - v.z);
  for (let i = ai.idx; i < pts.length - 1; i++) remain += Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.z - pts[i]!.z);
  // Past the end of the path (measured along the truck's tail direction): stop.
  const [fx, fz] = fwdOf(v.yaw);
  const behind = -((end.x - v.x) * fx + (end.z - v.z) * fz);
  if (ai.idx >= pts.length - 2 && behind < 0.3) remain = 0;
  // Aim with the tail: the truck's "heading" while reversing is yaw + PI; steering acts mirrored.
  let tp = pts[ti]!;
  if (remain < ld) {
    // Near the end, aim at a point beyond the stance along the last segment so the truck straightens.
    const a = pts[pts.length - 2]!;
    const ex = end.x - a.x;
    const ez = end.z - a.z;
    const el = Math.hypot(ex, ez) || 1;
    tp = { x: end.x + (ex / el) * ld, z: end.z + (ez / el) * ld, h: 0 };
  }
  const dx = tp.x - v.x;
  const dz = tp.z - v.z;
  const alpha = wrapAngle(Math.atan2(dx, dz) - (v.yaw + Math.PI));
  const dist = Math.max(1.5, Math.hypot(dx, dz));
  const steer = Math.atan2(2 * v.spec.wheelbase * Math.sin(alpha), dist);
  cmd.steer = clamp(-steer / v.spec.maxSteer, -1, 1);
  const vt = Math.min(1.8, Math.sqrt(2 * 0.8 * Math.max(0, remain - 0.2)) + 0.15);
  if (remain <= 0.25) {
    cmd.throttle = 0;
    cmd.brake = 1;
    return Math.abs(v.speed) < 0.2;
  }
  const err = -vt - v.speed; // negative speed is reverse
  cmd.throttle = clamp(err * 0.7, -1, 0);
  cmd.brake = err > 0.5 ? clamp(err * 0.4, 0, 1) : 0;
  return false;
}

/**
 * Tip the bed. Over the dump pocket, coal drops through the grizzly into the plant hopper (rock is
 * screened off to refuse); anywhere else the load is spoiled on the ground.
 */
export function dumpLoad(v: Vehicle, env: Env, ai: TruckAI | null, dt: number): void {
  const t = env.terrain;
  const vol = totalVolume(v.load);
  const rel = Math.min(vol, Math.max(0.02, 4.5 * dt));
  const f = rel / vol;
  bedDrain(v, rel);
  const [fx, fz] = fwdOf(v.yaw);
  const n = ai ? ai.dumpN : 0;
  const tail = v.spec.halfL + 1.8;
  const px = v.x - fx * tail;
  const pz = v.z - fz * tail;
  const reach = PL.pocketHalf + 0.9;
  const overPocket = !!env.plant && Math.abs(px - PL.hopper.x) < reach && Math.abs(pz - PL.hopper.z) < reach;
  const off = overPocket ? 0 : 1.2 * (n % 5) - 2.4;
  const bx = px + fz * off;
  const bz = pz - fx * off;
  for (let i = 0; i < MAT_COUNT; i++) {
    const part = v.load[i]! * f;
    if (part <= 0) continue;
    v.load[i]! -= part;
    const tons = (part * MATERIALS[i]!.density) / 1000;
    if (overPocket && env.plant) {
      if (i === Mat.Coal) {
        const took = receiveCoal(env.plant, tons);
        env.stats.coalDeliveredT += took;
        // A full hopper overflows: the spill lands in the pocket mouth.
        if (took < tons) t.deposit(bx, bz, (part * (tons - took)) / tons, Mat.Coal, 2.4);
      } else {
        receiveReject(env.plant, tons);
        env.stats.spoilDumpedM3 += part;
      }
      env.fx("coal", bx, t.heightAt(bx, bz) + 1.5, bz, 1);
    } else {
      t.deposit(bx, bz, part, i as Mat, 2.2 + Math.cbrt(vol) * 0.5);
      env.stats.spoilDumpedM3 += part;
      env.fx("dust", bx, t.heightAt(bx, bz) + 1, bz, 1);
    }
  }
  if (totalVolume(v.load) < 0.02) {
    v.load.fill(0);
    if (ai) ai.dumpN++;
  }
}

// ---------------------------------------------------------------------------------------------
// Shovel operator (excavator). Plans dig / swing / dump cycles through inverse kinematics.
// ---------------------------------------------------------------------------------------------
export type ShovelPhase = "pick" | "reach" | "plunge" | "drag" | "lift" | "swingTo" | "dump" | "tamp" | "swingBack" | "relocate";

export interface ShovelAI {
  phase: ShovelPhase;
  tx: number;
  tz: number;
  tipY: number;
  surf: number;
  drag: number;
  t: number;
  prevTip: { x: number; y: number; z: number };
  cycles: number;
  waiting: boolean;
  /** Where the shovel is relocating to (next dig station). */
  stx: number;
  stz: number;
  /** Consecutive dig passes that picked up (almost) nothing. */
  fail: number;
  /** Seconds spent tamping the current load. */
  tampT: number;
  /** Waypoints still to drive on the way to the next dig station (the last one is the station). */
  way: { x: number; z: number }[];
  /** Relocation plans that failed since the last successful dig; skips that many candidates in the plan. */
  skip: number;
  /** Waiting for the truck in the bay to pull out before moving to the next strip (its tracks cross the stance). */
  release: boolean;
  /** Every planned face is dug out. */
  done: boolean;
}
export const newShovelAI = (): ShovelAI => ({ phase: "pick", tx: 0, tz: 0, tipY: 0, surf: 0, drag: 0, t: 0, prevTip: { x: 0, y: 0, z: 0 }, cycles: 0, waiting: false, stx: 0, stz: 0, fail: 0, tampT: 0, way: [], skip: 0, release: false, done: false });

function moveTo(cur: number, target: number, rate: number, dt: number): { v: number; done: boolean; u: number } {
  const e = target - cur;
  const step = rate * dt;
  if (Math.abs(e) <= step) return { v: target, done: true, u: e / Math.max(step, 1e-9) };
  return { v: cur + Math.sign(e) * step, done: false, u: Math.sign(e) };
}

/** Command joints toward a world-space target tip pose; returns true when reached. */
function armToward(v: Vehicle, env: Env, wx: number, wy: number, wz: number, a3: number, swingTarget: number | null, dt: number): boolean {
  const dims = diggerDims(v);
  const d = v.digger!;
  const dx = wx - v.x;
  const dz = wz - v.z;
  const horiz = Math.hypot(dx, dz);
  const dirA = Math.atan2(dx, dz);
  const swing = swingTarget ?? wrapAngle(dirA - v.yaw);
  const r = horiz - dims.fwd;
  const ik = solveArm(dims, r, wy - (v.y + dims.h), a3);
  const sw = moveTo(d.swing, swing, dims.rates.swing, dt);
  const bm = moveTo(d.boom, ik.boom, dims.rates.boom, dt);
  const st = moveTo(d.stick, ik.stick, dims.rates.stick, dt);
  const bk = moveTo(d.bucket, ik.bucket, dims.rates.bucket, dt);
  const inp: DiggerInput = { swing: sw.u, boom: bm.u, stick: st.u, bucket: bk.u };
  const swingErr = Math.abs(wrapAngle(swing - d.swing));
  stepDiggerJoints(v, inp, env, dt);
  return swingErr < 0.05 && Math.abs(ik.boom - d.boom) < 0.05 && Math.abs(ik.stick - d.stick) < 0.06 && Math.abs(ik.bucket - d.bucket) < 0.08;
}

/**
 * Arm pose for tipping over a truck bed. Prefers the usual dump height, but a truck parked close (or below the
 * machine) can leave the bucket unable to curl far enough to tip there; raise the target until it can, so the
 * excavator never hangs in the dump phase with a full bucket.
 */
export function dumpPose(dims: ReturnType<typeof diggerDims>, r: number, dy: number): { boom: number; stick: number; bucket: number } {
  let best = solveArm(dims, r, dy, 0.2);
  for (let lift = 0; lift <= 3.5; lift += 0.5) {
    for (const a3 of [0.2, 0.0, -0.2]) {
      const ik = solveArm(dims, r, dy + lift, a3);
      if (ik.boom + ik.stick + ik.bucket > DUMP_ANGLE + 0.05) return ik;
      best = ik;
    }
  }
  return best;
}

/** Height of the bed rim plus the standing heap, relative to the truck's ground level. */
function bedTopY(truck: Vehicle): number {
  const s = BED_SPECS[truck.spec.code];
  if (!s) return 3.9;
  return s.floorY + s.rimH + Math.max(0.2, bedPeak(truck) - s.rimH);
}
/** Bucket-lip height for tipping into a bed, above the truck's ground level (the highest the arm tips reliably at bed-centre reach). */
function dumpHeight(_truck: Vehicle): number {
  return 4.4;
}
/** Height the lip is carried at while swinging over or away from a truck: clear of the walls, the heap and the bucket body. */
function clearHeight(truck: Vehicle): number {
  return Math.max(dumpHeight(truck), bedTopY(truck) + 0.7);
}

export function stepShovelAI(v: Vehicle, env: Env, dt: number): void {
  const ai = v.ai as ShovelAI;
  const d = v.digger!;
  const dims = diggerDims(v);
  const t = env.terrain;
  const cmd: DriveCmd = { throttle: 0, brake: 1, steer: 0 };
  const tip0 = diggerTip(v, dims);
  ai.t += dt;
  const cap = dims.cap;
  const hold = (a3: number) => armToward(v, env, tip0.x, tip0.y, tip0.z, a3, d.swing, dt);
  void hold;

  switch (ai.phase) {
    case "pick": {
      // Choose the highest diggable cell inside the working arc in front of the tracks.
      let bestScore = 0;
      let bx = 0;
      let bz = 0;
      for (let a = -0.5; a <= 0.5; a += 0.1) {
        for (let r = 6.2; r <= 7.6; r += 0.4) {
          const x = v.x + Math.sin(v.yaw + a) * r;
          const z = v.z + Math.cos(v.yaw + a) * r;
          const i = t.nearestIndex(x, z);
          const limit = Math.max(t.tops[L_LIMESTONE]![i]!, v.y - 4.6);
          const avail = t.surface(i) - limit;
          if (avail < 0.3) continue;
          const score = Math.min(avail, 3.5) - Math.abs(a) * 0.4;
          if (score > bestScore) {
            bestScore = score;
            bx = x;
            bz = z;
          }
        }
      }
      if (ai.fail >= 2) bestScore = 0;
      if (bestScore <= 0) {
        ai.fail = 0;
        // Face is mined out: move to the next dig station (along the face, then to the next row).
        const next = nextStation(v, t, ai.skip);
        if (!next) {
          v.msg = "Dig area mined out - reposition excavator";
          ai.done = true;
          ai.t = 0;
          break;
        }
        ai.done = false;
        // Moving to the next strip drives across the loading stance: send the truck off first.
        if (next.length > 1 && truckInBay(env)) {
          ai.release = true;
          v.msg = "Waiting for truck to pull out";
          ai.fail = 2;
          break;
        }
        ai.release = false;
        ai.way = next;
        const last = next[next.length - 1]!;
        ai.stx = last.x;
        ai.stz = last.z;
        ai.phase = "relocate";
        ai.t = 0;
        v.msg = "Relocating to new face";
        break;
      }
      const i = t.nearestIndex(bx, bz);
      const limit = Math.max(t.tops[L_LIMESTONE]![i]!, v.y - 4.6);
      ai.tx = bx;
      ai.tz = bz;
      ai.surf = t.surface(i);
      ai.tipY = Math.max(ai.surf - 1.5, limit);
      ai.drag = 0;
      ai.phase = "reach";
      v.msg = "Digging";
      break;
    }
    case "reach": {
      const ok = armToward(v, env, ai.tx, ai.surf + 1.3, ai.tz, -1.25, null, dt);
      if (ok) ai.phase = "plunge";
      break;
    }
    case "plunge": {
      const ok = armToward(v, env, ai.tx, ai.tipY, ai.tz, -1.25, null, dt);
      if (ok || ai.t > 40) {
        ai.phase = "drag";
        ai.drag = 0;
        ai.prevTip = { ...diggerTip(v, dims) };
      }
      break;
    }
    case "drag": {
      ai.drag = Math.min(1, ai.drag + dt * 0.18);
      const dirx = ai.tx - v.x;
      const dirz = ai.tz - v.z;
      const L = Math.hypot(dirx, dirz);
      const r = L - ai.drag * 3.6;
      const px = v.x + (dirx / L) * r;
      const pz = v.z + (dirz / L) * r;
      armToward(v, env, px, ai.tipY + ai.drag * 0.4, pz, -1.25 - ai.drag * 1.0, d.swing, dt);
      if (ai.drag >= 1 || d.loadVol >= cap - 0.05) {
        ai.fail = d.loadVol < 0.4 ? ai.fail + 1 : 0;
        if (d.loadVol >= 0.4) ai.skip = 0;
        ai.phase = "lift";
        ai.t = 0;
      }
      break;
    }
    case "lift": {
      const dir = v.yaw + d.swing;
      const ok = armToward(v, env, v.x + Math.sin(dir) * 5.2, v.y + 3.6, v.z + Math.cos(dir) * 5.2, -2.25, d.swing, dt);
      if (ok) {
        ai.phase = "swingTo";
        ai.t = 0;
      }
      break;
    }
    case "swingTo": {
      const truck = loadingTruck(v, env);
      if (!truck) {
        v.msg = "Waiting for truck";
        ai.waiting = true;
        armToward(v, env, tip0.x, tip0.y, tip0.z, -2.25, d.swing, dt);
        break;
      }
      ai.waiting = false;
      v.msg = "Loading truck";
      const ang = wrapAngle(Math.atan2(truck.x - v.x, truck.z - v.z) - v.yaw);
      const dist = Math.hypot(truck.x - v.x, truck.z - v.z);
      const [tfx, tfz] = fwdOf(truck.yaw);
      const aim = bedAimOffset(truck, ai.cycles);
      const bedX = truck.x - tfx * aim;
      const bedZ = truck.z - tfz * aim;
      const bd = Math.hypot(bedX - v.x, bedZ - v.z);
      // Lift the bucket clear above the bed walls and heap first (holding the swing), then swing over at that
      // height. Only descend to the tipping height once the swing has arrived.
      const clearY = truck.y + clearHeight(truck);
      const swingErr = Math.abs(wrapAngle(ang - d.swing));
      const lifted = tip0.y > truck.y + bedTopY(truck) + 0.3;
      const swingHold = !lifted && swingErr > 0.3 && ai.t < 8;
      const wantY = swingErr > 0.15 ? clearY : truck.y + dumpHeight(truck);
      // The arm reaches less far the higher it lifts, so travel with the lip pulled in a little and reach out
      // over the bed once the swing has arrived.
      const rr = swingErr > 0.15 ? Math.max(bd - 2.5, 4.5) : bd;
      const ok = armToward(v, env, v.x + Math.sin(v.yaw + ang) * rr, wantY, v.z + Math.cos(v.yaw + ang) * rr, -2.25, swingHold ? d.swing : ang, dt);
      void dist;
      // A truck parked skewed or close can leave the joint tolerance unreachable; the dump phase servos
      // to the bed itself, so move on after a while rather than hang here.
      if ((ok && !swingHold) || ai.t > 15) {
        ai.phase = "dump";
        ai.t = 0;
      }
      break;
    }
    case "dump": {
      const truck = loadingTruck(v, env);
      let tipOk = false;
      if (truck) {
        // Keep the bucket centred over the bed: swing, boom and stick servo to the bed centre while the bucket tips.
        const [tfx, tfz] = fwdOf(truck.yaw);
        const aim = bedAimOffset(truck, ai.cycles);
        const bedX = truck.x - tfx * aim;
        const bedZ = truck.z - tfz * aim;
        const ang = wrapAngle(Math.atan2(bedX - v.x, bedZ - v.z) - v.yaw);
        const bd = Math.hypot(bedX - v.x, bedZ - v.z);
        const ik = dumpPose(dims, bd - dims.fwd, truck.y + dumpHeight(truck) - (v.y + dims.h));
        const off = Math.hypot(tip0.x - bedX, tip0.z - bedZ);
        if (off > 4.5 && d.loadVol > 0.02) {
          ai.phase = "swingTo";
          ai.t = 0;
          break;
        }
        // Tip once the bucket is over the bed. A bed parked close or skewed can leave the tip a little off
        // the bed centre (arm reach limit), so accept anywhere over the bed footprint, or after a timeout.
        const ax = tip0.x - truck.x;
        const az = tip0.z - truck.z;
        const along = ax * tfx + az * tfz;
        const across = ax * tfz - az * tfx;
        const overBed = Math.abs(along) < truck.spec.halfL - 0.3 && Math.abs(across) < truck.spec.halfW - 0.1;
        tipOk = off < 2.0 || overBed || ai.t > 12 || tip0.a3 > DUMP_ANGLE - 0.3;
        const sw = moveTo(d.swing, ang, dims.rates.swing, dt);
        const bm = moveTo(d.boom, ik.boom, dims.rates.boom, dt);
        const st = moveTo(d.stick, ik.stick, dims.rates.stick, dt);
        const bk = moveTo(d.bucket, tipOk ? ik.bucket : d.bucket, dims.rates.bucket, dt);
        stepDiggerJoints(v, { swing: sw.u, boom: bm.u, stick: st.u, bucket: bk.u }, env, dt);
      } else {
        stepDiggerJoints(v, { swing: 0, boom: 0, stick: 0, bucket: 0 }, env, dt);
      }
      if (d.loadVol < 0.02) {
        ai.cycles++;
        const tr = loadingTruck(v, env);
        // A heap that stands proud of the walls is tamped down with the closed bucket so the next
        // bucket has somewhere to go.
        if (tr && needsLevelling(tr)) {
          ai.phase = "tamp";
          ai.tampT = 0;
        } else {
          ai.phase = "swingBack";
          ai.t = 0;
        }
      }
      break;
    }
    case "tamp": {
      const truck = loadingTruck(v, env);
      const s = truck ? BED_SPECS[truck.spec.code] : undefined;
      if (!truck || !s || ai.tampT > 10 || bedPeak(truck) <= s.rimH + 0.2) {
        ai.phase = "swingBack";
        ai.t = 0;
        break;
      }
      v.msg = "Levelling load";
      ai.tampT += dt;
      const [tfx, tfz] = fwdOf(truck.yaw);
      const along = s.z0 + s.l * 0.5 + Math.sin(ai.tampT * 0.8) * s.l * 0.35;
      armToward(v, env, truck.x + tfx * along, truck.y + s.floorY + s.rimH + 0.05, truck.z + tfz * along, -1.7, null, dt);
      break;
    }
    case "swingBack": {
      // Leaving the truck: stay up at carrying height until the bucket has swung well clear of the bed,
      // then come down. Never swing with the bucket low over the walls.
      const bt = truckInReach(v, env);
      if (bt) {
        const ang = wrapAngle(Math.atan2(bt.x - v.x, bt.z - v.z) - v.yaw);
        if (Math.abs(wrapAngle(ang - d.swing)) < 0.7) {
          const clearY = bt.y + clearHeight(bt);
          const lifted = tip0.y > bt.y + bedTopY(bt) + 0.3;
          const hold = !lifted && ai.t < 10;
          // Keep the bucket's tilt while it climbs: curling it in first drags the lip down through the load.
          // Pull the lip in as it climbs: the arm cannot lift as high at full reach.
          const r0 = Math.hypot(tip0.x - v.x, tip0.z - v.z);
          const r1 = hold ? Math.max(r0 - 0.08, 4.5) : r0;
          const k = r0 > 0.01 ? r1 / r0 : 1;
          armToward(v, env, v.x + (tip0.x - v.x) * k, Math.max(tip0.y, clearY), v.z + (tip0.z - v.z) * k, lifted ? -2.25 : tip0.a3, hold ? d.swing : 0, dt);
          break;
        }
      }
      const ok = armToward(v, env, v.x + Math.sin(v.yaw) * 6.5, v.y + 2.2, v.z + Math.cos(v.yaw) * 6.5, -1.25, 0, dt);
      if (ok) ai.phase = "pick";
      break;
    }
    case "relocate": {
      // Tuck the arm and drive the tracks to the next station, then face west.
      armToward(v, env, v.x + Math.sin(v.yaw) * 5, v.y + 2.4, v.z + Math.cos(v.yaw) * 5, -2.0, 0, dt);
      // Drive the planned waypoints in order (along undug ground), then square up to the face at the station.
      const wp = ai.way[0] ?? { x: ai.stx, z: ai.stz };
      const dx = wp.x - v.x;
      const dz = wp.z - v.z;
      const dist = Math.hypot(dx, dz);
      const lastLeg = ai.way.length <= 1;
      cmd.brake = 0;
      if (dist > (lastLeg ? 1.2 : 2.0)) {
        const err = wrapAngle(Math.atan2(dx, dz) - v.yaw);
        cmd.steer = clamp(err * 2, -1, 1);
        cmd.throttle = Math.abs(err) < 0.35 ? Math.min(0.8, 0.15 + dist * 0.3) : 0;
        if (cmd.throttle === 0) cmd.brake = 1;
        // Never tram into a hole: if the ground just ahead is a dug pit, stop and give up this move.
        if (cmd.throttle > 0 && isHole(t, v.x, v.z, v.x + Math.sin(v.yaw) * 3.2, v.z + Math.cos(v.yaw) * 3.2)) {
          cmd.throttle = 0;
          cmd.brake = 1;
          v.msg = "Hole ahead - choosing another face";
          ai.skip++;
          ai.way = [];
          ai.phase = "pick";
          ai.t = 0;
          ai.fail = 2;
          break;
        }
      } else if (!lastLeg) {
        ai.way.shift();
      } else {
        cmd.brake = 1;
        const err = wrapAngle(FACE_YAW - v.yaw);
        cmd.steer = clamp(err * 2, -1, 1);
        if (Math.abs(err) < 0.05) {
          ai.way = [];
          ai.phase = "pick";
          ai.t = 0;
        }
      }
      if (ai.t > 240) {
        // Wedged (a wall, a stuck track): drop this plan and take the next candidate face instead.
        ai.skip++;
        ai.way = [];
        ai.fail = 2;
        ai.phase = "pick";
        ai.t = 0;
      }
      break;
    }
  }
  // Bucket physics (dig / dump) with the bucket as it now stands.
  const tip = diggerTip(v, dims);
  d.loadVol = totalVolume(d.load);
  bucketStep(env, v, { load: d.load, cap, rate: dims.rate, width: dims.bucketW, dir: fwdOf(tip.dir), tip, prev: ai.prevTip, open: tip.a3 > DUMP_ANGLE && ai.phase === "dump" && !!loadingTruck(v, env), canDig: ai.phase === "drag" || ai.phase === "plunge", requireTarget: true }, dt);
  d.loadVol = totalVolume(d.load);
  if (ai.phase === "tamp") {
    const tr = loadingTruck(v, env);
    if (tr) tampBed(tr, tip.x, tip.y, tip.z, dims.bucketW * 0.5 + 0.3, dt);
  }
  ai.prevTip = { x: tip.x, y: tip.y, z: tip.z };
  stepDrive(v, cmd, env, dt);
}

/**
 * Face plan. The excavator works north-south strips facing south: it digs the face in front of it, then steps
 * back north along the strip, so it always stands on ground it has not dug. Trucks load on its east side, on
 * the next strip, which is still undug. When a strip is done it moves east onto that next strip.
 */
const FACE_YAW = Math.PI;
const STRIP_X = [-64, -56.5, -49, -41.5, -34];
/** First and last station along each strip (the last leaves room for the bay's exit turn north of it). */
const STATION_Z0 = 6;
const STATION_Z1 = 25;
const STATION_STEP = 3;

/** True when the ground at (x,z) lies well below the ground the machine stands on: a dug hole. */
export function isHole(t: Terrain, fromX: number, fromZ: number, x: number, z: number): boolean {
  return t.heightAt(x, z) < t.heightAt(fromX, fromZ) - HOLE_DEPTH;
}
const HOLE_DEPTH = 0.9;

/**
 * Candidate next dig stations as waypoint lists, best first: a short step back north along the strip, then the
 * start of the next strip east (along the north end of the strips, which is never dug, then south down the
 * undug strip). Stations inside a hole are never offered. `skip` drops that many candidates, so a plan that
 * failed once is not retried forever.
 */
function nextStation(v: Vehicle, t: Terrain, skip = 0): { x: number; z: number }[] | null {
  const strip = STRIP_X.reduce((best, x, i) => (Math.abs(x - v.x) < Math.abs(STRIP_X[best]! - v.x) ? i : best), 0);
  const [bx, bz] = [-Math.sin(FACE_YAW), -Math.cos(FACE_YAW)];
  const ok = (c: { x: number; z: number }) => !isHole(t, v.x, v.z, c.x, c.z) && !isHole(t, v.x, v.z, c.x + bx * 2, c.z + bz * 2);
  const plans: { x: number; z: number }[][] = [];
  const x = STRIP_X[strip]!;
  // (A step shorter than the relocation tolerance would never move the machine.)
  if (v.z < STATION_Z1 - 1.5) plans.push([{ x, z: Math.min(STATION_Z1, v.z + STATION_STEP) }]);
  const nx = STRIP_X[strip + 1];
  if (nx !== undefined) {
    const lane = Math.max(v.z, STATION_Z1);
    plans.push([{ x: v.x, z: lane }, { x: nx, z: lane }, { x: nx, z: STATION_Z0 }]);
  }
  const valid = plans.filter((p) => ok(p[p.length - 1]!));
  return valid[skip] ?? null;
}

/** A truck is backing into, standing on, or pulling forward to the loading stance. */
function truckInBay(env: Env): boolean {
  return env.vehicles.some((o) => {
    const st = truckState(o);
    return st === "bayReverse" || st === "loading" || st === "toSpot";
  });
}

function nearSpot(o: Vehicle, ex: Vehicle): boolean {
  const bay = bayFor(ex);
  return Math.hypot(o.x - bay.sx, o.z - bay.sz) < 5.5;
}

/** Where along the body (metres behind the truck's origin) the next bucket is dropped: rotates rear, middle, front so heaps spread. */
function bedAimOffset(truck: Vehicle, n: number): number {
  return truck.spec.halfL * 0.3 + ((n % 3) - 1) * 1.2;
}

/** True when the load stands above the walls while the body still has room for more. */
export function needsLevelling(truck: Vehicle): boolean {
  const s = BED_SPECS[truck.spec.code];
  return !!s && bedPeak(truck) > s.rimH + 0.35 && totalVolume(truck.load) < truck.spec.capacity - 1;
}

/** The haul truck currently spotted for loading (stopped near the excavator). */
/** Any dump truck standing within reach, whether or not it is still being loaded (a full one is not 'loading'). */
function truckInReach(v: Vehicle, env: Env): Vehicle | null {
  let best: Vehicle | null = null;
  let bd = 11;
  for (const o of env.vehicles) {
    if (o === v || !BED_SPECS[o.spec.code]) continue;
    const dd = Math.hypot(o.x - v.x, o.z - v.z);
    if (dd < bd) {
      bd = dd;
      best = o;
    }
  }
  return best;
}
function loadingTruck(v: Vehicle, env: Env): Vehicle | null {
  for (const o of env.vehicles) {
    if (!o.spec.hauler || o.mode !== "auto") continue;
    const ai = o.ai as TruckAI | null;
    if (!ai || ai.state !== "loading") continue;
    if (Math.hypot(o.x - v.x, o.z - v.z) < 12 && Math.abs(o.speed) < 0.4 && nearSpot(o, v) && totalVolume(o.load) < o.spec.capacity - 0.05) return o;
  }
  return null;
}
void mass;
void newVolumes;
