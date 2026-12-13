import * as THREE from "three/webgpu";
import type { Kit, V3, Axis } from "./kit";
import { M } from "./materials";

/**
 * Close-up ("ultra") detail parts shared by the machine models: bolts, hoses, grilles, hinges,
 * tread-plate steps, light housings, cab interiors and so on. Everything here is only called
 * for close-up kits (`k.ultra`), so it may be generous with triangles.
 */

type Mat = THREE.Material;

/** Face direction for flat details: which axis the surface faces along, and the sign. */
export interface Face {
  axis: Axis;
  sign: 1 | -1;
}
const off = (p: V3, f: Face, d: number): V3 => {
  const q: V3 = [p[0], p[1], p[2]];
  q[f.axis === "x" ? 0 : f.axis === "y" ? 1 : 2] += f.sign * d;
  return q;
};
/** Size triple for a thin plate lying on face `f`, `a` x `b` in the face plane, `t` thick. */
const plateSize = (f: Face, a: number, b: number, t: number): V3 => (f.axis === "x" ? [t, b, a] : f.axis === "y" ? [a, t, b] : [a, b, t]);

/** A rectangle of bolt heads on a face (corners and edges of a cover plate). */
export function boltFrame(k: Kit, c: V3, f: Face, a: number, b: number, na: number, nb: number, r = 0.022, mat: Mat = M.steel): void {
  const p = off(c, f, r * 0.3);
  const pt = (u: number, v: number): V3 => {
    if (f.axis === "x") return [p[0], p[1] + v, p[2] + u];
    if (f.axis === "y") return [p[0] + u, p[1], p[2] + v];
    return [p[0] + u, p[1] + v, p[2]];
  };
  for (let i = 0; i < na; i++) {
    const u = (i / (na - 1) - 0.5) * a;
    for (const v of [-b / 2, b / 2]) k.bolt(...pt(u, v), f.axis, r, mat);
  }
  for (let j = 1; j < nb - 1; j++) {
    const v = (j / (nb - 1) - 0.5) * b;
    for (const u of [-a / 2, a / 2]) k.bolt(...pt(u, v), f.axis, r, mat);
  }
}

/** Bolted cover/access panel: a thin raised plate with bolts round its edge. */
export function coverPlate(k: Kit, c: V3, f: Face, a: number, b: number, mat: Mat, boltMat: Mat = M.steel): void {
  const s = plateSize(f, a, b, 0.025);
  const p = off(c, f, 0.012);
  k.box(s[0], s[1], s[2], mat, p[0], p[1], p[2]);
  boltFrame(k, off(c, f, 0.025), f, a - 0.06, b - 0.06, Math.max(2, Math.round(a / 0.25)), Math.max(2, Math.round(b / 0.25)), 0.018, boltMat);
}

/** Hinged access door: inset seam, two hinges, a latch handle and a lock. */
export function accessDoor(k: Kit, c: V3, f: Face, a: number, b: number, mat: Mat): void {
  const s = plateSize(f, a, b, 0.02);
  const p = off(c, f, 0.006);
  k.box(s[0], s[1], s[2], mat, p[0], p[1], p[2]);
  // Dark seam around the door edge.
  const e = 0.018;
  const seams: [number, number, number, number][] = [[0, b / 2, a, e], [0, -b / 2, a, e], [a / 2, 0, e, b], [-a / 2, 0, e, b]];
  for (const [u, v, su, sv] of seams) {
    const ss = plateSize(f, su, sv, 0.012);
    const q = f.axis === "x" ? off([c[0], c[1] + v, c[2] + u], f, 0.012) : f.axis === "y" ? off([c[0] + u, c[1], c[2] + v], f, 0.012) : off([c[0] + u, c[1] + v, c[2]], f, 0.012);
    k.box(ss[0], ss[1], ss[2], M.dark, q[0], q[1], q[2]);
  }
  // Hinges on one side, latch on the other.
  for (const v of [-b * 0.32, b * 0.32]) {
    const q: V3 = f.axis === "x" ? [c[0], c[1] + v, c[2] - a / 2 + 0.04] : f.axis === "y" ? [c[0] - a / 2 + 0.04, c[1], c[2] + v] : [c[0] - a / 2 + 0.04, c[1] + v, c[2]];
    const h = off(q, f, 0.03);
    k.cyl(0.018, 0.018, 0.12, M.steel, h[0], h[1], h[2], f.axis === "y" ? "z" : "y", 8);
    const hs = plateSize(f, 0.07, 0.09, 0.012);
    const hp = off(q, f, 0.02);
    k.box(hs[0], hs[1], hs[2], M.steel, hp[0] + (f.axis === "x" ? 0 : 0.04), hp[1], hp[2] + (f.axis === "x" ? 0.04 : 0));
  }
  const lq: V3 = f.axis === "x" ? [c[0], c[1], c[2] + a / 2 - 0.08] : f.axis === "y" ? [c[0] + a / 2 - 0.08, c[1], c[2]] : [c[0] + a / 2 - 0.08, c[1], c[2]];
  const ls = plateSize(f, 0.05, 0.16, 0.03);
  const lp = off(lq, f, 0.03);
  k.box(ls[0], ls[1], ls[2], M.dark, lp[0], lp[1], lp[2]);
  const kp = off([lq[0], lq[1] - 0.12, lq[2]], f, 0.025);
  k.cyl(0.014, 0.014, 0.03, M.chrome, kp[0], kp[1], kp[2], f.axis, 10);
}

