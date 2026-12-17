import { describe, expect, it } from "vitest";
import { World } from "../world";
import { setMode } from "../controls";
import { LAYOUT } from "../generate";
import { Mat, MATERIALS, totalVolume } from "../materials";
import { newPlant, receiveCoal, stepPlant, PLANT, beltTonnes, hopperRoom, rejectBeltTonnes } from "../plant";
import { serialize, deserialize } from "../save";
import type { TruckAI } from "../ai";
import { DEFAULT_TERRAIN } from "../terrain";

const COAL_DENSITY = MATERIALS[Mat.Coal]!.density;

describe("prep plant flow", () => {
  it("hopper holds at most its capacity and reports overflow", () => {
    const p = newPlant();
    expect(receiveCoal(p, 100)).toBe(100);
    expect(receiveCoal(p, 100)).toBeCloseTo(PLANT.hopperCapT - 100);
    expect(hopperRoom(p)).toBe(0);
  });

  it("feeder meters coal through the tunnel belt into the plant, which yields clean coal", () => {
    const p = newPlant();
    receiveCoal(p, 30);
    // Before the first parcel reaches the head pulley nothing is produced.
    const transit = PLANT.beltLength / PLANT.beltSpeed;
    let clean = 0;
    for (let t = 0; t < transit - 1; t += 0.1) clean += stepPlant(p, 0.1);
    expect(clean).toBe(0);
    expect(beltTonnes(p)).toBeGreaterThan(0);
    expect(p.hopperT).toBeLessThan(30);
    for (let t = 0; t < 400; t += 0.1) clean += stepPlant(p, 0.1);
    // Mass balance: everything fed comes out as product + rejects (in the silo once off the reject belt).
    expect(p.hopperT).toBe(0);
    expect(beltTonnes(p)).toBe(0);
    expect(rejectBeltTonnes(p)).toBe(0);
    expect(p.productT + (p.siloT - PLANT.siloStartT) + p.rejectT).toBeCloseTo(30, 6);
    expect(p.rejectT).toBe(0);
    expect(p.productT).toBeCloseTo(30 * PLANT.yield, 6);
    expect(clean).toBeCloseTo(p.productT, 6);
  });

  it("feeder rate never exceeds its rating and stops when switched off", () => {
    const p = newPlant();
    receiveCoal(p, 100);
    stepPlant(p, 1);
    expect(p.feedRate).toBeLessThanOrEqual(PLANT.feederTps + 1e-9);
    p.feederOn = false;
    const before = p.hopperT;
    stepPlant(p, 5);
    expect(p.hopperT).toBe(before);
    expect(p.feedRate).toBe(0);
  });

  it("the dump pocket is dug below the pad and the plant survives a save round trip", () => {
    const w = new World(DEFAULT_TERRAIN, false);
    const H = LAYOUT.plant.hopper;
    const pad = w.terrain.heightAt(LAYOUT.plant.stance.x, LAYOUT.plant.stance.z);
    expect(pad - w.terrain.heightAt(H.x, H.z)).toBeGreaterThan(2.5);
    receiveCoal(w.plant, 42);
    w.plant.belt.push({ t: 3, s: 10 });
    const s = JSON.parse(JSON.stringify(serialize(w)));
    const w2 = new World(DEFAULT_TERRAIN, false);
    deserialize(w2, s);
    expect(w2.plant.hopperT).toBe(42);
    expect(w2.plant.belt).toEqual([{ t: 3, s: 10 }]);
  });
});

describe("haul truck at the dump pocket", () => {
  const loadedTruck = (w: World, id: string, x: number, z: number) => {
    const v = w.addVehicle(id, "HT-60", x, z, Math.PI / 2, "idle");
    v.load[Mat.Coal] = 22;
    setMode(v, "auto");
    const ai = v.ai as TruckAI;
    ai.cargoDest = "STOCK";
    ai.state = "toDump";
    ai.route = null;
    return v;
  };

  it("reverses onto the pocket, tips coal into the hopper and heads back to the pit", () => {
    const w = new World(DEFAULT_TERRAIN, false);
    w.timeScale = 1;
    const v = loadedTruck(w, "ht1", 100, 0);
    const ai = v.ai as TruckAI;
    const seen = new Set<string>();
    let tipX = NaN;
    let tipZ = NaN;
    for (let i = 0; i < 1800 && ai.state !== "toLoad"; i++) {
      w.step(0.1);
      seen.add(ai.state);
      if (ai.state === "dumping" && Number.isNaN(tipX)) {
        tipX = v.x;
        tipZ = v.z;
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(["toDump", "hopperWait", "toHopper", "dumping", "pullOut"]));
    // Stopped in the stance, facing away from the pocket.
    expect(Math.hypot(tipX - LAYOUT.plant.stance.x, tipZ - LAYOUT.plant.stance.z)).toBeLessThan(1.6);
    expect(totalVolume(v.load)).toBeLessThan(0.05);
    const delivered = (22 * COAL_DENSITY) / 1000;
    expect(w.plant.receivedT).toBeCloseTo(delivered, 3);
    expect(w.stats.coalDeliveredT).toBeCloseTo(delivered, 3);
    expect(ai.state).toBe("toLoad");
    // Nothing was spilled on the ground.
    expect(w.stats.spoilDumpedM3).toBeLessThan(0.01);
    // The plant turns it into clean coal and cash.
    const cash0 = w.stats.cash;
    for (let i = 0; i < 1200; i++) w.step(0.1);
    expect(w.plant.productT).toBeGreaterThan(delivered * PLANT.yield * 0.95);
    expect(w.stats.cash).toBeGreaterThan(cash0);
  }, 60000);

  it("a second truck waits at the staging point while the pocket is in use", () => {
    const w = new World(DEFAULT_TERRAIN, false);
    w.timeScale = 1;
    const a = loadedTruck(w, "ht1", 100, 0);
    const b = loadedTruck(w, "ht2", 80, -3);
    let both = false;
    let maxOnPocket = 0;
    for (let i = 0; i < 3000; i++) {
      w.step(0.1);
      const sa = (a.ai as TruckAI).state;
      const sb = (b.ai as TruckAI).state;
      const onPocket = [sa, sb].filter((s) => s === "toHopper" || s === "dumping").length;
      maxOnPocket = Math.max(maxOnPocket, onPocket);
      if (w.plant.receivedT > 2 * (21 * COAL_DENSITY) / 1000) both = true;
      if (both && sa === "toLoad" && sb === "toLoad") break;
    }
    expect(both).toBe(true);
    expect(maxOnPocket).toBe(1);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3);
  }, 60000);
});
