import { describe, expect, it } from "vitest";
import { World } from "../world";

describe("90 sim-minute auto haul", () => {
  it("keeps hauling with bed heaps and shovel tamping, with no stall", () => {
    const w = new World();
    w.timeScale = 1;
    const perQuarter: number[] = [];
    let last = 0;
    for (let i = 0; i < 54000; i++) {
      w.step(0.1);
      if (i % 9000 === 8999) {
        perQuarter.push(w.stats.loadsHauled - last);
        last = w.stats.loadsHauled;
      }
    }
    // Main hauls ~48 loads in 90 min; every 15 min window must make progress.
    expect(w.stats.loadsHauled).toBeGreaterThanOrEqual(42);
    for (const n of perQuarter) expect(n).toBeGreaterThanOrEqual(4);
  }, 300000);
});
