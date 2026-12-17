import * as THREE from "three/webgpu";
import { LAYOUT } from "../sim/generate";
import { PLANT } from "../sim/plant";
import { VALLEY, valleyPoint } from "../sim/valleyGeom";
import type { World } from "../sim/world";
import type { RejectAI } from "../sim/valley";
import { Batch, PM, v3 } from "./plantView";

/**
 * Reject handling: the two reject conveyors (refuse bin under the plant to a transfer tower, then up to
 * the head house on the silo roof) and the truck loadout silo standing over the down lane of the silo
 * truck loop, with its discharge chute, traffic lights and a falling stream while the gate is open.
 *
 * Static steel and concrete are batched per material (hi and lo detail), moving parts are separate.
 */

type V3 = THREE.Vector3;
interface Run {
  a: V3;
  b: V3;
}
const along = (r: Run, s: number): V3 => r.a.clone().lerp(r.b, s / r.a.distanceTo(r.b));
const UP = new THREE.Vector3(0, 1, 0);

/** Silo dimensions (m). */
export const SILO = {
  radius: 5.2,
  barrel: 15,
  cone: 4.2,
  /** Underside of the discharge gate above the pad: clears a DT-20 with its body down. */
  gateY: 5.2,
};

const REJECT = new THREE.MeshStandardMaterial({ color: 0x5f646b, roughness: 0.95, metalness: 0.02 });
const SILO_SKIN = new THREE.MeshStandardMaterial({ color: 0xd2d5d2, roughness: 0.55, metalness: 0.2 });
const SILO_BAND = new THREE.MeshStandardMaterial({ color: 0x9da3a6, roughness: 0.5, metalness: 0.5 });

export class RejectView {
  readonly group = new THREE.Group();
  readonly hi: THREE.Group;
  readonly lo: THREE.Group;
  /** Where the static parts are, for distance LOD. */
  readonly centre: { x: number; z: number };
  private runs: Run[];
  private runLen: number;
  private lumps: THREE.InstancedMesh;
  private stream: THREE.Mesh;
  private streamTop: number;
  private padY: number;
  private gateGo: THREE.Mesh;
  private gateStop: THREE.Mesh;
  private goMat = new THREE.MeshStandardMaterial({ color: 0x0d3a14, emissive: 0x2bff55, emissiveIntensity: 0 });
  private stopMat = new THREE.MeshStandardMaterial({ color: 0x3a0d0d, emissive: 0xff2a1a, emissiveIntensity: 0 });
  private level: THREE.Mesh;
  private levelBase: number;
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private phase = 0;

