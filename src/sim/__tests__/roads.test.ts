import { describe, expect, it } from "vitest";
import { generateWorld } from "../generate";
import { newVolumes } from "../materials";

describe("road network", () => {
  const w = generateWorld();
  it("connects shop, pit, dump and stockyard within haul-truck grade limits", () => {
    for (const e of w.roads.edges) expect(e.maxGrade).toBeLessThan(0.125);
    for (const dest of ["LOAD", "DUMP", "STOCK"]) expect(w.roads.findRoute("SHOP", dest)).not.toBeNull();
  });
  it("starts with no blocked edges and graded road cells", () => {
    expect(w.roads.refreshBlocked(w.terrain)).toBe(0);
    expect(w.roads.edges.every((e) => !e.blocked)).toBe(true);
    const p = w.roads.edges[0]!.pts[20]!;
    expect(w.terrain.road[w.terrain.nearestIndex(p.x, p.z)]).toBe(1);
    expect(Math.abs(w.terrain.heightAt(p.x, p.z) - p.h)).toBeLessThan(0.4);
  });
  it("blocks an edge when terrain changes and re-routes or reports no route", () => {
    const g = generateWorld();
    const edge = g.roads.edges.find((e) => e.id === "J1-SHOP")!;
    const mid = edge.pts[Math.floor(edge.pts.length / 2)]!;
    g.terrain.deposit(mid.x, mid.z, 400, 2 as never, 6);
    g.roads.refreshBlocked(g.terrain);
    expect(edge.blocked).toBe(true);
    expect(g.roads.findRoute("SHOP", "LOAD")).toBeNull();
    const out = newVolumes();
    for (let k = 0; k < 4; k++) g.terrain.excavateDisc(mid.x, mid.z, 10, mid.h, 5, out);
    g.roads.refreshBlocked(g.terrain);
    expect(g.roads.findRoute("SHOP", "LOAD")).not.toBeNull();
  });
  it("strip pit exposes multiple strata and coal on the floor", () => {
    const t = w.terrain;
    const seen = new Set<number>();
    for (let i = 0; i < t.N * t.N; i += 3) seen.add(t.surfaceMaterial(i));
    expect(seen.size).toBeGreaterThanOrEqual(5);
    expect(seen.has(6)).toBe(true); // coal
  });
});
