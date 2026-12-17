import * as THREE from "three/webgpu";
import { LAYOUT } from "../sim/generate";
import { PLANT } from "../sim/plant";
import type { World } from "../sim/world";
import type { TruckAI } from "../sim/ai";

/**
 * Coal preparation plant: truck dump pocket with grizzly and below-grade hopper, the underground
 * feeder tunnel (portal, vent, escapeway), the inclined feed gallery, crusher house, wash plant with
 * an open screen-house wing, stair tower, thickener, product stacker and stockpile, refuse bin.
 *
 * Static steelwork and concrete are batched into one mesh per material so the whole plant costs a
 * handful of draw calls on mobile. Moving parts (coal on belts, hopper level, piles, thickener rake,
 * pocket traffic light, night lighting) are separate objects updated every frame.
 */

const std = (color: number, roughness = 0.75, metalness = 0.15) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
export const PM = {
  concrete: std(0xa29e95, 0.95, 0),
  concreteDark: std(0x7d7a73, 0.95, 0),
  clad: std(0xb7c0c6, 0.55, 0.35),
  cladDark: std(0x6f7a84, 0.6, 0.35),
  roof: std(0x5a636c, 0.6, 0.3),
  steel: std(0x2f5f86, 0.55, 0.45),
  steelGrey: std(0x5d646b, 0.5, 0.6),
  rail: std(0xe0a81e, 0.5, 0.2),
  belt: std(0x1a1a1c, 0.9, 0),
  hopper: std(0x4a4f55, 0.7, 0.5),
  green: std(0x3f7a4a, 0.6, 0.3),
  rust: std(0x7a4a2c, 0.9, 0.2),
  water: std(0x2c3b38, 0.15, 0.1),
  stripe: std(0x1d1d1d, 0.8, 0),
  glass: new THREE.MeshStandardMaterial({ color: 0x1c2e3e, roughness: 0.2, metalness: 0.6, emissive: 0xffd9a0, emissiveIntensity: 0 }),
  lamp: new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.3, emissive: 0xfff2cc, emissiveIntensity: 0 }),
  coal: std(0x141417, 0.85, 0.05),
  refuse: std(0x5b544b, 1, 0),
};

type V3 = THREE.Vector3;
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);

