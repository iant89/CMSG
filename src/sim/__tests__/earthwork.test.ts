import { describe, expect, it } from "vitest";
import { Terrain } from "../terrain";
import { Mat, newVolumes, L_SANDSTONE, L_SPOIL } from "../materials";
import { bladePass, bucketCut, type BladeDef } from "../earthwork";
import { World } from "../world";
import { emptyInput, setMode } from "../controls";
import { flatten } from "./earthHelpers";

const H0 = 10;
const flat = () => {
  const t = new Terrain({ size: 65, cell: 1.5, chunk: 32 });
  flatten(t, 0, 0, 1000, H0);
  return t;
};
const totalHeight = (t: Terrain) => {
  let s = 0;
  for (let i = 0; i < t.N * t.N; i++) s += t.surface(i);
  return s * t.C * t.C;
};
const h = (t: Terrain, x: number, z: number) => t.surface(t.nearestIndex(x, z));
/** Run slope relaxation until nothing moves. */
const settle = (t: Terrain) => {
  for (let k = 0; k < 400 && t.unstable.size; k++) t.relax(100000);
};
/** Steepest neighbour-to-neighbour slope minus what the material can hold (<= 0 when stable). */
const worstExcessSlope = (t: Terrain, box?: [number, number, number, number]) => {
  let worst = -Infinity;
  for (let iz = 1; iz < t.N - 1; iz++)
    for (let ix = 1; ix < t.N - 1; ix++) {
      if (box && (t.vx(ix) < box[0] || t.vx(ix) > box[1] || t.vz(iz) < box[2] || t.vz(iz) > box[3])) continue;
      const i = t.idx(ix, iz);
      for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
        const j = t.idx(ix + dx, iz + dz);
        const hi = t.surface(i) > t.surface(j) ? i : j;
        worst = Math.max(worst, Math.abs(t.surface(i) - t.surface(j)) - t.reposeSlope(hi) * t.C);
      }
    }
  return worst;
};
/** March a straight blade along +z (pushing north) from z0 to z1. */
const march = (t: Terrain, z0: number, z1: number, edge: number | ((x: number, z: number) => number), extra: Partial<BladeDef> = {}) => {
  let cut = 0;
  let pushed = 0;
  let filled = 0;
  for (let z = z0; z <= z1; z += 0.1) {
    const r = bladePass(t, { x: 0, z, nx: 0, nz: 1, halfWidth: 2.1, maxHardness: 4, owner: "dz", edgeY: typeof edge === "number" ? () => edge : edge, ...extra });
    cut += r.cut;
    pushed += r.pushed;
    filled += r.filled;
    t.relax(250);
  }
  t.setWall("dz");
  return { cut, pushed, filled };
};

describe("blade (dozer / grader)", () => {
  it("cuts a swath as wide as the blade to the set depth, leaving the sides alone", () => {
    const t = flat();
    march(t, -25, 10, H0 - 0.3);
    for (let z = -18; z <= 0; z += 1.5) {
      expect(h(t, 0, z)).toBeCloseTo(H0 - 0.3, 1);
      expect(h(t, 1.5, z)).toBeCloseTo(H0 - 0.3, 1);
      expect(h(t, -1.5, z)).toBeCloseTo(H0 - 0.3, 1);
      // Beyond the blade ends (4.2 m blade) the ground is untouched.
      expect(Math.abs(h(t, 4.5, z) - H0)).toBeLessThan(0.02);
      expect(Math.abs(h(t, -4.5, z) - H0)).toBeLessThan(0.02);
    }
  });

  it("conserves volume: everything cut ends up in the pile or in dips", () => {
    const t = flat();
    const before = totalHeight(t);
    const r = march(t, -25, 10, H0 - 0.3);
    settle(t);
    expect(r.cut).toBeGreaterThan(30); // ~0.3 m x 4.2 m x 30 m
    expect(r.pushed + r.filled).toBeCloseTo(r.cut, 6);
    expect(Math.abs(totalHeight(t) - before)).toBeLessThan(1e-3 * r.cut + 1e-2);
  });

  it("pushes the cut ahead as a pile that spills to its angle of repose, never a pillar", () => {
    const t = flat();
    march(t, -25, 10, H0 - 0.3);
    // Pile stands in front of where the blade stopped.
    let peak = 0;
    for (let z = 10; z < 20; z += 1.5) peak = Math.max(peak, h(t, 0, z) - H0);
    expect(peak).toBeGreaterThan(0.5);
    settle(t);
    expect(worstExcessSlope(t)).toBeLessThan(0.05);
    // The pile is at least as wide as the blade (windrows spill off the ends).
    let wide = 0;
    for (let x = -9; x <= 9; x += 1.5) {
      let rise = 0;
      for (let z = 10; z < 22; z += 1.5) rise = Math.max(rise, h(t, x, z) - H0);
      if (rise > 0.1) wide++;
    }
    expect(wide).toBeGreaterThanOrEqual(4);
  });

  it("a blade carried above the ground touches nothing", () => {
    const t = flat();
    const before = totalHeight(t);
    const r = march(t, -10, 10, H0 + 0.4);
    expect(r.cut).toBe(0);
    expect(totalHeight(t)).toBeCloseTo(before, 6);
    expect(h(t, 0, 0)).toBe(H0);
  });

  it("fills dips it passes over from what it is carrying", () => {
    const t = flat();
    t.deposit(0, -12, 12, Mat.Soil, 3); // a mound to strike off
    const hole = t.nearestIndex(0, 0);
    t.excavateColumn(hole, 0.4, newVolumes());
    settle(t);
    march(t, -20, 6, H0);
    expect(t.surface(hole)).toBeGreaterThan(H0 - 0.1);
    expect(h(t, 0, -12)).toBeCloseTo(H0, 1);
  });

  it("cannot slice in-situ rock: it strips the soil and rides on the sandstone", () => {
    const t = flat();
    for (let i = 0; i < t.N * t.N; i++) {
      t.tops[L_SANDSTONE]![i] = H0 - 0.15;
      for (let l = L_SANDSTONE + 1; l < L_SPOIL; l++) t.tops[l]![i] = Math.max(t.tops[l]![i]!, H0 - 0.15);
    }
    march(t, -20, 5, H0 - 0.5);
    for (let z = -12; z <= 0; z += 1.5) expect(h(t, 0, z)).toBeCloseTo(H0 - 0.15, 2);
  });

  it("an angled blade rolls the cut off its trailing end as a windrow", () => {
    const t = flat();
    const a = 0.5; // right end trailing
    const nx = Math.sin(a);
    const nz = Math.cos(a);
    for (let z = -20; z <= 8; z += 0.1) {
      bladePass(t, { x: 0, z, nx, nz, halfWidth: 1.9, maxHardness: 4, owner: "mg", thickness: 0.6, edgeY: () => H0 - 0.1 });
      t.relax(250);
    }
    t.setWall("mg");
    settle(t);
    let right = 0;
    let left = 0;
    for (let z = -12; z <= 0; z += 1.5) {
      right = Math.max(right, h(t, 3, z) - H0);
      left = Math.max(left, h(t, -3, z) - H0);
    }
    expect(right).toBeGreaterThan(0.05);
    expect(left).toBeLessThan(0.02);
    expect(h(t, -0.75, -6)).toBeLessThan(H0 - 0.05);
  });
});

