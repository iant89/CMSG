import { describe, expect, it } from "vitest";
import { World } from "../world";
import { totalVolume } from "../materials";
import { loadSpot, type ShovelAI } from "../ai";

/**
 * Long-run check of the auto excavator's own planning. Haul trucks are stood in for by a truck that is
 * placed on the load spot (and emptied when full), so truck routing problems cannot hide or cause a shovel stall.
 */
describe("auto excavator long run", () => {
  it("keeps digging across rows and blocks for hours without stalling or entering its own hole", () => {
    const w = new World();
    w.timeScale = 1;
    const ex = w.vehicle("ex1")!;
    const ht = w.vehicle("ht1")!;
    const other = w.vehicle("ht2")!;
    other.mode = "idle";
    other.x = 300;
    other.z = 300;
    const ai = ex.ai as ShovelAI;
    let moved = 0;
    let lastProgress = 0; // sim seconds
    let lastMoved = 0;
    let longestGap = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    const rowsSeen = new Set<string>();
    const minutes = 150;
    for (let i = 0; i < minutes * 600; i++) {
      const sp = loadSpot(w as unknown as Parameters<typeof loadSpot>[0])!;
      const tai = ht.ai as { state: string };
      ht.mode = "auto";
      tai.state = "loading";
      ht.x = sp.x;
      ht.z = sp.z;
      ht.y = w.terrain.heightAt(sp.x, sp.z);
      ht.yaw = ex.yaw + Math.PI / 2;
      ht.speed = 0;
      if (totalVolume(ht.load) > ht.spec.capacity - 0.5) {
        moved += totalVolume(ht.load);
        ht.load.fill(0);
      }
      w.step(0.1);
      const now = i / 10;
      if (moved > lastMoved + 1) {
        lastMoved = moved;
        longestGap = Math.max(longestGap, now - lastProgress);
        lastProgress = now;
      }
      if (ai.phase === "pick" && i % 50 === 0 && ex.msg.startsWith("Dig area mined out")) break;
      if (i % 100 === 0) {
        minY = Math.min(minY, ex.y);
        maxY = Math.max(maxY, ex.y);
        rowsSeen.add(`${Math.round(ex.x / 24)}:${Math.round(ex.z / 7.5)}`);
      }
    }
    expect(moved).toBeGreaterThan(1500);
    // Never more than 10 sim-minutes without delivering a bucket of material while there is still face to dig.
    expect(longestGap).toBeLessThan(600);
    // The excavator stayed on the working level: it never tipped into a trench or climbed a wall.
    expect(maxY - minY).toBeLessThan(2.5);
    // It repositioned between rows and into the second block.
    expect(rowsSeen.size).toBeGreaterThanOrEqual(5);
    expect(ex.x).toBeLessThan(-45);
    expect(Number.isFinite(ex.x + ex.z + ex.digger!.boom)).toBe(true);
  }, 300000);
});