/** Louvred/grille panel: frame, horizontal bars and a mesh of vertical wires behind. */
export function grille(k: Kit, c: V3, f: Face, a: number, b: number, mat: Mat = M.dark, bars = 0): void {
  const nb = bars || Math.max(4, Math.round(b / 0.07));
  const frame = 0.04;
  for (const [u, v, su, sv] of [[0, b / 2, a + frame, frame], [0, -b / 2, a + frame, frame], [a / 2, 0, frame, b], [-a / 2, 0, frame, b]] as const) {
    const ss = plateSize(f, su, sv, 0.05);
    const q = f.axis === "x" ? [c[0], c[1] + v, c[2] + u] : f.axis === "y" ? [c[0] + u, c[1], c[2] + v] : [c[0] + u, c[1] + v, c[2]];
    const p = off(q as V3, f, 0.02);
    k.box(ss[0], ss[1], ss[2], mat, p[0], p[1], p[2]);
  }
  for (let i = 0; i < nb; i++) {
    const v = ((i + 0.5) / nb - 0.5) * b;
    const ss = plateSize(f, a, 0.022, 0.04);
    const q: V3 = f.axis === "x" ? [c[0], c[1] + v, c[2]] : f.axis === "y" ? [c[0], c[1], c[2] + v] : [c[0], c[1] + v, c[2]];
    const p = off(q, f, 0.012);
    // Louvres are angled down a little.
    const rx = f.axis === "z" ? 0.5 * f.sign : 0;
    const rz = f.axis === "x" ? -0.5 * f.sign : 0;
    k.box(ss[0], ss[1], ss[2], mat, p[0], p[1], p[2], rx, 0, rz);
  }
  const nw = Math.max(3, Math.round(a / 0.12));
  for (let i = 0; i < nw; i++) {
    const u = ((i + 0.5) / nw - 0.5) * a;
    const ss = plateSize(f, 0.012, b, 0.012);
    const q: V3 = f.axis === "x" ? [c[0], c[1], c[2] + u] : f.axis === "y" ? [c[0] + u, c[1], c[2]] : [c[0] + u, c[1], c[2]];
    const p = off(q, f, -0.004);
    k.box(ss[0], ss[1], ss[2], M.steel, p[0], p[1], p[2]);
  }
}

/** Raised weld/panel seam strip from `a` to `b`. */
export function seam(k: Kit, a: V3, b: V3, mat: Mat = M.dark, t = 0.018): void {
  k.beam(a, b, t, t, mat);
}

/** Bolted wear plate (darker, worn steel) with countersunk bolt heads. */
export function wearPlate(k: Kit, c: V3, f: Face, a: number, b: number): void {
  const s = plateSize(f, a, b, 0.03);
  const p = off(c, f, 0.015);
  k.box(s[0], s[1], s[2], M.wear, p[0], p[1], p[2]);
  boltFrame(k, off(c, f, 0.03), f, a - 0.08, b - 0.08, Math.max(2, Math.round(a / 0.3)), 2, 0.02, M.dark);
}

