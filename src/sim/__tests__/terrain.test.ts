import { describe, expect, it } from "vitest";
import { Terrain } from "../terrain";
import { buildStrata } from "../generate";
import { Mat, newVolumes, totalVolume, L_COAL, L_SPOIL, LAYER_COUNT } from "../materials";

const small = () => {
  const t = new Terrain({ size: 65, cell: 1.5, chunk: 32 });
  buildStrata(t);
  return t;
};

describe("layered terrain", () => {
  it("has monotonic strata with coal seam present", () => {
    const t = small();
    for (let i = 0; i < t.N * t.N; i += 17) {
      for (let l = 1; l < LAYER_COUNT; l++) expect(t.tops[l]![i]!).toBeGreaterThanOrEqual(t.tops[l - 1]![i]! - 1e-5);
      expect(t.tops[L_COAL]![i]! - t.tops[L_COAL - 1]![i]!).toBeGreaterThan(0.5);
    }
  });

  it("excavation removes surface height and keeps geological identity", () => {
    const t = small();
    const i = t.idx(30, 30);
    const before = t.surface(i);
    const out = newVolumes();
    const removed = t.excavateColumn(i, 3, out);
    expect(removed).toBeCloseTo(3, 4);
    expect(t.surface(i)).toBeCloseTo(before - 3, 4);
    expect(totalVolume(out)).toBeCloseTo(3 * t.C * t.C, 3);
    // Top layers are soil; deeper material (clay/sandstone) must appear when digging 3 m.
    expect(out[Mat.Topsoil]! + out[Mat.Soil]!).toBeGreaterThan(0);
    expect(out[Mat.Clay]! + out[Mat.Sandstone]! + out[Mat.Shale]!).toBeGreaterThan(0);
  });

  it("digging through to the seam yields coal", () => {
    const t = small();
    const i = t.idx(30, 30);
    const out = newVolumes();
    t.excavateColumn(i, t.surface(i) - t.tops[0]![i]! - 0.01, out);
    expect(out[Mat.Coal]!).toBeGreaterThan(0.5);
    expect(t.surfaceMaterial(i)).toBe(Mat.Limestone);
  });

  it("deposit conserves volume and records material", () => {
    const t = small();
    const before = sumSurface(t);
    t.deposit(0, 0, 20, Mat.Shale, 4);
    const added = (sumSurface(t) - before) * t.C * t.C;
    expect(added).toBeCloseTo(20, 2);
    expect(t.surfaceMaterial(t.nearestIndex(0, 0))).toBe(Mat.Shale);
    expect(t.tops[L_SPOIL]![t.nearestIndex(0, 0)]!).toBeGreaterThan(t.tops[L_SPOIL - 1]![t.nearestIndex(0, 0)]!);
  });

  it("excavateDisc respects the volume budget and marks chunks dirty", () => {
    const t = small();
    t.dirty.clear();
    const out = newVolumes();
    const removed = t.excavateDisc(0, 0, 3, -100, 5, out, 10);
    expect(removed).toBeLessThanOrEqual(10.0001);
    expect(removed).toBeGreaterThan(5);
    expect(t.dirty.size).toBeGreaterThan(0);
  });

  it("wet soil is slipperier than dry soil", () => {
    const t = small();
    const dry = t.frictionAt(0, 0);
    t.wet.fill(1);
    expect(t.frictionAt(0, 0)).toBeLessThan(dry * 0.7);
  });

  it("slope stability: a deep cut wall slumps, conserving bank volume", () => {
    const t = small();
    const vol = () => {
      let v = 0;
      for (let i = 0; i < t.N * t.N; i++) v += t.surface(i);
      return v;
    };
    const out = newVolumes();
    for (let ix = 20; ix < 30; ix++) for (let iz = 20; iz < 45; iz++) { t.excavateColumn(t.idx(ix, iz), 4, out); t.markDirty(ix, iz); }
    const before = vol();
    const stepAt = () => Math.abs(t.surface(t.idx(19, 30)) - t.surface(t.idx(20, 30)));
    const stepBefore = stepAt();
    for (let k = 0; k < 400; k++) t.relax(400);
    expect(stepAt()).toBeLessThan(stepBefore);
    expect(Math.abs(vol() - before)).toBeLessThan(1e-6);
  });
});

function sumSurface(t: Terrain): number {
  let s = 0;
  for (let i = 0; i < t.N * t.N; i++) s += t.surface(i);
  return s;
}