  constructor(private world: World) {
    const t = world.terrain;
    const P = LAYOUT.plant;
    const chute = valleyPoint(VALLEY.chuteD, -VALLEY.lane);
    this.centre = chute;
    const padY = t.heightAt(chute.x, chute.z);
    this.padY = padY;
    const b = new Batch();
    const lo = new Batch();

    // ---------------------------------------------------------------- loadout silo
    const S = SILO;
    const coneTop = padY + S.gateY + 0.9 + S.cone;
    const roofY = coneTop + S.barrel;
    const cx = chute.x;
    const cz = chute.z;
    // Four legs on footings, braced on the two sides along the lane, with a portal beam over the lane.
    const leg = S.radius * 0.75;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        b.box(1.6, 0.6, 1.6, cx + sx * leg, padY + 0.3, cz + sz * leg, PM.concrete);
        b.member(v3(cx + sx * leg, padY + 0.5, cz + sz * leg), v3(cx + sx * leg, coneTop + 0.6, cz + sz * leg), 0.55, PM.steel);
      }
    for (const sx of [-1, 1]) {
      b.member(v3(cx + sx * leg, padY + 0.6, cz - leg), v3(cx + sx * leg, coneTop - 1, cz + leg), 0.22, PM.steel);
      b.member(v3(cx + sx * leg, padY + 0.6, cz + leg), v3(cx + sx * leg, coneTop - 1, cz - leg), 0.22, PM.steel);
      b.member(v3(cx + sx * leg, coneTop - 0.6, cz - leg), v3(cx + sx * leg, coneTop - 0.6, cz + leg), 0.4, PM.steel);
    }
    for (const sz of [-1, 1]) b.member(v3(cx - leg, coneTop - 0.6, cz + sz * leg), v3(cx + leg, coneTop - 0.6, cz + sz * leg), 0.5, PM.steel);
    // Ring girder, cone, barrel with stiffening bands, conical roof.
    b.cyl(S.radius + 0.15, S.radius + 0.15, 0.7, cx, coneTop + 0.2, cz, PM.steel, 40);
    b.cyl(S.radius, 0.7, S.cone, cx, coneTop - S.cone / 2, cz, SILO_SKIN, 40, 0, 0, true);
    b.cyl(S.radius, S.radius, S.barrel, cx, coneTop + S.barrel / 2, cz, SILO_SKIN, 48, 0, 0, true);
    for (let y = coneTop + 2; y < roofY - 0.5; y += 2.5) b.cyl(S.radius + 0.06, S.radius + 0.06, 0.18, cx, y, cz, SILO_BAND, 48, 0, 0, true);
    b.cyl(0.6, S.radius + 0.3, 1.6, cx, roofY + 0.8, cz, PM.roof, 40);
    // Roof walkway, handrail and the head house where the reject belt discharges.
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = S.radius + 0.25;
      b.member(v3(cx + Math.cos(a) * r, roofY, cz + Math.sin(a) * r), v3(cx + Math.cos(a) * r, roofY + 1.1, cz + Math.sin(a) * r), 0.05, PM.rail);
      const a2 = ((i + 1) / 24) * Math.PI * 2;
      b.member(v3(cx + Math.cos(a) * r, roofY + 1.1, cz + Math.sin(a) * r), v3(cx + Math.cos(a2) * r, roofY + 1.1, cz + Math.sin(a2) * r), 0.05, PM.rail);
    }
    const hh = v3(cx - 1.2, roofY + 1.2, cz + 1.4);
    b.box(3.4, 2.6, 4, hh.x, hh.y + 1.3, hh.z, PM.clad);
    b.box(3.8, 0.25, 4.4, hh.x, hh.y + 2.7, hh.z, PM.roof);
    // Dust collector and vent on the roof.
    b.cyl(0.7, 0.7, 2.2, cx + 2.4, roofY + 2.1, cz - 1.5, PM.steelGrey, 14);
    b.cyl(0.25, 0.25, 1.4, cx + 2.4, roofY + 3.9, cz - 1.5, PM.steelGrey, 8);
    // Caged ladder up the east side with rest platforms.
    const lx = cx + S.radius + 0.5;
    for (const dz of [-0.35, 0.35]) b.member(v3(lx, padY, cz + dz), v3(lx, roofY + 1.1, cz + dz), 0.06, PM.rail);
    for (let y = padY + 2.5; y < roofY; y += 0.9) b.member(v3(lx + 0.4, y, cz - 0.5), v3(lx + 0.4, y, cz + 0.5), 0.04, PM.rail);
    for (let y = coneTop + 3; y < roofY - 2; y += 6) b.box(1.4, 0.12, 1.6, lx + 0.3, y, cz, PM.steelGrey);
    // Discharge gate, gate rams and the telescopic loading spout over the lane.
    b.box(1.6, 0.6, 1.6, cx, coneTop - S.cone - 0.2, cz, PM.steelGrey);
    for (const s of [-1, 1]) b.member(v3(cx + s * 1.1, coneTop - S.cone - 0.1, cz - 0.6), v3(cx + s * 1.1, coneTop - S.cone + 1.2, cz + 0.8), 0.14, PM.rail);
    const spoutTop = coneTop - S.cone - 0.5;
    const spoutBot = padY + S.gateY;
    b.cyl(0.55, 0.75, spoutTop - spoutBot, cx, (spoutTop + spoutBot) / 2, cz, PM.hopper, 16, 0, 0, true);
    this.streamTop = spoutBot;
    // Painted lane markings and wheel guides under the silo, the stop line at the last fill stop.
    b.box(0.25, 0.03, 18, cx - 1.9, padY + 0.03, cz, PM.rail);
    b.box(0.25, 0.03, 18, cx + 1.9, padY + 0.03, cz, PM.rail);
    for (const s of [-1, 1]) b.box(0.35, 0.35, 10, cx + s * 2.6, padY + 0.18, cz, PM.concreteDark);
    // Control room on the west side, clear of the lane.
    const cr = v3(cx - leg - 4.5, padY, cz + 2);
    b.box(3.2, 2.7, 3.2, cr.x, padY + 1.35, cr.z, PM.clad);
    b.box(3.5, 0.2, 3.5, cr.x, padY + 2.8, cr.z, PM.roof);
    b.box(0.06, 1, 2.4, cr.x + 1.62, padY + 1.75, cr.z, PM.glass);
    // Traffic light at the queue point: green means pull under the silo.
    const q = valleyPoint(VALLEY.queueD + 2, -VALLEY.lane - 2.6);
    b.member(v3(q.x, padY, q.z), v3(q.x, padY + 3.6, q.z), 0.14, PM.steelGrey);
    b.box(0.35, 1.0, 0.45, q.x, padY + 3.9, q.z, PM.stripe);
    this.gateStop = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), this.stopMat);
    this.gateStop.position.set(q.x, padY + 4.15, q.z + 0.24);
    this.gateGo = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), this.goMat);
    this.gateGo.position.set(q.x, padY + 3.7, q.z + 0.24);
    this.mast(b, cx - leg - 3, cz - 8, padY, 13);
    // Level gauge on the barrel: a dark strip with a bright float marker moving up and down.
    b.box(0.3, S.barrel - 1, 0.08, cx, coneTop + S.barrel / 2, cz + S.radius + 0.06, PM.stripe);
    this.levelBase = coneTop + 0.5;
    this.level = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.1), PM.rail);
    this.level.position.set(cx, this.levelBase, cz + S.radius + 0.12);

    lo.cyl(S.radius, S.radius, S.barrel, cx, coneTop + S.barrel / 2, cz, SILO_SKIN, 16);
    lo.cyl(S.radius, 0.7, S.cone, cx, coneTop - S.cone / 2, cz, SILO_SKIN, 16);
    lo.cyl(0.6, S.radius + 0.3, 1.6, cx, roofY + 0.8, cz, PM.roof, 16);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) lo.member(v3(cx + sx * leg, padY, cz + sz * leg), v3(cx + sx * leg, coneTop, cz + sz * leg), 0.6, PM.steel);
    lo.box(3.4, 2.6, 4, hh.x, hh.y + 1.3, hh.z, PM.clad);

    // ---------------------------------------------------------------- reject conveyors
    const rp = P.rejectPile;
    const plantY = t.heightAt(P.building.x, P.building.z);
    const binOut = v3(rp.x, plantY + 3.2, rp.z - 1.2);
    const tw = { x: 88, z: 10 };
    const twY = t.heightAt(tw.x, tw.z);
    const towerTop = twY + 11;
    const run1: Run = { a: binOut, b: v3(tw.x, towerTop, tw.z) };
    const run2: Run = { a: v3(tw.x, twY + 7.5, tw.z), b: v3(hh.x - 0.6, hh.y + 1.2, hh.z) };
    this.runs = [run1, run2];
    this.runLen = run1.a.distanceTo(run1.b) + run2.a.distanceTo(run2.b);
    for (const r of this.runs) {
      this.gallery(b, r);
      lo.member(r.a, r.b, 1.2, PM.steel);
    }
    // Transfer tower: four-post frame with floors, a clad transfer house on top and a stair.
    for (const sx of [-1.8, 1.8]) for (const sz of [-1.8, 1.8]) b.member(v3(tw.x + sx, twY, tw.z + sz), v3(tw.x + sx, towerTop + 2.5, tw.z + sz), 0.35, PM.steel);
    for (let y = twY + 3.5; y < towerTop; y += 3.5) b.box(4, 0.15, 4, tw.x, y, tw.z, PM.steelGrey);
    b.box(4.4, 3, 4.4, tw.x, towerTop + 1.5, tw.z, PM.clad);
    b.box(4.8, 0.25, 4.8, tw.x, towerTop + 3.1, tw.z, PM.roof);
    for (const sx of [-1.8, 1.8]) for (const sz of [-1.8, 1.8]) b.box(1.2, 0.5, 1.2, tw.x + sx, twY + 0.25, tw.z + sz, PM.concrete);
    for (let f = 0; f < 3; f++) {
      const y0 = twY + f * 3.5;
      b.member(v3(tw.x - 2.6, y0, tw.z - 1.6 + (f % 2) * 3.2), v3(tw.x - 2.6, y0 + 3.5, tw.z + 1.6 - (f % 2) * 3.2), 0.45, PM.steelGrey);
    }
    lo.box(4.4, towerTop + 3 - twY, 4.4, tw.x, (towerTop + 3 + twY) / 2, tw.z, PM.steel);
    // Chute from the refuse bin outlet down onto belt 1.
    b.member(v3(rp.x, plantY + 6 - 1.6, rp.z), binOut.clone().setY(binOut.y + 0.3), 0.7, PM.hopper);

    this.hi = b.build();
    this.lo = lo.build();
    for (const m of this.lo.children) m.castShadow = false;

    // ---------------------------------------------------------------- moving parts
    this.lumps = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.3, 0), REJECT, 200);
    this.lumps.count = 0;
    this.lumps.frustumCulled = false;
    this.lumps.castShadow = false;
    this.stream = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 1, 12, 1, true), REJECT);
    this.stream.visible = false;
    this.group.add(this.lumps, this.stream, this.gateGo, this.gateStop, this.level);
  }

  /** Open conveyor gallery along a run: belt, idlers, walkway with handrail, trestles off the roads. */
  private gallery(b: Batch, r: Run): void {
    const t = this.world.terrain;
    const { a, b: e } = r;
    const dir = e.clone().sub(a).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    const off = (p: V3, sx: number, sy: number) => p.clone().addScaledVector(side, sx).add(v3(0, sy, 0));
    for (const s of [-0.65, 0.65]) b.member(off(a, s, -0.25), off(e, s, -0.25), 0.16, PM.steel);
    b.member(off(a, 0, 0), off(e, 0, 0), 0.06, PM.belt);
    // Belt cover hoods (rejects are dusty) every other bay.
    const len = a.distanceTo(e);
    for (let s = 1; s < len - 1; s += 1.2) {
      const p = a.clone().addScaledVector(dir, s);
      b.member(off(p, -0.7, -0.12), off(p, 0.7, -0.12), 0.08, PM.steelGrey);
    }
    b.member(off(a, 1.4, -0.4), off(e, 1.4, -0.4), 0.85, PM.steelGrey);
    b.member(off(a, 1.85, 0.65), off(e, 1.85, 0.65), 0.05, PM.rail);
    b.member(off(a, 1.85, 0.15), off(e, 1.85, 0.15), 0.04, PM.rail);
    // Box truss sides make the long spans over the roads believable.
    for (let s = 0; s < len - 3; s += 3) {
      const p = a.clone().addScaledVector(dir, s);
      const q = a.clone().addScaledVector(dir, s + 3);
      b.member(off(p, -0.95, -0.9), off(q, -0.95, -0.2), 0.08, PM.steel);
      b.member(off(p, -0.95, -0.9), off(q, -0.95, -0.9), 0.1, PM.steel);
    }
    for (let s = 4; s < len - 2; s += 12) {
      const p = a.clone().addScaledVector(dir, s);
      const i = t.nearestIndex(p.x, p.z);
      const g = t.heightAt(p.x, p.z);
      if (p.y - g < 1.5 || t.road[i]) continue;
      for (const sx of [-1.1, 1.9]) {
        b.member(off(v3(p.x, g, p.z), sx, 0), off(p, sx, -0.5), 0.32, PM.steel);
        b.box(1.0, 0.5, 1.0, ...off(v3(p.x, g + 0.15, p.z), sx, 0).toArray(), PM.concrete);
      }
      b.member(off(v3(p.x, g, p.z), -1.1, 0.6), off(p, 1.9, -0.7), 0.12, PM.steel);
      b.member(off(p, -1.1, -0.5), off(p, 1.9, -0.5), 0.24, PM.steel);
    }
  }

  private mast(b: Batch, x: number, z: number, y: number, h: number): void {
    b.cyl(0.12, 0.2, h, x, y + h / 2, z, PM.steelGrey, 8);
    b.box(2.2, 0.15, 0.3, x, y + h, z, PM.steelGrey);
    for (const dx of [-0.8, 0, 0.8]) b.box(0.55, 0.4, 0.4, x + dx, y + h + 0.3, z, PM.lamp);
  }

  /** Point at distance s along both reject runs laid end to end (the sim treats them as one belt). */
  private at(s: number): V3 {
    const l1 = this.runs[0]!.a.distanceTo(this.runs[0]!.b);
    return s < l1 ? along(this.runs[0]!, s) : along(this.runs[1]!, Math.min(s - l1, this.runs[1]!.a.distanceTo(this.runs[1]!.b)));
  }

  update(dt: number): void {
    const p = this.world.plant;
    // Reject lumps: a few per parcel, spread over the parcel's stretch of belt.
    const k = this.runLen / PLANT.rejectBeltLength;
    let n = 0;
    for (const parcel of p.rejectBelt) {
      const count = Math.min(4, 1 + Math.floor(parcel.t * 6));
      for (let j = 0; j < count && n < 200; j++) {
        const pos = this.at((parcel.s - j * 0.3) * k);
        const sc = 0.7 + ((j * 37) % 5) * 0.1;
        this.tmpQ.setFromAxisAngle(UP, parcel.s * 1.7 + j);
        this.tmpM.compose(pos.setY(pos.y + 0.14), this.tmpQ, this.tmpS.set(sc, sc * 0.7, sc));
        this.lumps.setMatrixAt(n++, this.tmpM);
      }
    }
    this.lumps.count = n;
    this.lumps.instanceMatrix.needsUpdate = true;

    // Falling stream from the spout into the truck body while the gate is open.
    const filling = this.world.vehicles.find((v) => (v.ai as RejectAI | null)?.job === "reject" && (v.ai as RejectAI).state === "fill");
    const open = p.siloGate && !!filling;
    this.stream.visible = open;
    if (open && filling) {
      const bottom = filling.y + 2.2;
      const h = Math.max(0.3, this.streamTop - bottom);
      this.phase += dt;
      const c = this.centre;
      this.stream.position.set(c.x, bottom + h / 2, c.z);
      this.stream.scale.set(1 + Math.sin(this.phase * 23) * 0.06, h, 1 + Math.cos(this.phase * 19) * 0.06);
    }
    // Queue light: green when the silo holds a load and nobody is under it.
    const busy = this.world.vehicles.some((v) => {
      const st = (v.ai as RejectAI | null)?.job === "reject" ? (v.ai as RejectAI).state : null;
      return st === "fill" || st === "waitClear";
    });
    const go = !busy && p.siloT > 12 * PLANT.rejectDensity;
    this.goMat.emissiveIntensity = go ? 2.2 : 0.05;
    this.stopMat.emissiveIntensity = go ? 0.05 : 2.2;
    // Level float on the gauge.
    const f = Math.min(1, p.siloT / PLANT.siloCapT);
    this.level.position.y = this.levelBase + f * (SILO.barrel - 1.5);
    void this.padY;
  }
}