/** Tread-plate step with raised diamond studs. */
export function treadStep(k: Kit, x: number, y: number, z: number, w: number, d: number, mat: Mat = M.steel): void {
  k.box(w, 0.03, d, mat, x, y, z);
  k.box(w, 0.08, 0.025, mat, x, y - 0.04, z + d / 2);
  const nx = Math.max(2, Math.round(w / 0.07));
  const nz = Math.max(2, Math.round(d / 0.07));
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const sx = x + ((i + 0.5) / nx - 0.5) * w;
      const sz = z + ((j + 0.5) / nz - 0.5) * d;
      k.box(0.035, 0.008, 0.012, mat, sx, y + 0.018, sz, 0, (i + j) % 2 ? 0.8 : -0.8, 0);
    }
}

/** Steel ladder with box stringers, tread-plate rungs and hand loops at the top. */
export function ladderUltra(k: Kit, x: number, y0: number, y1: number, z0: number, z1: number, w: number): void {
  for (const s of [-1, 1]) k.beam([x + (s * w) / 2, y0, z0], [x + (s * w) / 2, y1, z1], 0.04, 0.07, M.steel);
  const n = Math.max(3, Math.round((y1 - y0) / 0.3));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    treadStep(k, x, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, w - 0.04, 0.1);
  }
  for (const s of [-1, 1]) k.hose([[x + (s * w) / 2, y1 - 0.1, z1], [x + (s * w) / 2, y1 + 0.45, z1 - 0.05], [x + (s * w) / 2, y1 + 0.7, z1 - 0.2]], 0.02, M.yellow, 6);
}

/** Work light: housing with a reflector bowl, lens, bezel, mounting bracket and cable. */
export function workLight(k: Kit, x: number, y: number, z: number, size: number, dir: 1 | -1 = 1, lens: Mat = M.lens): void {
  const r = size * 0.5;
  k.lathe([[0, -r * 0.7], [r * 0.6, -r * 0.65], [r * 0.95, -r * 0.3], [r, r * 0.2], [r * 1.05, r * 0.3], [r * 0.9, r * 0.32]], M.dark, 18, "z", x, y, z);
  k.cyl(r * 0.88, r * 0.88, 0.012, lens, x, y, z + dir * r * 0.3, "z", 18);
  k.add(new THREE.TorusGeometry(r * 0.93, r * 0.07, 6, 20), M.chrome, x, y, z + dir * r * 0.31);
  k.cyl(r * 0.18, r * 0.18, 0.02, M.chrome, x, y, z + dir * r * 0.33, "z", 8);
  k.box(r * 0.25, r * 1.1, r * 0.25, M.dark, x, y - r * 1.0, z - dir * r * 0.2);
  k.bolt(x + r * 0.2, y - r * 0.7, z - dir * r * 0.2, "x", r * 0.12, M.steel);
  k.hose([[x, y - r * 0.3, z - dir * r * 0.7], [x, y - r * 0.9, z - dir * r * 1.0], [x + r * 0.2, y - r * 1.6, z - dir * r * 0.8]], 0.008, M.rubber, 4);
}

/** Rectangular road lamp cluster: housing, three lenses, reflector and bolts. */
export function lampCluster(k: Kit, x: number, y: number, z: number, size: number, dir: 1 | -1, main: Mat): void {
  const w = size * 1.4;
  k.rbox(w, size * 0.9, 0.08, M.dark, x, y, z, 0.02);
  const lz = z + dir * 0.045;
  for (const [u, m] of [[-w * 0.3, main], [0, M.amber], [w * 0.3, main]] as const) {
    k.cyl(size * 0.2, size * 0.2, 0.02, m, x + u, y + size * 0.1, lz, "z", 14);
    k.add(new THREE.TorusGeometry(size * 0.21, 0.008, 4, 14), M.chrome, x + u, y + size * 0.1, lz + dir * 0.01);
  }
  k.box(w * 0.8, size * 0.14, 0.015, M.reflector, x, y - size * 0.28, lz);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) k.bolt(x + sx * (w / 2 - 0.03), y + sy * (size * 0.45 - 0.03), lz, "z", 0.012, M.steel);
}

