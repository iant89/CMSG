import { fbm, mulberry32 } from "./rng";
import {
  L_CLAY,
  L_COAL,
  L_LIMESTONE,
  L_SANDSTONE,
  L_SHALE,
  L_SOIL,
  L_SPOIL,
  L_TOPSOIL,
  Mat,
  newVolumes,
} from "./materials";
import { DEFAULT_TERRAIN, Terrain, type TerrainConfig } from "./terrain";
import { RoadNetwork, densify, polylineLength, polylineMaxGrade, type RoadPoint } from "./roads";
import { VALLEY, carveValley, toValley, valleyPoint, type ValleyGeom } from "./valleyGeom";

/** Procedural generation of the inherited property: strata, faults, the existing strip pit and roads. */
export const WORLD_SEED = 1927;

/** Layout (world metres). Every position here is deterministic. */
export const LAYOUT = {
  pitCenter: { x: -45, z: 25 },
  pitHalf: { x: 70, z: 55 },
  /** Foot of the haul ramp on the pit floor; also the "LOAD" road node, where trucks enter the loading bay. */
  rampFoot: { x: -22, z: 34 },
  /** First dig station: the excavator works north-south strips facing south (see BAY in bay.ts). */
  excavator: { x: -64, z: 6, yaw: Math.PI },
  rampTop: { x: 90, z: 36 },
  junction2: { x: 104, z: 0 },
  dumpNode: { x: 88, z: -62 },
  /** Staging point east of the dump pocket where coal trucks stop before reversing in. */
  stockNode: { x: 124, z: 0 },
  shopNode: { x: 90, z: 100 },
  player: { x: 74, z: 46 },
  /** Coal preparation plant fed from a truck dump pocket over an underground feeder. */
  plant: {
    /**
     * Receiving hopper (dump pocket) centre; the grizzly sits at pad level. Its south lip is set back
     * from the stance so the truck stands on level ground while the tipped load arcs into the pocket.
     */
    hopper: { x: 114, z: 20.7 },
    /** Half size of the pocket opening (m). */
    pocketHalf: 2.6,
    /** Depth of the pocket below the pad (m). */
    pocketDepth: 3.2,
    /** Where a truck stands to tip: facing south, tail over the grizzly. */
    stance: { x: 114, z: 13, yaw: Math.PI },
    /** Radius of the reversing hook from the staging point into the stance. */
    hookR: 10,
    /** Feeder belt: tail under the hopper, tunnel portal, head at the crusher house. */
    beltTail: { x: 114, z: 23 },
    portal: { x: 114, z: 40 },
    beltHead: { x: 114, z: 66 },
    /** Depth of the feeder belt tail below the pad and height of the belt head above the plant pad (m). */
    tailDepth: 5.5,
    headHeight: 9,
    building: { x: 114, z: 75 },
    productPile: { x: 128, z: 97 },
    rejectPile: { x: 98, z: 62 },
    thickener: { x: 131, z: 60 },
  },
};

export interface Strata {
  surface: number;
  coalBottom: number;
  coalTop: number;
  shaleTop: number;
  sandTop: number;
}

function structure(x: number, z: number, seed: number): Strata & { clayTop: number } {
  // Gentle regional dip plus a normal fault with ~1.8 m throw.
  const fx = x * Math.cos(0.5) + z * Math.sin(0.5) - 10;
  const fault = 1.8 * (0.5 + 0.5 * Math.tanh(fx / 1.2));
  const coalBottom = 20 + 0.022 * x - 0.01 * z + fbm(x / 70, z / 70, seed, 3) * 0.7 + fault;
  const tc = Math.max(1.1, 1.9 + fbm(x / 40, z / 40, seed + 5, 3) * 0.7);
  const coalTop = coalBottom + tc;
  const shaleTop = coalTop + 2.8 + fbm(x / 33, z / 33, seed + 9, 2) * 0.7;
  const sandTop = shaleTop + 2.7 + fbm(x / 28, z / 28, seed + 13, 2) * 1.1;
  const clayTop = sandTop + 1.5 + fbm(x / 20, z / 20, seed + 17, 2) * 0.4;
  const surface = clayTop + 1.6 + fbm(x / 45, z / 45, seed + 21, 4) * 2.3;
  return { surface, coalBottom, coalTop, shaleTop, sandTop, clayTop };
}