/** Collects transformed geometry per material and merges it into one mesh each. */
export class Batch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
    geo.dispose();
  }
  /** Axis-aligned (optionally yawed / pitched) box centred at x, y, z. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, ry = 0, rx = 0, rz = 0): void {
    this.q.setFromEuler(this.e.set(rx, ry, rz, "YXZ"));
    this.add(new THREE.BoxGeometry(w, h, d), mat, this.m.compose(v3(x, y, z), this.q, v3(1, 1, 1)));
  }
  cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, mat: THREE.Material, seg = 16, rx = 0, rz = 0, open = false): void {
    this.q.setFromEuler(this.e.set(rx, 0, rz));
    this.add(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), mat, this.m.compose(v3(x, y, z), this.q, v3(1, 1, 1)));
  }
  /** Square member (beam, brace, rail) from a to b. */
  member(a: V3, b: V3, s: number, mat: THREE.Material): void {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 1e-4) return;
    this.q.setFromUnitVectors(UP, d.divideScalar(len));
    this.add(new THREE.BoxGeometry(s, len, s), mat, this.m.compose(a.clone().add(b).multiplyScalar(0.5), this.q, v3(1, 1, 1)));
  }
  /**
   * Flat rubber slab from a to b, `w` wide across `side` and `t` thick, centred `yc` above the
   * line a-b. Used for belt surfaces; the basis is right-handed so normals face out.
   */
  slab(a: V3, b: V3, side: V3, w: number, t: number, yc: number, mat: THREE.Material): void {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 1e-4) return;
    const z = d.divideScalar(len);
    const x = side.clone().normalize();
    const y = z.clone().cross(x);
    this.m.makeBasis(x, y, z);
    this.m.setPosition(a.clone().add(b).multiplyScalar(0.5).add(v3(0, yc, 0)));
    this.add(new THREE.BoxGeometry(w, t, len), mat, this.m);
  }
  /** Cylinder (pulley or drum) of radius r and length len, centred at p with its axis along `axis`. */
  drum(r: number, len: number, p: V3, axis: V3, mat: THREE.Material): void {
    this.q.setFromUnitVectors(UP, axis.clone().normalize());
    this.add(new THREE.CylinderGeometry(r, r, len, 14), mat, this.m.compose(p, this.q, v3(1, 1, 1)));
  }
  build(): THREE.Group {
    const g = new THREE.Group();
    for (const [mat, list] of this.parts) {
      let n = 0;
      for (const p of list) n += p.attributes.position!.count;
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      let o = 0;
      for (const p of list) {
        pos.set(p.attributes.position!.array as Float32Array, o * 3);
        nor.set(p.attributes.normal!.array as Float32Array, o * 3);
        o += p.attributes.position!.count;
        p.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    this.parts.clear();
    return g;
  }
}

/** A conveyor run from a to b (belt centreline, top of belt). */
interface Run {
  a: V3;
  b: V3;
}
const along = (r: Run, s: number): V3 => r.a.clone().lerp(r.b, s / r.a.distanceTo(r.b));

export class PlantView {
  /** Moving and state-driven parts, always shown. */
  readonly group = new THREE.Group();
  /** Static steelwork and concrete: full detail near the camera, simple massing far away. */
  readonly hi: THREE.Group;
  readonly lo: THREE.Group;
  private hopperFill: THREE.Mesh;
  private feedLumps: THREE.InstancedMesh;
  private productLumps: THREE.InstancedMesh;
  private productPile: THREE.Mesh;
  private refusePile: THREE.Mesh;
  private rake = new THREE.Group();
  private lightGo: THREE.Mesh;
  private lightStop: THREE.Mesh;
  private feed: Run;
  private stacker: Run;
  private padY: number;
  private plantY: number;
  private pileY = 0;
  private hopperTop: number;
  private hopperBottom: number;
  private stackPhase = 0;
  /** Distance along the feed belt where it leaves the tunnel. */
  private portalS = 0;
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private goMat = new THREE.MeshStandardMaterial({ color: 0x0d3a14, emissive: 0x2bff55, emissiveIntensity: 0 });
  private stopMat = new THREE.MeshStandardMaterial({ color: 0x3a0d0d, emissive: 0xff2a1a, emissiveIntensity: 0 });

  constructor(private world: World) {
    const t = world.terrain;
    const P = LAYOUT.plant;
    this.padY = t.heightAt(P.stance.x, P.stance.z);
    this.plantY = t.heightAt(P.building.x, P.building.z);
    const b = new Batch();
    const H = P.hopper;
    const hp = this.padY;
    const hb = this.plantY;
    this.hopperTop = hp - 0.25;
    this.hopperBottom = hp - P.pocketDepth - 1.6;

    // ---------------------------------------------------------------- dump pocket
    const ph = P.pocketHalf;
    const wallBase = hp - P.pocketDepth - 0.2;
    const wallH = P.pocketDepth + 0.45;
    for (const s of [-1, 1]) {
      b.box(0.5, wallH, ph * 2 + 1, H.x + s * (ph + 0.25), wallBase + wallH / 2, H.z, PM.concrete);
      b.box(ph * 2, wallH, 0.5, H.x, wallBase + wallH / 2, H.z + s * (ph + 0.25), PM.concrete);
    }
    // Retaining wing walls on three sides (open to the truck on the south).
    b.box(0.6, 1.5, ph * 2 + 2.6, H.x - ph - 0.8, hp + 0.75, H.z + 0.8, PM.concreteDark);
    b.box(0.6, 1.5, ph * 2 + 2.6, H.x + ph + 0.8, hp + 0.75, H.z + 0.8, PM.concreteDark);
    b.box(ph * 2 + 2.2, 2.2, 0.6, H.x, hp + 1.1, H.z + ph + 1.8, PM.concreteDark);
    // Tipping apron and the wheel stop the truck backs up to.
    const lip = H.z - ph;
    const stopZ = P.stance.z + 3.4;
    b.box(ph * 2 + 2.2, 0.25, lip - stopZ + 0.4, H.x, hp + 0.05, (lip + stopZ) / 2, PM.concrete);
    for (let i = 0; i < 6; i++) b.box(1.05, 0.7, 0.7, H.x - 2.6 + i * 1.04, hp + 0.35, stopZ, i % 2 ? PM.stripe : PM.rail);
    // Grizzly: heavy rails across the opening on two support beams.
    for (let i = -6; i <= 6; i++) b.box(0.14, 0.32, ph * 2, H.x + i * 0.38, hp - 0.22, H.z, PM.steelGrey);
    for (const s of [-0.9, 0.9]) b.box(ph * 2, 0.4, 0.3, H.x, hp - 0.55, H.z + s, PM.steelGrey);
    // Steel receiving hopper below the grizzly, tapering to the feeder.
    b.cyl(ph * Math.SQRT2 * 0.98, 0.8, 1.9, H.x, hp - P.pocketDepth + 0.6, H.z, PM.hopper, 4, 0, 0, true);
    // Dust-suppression spray bar along the back wall.
    b.member(v3(H.x - ph, hp + 2.3, H.z + ph + 1.4), v3(H.x + ph, hp + 2.3, H.z + ph + 1.4), 0.12, PM.steelGrey);
    for (let i = 0; i < 5; i++) b.box(0.12, 0.25, 0.12, H.x - ph + 0.4 + i * 1.1, hp + 2.15, H.z + ph + 1.3, PM.rail);
    // Operator cab on the east wing wall.
    const cab = v3(H.x + ph + 3.2, hp, H.z + 1.5);
    b.box(2.6, 2.6, 2.6, cab.x, hp + 1.3, cab.z, PM.clad);
    b.box(2.8, 0.2, 2.8, cab.x, hp + 2.7, cab.z, PM.roof);
    b.box(0.06, 1.0, 2.0, cab.x - 1.31, hp + 1.7, cab.z, PM.glass);
    b.box(2.0, 1.0, 0.06, cab.x, hp + 1.7, cab.z - 1.31, PM.glass);
    // Floodlight mast over the pocket.
    this.mast(b, H.x - ph - 3, H.z - 2, hp, 11);
    // Traffic light at the staging point tells trucks when the pocket is free.
    const sl = LAYOUT.stockNode;
    b.member(v3(sl.x - 2, hp, sl.z + 6.5), v3(sl.x - 2, hp + 3.6, sl.z + 6.5), 0.14, PM.steelGrey);
    b.box(0.45, 1.0, 0.35, sl.x - 2, hp + 3.9, sl.z + 6.5, PM.stripe);
    this.lightStop = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), this.stopMat);
    this.lightStop.position.set(sl.x - 2, hp + 4.15, sl.z + 6.3);
    this.lightGo = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), this.goMat);
    this.lightGo.position.set(sl.x - 2, hp + 3.7, sl.z + 6.3);

    // Coal level in the hopper, seen through the grizzly.
    this.hopperFill = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.2, 4), PM.coal);
    this.hopperFill.rotation.y = Math.PI / 4;
    this.hopperFill.position.set(H.x, this.hopperBottom, H.z);

    // ---------------------------------------------------------------- feeder belt (tunnel + gallery)
    const tail = v3(P.beltTail.x, hp - P.tailDepth, P.beltTail.z);
    const head = v3(P.beltHead.x, hb + P.headHeight, P.beltHead.z);
    this.feed = { a: tail, b: head };
    const len = tail.distanceTo(head);
    // Where the belt comes out of the ground: first point at least 1.2 m above the terrain.
    let portalS = len * 0.4;
    for (let s = 0; s < len; s += 0.5) {
      const p = along(this.feed, s);
      if (p.y > t.heightAt(p.x, p.z) + 1.2) {
        portalS = s;
        break;
      }
    }
    this.portalS = portalS;
    const portal = along(this.feed, portalS);
    const pg = t.heightAt(portal.x, portal.z);
    // Portal headwall with wing walls and a personnel door.
    b.box(5.2, portal.y - pg + 3.2, 1.0, portal.x, (pg + portal.y + 3.2) / 2 - 0.5, portal.z, PM.concrete);
    for (const s of [-1, 1]) b.box(0.6, 2.2, 4, portal.x + s * 2.9, pg + 0.6, portal.z - 1.6, PM.concreteDark);
    b.box(0.9, 2.0, 0.1, portal.x + 1.6, pg + 1.0, portal.z + 0.52, PM.steelGrey);
    // Tunnel vent fan near the pocket and an escapeway hatch half way along the tunnel.
    const vent = along(this.feed, portalS * 0.3);
    const vg = t.heightAt(vent.x + 4, vent.z);
    b.box(2.2, 1.2, 2.2, vent.x + 4, vg + 0.6, vent.z, PM.concrete);
    b.cyl(0.7, 0.7, 2.2, vent.x + 4, vg + 1.6, vent.z, PM.steelGrey, 14);
    b.cyl(0.85, 0.7, 0.3, vent.x + 4, vg + 2.8, vent.z, PM.steelGrey, 14);
    const hatch = along(this.feed, portalS * 0.65);
    const hg = t.heightAt(hatch.x - 3.5, hatch.z);
    b.box(1.8, 0.8, 1.8, hatch.x - 3.5, hg + 0.4, hatch.z, PM.concrete);
    b.box(1.3, 0.08, 1.3, hatch.x - 3.5, hg + 0.84, hatch.z, PM.rail);
    for (const s of [-0.6, 0.6]) b.member(v3(hatch.x - 3.5 + s, hg + 0.8, hatch.z - 0.6), v3(hatch.x - 3.5 + s, hg + 2.0, hatch.z - 0.6), 0.06, PM.rail);
    // Gravel corridor marking the buried tunnel (no heavy vehicles over it).
    for (let s = 2; s < portalS; s += 4) {
      const p = along(this.feed, s);
      b.box(0.25, 0.9, 0.25, p.x + 2.4, t.heightAt(p.x + 2.4, p.z) + 0.45, p.z, s % 8 < 4 ? PM.rail : PM.stripe);
      b.box(0.25, 0.9, 0.25, p.x - 2.4, t.heightAt(p.x - 2.4, p.z) + 0.45, p.z, s % 8 < 4 ? PM.rail : PM.stripe);
    }
    // Belt through the tunnel (mostly under grade, but the tail and portal stay visible).
    this.belt(b, this.feed, 0, portalS);
    this.gallery(b, this.feed, portalS, len);

    // ---------------------------------------------------------------- crusher house at the head
    const ch = v3(head.x, hb, head.z + 1.6);
    const chY = head.y - 2.5;
    b.box(7, 6, 5, ch.x, chY + 3, ch.z, PM.clad);
    b.box(7.4, 0.3, 5.4, ch.x, chY + 6.15, ch.z, PM.roof);
    b.box(7.2, 0.6, 5.2, ch.x, chY + 1.0, ch.z, PM.cladDark);
    for (const sx of [-3.2, 3.2]) for (const sz of [-2.2, 2.2]) b.member(v3(ch.x + sx, hb, ch.z + sz), v3(ch.x + sx, chY, ch.z + sz), 0.45, PM.steel);
    for (const sx of [-3.2, 3.2]) b.member(v3(ch.x + sx, hb + 0.5, ch.z - 2.2), v3(ch.x + sx, chY - 0.3, ch.z + 2.2), 0.2, PM.steel);
    b.box(5.5, 0.6, 0.06, ch.x, chY + 4.5, ch.z - 2.52, PM.glass);

    // ---------------------------------------------------------------- wash plant
    const B = P.building;
    const bw = 18;
    const bd = 13;
    const bh = 24;
    const bz = B.z + 1;
    b.box(bw + 0.6, 1.0, bd + 0.6, B.x, hb + 0.5, bz, PM.concrete);
    b.box(bw, bh, bd, B.x, hb + bh / 2, bz, PM.clad);
    // Wall ribs and floor bands give the cladding scale.
    for (let i = 0; i <= 18; i++) {
      const x = B.x - bw / 2 + i;
      b.box(0.12, bh, 0.1, x, hb + bh / 2, bz - bd / 2 - 0.05, PM.cladDark);
      b.box(0.12, bh, 0.1, x, hb + bh / 2, bz + bd / 2 + 0.05, PM.cladDark);
    }
    for (let i = 0; i <= 13; i++) {
      const z = bz - bd / 2 + i;
      b.box(0.1, bh, 0.12, B.x - bw / 2 - 0.05, hb + bh / 2, z, PM.cladDark);
      b.box(0.1, bh, 0.12, B.x + bw / 2 + 0.05, hb + bh / 2, z, PM.cladDark);
    }
    for (let f = 1; f <= 4; f++) {
      const y = hb + f * 5;
      b.box(bw + 0.3, 0.35, bd + 0.3, B.x, y, bz, PM.cladDark);
      // Window strips on every floor.
      b.box(bw - 3, 0.9, 0.08, B.x, y + 2.4, bz - bd / 2 - 0.13, PM.glass);
      b.box(bw - 3, 0.9, 0.08, B.x, y + 2.4, bz + bd / 2 + 0.13, PM.glass);
      b.box(0.08, 0.9, bd - 3, B.x - bw / 2 - 0.13, y + 2.4, bz, PM.glass);
    }
    // Roller doors at ground level.
    b.box(4.5, 4.5, 0.12, B.x - 4, hb + 2.25, bz + bd / 2 + 0.12, PM.cladDark);
    b.box(4.5, 4.5, 0.12, B.x + 4, hb + 2.25, bz - bd / 2 - 0.12, PM.cladDark);
    // Pitched roof, head house and roof vents.
    b.box(bw + 0.8, 0.4, bd + 0.8, B.x, hb + bh + 0.2, bz, PM.roof);
    b.box(bw + 0.8, 0.3, bd / 2 + 0.6, B.x, hb + bh + 0.75, bz - bd / 4, PM.roof, 0, 0.12);
    b.box(bw + 0.8, 0.3, bd / 2 + 0.6, B.x, hb + bh + 0.75, bz + bd / 4, PM.roof, 0, -0.12);
    b.box(7, 5, 6, B.x - 3, hb + bh + 2.5, bz - 1, PM.clad);
    b.box(7.4, 0.3, 6.4, B.x - 3, hb + bh + 5.1, bz - 1, PM.roof);
    for (let i = 0; i < 3; i++) b.cyl(0.6, 0.6, 1.6, B.x + 3 + i * 2.2, hb + bh + 1.6, bz + 2, PM.steelGrey, 12);
    // Roof handrail.
    this.rail(b, v3(B.x - bw / 2, hb + bh + 0.4, bz - bd / 2), v3(B.x + bw / 2, hb + bh + 0.4, bz - bd / 2));
    this.rail(b, v3(B.x - bw / 2, hb + bh + 0.4, bz + bd / 2), v3(B.x + bw / 2, hb + bh + 0.4, bz + bd / 2));

    // Open screen-house wing on the east: exposed frame, grating floors, screens and cyclones.
    const wx0 = B.x + bw / 2;
    const ww = 9;
    const wd = 11;
    const wh = 16;
    const wxc = wx0 + ww / 2;
    for (const sx of [0, ww / 2, ww]) for (const sz of [-wd / 2, 0, wd / 2]) b.member(v3(wx0 + sx, hb, bz + sz), v3(wx0 + sx, hb + wh, bz + sz), 0.4, PM.steel);
    for (let f = 1; f <= 3; f++) {
      const y = hb + f * (wh / 3);
      b.box(ww, 0.15, wd, wxc, y, bz, PM.steelGrey);
      for (const sz of [-wd / 2, wd / 2]) this.rail(b, v3(wx0, y, bz + sz), v3(wx0 + ww, y, bz + sz));
      this.rail(b, v3(wx0 + ww, y, bz - wd / 2), v3(wx0 + ww, y, bz + wd / 2));
      // X-bracing on the outer face of each storey.
      const y0 = y - wh / 3;
      b.member(v3(wx0 + ww, y0, bz - wd / 2), v3(wx0 + ww, y, bz), 0.18, PM.steel);
      b.member(v3(wx0 + ww, y0, bz), v3(wx0 + ww, y, bz - wd / 2), 0.18, PM.steel);
      b.member(v3(wx0 + ww, y0, bz), v3(wx0 + ww, y, bz + wd / 2), 0.18, PM.steel);
      b.member(v3(wx0 + ww, y0, bz + wd / 2), v3(wx0 + ww, y, bz), 0.18, PM.steel);
    }
    // Vibrating screens (inclined green decks) and dense-medium cyclones.
    for (const sz of [-2.6, 2.6]) {
      b.box(3.4, 1.2, 2.2, wxc, hb + wh / 3 + 1.3, bz + sz, PM.green, 0, 0, 0.18);
      b.cyl(0.55, 0.15, 2.2, wxc - 1.5, hb + (2 * wh) / 3 + 1.6, bz + sz, PM.steelGrey, 12);
      b.cyl(0.55, 0.55, 0.8, wxc - 1.5, hb + (2 * wh) / 3 + 3.1, bz + sz, PM.steelGrey, 12);
    }
    b.box(ww + 0.6, 0.35, wd + 0.6, wxc, hb + wh + 0.2, bz, PM.roof);

    // Stair tower on the west face.
    const sx0 = B.x - bw / 2 - 2.2;
    for (const dx of [-1.4, 1.4]) for (const dz of [-2.4, 2.4]) b.member(v3(sx0 + dx, hb, bz + dz), v3(sx0 + dx, hb + bh, bz + dz), 0.22, PM.steel);
    for (let f = 0; f < 8; f++) {
      const y0 = hb + f * (bh / 8);
      const y1 = y0 + bh / 8;
      const dir = f % 2 ? 1 : -1;
      b.box(1.2, 0.15, 1.2, sx0 + 0.7 * dir * -1, y1, bz + 2.4 * dir, PM.steelGrey);
      b.member(v3(sx0 - 0.7 * dir, y0, bz - 1.8 * dir), v3(sx0 - 0.7 * dir, y1, bz + 1.8 * dir), 0.5, PM.steelGrey);
      b.member(v3(sx0 - 0.7 * dir - 0.6, y0 + 1, bz - 1.8 * dir), v3(sx0 - 0.7 * dir - 0.6, y1 + 1, bz + 1.8 * dir), 0.05, PM.rail);
    }

    // ---------------------------------------------------------------- product stacker and stockpile
    const pile = P.productPile;
    const pileY = t.heightAt(pile.x, pile.z);
    this.pileY = pileY;
    const pileTop = Math.max(hb + 13, pileY + 12);
    this.stacker = { a: v3(wxc, hb + wh - 1, bz + wd / 2), b: v3(pile.x, pileTop, pile.z) };
    this.gallery(b, this.stacker, 0, this.stacker.a.distanceTo(this.stacker.b));
    // Stacking tube under the head pulley.
    b.cyl(1.4, 1.4, pileTop - pileY, pile.x, pileY + (pileTop - pileY) / 2, pile.z, PM.concreteDark, 12, 0, 0, true);
    for (let y = pileY + 2; y < pileTop - 1; y += 2.2) b.cyl(1.55, 1.55, 0.3, pile.x, y, pile.z, PM.concrete, 12);
    this.productPile = new THREE.Mesh(new THREE.ConeGeometry(1, 0.75, 24, 1, true), PM.coal);
    this.productPile.position.set(pile.x, pileY, pile.z);
    this.productPile.receiveShadow = true;
    this.productPile.castShadow = true;

    // ---------------------------------------------------------------- refuse bin and conveyor
    const rp = P.rejectPile;
    const rbY = hb + 6;
    b.box(4, 3.5, 4, rp.x, rbY + 1.75, rp.z, PM.rust);
    b.cyl(2.8, 0.6, 2.2, rp.x, rbY - 1.1, rp.z, PM.rust, 4);
    for (const dx of [-1.8, 1.8]) for (const dz of [-1.8, 1.8]) b.member(v3(rp.x + dx, hb, rp.z + dz), v3(rp.x + dx, rbY + 0.5, rp.z + dz), 0.3, PM.steel);
    const refuseRun: Run = { a: v3(B.x - bw / 2, hb + 13, bz - 3), b: v3(rp.x, rbY + 3.8, rp.z) };
    this.gallery(b, refuseRun, 0, refuseRun.a.distanceTo(refuseRun.b));
    this.refusePile = new THREE.Mesh(new THREE.ConeGeometry(1, 0.6, 18, 1, true), PM.refuse);
    this.refusePile.position.set(rp.x - 4.5, hb, rp.z);
    this.refusePile.receiveShadow = true;

    // ---------------------------------------------------------------- thickener
    const th = P.thickener;
    const ty = t.heightAt(th.x, th.z);
    b.cyl(6.2, 6.2, 3, th.x, ty + 1.5, th.z, PM.concrete, 36, 0, 0, true);
    b.cyl(6.6, 6.6, 0.3, th.x, ty + 3.05, th.z, PM.concreteDark, 36, 0, 0, true);
    b.cyl(1, 1, 3.8, th.x, ty + 1.9, th.z, PM.concrete, 16);
    const water = new THREE.Mesh(new THREE.CircleGeometry(6.05, 36), PM.water);
    water.rotation.x = -Math.PI / 2;
    water.position.set(th.x, ty + 2.6, th.z);
    water.receiveShadow = true;
    // Rotating rake bridge with its drive on the centre column.
    const rk = new Batch();
    rk.member(v3(-6.1, 0, 0), v3(6.1, 0, 0), 0.5, PM.steel);
    for (const s of [-1, 1]) {
      rk.member(v3(-6.1, 0, s * 0.5), v3(6.1, 0, s * 0.5), 0.08, PM.rail);
      rk.member(v3(-6.1, 0.9, s * 0.5), v3(6.1, 0.9, s * 0.5), 0.06, PM.rail);
    }
    rk.box(1.6, 1.2, 1.6, 0, 0.7, 0, PM.green);
    this.rake = rk.build();
    this.rake.position.set(th.x, ty + 3.5, th.z);
    // Launder from the plant to the thickener.
    b.member(v3(B.x + bw / 2 - 2, hb + 4, bz - bd / 2), v3(th.x - 1, ty + 3.6, th.z), 0.6, PM.steelGrey);

    // ---------------------------------------------------------------- substation, office, lights
    b.box(4, 2.4, 3, B.x - 10, hb + 1.2, bz + 10, PM.steelGrey);
    for (let i = 0; i < 3; i++) b.cyl(0.25, 0.25, 1.2, B.x - 11.2 + i * 1.2, hb + 3, bz + 10, PM.concreteDark, 8);
    b.box(9, 3, 3.2, B.x + 3, hb + 1.7, bz + 11, PM.clad);
    b.box(9.4, 0.25, 3.6, B.x + 3, hb + 3.3, bz + 11, PM.roof);
    b.box(6, 0.8, 0.06, B.x + 3, hb + 2, bz + 9.37, PM.glass);
    this.mast(b, B.x - bw / 2 - 6, bz - bd / 2 - 4, hb, 14);
    this.mast(b, pile.x - 10, pile.z - 6, t.heightAt(pile.x - 10, pile.z - 6), 14);

    this.hi = b.build();
    // Far LOD: the same footprint and silhouettes as a dozen boxes and cylinders.
    const lo = new Batch();
    lo.box(ph * 2 + 3, 1.6, ph * 2 + 3, H.x, hp + 0.3, H.z + 0.8, PM.concreteDark);
    lo.member(along(this.feed, portalS), head, 1.6, PM.steel);
    this.belt(lo, this.feed, 0, len);
    lo.box(5.2, 3, 1, portal.x, pg + 1.5, portal.z, PM.concrete);
    lo.box(7, 6, 5, ch.x, chY + 3, ch.z, PM.clad);
    lo.box(bw, bh, bd, B.x, hb + bh / 2, bz, PM.clad);
    lo.box(bw + 0.8, 0.6, bd + 0.8, B.x, hb + bh + 0.3, bz, PM.roof);
    lo.box(7, 5, 6, B.x - 3, hb + bh + 2.5, bz - 1, PM.clad);
    lo.box(ww, wh, wd, wxc, hb + wh / 2, bz, PM.steel);
    lo.member(this.stacker.a, this.stacker.b, 1.4, PM.steel);
    this.belt(lo, this.stacker, 0, this.stacker.a.distanceTo(this.stacker.b));
    lo.cyl(1.4, 1.4, pileTop - pileY, pile.x, pileY + (pileTop - pileY) / 2, pile.z, PM.concreteDark, 8);
    lo.member(refuseRun.a, refuseRun.b, 1.2, PM.steel);
    this.belt(lo, refuseRun, 0, refuseRun.a.distanceTo(refuseRun.b));
    lo.box(4, 6, 4, rp.x, hb + 3, rp.z, PM.rust);
    lo.cyl(6.4, 6.4, 3.1, th.x, ty + 1.55, th.z, PM.concrete, 16);
    this.lo = lo.build();
    for (const m of this.lo.children) m.castShadow = false;
    this.group.add(this.rake, water, this.hopperFill, this.productPile, this.refusePile, this.lightGo, this.lightStop);

    // Coal lumps riding the feed and stacker belts.
    const lump = new THREE.DodecahedronGeometry(0.32, 0);
    this.feedLumps = new THREE.InstancedMesh(lump, PM.coal, 160);
    this.productLumps = new THREE.InstancedMesh(lump, PM.coal, 60);
    for (const im of [this.feedLumps, this.productLumps]) {
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = false;
      this.group.add(im);
    }
  }

  /** Open conveyor gallery from s0 to s1 along a run: belt, idlers, walkway with rails and trestles. */
  private gallery(b: Batch, r: Run, s0: number, s1: number): void {
    const t = this.world.terrain;
    const a = along(r, s0);
    const e = along(r, s1);
    const dir = e.clone().sub(a).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    const off = (p: V3, sx: number, sy: number) => p.clone().addScaledVector(side, sx).add(v3(0, sy, 0));
    // Stringers, belt and walkway.
    for (const s of [-0.7, 0.7]) b.member(off(a, s, -0.25), off(e, s, -0.25), 0.18, PM.steel);
    this.belt(b, r, s0, s1);
    b.member(off(a, 1.5, -0.45), off(e, 1.5, -0.45), 0.08, PM.steelGrey);
    const walk = new THREE.Vector3();
    const n = Math.max(1, Math.floor(a.distanceTo(e) / 0.9));
    for (let i = 0; i <= n; i++) {
      walk.lerpVectors(a, e, i / n);
      if (i % 2 === 0) b.member(off(walk, -0.75, -0.12), off(walk, 0.75, -0.12), 0.1, PM.steelGrey);
    }
    b.member(off(a, 1.5, -0.4), off(e, 1.5, -0.4), 0.9, PM.steelGrey);
    b.member(off(a, 2.0, 0.65), off(e, 2.0, 0.65), 0.05, PM.rail);
    b.member(off(a, 2.0, 0.15), off(e, 2.0, 0.15), 0.04, PM.rail);
    // Trestles every ~8 m where the gallery is above ground.
    const len = a.distanceTo(e);
    for (let s = 2; s < len - 1; s += 8) {
      const p = a.clone().addScaledVector(dir, s);
      const g = t.heightAt(p.x, p.z);
      if (p.y - g < 1.2) continue;
      for (const sx of [-1.2, 2.1]) b.member(off(v3(p.x, g, p.z), sx, 0), off(p, sx, -0.4), 0.28, PM.steel);
      b.member(off(v3(p.x, g, p.z), -1.2, 0.5), off(p, 2.1, -0.6), 0.12, PM.steel);
      b.member(off(p, -1.2, -0.45), off(p, 2.1, -0.45), 0.22, PM.steel);
      b.box(1.0, 0.5, 1.0, ...off(v3(p.x, g + 0.15, p.z), -1.2, 0).toArray(), PM.concrete);
      b.box(1.0, 0.5, 1.0, ...off(v3(p.x, g + 0.15, p.z), 2.1, 0).toArray(), PM.concrete);
    }
  }

  /**
   * Rubber belt on a run from s0 to s1: a 1 m wide carrying (top) run on the stringers, a narrower
   * return run hanging beneath, and drum pulleys at both ends of the section.
   */
  private belt(b: Batch, r: Run, s0: number, s1: number): void {
    const a = along(r, s0);
    const e = along(r, s1);
    const dir = e.clone().sub(a);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    b.slab(a, e, side, 1.0, 0.1, -0.05, PM.belt); // top run, surface at the run line
    b.slab(a, e, side, 0.8, 0.06, -0.6, PM.belt); // return run
    for (const p of [a, e]) {
      b.drum(0.22, 1.1, p.clone().add(v3(0, -0.05, 0)), side, PM.steelGrey);
      b.drum(0.16, 1.1, p.clone().add(v3(0, -0.6, 0)), side, PM.steelGrey);
    }
  }

  private rail(b: Batch, p: V3, q: V3): void {
    b.member(p.clone().setY(p.y + 1.05), q.clone().setY(q.y + 1.05), 0.05, PM.rail);
    b.member(p.clone().setY(p.y + 0.55), q.clone().setY(q.y + 0.55), 0.04, PM.rail);
    const n = Math.max(1, Math.round(p.distanceTo(q) / 1.8));
    for (let i = 0; i <= n; i++) {
      const s = p.clone().lerp(q, i / n);
      b.member(s, s.clone().setY(s.y + 1.05), 0.05, PM.rail);
    }
  }

  private mast(b: Batch, x: number, z: number, y: number, h: number): void {
    b.cyl(0.12, 0.2, h, x, y + h / 2, z, PM.steelGrey, 8);
    b.box(2.2, 0.15, 0.3, x, y + h, z, PM.steelGrey);
    for (const dx of [-0.8, 0, 0.8]) b.box(0.55, 0.4, 0.4, x + dx, y + h + 0.3, z, PM.lamp);
  }

  /** Per-frame update from simulation state. `night` is 0 (day) to 1 (dark). */
  update(dt: number, night: number): void {
    const w = this.world;
    const p = w.plant;
    const P = LAYOUT.plant;
    // Hopper fill: a coal surface rising inside the tapering hopper.
    const f = Math.min(1, p.hopperT / PLANT.hopperCapT);
    const y = this.hopperBottom + 0.3 + f * (this.hopperTop - 0.35 - this.hopperBottom);
    const k = (y - this.hopperBottom) / (this.hopperTop - this.hopperBottom);
    const half = 0.6 + k * (P.pocketHalf * 0.95 - 0.6);
    this.hopperFill.visible = p.hopperT > 0.2;
    this.hopperFill.position.y = y;
    this.hopperFill.scale.set(half * Math.SQRT2, 1, half * Math.SQRT2);

    // Feed belt: one lump per parcel once it is out of the tunnel.
    const scaleBelt = this.feed.a.distanceTo(this.feed.b) / PLANT.beltLength;
    let n = 0;
    const s = new THREE.Vector3();
    for (const parcel of p.belt) {
      if (n >= 160) break;
      if (parcel.s * scaleBelt < this.portalS + 0.6) continue; // still in the tunnel
      const pos = along(this.feed, parcel.s * scaleBelt);
      const sc = Math.min(1.5, 0.6 + Math.cbrt(parcel.t) * 0.9);
      this.tmpQ.setFromAxisAngle(UP, parcel.s * 2.3);
      this.tmpM.compose(pos.setY(pos.y + 0.15), this.tmpQ, s.set(sc, sc * 0.7, sc));
      this.feedLumps.setMatrixAt(n++, this.tmpM);
    }
    this.feedLumps.count = n;
    this.feedLumps.instanceMatrix.needsUpdate = true;

    // Product belt runs while the plant is processing.
    const running = p.circuitT > 0.01;
    const sl = this.stacker.a.distanceTo(this.stacker.b);
    if (running) this.stackPhase = (this.stackPhase + dt * PLANT.beltSpeed) % 1.2;
    let m = 0;
    if (running)
      for (let d = this.stackPhase; d < sl && m < 60; d += 1.2) {
        const pos = along(this.stacker, d);
        this.tmpM.compose(pos.setY(pos.y + 0.12), this.tmpQ.setFromAxisAngle(UP, d), s.set(0.8, 0.55, 0.8));
        this.productLumps.setMatrixAt(m++, this.tmpM);
      }
    this.productLumps.count = m;
    this.productLumps.instanceMatrix.needsUpdate = true;

    // Piles grow with tonnage (bulk density ~0.85 t/m3, ~37 degree repose), capped for the pad.
    const coneR = (tons: number, hk: number, max: number) => Math.min(max, Math.cbrt((3 * (tons / 0.85)) / (Math.PI * hk)));
    const pr = Math.max(1.2, coneR(p.productT, 0.75, 8.5));
    this.productPile.scale.set(pr, pr, pr);
    this.productPile.position.y = this.pileY + pr * 0.375 - 0.1;
    this.productPile.visible = p.productT > 0.5;
    const rr = Math.max(1, coneR(p.rejectT, 0.6, 6));
    this.refusePile.scale.set(rr, rr, rr);
    this.refusePile.position.y = this.plantY + rr * 0.3 - 0.1;
    this.refusePile.visible = p.rejectT > 0.3;

    this.rake.rotation.y += dt * 0.05;

    // Pocket traffic light: green when no truck is on the pocket and the hopper can take a load.
    const busy = w.vehicles.some((v) => {
      const st = (v.ai as TruckAI | null)?.state;
      return v.spec.hauler && (st === "toHopper" || (st === "dumping" && Math.hypot(v.x - P.stance.x, v.z - P.stance.z) < 5));
    });
    const go = !busy && PLANT.hopperCapT - p.hopperT > 30;
    this.goMat.emissiveIntensity = go ? 2.2 : 0.05;
    this.stopMat.emissiveIntensity = go ? 0.05 : 2.2;

    // Night lighting.
    PM.glass.emissiveIntensity = night * 0.9;
    PM.lamp.emissiveIntensity = night * 3;
  }
}