describe("bucket", () => {
  it("cuts only the strip the teeth sweep, bucket-wide", () => {
    const t = flat();
    const out = newVolumes();
    let removed = 0;
    let px = -3;
    for (let x = -3; x <= 3; x += 0.1) {
      removed += bucketCut(t, { x, y: H0 - 0.5, z: 0, px, pz: 0, ax: 1, az: 0, width: 1.5, maxStep: 0.45, budget: 100 }, out);
      px = x;
    }
    // ~1.5 m wide x ~6.7 m long (incl. lip) x 0.5 m deep.
    expect(removed).toBeGreaterThan(1.5 * 6 * 0.5 * 0.8);
    expect(removed).toBeLessThan(1.5 * 6.7 * 0.5 * 1.25);
    expect(h(t, 0, 0)).toBeCloseTo(H0 - 0.5, 1);
    expect(h(t, 0, 3)).toBe(H0);
    expect(h(t, 0, -3)).toBe(H0);
  });
});

describe("dozer in the world", () => {
  it("holds its cut depth along a push instead of diving into a trench, then leaves a stable pile", () => {
    const w = new World();
    w.timeScale = 1;
    setMode(w.vehicle("ex1")!, "idle");
    const t = w.terrain;
    const h0 = flatten(t, 40, 40, 30);
    const dz = w.vehicle("dz1")!;
    dz.x = 40;
    dz.z = 28;
    dz.yaw = 0;
    dz.y = t.heightAt(40, 28);
    w.enter(dz);
    const inp = emptyInput();
    // Lower the blade to about a 0.3 m cut (lift 0 = +1.0 m, 1 = -0.5 m).
    inp.ry = -1;
    while (dz.j[0] < 0.866) w.step(0.05, inp);
    inp.ry = 0;
    expect(dz.msg).toMatch(/cutting 0\.3/);
    inp.ly = 1;
    for (let i = 0; i < 80; i++) w.step(0.1, inp);
    expect(dz.z).toBeGreaterThan(36);
    expect(dz.toolDrag).toBeGreaterThan(10_000); // pushing a load slows the machine
    // Constant-depth floor along the push.
    for (let z = 34; z <= dz.z; z += 1.5) {
      const d = h0 - t.heightAt(40, z);
      expect(d).toBeGreaterThan(0.2);
      expect(d).toBeLessThan(0.4);
    }
    // Raise the blade and back off: the pile left behind settles, no tall skinny pillar.
    inp.ly = 0;
    inp.ry = 1;
    for (let i = 0; i < 20; i++) w.step(0.1, inp);
    inp.ry = 0;
    inp.ly = -0.6;
    for (let i = 0; i < 30; i++) w.step(0.1, inp);
    w.exit();
    settle(t);
    expect(worstExcessSlope(t, [25, 55, 25, 65])).toBeLessThan(0.05);
  });
});

describe("loader", () => {
  it("a full bucket held on the ground pushes material like a blade", () => {
    const w = new World();
    w.timeScale = 1;
    setMode(w.vehicle("ex1")!, "idle");
    const t = w.terrain;
    const h0 = flatten(t, 40, 40, 30);
    t.deposit(40, 38, 6, Mat.Soil, 2);
    const wl = w.vehicle("wl1")!;
    wl.x = 40;
    wl.z = 28;
    wl.yaw = 0;
    wl.y = t.heightAt(40, 28);
    wl.load[Mat.Clay] = wl.spec.capacity;
    w.enter(wl);
    const before = t.heightAt(40, 38) - h0;
    const inp = emptyInput();
    inp.ly = 0.5;
    for (let i = 0; i < 60; i++) w.step(0.1, inp);
    expect(t.heightAt(40, 38) - h0).toBeLessThan(before * 0.5);
    let ahead = 0;
    for (let z = 40; z < 50; z += 1.5) ahead = Math.max(ahead, t.heightAt(40, z) - h0);
    expect(ahead).toBeGreaterThan(0.1);
  });
});
