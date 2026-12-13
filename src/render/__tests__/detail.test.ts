import { describe, expect, it } from "vitest";
import { buildVehicleLevel, buildVehicleView } from "../models";
import { triangleCount } from "../kit";
import type { VehicleCode } from "../../sim/vehicles";

const CODES: VehicleCode[] = ["EX-350", "HT-60", "DT-20", "DZ-8", "WL-980", "SS-75", "BH-420", "MG-160", "TH-120", "LT-500", "MT-450"];

describe("machine detail levels", () => {
  it.each(CODES)("%s close-up model is 5-12x the near model and stays within budget", (code) => {
    const lo = triangleCount(buildVehicleLevel(code, 0));
    const hi = triangleCount(buildVehicleLevel(code, 1));
    const ultra = triangleCount(buildVehicleLevel(code, 2));
    expect(hi).toBeGreaterThan(lo * 5);
    expect(ultra).toBeGreaterThan(hi * 5);
    expect(ultra).toBeLessThan(hi * 12);
    expect(ultra).toBeLessThan(130_000);
  });

  it("builds the close-up model only when the camera comes close, and shares its geometry", () => {
    const a = buildVehicleView("HT-60");
    const b = buildVehicleView("HT-60");
    expect(a.triangles.ultra).toBe(0);
    expect(a.root.children.length).toBe(2);
    const geos = (root: typeof a.root) => {
      const out = new Set<unknown>();
      root.children[2]!.traverse((o) => {
        const m = o as unknown as { isMesh?: boolean; geometry?: unknown };
        if (m.isMesh) out.add(m.geometry);
      });
      return out;
    };
    // Fake vehicle state is not needed for the switch itself; drive update with a minimal stub.
    const v = buildStub();
    a.update(v, 0, 5, 60, 30);
    b.update(v, 0, 5, 60, 30);
    expect(a.detail).toBe(2);
    expect(a.triangles.ultra).toBeGreaterThan(a.triangles.hi * 5);
    const ga = geos(a.root);
    const shared = [...geos(b.root)].filter((g) => ga.has(g));
    expect(shared.length).toBeGreaterThan(5);
    // Far away it falls back to the distant model; ultraNear 0 (low quality) never picks close-up.
    a.update(v, 0, 200, 60, 30);
    expect(a.detail).toBe(0);
    const c = buildVehicleView("DZ-8");
    c.update(buildStub("DZ-8"), 0, 2, 60, 0);
    expect(c.detail).toBe(1);
    expect(c.triangles.ultra).toBe(0);
  });
});

function buildStub(code: VehicleCode = "HT-60") {
  return {
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, steer: 0,
    j: [0, 0, 0, 0], load: new Array(8).fill(0), modeIdx: 0,
    spec: { code, capacity: 60, modes: ["DRIVE"] },
    digger: null,
  } as unknown as Parameters<ReturnType<typeof buildVehicleView>["update"]>[0];
}
