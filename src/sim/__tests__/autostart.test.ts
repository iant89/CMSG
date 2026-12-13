import { describe, it, expect } from "vitest";
import { World } from "../world";
import { LAYOUT } from "../generate";
import { Mat, totalVolume } from "../materials";
import { setMode } from "../controls";
import type { TruckAI } from "../ai";

describe("switching a haul truck to auto", () => {
  it("a coal-loaded truck at the plant delivers first, then heads for the pit", () => {
    const w = new World();
    w.timeScale = 1;
    const v = w.vehicle("ht1")!;
    v.x = LAYOUT.stockNode.x - 3;
    v.z = LAYOUT.stockNode.z;
    v.y = w.terrain.heightAt(v.x, v.z);
    v.load[Mat.Coal] = 20;
    setMode(v, "auto");
    expect((v.ai as TruckAI).state).toBe("toDump");
    // Stop as soon as it has delivered and emptied (the shovel may tamp loads, so cycle time varies).
    for (let i = 0; i < 4000; i++) {
      w.step(0.1);
      if (w.stats.coalDeliveredT > 10 && totalVolume(v.load) < 1) break;
    }
    for (let i = 0; i < 100; i++) w.step(0.1);
    expect(w.stats.coalDeliveredT).toBeGreaterThan(10);
    expect(totalVolume(v.load)).toBeLessThan(1);
    expect(["toLoad", "toSpot", "loading", "backIn"]).toContain((v.ai as TruckAI).state);
  });

  it("an empty truck heads for the pit", () => {
    const w = new World();
    const v = w.vehicle("ht1")!;
    setMode(v, "auto");
    expect((v.ai as TruckAI).state).toBe("toLoad");
  });

  it("an overburden-loaded truck goes to the spoil dump, not the plant", () => {
    const w = new World();
    const v = w.vehicle("ht1")!;
    v.load[Mat.Shale] = 20;
    setMode(v, "auto");
    expect((v.ai as TruckAI).cargoDest).toBe("DUMP");
  });
});