/** Rotating beacon on a base plate with a protective cage. */
export function beacon(k: Kit, x: number, y: number, z: number, s = 1): void {
  k.cyl(0.1 * s, 0.11 * s, 0.03 * s, M.dark, x, y + 0.015 * s, z, "y", 16);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    k.bolt(x + Math.cos(a) * 0.09 * s, y + 0.035 * s, z + Math.sin(a) * 0.09 * s, "y", 0.01 * s, M.steel);
  }
  k.cyl(0.075 * s, 0.08 * s, 0.05 * s, M.dark, x, y + 0.055 * s, z, "y", 16);
  k.lathe([[0.065 * s, 0], [0.068 * s, 0.08 * s], [0.06 * s, 0.13 * s], [0.035 * s, 0.155 * s], [0, 0.16 * s]], M.amber, 16, "y", x, y + 0.08 * s, z);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    k.hose([[x + Math.cos(a) * 0.085 * s, y + 0.06 * s, z + Math.sin(a) * 0.085 * s], [x + Math.cos(a) * 0.09 * s, y + 0.18 * s, z + Math.sin(a) * 0.09 * s], [x, y + 0.27 * s, z]], 0.006 * s, M.dark, 4);
  }
  k.add(new THREE.TorusGeometry(0.087 * s, 0.006 * s, 4, 16).rotateX(Math.PI / 2), M.dark, x, y + 0.14 * s, z);
}

/** Exhaust stack trimmings: clamp bands, flex section, perforated heat shield, rain cap. */
export function exhaustDetail(k: Kit, x: number, y: number, z: number, h: number, r: number): void {
  for (let i = 0; i < 6; i++) k.add(new THREE.TorusGeometry(r * 1.03, r * 0.1, 6, 18).rotateX(Math.PI / 2), M.steel, x, y + h * 0.06 + i * r * 0.28, z);
  for (const t of [0.55, 0.85]) k.add(new THREE.TorusGeometry(r * 1.08, r * 0.12, 6, 18).rotateX(Math.PI / 2), M.chrome, x, y + h * t, z);
  // Shield slots and stand-off brackets.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    k.box(0.012, h * 0.22, 0.03, M.dark, x + Math.cos(a) * r * 1.52, y + h * 0.3, z + Math.sin(a) * r * 1.52, 0, -a, 0);
  }
  // Hinged rain flap on top.
  k.cyl(r * 1.15, r * 1.15, 0.012, M.dark, x - r * 0.3, y + h + 0.08, z, "y", 18);
  k.cyl(0.015, 0.015, r * 2.4, M.steel, x - r * 1.1, y + h + 0.06, z, "z", 6);
  k.box(0.04, 0.2, 0.08, M.steel, x - r * 1.25, y + h - 0.05, z);
}