const smoothstep = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** Fill the terrain with undisturbed stratigraphy. */
export function buildStrata(t: Terrain, seed = WORLD_SEED): void {
  for (let iz = 0; iz < t.N; iz++) {
    for (let ix = 0; ix < t.N; ix++) {
      const x = t.vx(ix);
      const z = t.vz(iz);
      const s = structure(x, z, seed);
      const i = t.idx(ix, iz);
      const cap = s.surface - 1.55;
      t.tops[L_LIMESTONE]![i] = Math.min(s.coalBottom, cap);
      t.tops[L_COAL]![i] = Math.min(s.coalTop, cap);
      t.tops[L_SHALE]![i] = Math.min(s.shaleTop, cap);
      t.tops[L_SANDSTONE]![i] = Math.min(s.sandTop, cap);
      t.tops[L_CLAY]![i] = Math.min(s.clayTop, cap);
      t.tops[L_SOIL]![i] = s.surface - 0.45;
      t.tops[L_TOPSOIL]![i] = s.surface;
      t.tops[L_SPOIL]![i] = s.surface;
      t.spoilMat[i] = Mat.Gravel;
    }
  }
}

/** Cut the existing benched strip pit down to the top of the coal seam. */
function cutPit(t: Terrain, seed: number): void {
  const { pitCenter: c, pitHalf: h } = LAYOUT;
  const tmp = newVolumes();
  for (let iz = 0; iz < t.N; iz++) {
    for (let ix = 0; ix < t.N; ix++) {
      const x = t.vx(ix);
      const z = t.vz(iz);
      const q = Math.pow(Math.pow(Math.abs(x - c.x) / h.x, 4) + Math.pow(Math.abs(z - c.z) / h.z, 4), 0.25);
      if (q >= 1) continue;
      const s = structure(x, z, seed);
      const b0 = s.coalTop;
      const b1 = s.shaleTop;
      const b2 = s.sandTop;
      let target: number;
      if (q < 0.42) target = b0;
      else if (q < 0.5) target = b0 + (b1 - b0) * smoothstep((q - 0.42) / 0.08);
      else if (q < 0.66) target = b1;
      else if (q < 0.74) target = b1 + (b2 - b1) * smoothstep((q - 0.66) / 0.08);
      else if (q < 0.9) target = b2;
      else target = b2 + (s.surface - b2) * smoothstep((q - 0.9) / 0.1);
      const i = t.idx(ix, iz);
      if (t.surface(i) > target) t.excavateColumn(i, t.surface(i) - target, tmp);
    }
  }
}

export interface WorldLayout {
  terrain: Terrain;
  roads: RoadNetwork;
  valley: ValleyGeom;
}

/** Reject loadout silo: the top of the truck loop on the silo pad, where the access road arrives. */
export const SILO_NODE = valleyPoint(VALLEY.loopD - VALLEY.lane, 0);

/** Cut/fill a corridor to follow the designed road bed and flag cells as road. */
function buildRoadBed(t: Terrain, pts: RoadPoint[], halfW: number, shoulder: number): void {
  const best = new Map<number, { d: number; h: number }>();
  const reach = halfW + shoulder;
  for (const p of pts) {
    const gx = t.gx(p.x);
    const gz = t.gz(p.z);
    const r = Math.ceil(reach / t.C) + 1;
    for (let iz = Math.max(0, Math.floor(gz - r)); iz <= Math.min(t.N - 1, Math.ceil(gz + r)); iz++) {
      for (let ix = Math.max(0, Math.floor(gx - r)); ix <= Math.min(t.N - 1, Math.ceil(gx + r)); ix++) {
        const d = Math.hypot(t.vx(ix) - p.x, t.vz(iz) - p.z);
        if (d > reach) continue;
        const i = t.idx(ix, iz);
        const cur = best.get(i);
        if (!cur || d < cur.d) best.set(i, { d, h: p.h });
      }
    }
  }
  const tmp = newVolumes();
  for (const [i, b] of best) {
    const ix = i % t.N;
    const iz = Math.floor(i / t.N);
    const target = b.d <= halfW ? b.h : b.h + (t.surface(i) - b.h) * smoothstep((b.d - halfW) / shoulder);
    if (b.d <= halfW) {
      t.gradeTo(i, target, tmp);
      if (t.surface(i) !== target) t.tops[L_SPOIL]![i] = target;
      // Road cells get a thin gravel running surface.
      t.tops[L_SPOIL]![i] = target;
      t.spoilMat[i] = Mat.Gravel;
      t.road[i] = 1;
    } else {
      t.gradeTo(i, target, tmp);
    }
    t.markDirty(ix, iz);
  }
}

/** Level a rectangular pad at the given elevation (buildings, dump apron). */
export function levelPad(t: Terrain, cx: number, cz: number, hx: number, hz: number, h: number): void {
  const tmp = newVolumes();
  for (let iz = 0; iz < t.N; iz++)
    for (let ix = 0; ix < t.N; ix++) {
      const dx = Math.abs(t.vx(ix) - cx) - hx;
      const dz = Math.abs(t.vz(iz) - cz) - hz;
      const d = Math.max(dx, dz);
      if (d > 5) continue;
      const i = t.idx(ix, iz);
      const target = d <= 0 ? h : h + (t.surface(i) - h) * smoothstep(d / 5);
      t.gradeTo(i, target, tmp);
      if (d <= 0) {
        t.spoilMat[i] = Mat.Gravel;
        t.road[i] = 1;
      }
    }
}

