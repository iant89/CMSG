import { LAYOUT } from "./generate";
import type { RoadPoint } from "./roads";

/**
 * Loading bay beside the auto excavator (pure geometry, world metres; +x east, +z north).
 *
 * The excavator works north-south strips facing south and steps back north as each face is dug out, so
 * the ground beside it on the east is always undug. A haul truck:
 *  1. comes down the ramp and runs west along the in-lane (z = inZ) past the excavator,
 *  2. stops at the queue point (turned and waiting, facing west),
 *  3. backs round a hook into the stance beside the excavator, ending up facing north (out of the pit),
 *  4. is loaded, then drives straight out north and swings east along the exit lane (z = outZ) to the ramp.
 * The exit lane lies south of the in-lane, so loaded and empty trucks never cross or meet head on.
 */
export const BAY = {
  /** Stance centre east of the excavator's swing axis. */
  side: 7.6,
  /** Westbound in-lane (empty trucks) along the undug north side of the pit floor. */
  inZ: 42,
  /** Eastbound exit lane (loaded trucks) to the ramp foot. */
  outZ: 33,
  /** Radius of the reversing hook from the in-lane down into the stance. */
  hookR: 9,
  /** Radius of the exit turn from heading north to heading east. */
  exitR: 8,
  /** A second empty truck holds this far east of the queue point while the first is queued or backing in. */
  queueGap: 18,
};

export interface Bay {
  /** Stance (truck centre while loading); the truck faces north (yaw 0). */
  sx: number;
  sz: number;
  yaw: number;
  /** Queue point on the in-lane where the truck stops facing west before backing in. */
  qx: number;
  qz: number;
  /** Where the reversing hook meets the straight back into the stance. */
  hx: number;
  hz: number;
}

/** Bay for an excavator standing at (x, z) facing south. */
export function bayFor(ex: { x: number; z: number }): Bay {
  const sx = ex.x + BAY.side;
  return { sx, sz: ex.z, yaw: 0, qx: sx - BAY.hookR, qz: BAY.inZ, hx: sx, hz: BAY.inZ - BAY.hookR };
}

function densify(way: { x: number; z: number }[], step = 1): RoadPoint[] {
  const out: RoadPoint[] = [{ x: way[0]!.x, z: way[0]!.z, h: 0 }];
  for (let i = 1; i < way.length; i++) {
    const a = way[i - 1]!;
    const b = way[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, h: 0 });
  }
  return out;
}

const arc = (cx: number, cz: number, r: number, a0: number, a1: number, n = 14) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return { x: cx + r * Math.sin(a), z: cz + r * Math.cos(a) };
  });

/** Forward path from the truck (normally at the ramp foot, heading west) along the in-lane to the queue point. */
export function inPath(x0: number, z0: number, bay: Bay): RoadPoint[] {
  const way = [{ x: x0, z: z0 }];
  // Bear north first, away from loaded trucks merging onto the ramp from the exit lane, then ease onto the
  // in-lane and run straight along it.
  if (x0 > LAYOUT.rampFoot.x - 12 && z0 < BAY.outZ + 5) way.push({ x: x0 - 6, z: BAY.outZ + 5.5 });
  const join = Math.min(x0 - 12, LAYOUT.rampFoot.x - 12);
  if (join > bay.qx + 8) way.push({ x: join, z: BAY.inZ });
  way.push({ x: bay.qx, z: BAY.inZ });
  return densify(way);
}

/**
 * Reversing path from the truck on the in-lane (facing west) to the stance: straight back east to the hook
 * if the stance has moved on since the truck queued, a quarter circle from heading west to heading north,
 * then straight back south into the stance.
 */
export function reversePath(x0: number, z0: number, bay: Bay): RoadPoint[] {
  const R = BAY.hookR;
  const way = [{ x: x0, z: z0 }];
  if (bay.qx - x0 > 0.8) way.push({ x: bay.qx, z: BAY.inZ });
  // Centre (qx, inZ - R): angle 0 is the queue point (north of the centre), PI/2 the hook end (east of it).
  way.push(...arc(bay.qx, BAY.inZ - R, R, 0, Math.PI / 2).slice(1));
  way.push({ x: bay.sx, z: Math.min(bay.hz - 0.5, bay.sz + 1.5) }, { x: bay.sx, z: bay.sz });
  return densify(way);
}

/** Forward path out of the stance: straight north, a right turn onto the exit lane, then east to the ramp foot. */
export function exitPath(x0: number, z0: number): RoadPoint[] {
  const R = BAY.exitR;
  const cz = BAY.outZ - R;
  const way = [{ x: x0, z: z0 }];
  if (cz - z0 > 0.5) way.push({ x: x0, z: cz });
  // Centre (x0 + R, cz): angle -PI/2 is due west of it (heading north), 0 is due north (heading east).
  way.push(...arc(x0 + R, cz, R, -Math.PI / 2, 0).slice(1));
  const foot = LAYOUT.rampFoot;
  if (foot.x - 4 > x0 + R + 1) way.push({ x: foot.x - 4, z: BAY.outZ });
  return densify(way);
}