/** Cab interior and exterior trim for close-up cabs. Same frame as `cabin()` in models.ts. */
export function cabinDetail(k: Kit, w: number, h: number, l: number, body: Mat, ox: number, oy: number, oz: number): void {
  const lower = h * 0.42;
  const gh = h - lower - 0.06;
  const top = oy + lower + gh;
  const fy = oy + lower * 0.55;
  // Floor, operator seat with base, suspension, cushion, backrest, headrest and armrests.
  k.box(w - 0.12, 0.04, l - 0.12, M.rubber, ox, fy, oz);
  const sz = oz - l * 0.12;
  k.box(0.32, 0.2, 0.32, M.dark, ox, fy + 0.12, sz);
  k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 12, 4), M.rubber, ox, fy + 0.28, sz);
  k.rbox(0.48, 0.1, 0.46, M.seat, ox, fy + 0.38, sz + 0.02, 0.04);
  k.rbox(0.46, 0.55, 0.1, M.seat, ox, fy + 0.68, sz - 0.2, 0.04, -0.15);
  k.rbox(0.28, 0.14, 0.08, M.seat, ox, fy + 1.02, sz - 0.25, 0.03);
  for (const s of [-1, 1]) {
    k.rbox(0.07, 0.06, 0.32, M.seat, ox + s * 0.29, fy + 0.55, sz + 0.02, 0.02);
    // Joystick consoles with grips and buttons.
    k.rbox(0.12, 0.14, 0.4, M.interior, ox + s * 0.29, fy + 0.45, sz + 0.03, 0.02);
    k.cyl(0.02, 0.025, 0.16, M.dark, ox + s * 0.29, fy + 0.6, sz + 0.15, "y", 10);
    k.sphere(0.035, M.dark, ox + s * 0.29, fy + 0.7, sz + 0.15, 10, 1.4);
    k.bolt(ox + s * 0.29, fy + 0.745, sz + 0.15, "y", 0.008, M.red);
  }
  // Steering column, wheel, pedals, dash with screen and switches.
  const dz = oz + l / 2 - 0.22;
  k.rbox(w - 0.2, 0.22, 0.25, M.interior, ox, oy + lower - 0.02, dz + 0.06, 0.03);
  k.tube([ox, fy + 0.15, dz], [ox, fy + 0.62, dz - 0.12], 0.035, M.dark, 10);
  k.add(new THREE.TorusGeometry(0.15, 0.015, 6, 24).rotateX(Math.PI / 2 - 0.5), M.dark, ox, fy + 0.66, dz - 0.15);
  for (let i = 0; i < 3; i++) k.box(0.01, 0.01, 0.15, M.dark, ox, fy + 0.66, dz - 0.15, 0.5, (i / 3) * Math.PI * 2, 0);
  for (const s of [-1, 1]) k.box(0.08, 0.02, 0.14, M.steel, ox + s * 0.12, fy + 0.05, dz - 0.02, -0.5, 0, 0);
  k.rbox(0.22, 0.14, 0.03, M.dark, ox + w * 0.25, oy + lower + 0.18, dz - 0.04, 0.01, -0.3);
  k.box(0.18, 0.1, 0.005, M.screen, ox + w * 0.25, oy + lower + 0.18, dz - 0.055, -0.3);
  for (let i = 0; i < 6; i++) k.box(0.025, 0.012, 0.025, i % 2 ? M.red : M.white, ox - w * 0.3 + i * 0.05, oy + lower + 0.1, dz + 0.02);
  // Window seals, ROPS pillar ribs, door, hinges, handle, grab rails.
  const glzY = oy + lower + gh / 2;
  for (const sx of [-1, 1]) {
    k.box(0.02, 0.02, l - 0.1, M.rubber, ox + sx * (w / 2 - 0.005), oy + lower + 0.02, oz);
    k.box(0.02, 0.02, l - 0.1, M.rubber, ox + sx * (w / 2 - 0.005), top - 0.02, oz);
    for (const sz2 of [-1, 1]) k.box(0.1, gh, 0.03, M.dark, ox + sx * (w / 2 - 0.05), glzY, oz + sz2 * (l / 2 - 0.09));
  }
  for (const sz2 of [-1, 1]) {
    k.box(w - 0.1, 0.02, 0.02, M.rubber, ox, oy + lower + 0.02, oz + sz2 * (l / 2 - 0.005));
    k.box(w - 0.1, 0.02, 0.02, M.rubber, ox, top - 0.02, oz + sz2 * (l / 2 - 0.005));
  }
  const doorX = ox - w / 2 - 0.012;
  for (const t of [0.2, 0.8]) k.cyl(0.018, 0.018, 0.1, M.steel, doorX, oy + h * t, oz + l * 0.05, "y", 8);
  k.box(0.03, 0.04, 0.16, M.chrome, doorX - 0.02, oy + lower * 1.05, oz - l * 0.32);
  k.hose([[doorX - 0.03, oy + lower * 0.5, oz - l * 0.42], [doorX - 0.07, oy + lower * 0.9, oz - l * 0.44], [doorX - 0.07, oy + h * 0.78, oz - l * 0.44], [doorX - 0.03, oy + h * 0.85, oz - l * 0.42]], 0.016, M.yellow, 6);
  k.box(0.012, gh * 0.85, 0.012, M.dark, doorX - 0.004, glzY, oz - l * 0.2);
  // Wipers (front and rear), with arm, blade and pivot.
  for (const [zz, sgn] of [[oz + l / 2 + 0.02, 1], [oz - l / 2 - 0.02, -1]] as const) {
    k.cyl(0.025, 0.025, 0.04, M.dark, ox + w * 0.15, oy + lower + 0.05, zz, "z", 10);
    k.box(0.015, gh * 0.6, 0.012, M.dark, ox + w * 0.05, oy + lower + gh * 0.33, zz + sgn * 0.01, 0, 0, 0.35);
    k.box(0.022, gh * 0.55, 0.02, M.rubber, ox - w * 0.02, oy + lower + gh * 0.4, zz + sgn * 0.02, 0, 0, 0.35);
  }
  // Roof: ROPS ribs, AC unit with grille, antenna, beacon, rain gutters, four work lights.
  const ry = oy + h + 0.07;
  for (let i = 0; i < 4; i++) k.box(w * 1.06, 0.025, 0.05, body, ox, ry + 0.012, oz - l * 0.4 + (i * l * 0.8) / 3);
  k.rbox(w * 0.5, 0.16, l * 0.35, M.white, ox - w * 0.1, ry + 0.08, oz - l * 0.2, 0.04);
  grille(k, [ox - w * 0.1, ry + 0.165, oz - l * 0.2], { axis: "y", sign: 1 }, w * 0.4, l * 0.26, M.dark, 7);
  k.cyl(0.006, 0.004, 0.7, M.dark, ox - w * 0.42, ry + 0.35, oz - l * 0.4, "y", 4);
  k.cyl(0.02, 0.025, 0.04, M.dark, ox - w * 0.42, ry + 0.01, oz - l * 0.4, "y", 8);
  beacon(k, ox + w * 0.35, ry, oz - l * 0.35, 0.9);
  for (const sx of [-1, 1]) {
    k.box(0.03, 0.03, l * 1.08, M.dark, ox + sx * w * 0.55, oy + h - 0.06, oz);
    workLight(k, ox + sx * w * 0.38, ry + 0.14, oz + l * 0.52, 0.14, 1);
    workLight(k, ox + sx * w * 0.38, ry + 0.14, oz - l * 0.52, 0.12, -1);
    // Mirror backs with convex glass and arm brackets.
    const mx = ox + sx * (w * 0.5 + 0.32);
    k.box(0.01, 0.2, 0.11, M.chrome, mx - sx * 0.022, oy + h * 0.72, oz + l * 0.5);
    k.cyl(0.03, 0.03, 0.04, M.dark, ox + sx * (w * 0.5 + 0.02), oy + h * 0.7, oz + l * 0.42, "x", 8);
    k.sphere(0.022, M.dark, mx, oy + h * 0.72 - 0.13, oz + l * 0.5, 8);
  }
  // Fire extinguisher by the door.
  k.cyl(0.055, 0.055, 0.35, M.red, doorX - 0.07, oy + lower * 0.45, oz + l * 0.35, "y", 14);
  k.sphere(0.055, M.red, doorX - 0.07, oy + lower * 0.45 + 0.175, oz + l * 0.35, 12, 0.6);
  k.box(0.03, 0.05, 0.08, M.dark, doorX - 0.07, oy + lower * 0.45 + 0.23, oz + l * 0.35);
  k.box(0.02, 0.1, 0.13, M.dark, doorX - 0.02, oy + lower * 0.45, oz + l * 0.35);
}

