import { describe, expect, it } from "vitest";
import { World } from "../world";
import { BED_SPECS } from "../bedgrid";
import { diggerTip, fwdOf } from "../vehicles";

describe("excavator dump swing", () => {
  it("keeps the bucket lip above the bed walls while swinging to and from the truck", () => {
    const w = new World();
    w.timeScale = 1;
    const ex = w.vehicles.find((v) => v.spec.code === "EX-350")!;
    let samples = 0;
    let worst = Infinity;
    let prevSwing = ex.digger!.swing;
    for (let i = 0; i < 18000; i++) {
      w.step(0.1);
      const ai = ex.ai as { phase: string; t: number } | null;
      const swinging = Math.abs(ex.digger!.swing - prevSwing) > 0.01;
      prevSwing = ex.digger!.swing;
      if (!swinging || ai!.t < 0.15) continue;
      if (!ai || (ai.phase !== "swingTo" && ai.phase !== "swingBack")) continue;
      for (const t of w.vehicles) {
        const s = BED_SPECS[t.spec.code];
        if (!s || t === ex) continue;
        const tip = diggerTip(ex);
        const [fx, fz] = fwdOf(t.yaw);
        const ax = tip.x - t.x;
        const az = tip.z - t.z;
        const along = ax * fx + az * fz;
        const across = ax * fz - az * fx;
        if (Math.abs(along) > t.spec.halfL || Math.abs(across) > t.spec.halfW) continue;
        samples++;
        const c = tip.y - (t.y + s.floorY + s.rimH);
        worst = Math.min(worst, c);
      }
    }
    expect(samples).toBeGreaterThan(0);
    expect(worst).toBeGreaterThan(0.3);
  }, 120000);
});