export function generateWorld(cfg: TerrainConfig = DEFAULT_TERRAIN, seed = WORLD_SEED): WorldLayout {
  const t = new Terrain(cfg);
  buildStrata(t, seed);
  cutPit(t, seed);

  const L = LAYOUT;
  const roads = new RoadNetwork();
  const s = (x: number, z: number) => t.heightAt(x, z);
  const floorH = s(L.rampFoot.x, L.rampFoot.z);
  const topH = s(L.rampTop.x, L.rampTop.z);

  const nodeH: Record<string, number> = {
    LOAD: floorH,
    J1: topH,
    J2: s(L.junction2.x, L.junction2.z),
    DUMP: s(L.dumpNode.x, L.dumpNode.z),
    STOCK: s(L.junction2.x, L.junction2.z),
    SHOP: s(L.shopNode.x, L.shopNode.z),
  };
  // The silo pad and the valley head sit at the dump pocket pad level.
  nodeH.SILO = nodeH.STOCK!;
  // The pit floor beyond the ramp foot is open working ground: trucks drive the loading bay paths there.
  roads.addNode({ id: "LOAD", kind: "load", ...L.rampFoot });
  roads.addNode({ id: "J1", kind: "junction", ...L.rampTop });
  roads.addNode({ id: "J2", kind: "junction", ...L.junction2 });
  roads.addNode({ id: "DUMP", kind: "dump", ...L.dumpNode });
  roads.addNode({ id: "STOCK", kind: "stock", ...L.stockNode });
  roads.addNode({ id: "SHOP", kind: "shop", ...L.shopNode });
  roads.addNode({ id: "SILO", kind: "junction", ...SILO_NODE });

  const ctrl = (id: string, list: [number, number][]) => {
    // Interior heights follow a smoothed version of the terrain; end heights are the node heights.
    return list.map(([x, z], k) => ({ x, z, h: k === 0 ? nodeH[id.split("-")[0]!]! : k === list.length - 1 ? nodeH[id.split("-")[1]!]! : s(x, z) }));
  };
  const smoothProfile = (pts: RoadPoint[]) => {
    for (let pass = 0; pass < 60; pass++)
      for (let i = 1; i < pts.length - 1; i++) pts[i]!.h = (pts[i - 1]!.h + pts[i]!.h * 2 + pts[i + 1]!.h) / 4;
  };

  const defs: { id: string; a: string; b: string; list: [number, number][]; ramp?: boolean; oneWay?: boolean }[] = [
    // Haul ramp (open-cut decline) from the pit floor to the rim.
    { id: "LOAD-J1", a: "LOAD", b: "J1", list: [[L.rampFoot.x, L.rampFoot.z], [10, 34.5], [50, 36], [L.rampTop.x, L.rampTop.z]], ramp: true },
    { id: "J1-J2", a: "J1", b: "J2", list: [[L.rampTop.x, L.rampTop.z], [98, 20], [L.junction2.x, L.junction2.z]] },
    { id: "J2-DUMP", a: "J2", b: "DUMP", list: [[L.junction2.x, L.junction2.z], [102, -30], [L.dumpNode.x, L.dumpNode.z]] },
    // Plant approach: straight past the dump pocket to the staging point, then the truck reverses in.
    { id: "J2-STOCK", a: "J2", b: "STOCK", list: [[L.junction2.x, L.junction2.z], [114, 0], [L.stockNode.x, L.stockNode.z]] },
    // Reject silo access: off the plant approach, round to the top of the silo truck loop.
    { id: "J2-SILO", a: "J2", b: "SILO", list: [[L.junction2.x, L.junction2.z], [109, -6], [SILO_NODE.x - 5, SILO_NODE.z], [SILO_NODE.x, SILO_NODE.z]] },
    { id: "J1-SHOP", a: "J1", b: "SHOP", list: [[L.rampTop.x, L.rampTop.z], [88, 70], [L.shopNode.x, L.shopNode.z]] },
  ];

  const built: { id: string; a: string; b: string; pts: RoadPoint[]; oneWay?: boolean }[] = [];
  for (const d of defs) {
    const key = `${d.a}-${d.b}`;
    const c = ctrl(key, d.list);
    const pts = densify(c, 1.5);
    if (d.ramp) {
      // Constant-grade decline from the pit floor to the rim.
      const total = polylineLength(pts);
      let run = 0;
      pts[0]!.h = floorH;
      for (let i = 1; i < pts.length; i++) {
        run += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
        pts[i]!.h = floorH + ((topH - floorH) * run) / total;
      }
    } else smoothProfile(pts);
    built.push({ id: d.id, a: d.a, b: d.b, pts, oneWay: d.oneWay });
  }
  // Pads first so roads blend into them.
  levelPad(t, L.dumpNode.x, L.dumpNode.z - 6, 14, 12, nodeH.DUMP!);
  // Dump pocket pad (approach road, reversing hook and tipping stance) and the plant pad.
  const P = L.plant;
  levelPad(t, 116, 9, 14, 16, nodeH.STOCK!);
  const plantH = s(P.building.x, P.building.z - 4);
  levelPad(t, 115, 70, 22, 15, plantH);
  levelPad(t, L.shopNode.x, L.shopNode.z, 16, 14, nodeH.SHOP!);
  // Reject silo pad: the truck loop and the silo, running south to the head of the valley.
  const silo = valleyPoint((VALLEY.loopD - VALLEY.lane - 1) / 2, 0);
  levelPad(t, silo.x, silo.z, 14, (VALLEY.lane + 1 - VALLEY.loopD) / 2 + 0.5, nodeH.SILO);
  const valley: ValleyGeom = { rimH: nodeH.SILO };
  carveValley(t, valley, seed);
  for (const b of built) {
    buildRoadBed(t, b.pts, 5, 4);
    roads.addEdge({
      id: b.id,
      a: b.a,
      b: b.b,
      width: 10,
      pts: b.pts,
      length: polylineLength(b.pts),
      maxGrade: polylineMaxGrade(b.pts),
      blocked: false,
      closed: false,
      oneWay: b.oneWay,
    });
  }
  // Dig the dump pocket below the pad: the grizzly and hopper sit in it (the pad itself stays a road).
  const tmp = newVolumes();
  for (let iz = 0; iz < t.N; iz++)
    for (let ix = 0; ix < t.N; ix++) {
      const dx = Math.abs(t.vx(ix) - P.hopper.x);
      const dz = Math.abs(t.vz(iz) - P.hopper.z);
      if (dx > P.pocketHalf || dz > P.pocketHalf) continue;
      const i = t.idx(ix, iz);
      t.gradeTo(i, nodeH.STOCK! - P.pocketDepth, tmp);
      t.road[i] = 0;
    }
  // The pit floor around the load point becomes a working bench: keep coal exposed beside the road.
  t.dirty.clear();
  t.unstable.clear();
  for (let c = 0; c < t.chunksPerSide * t.chunksPerSide; c++) t.dirty.add(c);
  t.version = 1;
  return { terrain: t, roads, valley };
}

