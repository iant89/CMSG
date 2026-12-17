import { describe, expect, it } from "vitest";
import { World } from "../world";
import { setMode } from "../controls";
import { newPlant, receiveCoal, stepPlant, receiveReject, PLANT, rejectBeltTonnes, drawSilo } from "../plant";
import { serialize, deserialize } from "../save";
import { totalVolume, Mat } from "../materials";
import { bedTotal } from "../bedgrid";
import { DEFAULT_TERRAIN } from "../terrain";
import {
  VALLEY, valleyPoint, toValley, valleyStatus, valleyRoom, floorH, headOf, depthAt,
  type RejectAI, type DozerAI,
} from "../valley";

const run = (w: World, seconds: number, each?: (t: number) => void) => {
  for (let i = 0; i < seconds * 10; i++) {
    w.step(0.1);
    each?.(i / 10);
  }
};

describe("reject silo and valley geometry", () => {
  it("carves a valley that falls from the silo pad and maps (d, s) both ways", () => {
    const w = new World(DEFAULT_TERRAIN, false);
    const t = w.terrain;
    const g = w.valley;
    // The silo pad is level with the dump pocket pad and the valley head starts at that rim.
    const chute = valleyPoint(VALLEY.chuteD, -VALLEY.lane);
    expect(Math.abs(t.heightAt(chute.x, chute.z) - g.rimH)).toBeLessThan(0.05);
    // The valley bottom follows the designed profile and is ~depth below the rim down the valley.
    for (const d of [20, 50, 90]) {
      const p = valleyPoint(d, 0);
      expect(Math.abs(t.heightAt(p.x, p.z) - floorH(g, d))).toBeLessThan(0.3);
    }
    expect(depthAt(90)).toBeGreaterThan(VALLEY.depth - 1);
    // Round trip of the valley coordinates, on both straights and the bend.
    for (const [d, s] of [[-20, -8.5], [30, 6], [60, -4], [100, 3]] as const) {
      const p = valleyPoint(d, s);
      const q = toValley(p.x, p.z);
      expect(q.d).toBeCloseTo(d, 0);
      expect(q.s).toBeCloseTo(s, 0);
    }
    // A fresh valley is on its bottom lift with the front just past where the bottom meets it.
    const st = valleyStatus(t, g);
    expect(st.lift).toBe(0);
    expect(st.full).toBe(false);
    expect(st.dFront).toBeGreaterThanOrEqual(Math.floor(headOf(g, st.level)));
    expect(st.dFront).toBeLessThan(headOf(g, st.level) + 8);
    expect(valleyRoom(t, g)).toBeGreaterThan(5000);
  });

  it("the silo access road joins the road network", () => {
    const w = new World(DEFAULT_TERRAIN, false);
    expect(w.roads.findRoute("SHOP", "SILO")).not.toBeNull();
    expect(w.roads.findRoute("SILO", "LOAD")).not.toBeNull();
  });

  it("the fill state is read from the terrain: a valley filled to the top lift reports full", () => {
    const w = new World(DEFAULT_TERRAIN, false);
    const t = w.terrain;
    const g = w.valley;
    const top = g.rimH - VALLEY.lifts[VALLEY.lifts.length - 1]!;
    for (let d = 0; d <= VALLEY.fillEnd + 4; d += 0.5)
      for (let s = -24; s <= 24; s += 0.5) {
        const p = valleyPoint(d, s);
        const i = t.nearestIndex(p.x, p.z);
        if (t.surface(i) < top) t.tops[7]![i] = top;
      }
    expect(valleyStatus(t, g).full).toBe(true);
    expect(valleyRoom(t, g)).toBeLessThan(50);
  });
});

