import { describe, expect, it } from "vitest";
import { World } from "../world";

describe("bucket dump pour effect", () => {
  it("emits a pour stream with a landing height below the lip while tipping", () => {
    const w = new World();
    const pours: { y: number; y2: number | undefined; n: number }[] = [];
    w.fx = (kind, _x, y, _z, n, _mat, y2) => {
      if (kind === "pour") pours.push({ y, y2, n });
    };
    for (let i = 0; i < 6000 && pours.length < 10; i++) w.step(1 / 30);
    expect(pours.length).toBeGreaterThanOrEqual(10);
    for (const p of pours) {
      expect(p.y2).toBeDefined();
      expect(p.y2!).toBeLessThan(p.y);
      expect(p.n).toBeGreaterThan(0);
    }
  }, 60000);
});