/** Bucket close-up detail: wear strips, side cutters, lip shrouds, adapters, lifting eyes. */
export function bucketDetail(k: Kit, width: number, L: number, H: number, teeth: number, lz: number, ly: number): void {
  const up: Face = { axis: "y", sign: -1 };
  for (const x of [-width * 0.3, 0, width * 0.3]) wearPlate(k, [x, -0.04, L * 0.55], up, width * 0.22, L * 0.4);
  for (let i = 0; i < teeth - 1; i++) {
    const x = ((i + 0.5) / (teeth - 1) - 0.5) * width * 0.86;
    k.box(width * 0.1, 0.07, 0.16, M.wear, x, ly + 0.04, lz + 0.02);
    k.bolt(x, ly + 0.085, lz + 0.02, "y", 0.02, M.steel);
  }
  for (let i = 0; i < teeth; i++) {
    const x = (i / (teeth - 1) - 0.5) * width * 0.86;
    k.cyl(0.03, 0.03, 0.15, M.steel, x, ly + 0.02, lz + 0.1, "x", 8);
    k.box(0.1, 0.05, 0.12, M.wear, x, ly + 0.08, lz - 0.05);
  }
  for (const s of [-1, 1]) {
    // Side cutter and heel shroud.
    k.box(0.08, H * 0.45, 0.22, M.wear, s * (width / 2 + 0.01), H * 0.18, lz - 0.1);
    k.bolts([s * (width / 2 + 0.05), H * 0.05, lz - 0.1], [s * (width / 2 + 0.05), H * 0.32, lz - 0.1], 3, "x", 0.022, M.steel);
    k.box(0.06, H * 0.25, L * 0.3, M.wear, s * (width / 2 + 0.01), H * 0.62, L * 0.25);
    // Lifting eye on the back.
    k.add(new THREE.TorusGeometry(0.06, 0.018, 6, 14).rotateY(Math.PI / 2), M.steel, s * width * 0.3, H + 0.02, 0.05);
  }
  // Inner weld seams along the curve.
  for (const x of [-width / 2 + 0.07, width / 2 - 0.07]) seam(k, [x, H * 0.1, L * 0.12], [x, 0.03, L * 0.6], M.steel, 0.025);
}

