import { diggerTip } from "../vehicles";
import { describe, expect, it } from "vitest";
import { World } from "../world";
import { serialize, deserialize, encodeTerrain } from "../save";
import { totalVolume } from "../materials";
import type { TruckAI } from "../ai";
import { stepVehicle, setMode, emptyInput } from "../controls";
import { LAYOUT } from "../generate";

const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) w.step(0.1);
};

describe("autonomous haul cycle", () => {
  it("excavator digs, loads a truck, truck follows roads and dumps", () => {
    const w = new World();
    w.timeScale = 1;
    const surfaceBefore = w.terrain.heightAt(-64, 0);
    run(w, 900);
    const ex = w.vehicle("ex1")!;
    expect(w.stats.overburdenM3 + w.stats.coalMinedT).toBeGreaterThan(0);
    expect(w.terrain.heightAt(-64, 0)).toBeLessThanOrEqual(surfaceBefore);
    expect(w.stats.loadsHauled).toBeGreaterThanOrEqual(1);
    const hts = w.vehicles.filter((v) => v.spec.code === "HT-60");
    for (const h of hts) {
      expect(Number.isFinite(h.x) && Number.isFinite(h.z)).toBe(true);
      expect(totalVolume(h.load)).toBeLessThanOrEqual(h.spec.capacity + 0.01);
    }
    expect(Number.isFinite(ex.digger!.boom)).toBe(true);
    // Delivered/dumped material equals mined material within what is still in transit.
    const inTransit = hts.reduce((s, h) => s + totalVolume(h.load), 0) + totalVolume(ex.digger!.load);
    const coalVol = w.stats.coalDeliveredT * 1000 / 1350;
    const mined = w.stats.overburdenM3 + w.stats.coalMinedT * 1000 / 1350;
    expect(coalVol + w.stats.spoilDumpedM3 + inTransit).toBeLessThanOrEqual(mined + 0.5);
  }, 60000);

  it("trucks stay on the road network except on the pit floor working area", () => {
    const w = new World();
    w.timeScale = 1;
    let maxOff = 0;
    for (let i = 0; i < 3000; i++) {
      w.step(0.1);
      if (i % 20) continue;
      for (const v of w.vehicles) if (v.spec.code === "HT-60") {
        // The loading bay beside the excavator lies on the open pit floor, off the road network.
        if (v.x < LAYOUT.rampFoot.x + 2 && v.z > -2 && v.z < 48) continue;
        const near = w.roads.nearestRoadPoint(v.x, v.z);
        if (near && near.dist < 60) maxOff = Math.max(maxOff, near.dist);
      }
    }
    expect(maxOff).toBeLessThan(25);
  }, 60000);
});

describe("player control of vehicles", () => {
  it("player can drive a truck and stop on brakes", () => {
    const w = new World();
    const v = w.vehicle("dt1")!;
    // The DT-20 starts on the reject silo run; park it first so the player takes over a parked truck.
    setMode(v, "idle");
    w.enter(v);
    const inp = emptyInput();
    inp.ly = 1;
    for (let i = 0; i < 60; i++) w.step(0.1, inp);
    expect(v.speed).toBeGreaterThan(3);
    inp.ly = 0;
    inp.brake = true;
    for (let i = 0; i < 80; i++) w.step(0.1, inp);
    expect(Math.abs(v.speed)).toBeLessThan(0.1);
    w.exit();
    expect(v.mode).toBe("idle");
  });

  it("player excavator digs real terrain and fills the bucket", () => {
    const w = new World();
    const ex = w.vehicle("ex1")!;
    setMode(ex, "idle");
    w.enter(ex);
    const t = w.terrain;
    const before = (() => { let s = 0; for (let i = 0; i < t.N * t.N; i++) s += t.surface(i); return s; })();
    const inp = emptyInput();
    // Lower the boom/stick so the bucket buries itself, then curl.
    for (let i = 0; i < 80; i++) { inp.ry = -1; inp.ly = 1; inp.rx = 0; w.step(0.1, inp); }
    for (let i = 0; i < 60; i++) { inp.ry = 0; inp.ly = 0; inp.rx = -1; w.step(0.1, inp); }
    const after = (() => { let s = 0; for (let i = 0; i < t.N * t.N; i++) s += t.surface(i); return s; })();
    expect(after).toBeLessThan(before);
  });
});

