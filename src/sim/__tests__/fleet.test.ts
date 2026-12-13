import { describe, expect, it } from "vitest";
import { World } from "../world";
import { emptyInput, setMode } from "../controls";
import { FLEET_CODES } from "../vehicles";
import { totalVolume, Mat } from "../materials";

const fresh = () => {
  const w = new World();
  w.timeScale = 1;
  return w;
};
const park = (w: World, id: string, x: number, z: number, yaw: number) => {
  const v = w.vehicle(id)!;
  v.x = x;
  v.z = z;
  v.yaw = yaw;
  v.y = w.terrain.heightAt(x, z);
  return v;
};

describe("fleet catalogue", () => {
  it("contains all eleven machine types from the original game", () => {
    expect(FLEET_CODES.sort()).toEqual(["BH-420", "DT-20", "DZ-8", "EX-350", "HT-60", "LT-500", "MG-160", "MT-450", "SS-75", "TH-120", "WL-980"].sort());
    const w = fresh();
    const present = new Set(w.vehicles.map((v) => v.spec.code));
    for (const c of FLEET_CODES) expect(present.has(c)).toBe(true);
  });
  it("every machine can be driven by the player without producing NaN", () => {
    const w = fresh();
    for (const v of [...w.vehicles]) {
      if (v.mode === "auto") continue;
      w.enter(v);
      const inp = emptyInput();
      inp.ly = 1;
      inp.lx = 0.3;
      inp.ry = 0.5;
      inp.rx = -0.4;
      for (let i = 0; i < 40; i++) w.step(0.1, inp);
      expect(Number.isFinite(v.x + v.z + v.y + v.yaw + v.speed)).toBe(true);
      expect(v.j.every(Number.isFinite)).toBe(true);
      w.exit();
    }
  });
});

describe("implements", () => {
  it("dozer blade cuts and pushes material", () => {
    const w = fresh();
    const dz = park(w, "dz1", 40, 60, 0);
    w.enter(dz);
    const inp = emptyInput();
    const strip = () => Array.from({ length: 30 }, (_, k) => w.terrain.surface(w.terrain.nearestIndex(40, 58 + k * 1.5)));
    const before = strip();
    inp.ry = -1;
    for (let i = 0; i < 20; i++) w.step(0.1, inp); // lower blade
    inp.ry = 0;
    inp.ly = 1;
    for (let i = 0; i < 60; i++) w.step(0.1, inp);
    const after = strip();
    expect(dz.j[0]).toBeGreaterThan(0.4);
    const maxChange = Math.max(...after.map((h, i) => Math.abs(h - before[i]!)));
    expect(maxChange).toBeGreaterThan(0.05);
  });

  it("wheel loader scoops a pile into its bucket", () => {
    const w = fresh();
    const wl = park(w, "wl1", 20, 70, 0);
    w.terrain.deposit(20, 78, 60, Mat.Clay, 4);
    w.enter(wl);
    const inp = emptyInput();
    inp.ry = -1;
    for (let i = 0; i < 20; i++) w.step(0.1, inp);
    inp.ry = 0;
    inp.ly = 0.6;
    for (let i = 0; i < 70; i++) w.step(0.1, inp);
    expect(totalVolume(wl.load)).toBeGreaterThan(0.3);
    expect(wl.load[Mat.Clay]!).toBeGreaterThan(0);
  });

  it("motor grader leaves a compacted road surface", () => {
    const w = fresh();
    const mg = park(w, "mg1", -90, -90, 0);
    w.enter(mg);
    const inp = emptyInput();
    inp.ry = -1;
    for (let i = 0; i < 25; i++) w.step(0.1, inp);
    inp.ry = 0;
    inp.ly = 0.7;
    for (let i = 0; i < 60; i++) w.step(0.1, inp);
    expect(w.terrain.road[w.terrain.nearestIndex(mg.x, mg.z - 2)]).toBe(1);
  });

  it("lube truck refuels nearby machines and mechanic truck repairs them", () => {
    const w = fresh();
    const lt = w.vehicle("lt1")!;
    const dz = w.vehicle("dz1")!;
    dz.fuel = 20;
    dz.wear = 0.5;
    park(w, "dz1", lt.x + 5, lt.z, 0);
    w.enter(lt);
    const inp = emptyInput();
    inp.action = true;
    for (let i = 0; i < 80; i++) w.step(0.1, inp);
    expect(dz.fuel).toBeGreaterThan(60);
    w.exit();
    const mt = w.vehicle("mt1")!;
    park(w, "dz1", mt.x + 5, mt.z, 0);
    w.enter(mt);
    for (let i = 0; i < 80; i++) w.step(0.1, inp);
    expect(dz.wear).toBeLessThan(0.5);
  });

  it("backhoe rear arm digs in REAR mode", () => {
    const w = fresh();
    setMode(w.vehicle("ex1")!, "idle");
    const bh = park(w, "bh1", 30, 60, 0);
    w.enter(bh);
    bh.modeIdx = 1; // REAR
    const inp = emptyInput();
    const s0 = w.terrain.surface(w.terrain.nearestIndex(30, 52));
    // lower boom, extend and curl repeatedly
    for (let k = 0; k < 6; k++) {
      inp.ry = -1; inp.ly = 0; inp.rx = 0;
      for (let i = 0; i < 15; i++) w.step(0.1, inp);
      inp.ry = 0; inp.rx = -1; inp.ly = -0.5;
      for (let i = 0; i < 15; i++) w.step(0.1, inp);
    }
    void s0;
    const removed = w.stats.overburdenM3 + w.stats.coalMinedT;
    expect(removed).toBeGreaterThan(0);
    expect(bh.digger!.loadVol).toBeGreaterThanOrEqual(0);
  });
});