describe("reject conveyors and loadout silo", () => {
  it("washery rejects and grizzly rock ride the reject belt into the silo", () => {
    const p = newPlant();
    const silo0 = p.siloT;
    receiveCoal(p, 40);
    receiveReject(p, 2);
    expect(rejectBeltTonnes(p)).toBeCloseTo(2, 6);
    for (let t = 0; t < 600; t += 0.1) stepPlant(p, 0.1);
    expect(rejectBeltTonnes(p)).toBe(0);
    // Everything that is not clean coal ends up in the silo.
    expect(p.siloT - silo0).toBeCloseTo(40 * (1 - PLANT.yield) + 2, 4);
    expect(p.rejectT).toBe(0);
  });

  it("a full silo overflows to the emergency bin instead of stopping the plant", () => {
    const p = newPlant();
    p.siloT = PLANT.siloCapT - 1;
    receiveReject(p, 5);
    for (let t = 0; t < 120; t += 0.1) stepPlant(p, 0.1);
    expect(p.siloT).toBeCloseTo(PLANT.siloCapT, 6);
    expect(p.rejectT).toBeCloseTo(4, 6);
    expect(drawSilo(p, 10)).toBe(10);
    expect(p.loadedOutT).toBe(10);
  });

  it("the DT-20 pulls under the silo and is filled to capacity, heaped in its body", () => {
    const w = new World();
    w.timeScale = 1;
    const dt = w.vehicle("dt1")!;
    const silo0 = w.plant.siloT;
    let filled = false;
    let peakGate = false;
    run(w, 200, () => {
      const ai = dt.ai as RejectAI;
      if (ai.state === "fill" && w.plant.siloGate) peakGate = true;
      if (!filled && ai.state === "waitClear") {
        filled = true;
        expect(totalVolume(dt.load)).toBeGreaterThan(dt.spec.capacity * 0.97);
        expect(dt.load[Mat.Shale]).toBeGreaterThan(dt.spec.capacity * 0.97);
        expect(bedTotal(dt.bed!)).toBeCloseTo(totalVolume(dt.load), 1);
        // The truck stands on the down lane under the chute.
        const q = toValley(dt.x, dt.z);
        expect(Math.abs(q.s + VALLEY.lane)).toBeLessThan(1.2);
        expect(Math.abs(q.d - VALLEY.chuteD)).toBeLessThan(4);
      }
    });
    expect(peakGate).toBe(true);
    expect(filled).toBe(true);
    expect(silo0 - w.plant.siloT).toBeGreaterThan(dt.spec.capacity * PLANT.rejectDensity * 0.95);
  }, 60000);
});

describe("valley fill cycle", () => {
  it("the truck hauls silo loads into the valley and the dozer spreads them, while the coal haul keeps going", () => {
    const w = new World();
    w.timeScale = 1;
    const t = w.terrain;
    const g = w.valley;
    const room0 = valleyRoom(t, g);
    const dt = w.vehicle("dt1")!;
    const dz = w.vehicle("dz1")!;
    const seen = new Set<string>();
    let dozerOnLane = 0;
    run(w, 2400, (time) => {
      const st = (dt.ai as RejectAI).state;
      seen.add(st);
      // The dozer is never on a truck lane while the truck is on its way down or tipping.
      if ((st === "down" || st === "backIn" || st === "tip") && Math.round(time * 10) % 10 === 0) {
        const a = toValley(dz.x, dz.z);
        const b = toValley(dt.x, dt.z);
        if (Math.hypot(dz.x - dt.x, dz.z - dt.z) < 5 && Math.abs(a.d - b.d) < 5) dozerOnLane++;
      }
    });
    const loads = w.stats.rejectLoads;
    expect(loads).toBeGreaterThanOrEqual(10);
    for (const s of ["queue", "fill", "down", "backIn", "tip", "up"]) expect(seen.has(s)).toBe(true);
    // Most of what was tipped now sits below the top lift (it did not stay heaped on the platform).
    const placed = room0 - valleyRoom(t, g);
    const tipped = w.plant.loadedOutT / PLANT.rejectDensity;
    expect(placed).toBeGreaterThan(tipped * 0.6);
    expect((dz.ai as DozerAI).passes).toBeGreaterThan(5);
    expect(dozerOnLane).toBe(0);
    // Rejects are not counted as overburden, and the main haul still runs.
    expect(w.stats.loadsHauled).toBeGreaterThanOrEqual(15);
    expect(dt.mode).toBe("auto");
  }, 120000);

  it("save and load keep the silo, the reject belt and the valley crew working", () => {
    const w = new World();
    w.timeScale = 1;
    run(w, 300);
    const silo = w.plant.siloT;
    const loaded = w.plant.loadedOutT;
    const w2 = new World();
    deserialize(w2, serialize(w));
    expect(w2.plant.siloT).toBeCloseTo(silo, 6);
    expect(w2.plant.loadedOutT).toBeCloseTo(loaded, 6);
    expect(w2.plant.rejectBelt.length).toBe(w.plant.rejectBelt.length);
    const dt = w2.vehicle("dt1")!;
    const dz = w2.vehicle("dz1")!;
    expect(dt.mode).toBe("auto");
    expect((dt.ai as RejectAI).job).toBe("reject");
    expect((dz.ai as DozerAI).job).toBe("dozer");
    w2.timeScale = 1;
    const before = w2.stats.rejectLoads;
    run(w2, 600);
    expect(w2.stats.rejectLoads).toBeGreaterThan(before);
  }, 60000);

  it("a parked DT-20 or DZ-8 can be dispatched onto the valley work from the shop", () => {
    const w = new World();
    w.timeScale = 1;
    const dz = w.vehicle("dz1")!;
    setMode(dz, "idle");
    dz.x = 72;
    dz.z = 107;
    dz.y = w.terrain.heightAt(72, 107);
    setMode(dz, "auto");
    run(w, 400);
    const q = toValley(dz.x, dz.z);
    expect(q.d).toBeGreaterThan(-5);
    expect(Math.abs(q.s)).toBeLessThan(15);
  }, 60000);
});
