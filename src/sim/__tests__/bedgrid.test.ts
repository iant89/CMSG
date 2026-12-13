import { describe, expect, it } from "vitest";
import { World } from "../world";
import { Mat, MAT_COUNT, newVolumes, totalVolume } from "../materials";
import { BED_SPECS, bedDeposit, bedDrain, bedPeak, bedTotal, relaxBed, syncBed, tampBed, BED_NZ, BED_NX } from "../bedgrid";
import { createVehicle } from "../vehicles";
import { fillFraction, heapHeight, materialShares, pickMaterial } from "../../render/loadShape";

function truck() {
  const w = new World();
  const v = createVehicle("t", "HT-60", 0, 0, 0, w.terrain);
  v.y = 0;
  syncBed(v);
  return v;
}
const bucketOf = (m: Mat, vol: number) => {
  const a = newVolumes();
  a[m] = vol;
  return a;
};
/** Place a bucket's worth at world point (x, z) the way bucketStep does. */
function drop(v: ReturnType<typeof truck>, m: Mat, vol: number, lz: number, lx = 0) {
  const s = BED_SPECS["HT-60"]!;
  v.load[m]! += vol;
  bedDeposit(v, lx, s.z0 + lz, bucketOf(m, vol), vol);
}

describe("truck bed load grid", () => {
  it("is empty until material is added", () => {
    const v = truck();
    expect(bedTotal(v.bed!)).toBe(0);
    expect(bedPeak(v)).toBe(0);
  });

  it("heaps where the bucket lands, not as a level layer", () => {
    const v = truck();
    drop(v, Mat.Clay, 5, 4.2);
    drop(v, Mat.Clay, 5, 4.2);
    syncBed(v);
    const g = v.bed!;
    const frontRow = (BED_NZ - 1) * BED_NX + 3;
    const tailRow = 3;
    expect(g.vol[frontRow]!).toBeGreaterThan(g.vol[tailRow]! * 5);
    expect(bedTotal(g)).toBeCloseTo(10, 2);
  });

  it("slumps toward repose over time, conserving volume, and keeps material identity", () => {
    const v = truck();
    drop(v, Mat.Coal, 8, 4.2);
    drop(v, Mat.Coal, 8, 4.2);
    const before = bedPeak(v);
    for (let i = 0; i < 300; i++) relaxBed(v, 0.1);
    expect(bedPeak(v)).toBeLessThan(before);
    expect(bedTotal(v.bed!)).toBeCloseTo(16, 2);
    let nonCoal = 0;
    for (let k = 0; k < v.bed!.vol.length; k++) for (let m = 0; m < MAT_COUNT; m++) if (m !== Mat.Coal) nonCoal += v.bed!.mix[k * MAT_COUNT + m]!;
    expect(nonCoal).toBe(0);
  });

  it("sync scales the grid to the aggregate load and clears when empty", () => {
    const v = truck();
    drop(v, Mat.Shale, 6, 2);
    v.load.fill(0);
    v.load[Mat.Shale] = 3;
    syncBed(v);
    expect(bedTotal(v.bed!)).toBeCloseTo(3, 4);
    v.load.fill(0);
    syncBed(v);
    expect(bedTotal(v.bed!)).toBe(0);
  });

  it("drains from the tailgate end when tipped", () => {
    const v = truck();
    drop(v, Mat.Sandstone, 12, 2.3);
    for (let i = 0; i < 100; i++) relaxBed(v, 0.1);
    const tailBefore = v.bed!.vol.slice(0, BED_NX).reduce((a, b) => a + b, 0);
    bedDrain(v, tailBefore * 0.9);
    const tailAfter = v.bed!.vol.slice(0, BED_NX).reduce((a, b) => a + b, 0);
    expect(tailAfter).toBeLessThan(tailBefore * 0.2);
  });

  it("raising the body slides the load toward the tailgate", () => {
    const v = truck();
    drop(v, Mat.Clay, 10, 4.2);
    for (let i = 0; i < 100; i++) relaxBed(v, 0.1);
    const rows = (g: Float32Array) => g.slice(0, BED_NX * 4).reduce((a, b) => a + b, 0);
    const before = rows(v.bed!.vol);
    v.j[0] = 1;
    for (let i = 0; i < 200; i++) relaxBed(v, 0.1);
    expect(rows(v.bed!.vol)).toBeGreaterThan(before + 1);
  });

  it("tamping with a closed bucket levels a heap and conserves volume", () => {
    const v = truck();
    const s = BED_SPECS["HT-60"]!;
    for (let n = 0; n < 4; n++) drop(v, Mat.Topsoil, 5, 4.2);
    for (let i = 0; i < 100; i++) relaxBed(v, 0.1);
    const peakBefore = bedPeak(v);
    const total = bedTotal(v.bed!);
    for (let i = 0; i < 100; i++) tampBed(v, 0, s.floorY + s.rimH * 0.8, s.z0 + 4.2, 1, 0.1);
    expect(bedPeak(v)).toBeLessThan(peakBefore - 0.1);
    expect(bedTotal(v.bed!)).toBeCloseTo(total, 2);
  });
});

describe("load appearance maths", () => {
  it("fill fraction is percent of capacity", () => {
    const l = newVolumes();
    l[Mat.Coal] = 12;
    expect(fillFraction(l, 24)).toBeCloseTo(0.5);
    l[Mat.Coal] = 100;
    expect(fillFraction(l, 24)).toBe(1);
    expect(fillFraction(newVolumes(), 24)).toBe(0);
  });
  it("heap height is linear in fill and zero when empty", () => {
    expect(heapHeight(0, 0, 0, 1.4, 0.4)).toBe(0);
    expect(heapHeight(0.5, 0, 0, 1.4, 0.4)).toBeCloseTo(heapHeight(1, 0, 0, 1.4, 0.4) / 2);
  });
  it("material shares follow the mix", () => {
    const l = newVolumes();
    l[Mat.Coal] = 3;
    l[Mat.Clay] = 1;
    const s = materialShares(l);
    expect(pickMaterial(s, 0.1)).toBe(Mat.Clay);
    expect(pickMaterial(s, 0.9)).toBe(Mat.Coal);
    expect(materialShares(newVolumes())).toEqual([]);
  });
});

describe("loading integration", () => {
  it("a truck loaded by the shovel in the running game has a grid matching its load", () => {
    const w = new World();
    w.timeScale = 1;
    for (let i = 0; i < 4000; i++) w.step(0.1);
    for (const h of w.vehicles.filter((x) => x.spec.hauler)) {
      if (!h.bed) continue;
      expect(bedTotal(h.bed)).toBeCloseTo(totalVolume(h.load), 1);
    }
  }, 60000);
});
