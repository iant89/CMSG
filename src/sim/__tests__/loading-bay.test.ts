import { describe, expect, it } from "vitest";
import { World } from "../world";
import { totalVolume } from "../materials";
import { BAY, bayFor, exitPath, inPath, reversePath } from "../bay";
import { LAYOUT } from "../generate";
import type { ShovelAI, TruckAI } from "../ai";

const heading = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(b.x - a.x, b.z - a.z);

describe("loading bay geometry", () => {
  const bay = bayFor({ x: -56.5, z: 14 });

  it("stance is beside the excavator, facing out of the pit", () => {
    expect(bay.sx).toBeCloseTo(-56.5 + BAY.side);
    expect(bay.sz).toBe(14);
    expect(bay.yaw).toBe(0);
  });

  it("empty trucks run the in-lane west to the queue point, north of the exit lane", () => {
    const p = inPath(LAYOUT.rampFoot.x, LAYOUT.rampFoot.z + 2, bay);
    const end = p[p.length - 1]!;
    expect(end.x).toBeCloseTo(bay.qx);
    expect(end.z).toBeCloseTo(BAY.inZ);
    // Arrives heading west.
    expect(Math.abs(heading(p[p.length - 2]!, end) + Math.PI / 2)).toBeLessThan(0.05);
    expect(BAY.inZ - BAY.outZ).toBeGreaterThanOrEqual(7);
  });

  it("the reversing hook ends in the stance moving south, so the truck faces north", () => {
    const p = reversePath(bay.qx, bay.qz, bay);
    const end = p[p.length - 1]!;
    expect(end.x).toBeCloseTo(bay.sx);
    expect(end.z).toBeCloseTo(bay.sz);
    expect(Math.abs(heading(p[p.length - 2]!, end) - Math.PI) % (2 * Math.PI)).toBeLessThan(0.05);
    // Smooth enough to follow in reverse: no kink sharper than the hook radius allows.
    for (let i = 1; i < p.length - 1; i++) {
      const a = heading(p[i - 1]!, p[i]!);
      const b = heading(p[i]!, p[i + 1]!);
      const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
      expect(turn).toBeLessThan(0.2);
    }
  });

  it("a queued truck the stance has moved past backs straight along the lane first", () => {
    const p = reversePath(bay.qx - 7.5, bay.qz, bay);
    expect(p.some((q) => Math.abs(q.x - bay.qx) < 0.6 && Math.abs(q.z - BAY.inZ) < 0.1)).toBe(true);
  });

  it("loaded trucks drive straight out north, then turn east onto the exit lane towards the ramp", () => {
    const p = exitPath(bay.sx, bay.sz);
    expect(Math.abs(heading(p[0]!, p[1]!))).toBeLessThan(0.01);
    const end = p[p.length - 1]!;
    expect(end.z).toBeCloseTo(BAY.outZ);
    expect(Math.abs(heading(p[p.length - 2]!, end) - Math.PI / 2)).toBeLessThan(0.05);
    // Never heads back west (no driving round the excavator).
    for (let i = 1; i < p.length; i++) expect(p[i]!.x).toBeGreaterThanOrEqual(p[i - 1]!.x - 1e-6);
  });
});

describe("full auto haul cycle", () => {
  it("runs for hours: trucks queue, back in facing out, exit straight, and nothing jams", () => {
    const w = new World();
    w.timeScale = 1;
    const ex = w.vehicle("ex1")!;
    const sai = ex.ai as ShovelAI;
    const trucks = w.vehicles.filter((v) => v.spec.code === "HT-60");
    const prev = new Map<string, string>();
    const exitFrom = new Map<string, { x: number }>();
    let lastLoads = 0;
    let lastLoadT = 0;
    let longestGap = 0;
    let badStance = 0;
    let wentBackWest = 0;
    let headedWest = 0;
    let noRoute = 0;
    let minGap = Infinity;
    let queued = 0;
    const minutes = 150;
    for (let i = 0; i < minutes * 600; i++) {
      w.step(0.1);
      const now = i / 10;
      if (w.stats.loadsHauled > lastLoads) {
        lastLoads = w.stats.loadsHauled;
        longestGap = Math.max(longestGap, now - lastLoadT);
        lastLoadT = now;
      }
      if (sai.done) lastLoadT = now;
      const [a, b] = trucks;
      // In the pit (the bay, its lanes and the ramp foot) the two trucks must keep clear of each other.
      if (Math.min(a!.x, b!.x) < LAYOUT.rampFoot.x + 2) minGap = Math.min(minGap, Math.hypot(a!.x - b!.x, a!.z - b!.z));
      for (const t of trucks) {
        const st = (t.ai as TruckAI).state;
        const was = prev.get(t.id);
        if (st === "noRoute") noRoute++;
        if (st === "bayQueue") queued++;
        if (st === "loading" && was === "bayReverse") {
          const bay = bayFor(ex);
          if (Math.abs(Math.atan2(Math.sin(t.yaw), Math.cos(t.yaw))) > 0.2 || Math.hypot(t.x - bay.sx, t.z - bay.sz) > 2.6) badStance++;
        }
        if (st === "toDump" && was === "loading") exitFrom.set(t.id, { x: t.x });
        const ef = exitFrom.get(t.id);
        if (ef && st === "toDump" && t.x < LAYOUT.rampFoot.x) {
          // A loaded truck leaving the bay never drives back west past where it was loaded ...
          if (t.x < ef.x - 1) wentBackWest++;
          // ... and never points west at all on its way to the ramp.
          if (Math.sin(t.yaw) < -0.3) headedWest++;
        } else if (st !== "toDump") exitFrom.delete(t.id);
        prev.set(t.id, st);
      }
    }
    expect(w.stats.loadsHauled).toBeGreaterThanOrEqual(60);
    expect(longestGap).toBeLessThan(8 * 60);
    expect(noRoute).toBe(0);
    expect(badStance).toBe(0);
    expect(wentBackWest).toBe(0);
    expect(headedWest).toBe(0);
    // Trucks really do queue behind the one being loaded.
    expect(queued).toBeGreaterThan(0);
    // The two trucks never drove into each other in the pit.
    expect(minGap).toBeGreaterThan(4);
    // Every road is still open: the spoil dump tips beside its road, not on it.
    w.roads.refreshBlocked(w.terrain);
    expect(w.roads.edges.filter((e) => e.blocked).map((e) => e.id)).toEqual([]);
    for (const t of trucks) expect(totalVolume(t.load)).toBeLessThanOrEqual(t.spec.capacity + 0.01);
  }, 300000);
});