/** Deterministic tree placements outside the pit and road corridors. */
export function treePositions(t: Terrain, count = 260, seed = WORLD_SEED): { x: number; z: number; s: number }[] {
  const rand = mulberry32(seed + 77);
  const out: { x: number; z: number; s: number }[] = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 20) {
    const x = (rand() * 2 - 1) * (t.half - 6);
    const z = (rand() * 2 - 1) * (t.half - 6);
    const i = t.nearestIndex(x, z);
    if (t.road[i]) continue;
    const c = LAYOUT.pitCenter;
    const q = Math.pow(Math.pow(Math.abs(x - c.x) / (LAYOUT.pitHalf.x + 14), 4) + Math.pow(Math.abs(z - c.z) / (LAYOUT.pitHalf.z + 14), 4), 0.25);
    if (q < 1) continue;
    if (fbm(x / 30, z / 30, seed + 3, 2) < -0.1) continue;
    const m = t.surfaceMaterial(i);
    if (m !== Mat.Topsoil && m !== Mat.Soil) continue;
    if (Math.hypot(x - LAYOUT.shopNode.x, z - LAYOUT.shopNode.z) < 24) continue;
    // Plant corridor: dump pocket, buried feeder tunnel, feed gallery, refuse bin and product stockpile.
    if (x > 88 && z > -8 && z < 110) continue;
    // Reject silo pad and the valley being filled.
    if (x > 100 && z < -8 && z > -50) continue;
    if (z < -30 && x > 40) {
      const q = toValley(x, z);
      if (q.d > -2 && Math.abs(q.s) < VALLEY.floorHalf + VALLEY.depth / VALLEY.sideSlope + 4) continue;
    }
    if (Math.hypot(x - LAYOUT.player.x, z - LAYOUT.player.z) < 22) continue;
    // Keep clear of road cells within 7 m.
    let near = false;
    for (let dz = -5; dz <= 5 && !near; dz += 2) for (let dx = -5; dx <= 5; dx += 2) if (t.road[t.nearestIndex(x + dx * 1.5, z + dz * 1.5)]) near = true;
    if (near) continue;
    out.push({ x, z, s: 0.8 + rand() * 0.9 });
  }
  return out;
}