/** Generic hydraulic line run along a boom: two parallel hoses with clamp blocks. */
export function hoseRun(k: Kit, pts: V3[], dx = 0.07, r = 0.028): void {
  for (const s of [-1, 1]) k.hose(pts.map((p) => [p[0] + s * dx * 0.5, p[1], p[2]] as V3), r, M.rubber, 8);
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    k.box(dx + r * 3, r * 2.4, 0.06, M.steel, p[0], p[1], p[2]);
    k.bolt(p[0], p[1] + r * 1.3, p[2], "y", 0.012, M.dark);
  }
}

/** Grease nipples on a pin boss: small brass fittings. */
export function greasePoint(k: Kit, x: number, y: number, z: number, axis: Axis = "x"): void {
  k.bolt(x, y, z, axis, 0.012, M.steel);
  k.sphere(0.01, M.brass, x + (axis === "x" ? 0.015 : 0), y + (axis === "y" ? 0.015 : 0), z + (axis === "z" ? 0.015 : 0), 6);
}

/** Pin boss end: retaining plate with two bolts, and a grease point. */
export function pinCap(k: Kit, x: number, y: number, z: number, r: number, side: 1 | -1): void {
  k.cyl(r * 1.15, r * 1.15, 0.03, M.steel, x, y, z, "x", 14);
  k.box(0.02, r * 0.7, r * 2.0, M.dark, x + side * 0.02, y, z);
  k.bolt(x + side * 0.035, y, z + r * 0.7, "x", 0.018, M.steel);
  k.bolt(x + side * 0.035, y, z - r * 0.7, "x", 0.018, M.steel);
  greasePoint(k, x + side * 0.03, y + r * 0.5, z, "x");
}

/** Hazard chevrons (red and white) on a rear face; no lettering or logos. */
export function chevrons(k: Kit, c: V3, f: Face, a: number, b: number, n = 6): void {
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * a;
    const s = plateSize(f, a / n, b, 0.008);
    const q: V3 = f.axis === "x" ? [c[0], c[1], c[2] + u] : [c[0] + u, c[1], c[2]];
    const p = off(q, f, 0.004);
    k.box(s[0], s[1], s[2], i % 2 ? M.white : M.hazard, p[0], p[1], p[2], 0, 0, f.axis === "z" ? 0.5 : 0);
  }
}

/** Fuel or fluid filler: neck, cap and tether chain. */
export function fillerCap(k: Kit, x: number, y: number, z: number, r = 0.07, mat: Mat = M.dark): void {
  k.cyl(r * 0.8, r * 0.8, 0.06, M.steel, x, y + 0.03, z, "y", 14);
  k.cyl(r, r, 0.05, mat, x, y + 0.08, z, "y", 18);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    k.box(0.012, 0.05, 0.012, mat, x + Math.cos(a) * r, y + 0.08, z + Math.sin(a) * r);
  }
  k.hose([[x + r, y + 0.08, z], [x + r * 1.6, y + 0.02, z + r * 0.4], [x + r * 1.4, y - 0.04, z + r]], 0.005, M.steel, 4);
}
