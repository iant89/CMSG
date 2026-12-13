import type { Terrain } from "./terrain";

/** Haul/access road network with route finding (SRS 12). */
export interface RoadPoint {
  x: number;
  z: number;
  /** Designed road-bed elevation. */
  h: number;
}
export type NodeKind = "junction" | "load" | "dump" | "stock" | "shop";
export interface RoadNode {
  id: string;
  kind: NodeKind;
  x: number;
  z: number;
}
export interface RoadEdge {
  id: string;
  a: string;
  b: string;
  width: number;
  pts: RoadPoint[];
  length: number;
  /** Steepest grade (rise/run) along the edge. */
  maxGrade: number;
  blocked: boolean;
  /** Player/dispatcher-imposed closure. */
  closed: boolean;
  /** Traffic may only travel a -> b. */
  oneWay?: boolean;
}

export interface Route {
  nodeIds: string[];
  edges?: RoadEdge[];
  pts: RoadPoint[];
  length: number;
  /** Points before this index are already lane centres (no right-hand lane offset). */
  laneFrom?: number;
}

export class RoadNetwork {
  nodes = new Map<string, RoadNode>();
  edges: RoadEdge[] = [];

  addNode(n: RoadNode): void {
    this.nodes.set(n.id, n);
  }

  addEdge(e: RoadEdge): void {
    this.edges.push(e);
  }

  node(id: string): RoadNode {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`unknown road node ${id}`);
    return n;
  }

  nearestNode(x: number, z: number): RoadNode {
    let best: RoadNode | null = null;
    let bd = Infinity;
    for (const n of this.nodes.values()) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best!;
  }

  /** Nearest point on any road, for map matching. */
  nearestRoadPoint(x: number, z: number): { edge: RoadEdge; index: number; dist: number } | null {
    let best: { edge: RoadEdge; index: number; dist: number } | null = null;
    for (const e of this.edges) {
      for (let i = 0; i < e.pts.length; i += 2) {
        const d = Math.hypot(e.pts[i]!.x - x, e.pts[i]!.z - z);
        if (!best || d < best.dist) best = { edge: e, index: i, dist: d };
      }
    }
    return best;
  }

  /** Re-evaluate which edges are blocked by terrain changes (cuts, spoil, deep ruts). */
  refreshBlocked(t: Terrain, tolerance = 1.1): number {
    let changed = 0;
    for (const e of this.edges) {
      let blocked = false;
      for (let i = 0; i < e.pts.length && !blocked; i += 2) {
        const p = e.pts[i]!;
        if (Math.abs(t.heightAt(p.x, p.z) - p.h) > tolerance) blocked = true;
      }
      if (blocked !== e.blocked) {
        e.blocked = blocked;
        changed++;
      }
    }
    return changed;
  }

  /** A* over the road graph. Blocked or closed edges are avoided. Returns null if unreachable. */
  findRoute(fromId: string, toId: string): Route | null {
    if (fromId === toId) {
      const n = this.node(fromId);
      return { nodeIds: [fromId], pts: [{ x: n.x, z: n.z, h: 0 }], length: 0 };
    }
    const goal = this.node(toId);
    const g = new Map<string, number>([[fromId, 0]]);
    const prev = new Map<string, { id: string; edge: RoadEdge; forward: boolean }>();
    const open = new Set<string>([fromId]);
    const closedSet = new Set<string>();
    const h = (id: string) => {
      const n = this.node(id);
      return Math.hypot(n.x - goal.x, n.z - goal.z);
    };
    while (open.size) {
      let cur = "";
      let cf = Infinity;
      for (const id of open) {
        const f = g.get(id)! + h(id);
        if (f < cf) {
          cf = f;
          cur = id;
        }
      }
      if (cur === toId) break;
      open.delete(cur);
      closedSet.add(cur);
      for (const e of this.edges) {
        if (e.blocked || e.closed) continue;
        let next: string | null = null;
        let forward = true;
        if (e.a === cur) next = e.b;
        else if (e.b === cur && !e.oneWay) {
          next = e.a;
          forward = false;
        }
        if (!next || closedSet.has(next)) continue;
        const cost = g.get(cur)! + e.length * (1 + Math.max(0, e.maxGrade - 0.06) * 4);
        if (cost < (g.get(next) ?? Infinity)) {
          g.set(next, cost);
          prev.set(next, { id: cur, edge: e, forward });
          open.add(next);
        }
      }
    }
    if (!prev.has(toId)) return null;
    const segs: { edge: RoadEdge; forward: boolean }[] = [];
    const ids: string[] = [toId];
    for (let id = toId; id !== fromId; ) {
      const p = prev.get(id)!;
      segs.unshift({ edge: p.edge, forward: p.forward });
      ids.unshift(p.id);
      id = p.id;
    }
    const pts: RoadPoint[] = [];
    let length = 0;
    for (const s of segs) {
      const arr = s.forward ? s.edge.pts : [...s.edge.pts].reverse();
      for (let i = pts.length ? 1 : 0; i < arr.length; i++) pts.push(arr[i]!);
      length += s.edge.length;
    }
    return { nodeIds: ids, edges: segs.map((x) => x.edge), pts, length };
  }
}

/** Build a dense polyline with designed elevations between control points (heights interpolated by arc length). */
export function densify(ctrl: { x: number; z: number; h: number }[], spacing = 1.5): RoadPoint[] {
  const out: RoadPoint[] = [];
  const lens: number[] = [0];
  for (let i = 1; i < ctrl.length; i++) lens.push(lens[i - 1]! + Math.hypot(ctrl[i]!.x - ctrl[i - 1]!.x, ctrl[i]!.z - ctrl[i - 1]!.z));
  const total = lens[lens.length - 1]!;
  const n = Math.max(2, Math.ceil(total / spacing));
  let seg = 0;
  for (let k = 0; k <= n; k++) {
    const s = (k / n) * total;
    while (seg < ctrl.length - 2 && lens[seg + 1]! < s) seg++;
    const t = (s - lens[seg]!) / Math.max(1e-6, lens[seg + 1]! - lens[seg]!);
    const a = ctrl[seg]!;
    const b = ctrl[seg + 1]!;
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t });
  }
  return out;
}

export function polylineLength(p: RoadPoint[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i]!.x - p[i - 1]!.x, p[i]!.z - p[i - 1]!.z);
  return l;
}
export function polylineMaxGrade(p: RoadPoint[]): number {
  let g = 0;
  for (let i = 4; i < p.length; i++) {
    const run = Math.hypot(p[i]!.x - p[i - 4]!.x, p[i]!.z - p[i - 4]!.z);
    if (run > 0.1) g = Math.max(g, Math.abs(p[i]!.h - p[i - 4]!.h) / run);
  }
  return g;
}