describe("save/load", () => {
  it("round-trips terrain edits, vehicles, clock and stats", () => {
    const w = new World();
    w.timeScale = 1;
    run(w, 200);
    w.terrain.deposit(0, 0, 30, 3 as never, 3);
    const s = serialize(w);
    expect(s.terrain.changed).toBeGreaterThan(0);
    const json = JSON.stringify(s);
    const w2 = new World();
    deserialize(w2, JSON.parse(json));
    const t1 = w.terrain, t2 = w2.terrain;
    let maxDiff = 0;
    for (let i = 0; i < t1.N * t1.N; i++) maxDiff = Math.max(maxDiff, Math.abs(t1.surface(i) - t2.surface(i)));
    expect(maxDiff).toBeLessThan(1e-4);
    expect(w2.utcMs).toBe(w.utcMs);
    expect(w2.vehicles.length).toBe(w.vehicles.length);
    expect(w2.stats.overburdenM3).toBeCloseTo(w.stats.overburdenM3, 6);
    expect(encodeTerrain(w2).changed).toBe(s.terrain.changed);
    const a = w.vehicle("ht1")!, b = w2.vehicle("ht1")!;
    expect(b.fuel).toBeCloseTo(a.fuel, 6);
    expect((b.ai as TruckAI).state).toBeDefined();
  }, 60000);

  it("unsupported versions are rejected", () => {
    const w = new World(undefined, false);
    const s = serialize(w);
    s.version = 99;
    expect(() => deserialize(w, s)).toThrow();
  });

  it("in auto mode every bucket dump lands in a haul truck, not on the ground", () => {
    const w = new World();
    w.timeScale = 1;
    const ex = w.vehicle("ex1")!;
    const trucks = w.vehicles.filter((v) => v.spec.hauler);
    // Per-truck loads: a truck tipping at the dump in the same step must not mask another's gain.
    const tl = () => trucks.map((t) => t.load.reduce((x, y) => x + y, 0));
    const bl = () => ex.digger!.load.reduce((x, y) => x + y, 0);
    let prevB = bl();
    let prevT = tl();
    let bucketDropped = 0;
    let truckGained = 0;
    for (let i = 0; i < 9000; i++) {
      w.step(0.1);
      const b = bl();
      const t = tl();
      if (b < prevB - 1e-9) bucketDropped += prevB - b;
      t.forEach((v, k) => { if (v > prevT[k]! + 1e-9) truckGained += v - prevT[k]!; });
      prevB = b;
      prevT = t;
    }
    expect(bucketDropped).toBeGreaterThan(10);
    expect(truckGained).toBeGreaterThan(bucketDropped * 0.95);
  });

  it("the auto excavator never stands in the hole it is digging", () => {
    const w = new World();
    const ref = new World();
    w.timeScale = 1;
    const ex = w.vehicle("ex1")!;
    let worst = 0;
    for (let i = 0; i < 24000; i++) {
      w.step(0.1);
      if (i % 5 === 0) worst = Math.max(worst, ref.terrain.heightAt(ex.x, ex.z) - w.terrain.heightAt(ex.x, ex.z));
    }
    expect(worst).toBeLessThan(0.9);
    // 40 sim-min of the whole site: ~3 s locally, slower on CI runners.
  }, 60000);

  it("the bucket centres over the truck bed and tips once per pass", () => {
    const w = new World();
    w.timeScale = 1;
    const ex = w.vehicle("ex1")!;
    const d = ex.digger!;
    let prevPhase = "";
    let reversals = 0;
    let lastDir = 0;
    let prevBucket = d.bucket;
    let prevLoad = d.loadVol;
    let worstOffset = 0;
    let passes = 0;
    for (let i = 0; i < 6000; i++) {
      w.step(0.1);
      const ai = ex.ai as { phase: string };
      if (ai.phase === "dump") {
        if (prevPhase !== "dump") {
          reversals = 0;
          lastDir = 0;
          passes++;
        }
        const dir = Math.sign(d.bucket - prevBucket);
        if (dir !== 0 && lastDir !== 0 && dir !== lastDir) reversals++;
        if (dir !== 0) lastDir = dir;
        if (d.loadVol < prevLoad - 1e-6 && prevLoad > 0.8) {
          // material is leaving the bucket: the tip must sit over a truck bed centre
          const tip = diggerTip(ex);
          let best = Infinity;
          for (const h of w.vehicles) {
            if (!h.spec.hauler) continue;
            const bx = h.x - Math.sin(h.yaw) * h.spec.halfL * 0.3;
            const bz = h.z - Math.cos(h.yaw) * h.spec.halfL * 0.3;
            best = Math.min(best, Math.hypot(tip.x - bx, tip.z - bz));
          }
          worstOffset = Math.max(worstOffset, best);
        }
        expect(reversals).toBeLessThanOrEqual(2);
      }
      prevPhase = ai.phase;
      prevBucket = d.bucket;
      prevLoad = d.loadVol;
    }
    expect(passes).toBeGreaterThan(3);
    expect(worstOffset).toBeLessThan(2.3);
  });

});
void stepVehicle;
