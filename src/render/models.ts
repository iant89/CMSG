import * as THREE from "three/webgpu";
import { diggerDims, type Vehicle, type VehicleCode } from "../sim/vehicles";
import { EX_DIMS, BH_DIMS } from "../sim/vehicles";
import { Kit, Ram, anchor, mergeGeometries, triangleCount, withSharedGeometry, type Lod } from "./kit";
import { M, mat } from "./materials";
import * as D from "./detail";
import { BedLoad, type LoadBox } from "./bedLoad";
import { BED_SPECS } from "../sim/bedgrid";
import { DOZER_BLADE, GRADER_BLADE, dozerBladeOffset, dozerBladeTilt, graderBladeAngle, graderBladeOffset } from "../sim/earthwork";

/**
 * Procedural models for the eleven machine types, articulated from simulation joint state.
 *
 * Every machine is built twice: a high-detail model (rounded panels, track shoes, tyre lugs,
 * hydraulic rams, rails, lights) used near the camera, and a low-detail model used further away.
 * Static parts are merged per material, so detail costs triangles but not draw calls.
 */
export { M };

const shadow = (m: THREE.Object3D) => {
  m.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return m;
};

// ---------------------------------------------------------------------------------------------
// Shared parts
// ---------------------------------------------------------------------------------------------

/** Operator cab with posts, glazing, roof, lights and mirrors. Origin at bottom centre; +z forward. */
function cabin(k: Kit, w: number, h: number, l: number, body: THREE.Material, ox = 0, oy = 0, oz = 0): void {
  const lower = h * 0.42;
  k.rbox(w, lower, l, body, ox, oy + lower / 2, oz, 0.06);
  if (!k.hi) {
    k.box(w * 1.02, h * 0.55, l * 0.96, M.glass, ox, oy + h * 0.69, oz);
    k.box(w * 1.1, 0.1, l * 1.08, body, ox, oy + h, oz);
    return;
  }
  const gh = h - lower - 0.06;
  const gy = oy + lower + gh / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.08, gh, 0.08, M.dark, ox + sx * (w / 2 - 0.04), gy, oz + sz * (l / 2 - 0.04));
  k.box(0.08, gh, 0.06, M.dark, ox - w / 2 + 0.04, gy, oz + l * 0.05); // door post
  // Glazing, front pane raked slightly. Close-up cabs use clear glass so the interior shows.
  const glass = k.ultra ? M.glassClear : M.glass;
  k.box(w - 0.12, gh, 0.03, glass, ox, gy, oz + l / 2 - 0.03, -0.06);
  k.box(w - 0.12, gh, 0.03, glass, ox, gy, oz - l / 2 + 0.03);
  for (const sx of [-1, 1]) k.box(0.03, gh, l - 0.12, glass, ox + sx * (w / 2 - 0.02), gy, oz);
  k.box(w - 0.1, 0.05, 0.05, M.dark, ox, oy + lower + 0.02, oz + l / 2 - 0.03);
  // Roof with overhang and visor.
  k.rbox(w * 1.1, 0.14, l * 1.1, body, ox, oy + h, oz, 0.05);
  k.box(w * 1.05, 0.04, 0.25, M.dark, ox, oy + h - 0.1, oz + l * 0.55 + 0.1, 0.25);
  // Beacon, work lights, mirrors, wiper, handle, step.
  k.cyl(0.07, 0.08, 0.05, M.dark, ox + w * 0.35, oy + h + 0.09, oz - l * 0.35, "y", 10);
  k.cyl(0.055, 0.065, 0.12, M.amber, ox + w * 0.35, oy + h + 0.17, oz - l * 0.35, "y", 10);
  for (const sx of [-1, 1]) {
    k.rbox(0.16, 0.1, 0.08, M.dark, ox + sx * w * 0.32, oy + h + 0.12, oz + l * 0.5, 0.02);
    k.box(0.12, 0.07, 0.02, M.lens, ox + sx * w * 0.32, oy + h + 0.12, oz + l * 0.5 + 0.045);
    k.tube([ox + sx * w * 0.5, oy + h * 0.7, oz + l * 0.42], [ox + sx * (w * 0.5 + 0.3), oy + h * 0.75, oz + l * 0.5], 0.015, M.dark);
    k.rbox(0.04, 0.24, 0.14, M.dark, ox + sx * (w * 0.5 + 0.32), oy + h * 0.72, oz + l * 0.5, 0.015);
  }
  k.box(0.02, 0.02, w * 0.4, M.dark, ox + 0.05, oy + lower + gh * 0.3, oz + l / 2 + 0.01, 0, Math.PI / 2, 0.5);
  k.box(0.03, 0.03, 0.15, M.steel, ox - w / 2 - 0.02, oy + lower * 0.85, oz - l * 0.1);
  if (k.ultra) {
    D.treadStep(k, ox - w / 2 - 0.1, oy + 0.05, oz, 0.35, 0.22);
    D.cabinDetail(k, w, h, l, body, ox, oy, oz);
  } else k.box(0.35, 0.04, 0.22, M.dark, ox - w / 2 - 0.1, oy + 0.05, oz);
}

/**
 * Close-up tyre and rim: rounded carcass, chevron lugs with shoulder blocks and a centre rib,
 * sidewall ribs, a multi-piece rim with flange, lock ring, wheel nuts, hub cap and valve stem.
 */
function wheelUltra(k: Kit, r: number, w: number): void {
  const hw = w / 2;
  const prof: [number, number][] = [];
  const n0 = 14;
  for (let i = 0; i <= n0; i++) {
    // Rounded carcass: bead to shoulder to tread and back, as a superellipse.
    const t = -Math.PI / 2 + (i / n0) * Math.PI;
    const c = Math.cos(t);
    const sn = Math.sin(t);
    const rr = r * 0.62 + (r * 0.38) * Math.pow(Math.abs(c), 0.35);
    prof.push([rr, Math.sign(sn) * Math.pow(Math.abs(sn), 0.5) * hw]);
  }
  k.lathe(prof, M.rubber, 28, "x");
  const n = Math.max(16, Math.round((Math.PI * 2 * r) / 0.3));
  const lugH = Math.max(0.03, r * 0.05);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const s = i % 2 === 0 ? 1 : -1;
    // Angled bar running from the shoulder toward the centre line.
    const bar = new THREE.BoxGeometry(w * 0.46, lugH, Math.min(0.17, r * 0.13), 2, 1, 1);
    bar.rotateY(s * 0.45);
    bar.translate(s * w * 0.22, r + lugH * 0.35, 0);
    bar.rotateX(a);
    k.add(bar, M.rubber);
    // Shoulder block wrapping onto the sidewall.
    const sh = new THREE.BoxGeometry(lugH * 1.8, r * 0.16, Math.min(0.2, r * 0.15));
    sh.translate(s * (hw * 0.92), r * 0.9, 0);
    sh.rotateX(a);
    k.add(sh, M.rubber);
  }
  // Centre rib and sidewall ribs.
  k.add(new THREE.TorusGeometry(r + lugH * 0.1, lugH * 0.6, 6, n * 2).rotateY(Math.PI / 2), M.rubber);
  for (const sd of [-1, 1]) {
    k.add(new THREE.TorusGeometry(r * 0.8, 0.012, 4, 48).rotateY(Math.PI / 2), M.rubber, sd * hw * 0.88, 0, 0);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      k.box(0.012, r * 0.06, 0.02, M.rubber, sd * hw * 0.9, Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, a);
    }
  }
  // Rim: barrel, flanges, lock ring, disc with lightening holes, nuts, hub, valve.
  k.cyl(r * 0.6, r * 0.6, w * 0.92, M.steel, 0, 0, 0, "x", 24, true);
  for (const sd of [-1, 1]) {
    k.add(new THREE.TorusGeometry(r * 0.61, 0.025, 6, 40).rotateY(Math.PI / 2), M.steel, sd * hw * 0.82, 0, 0);
    k.add(new THREE.TorusGeometry(r * 0.585, 0.015, 4, 40).rotateY(Math.PI / 2), M.dark, sd * hw * 0.7, 0, 0);
    k.cyl(r * 0.58, r * 0.58, 0.03, M.yellowDark, sd * hw * 0.55, 0, 0, "x", 24);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      k.cyl(r * 0.07, r * 0.07, 0.035, M.dark, sd * hw * 0.55, Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, "x", 10);
    }
    k.cyl(r * 0.26, r * 0.3, 0.12, M.steel, sd * hw * 0.62, 0, 0, "x", 18);
    k.cyl(r * 0.16, r * 0.2, 0.08, M.dark, sd * hw * 0.72, 0, 0, "x", 14);
    const nn = r > 1 ? 16 : r > 0.75 ? 10 : 8;
    for (let b = 0; b < nn; b++) {
      const a = (b / nn) * Math.PI * 2;
      k.bolt(sd * (hw * 0.62 + 0.065), Math.cos(a) * r * 0.24, Math.sin(a) * r * 0.24, "x", Math.max(0.018, r * 0.025), M.steel);
    }
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2 + 0.5;
      k.bolt(sd * (hw * 0.72 + 0.045), Math.cos(a) * r * 0.11, Math.sin(a) * r * 0.11, "x", Math.max(0.012, r * 0.015), M.chrome);
    }
  }
  k.cyl(0.012, 0.012, 0.08, M.chrome, hw * 0.6, r * 0.5, 0, "x", 6);
}

const wheelCache = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material }[]>();
/** Tyre with sidewall bulge, chevron tread lugs and a bolted rim. Spins about x. */
function wheel(r: number, w: number, lod: Lod): THREE.Group {
  const key = `${r}|${w}|${lod}`;
  let parts = wheelCache.get(key);
  if (!parts) {
    const k = new Kit(lod);
    const hw = w / 2;
    if (lod > 1) wheelUltra(k, r, w);
    else if (lod > 0) {
      k.lathe(
        [[r * 0.6, -hw * 0.9], [r * 0.82, -hw], [r * 0.95, -hw * 0.94], [r, -hw * 0.72], [r, hw * 0.72], [r * 0.95, hw * 0.94], [r * 0.82, hw], [r * 0.6, hw * 0.9]],
        M.rubber, 18, "x",
      );
      // Alternating tread bars, offset left and right like a directional tyre.
      const n = Math.max(12, Math.round((Math.PI * 2 * r) / 0.42));
      for (let i = 0; i < n; i++) {
        const s = i % 2 === 0 ? 1 : -1;
        const g = new THREE.BoxGeometry(w * 0.62, r * 0.06, Math.min(0.2, r * 0.16));
        g.rotateY(s * 0.35);
        g.translate(s * w * 0.17, r + r * 0.02, 0);
        g.rotateX((i / n) * Math.PI * 2);
        k.add(g, M.rubber);
      }
      k.cyl(r * 0.6, r * 0.6, w * 0.9, M.steel, 0, 0, 0, "x", 16, true);
      for (const s of [-1, 1]) {
        k.cyl(r * 0.6, r * 0.6, 0.03, M.yellowDark, s * hw * 0.55, 0, 0, "x", 16);
        k.cyl(r * 0.24, r * 0.28, 0.12, M.steel, s * hw * 0.6, 0, 0, "x", 10);
        for (let b = 0; b < 6; b++) {
          const a = (b / 6) * Math.PI * 2;
          k.box(0.06, r * 0.06, r * 0.06, M.dark, s * (hw * 0.6 + 0.06), Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36);
        }
      }
    } else {
      k.cyl(r, r, w, M.rubber, 0, 0, 0, "x", 20);
      k.cyl(r * 0.55, r * 0.55, w + 0.04, M.steel, 0, 0, 0, "x", 12);
      k.box(w + 0.02, r * 0.35, r * 0.35, M.dark);
    }
    const g = k.into(new THREE.Group());
    parts = g.children.map((c) => ({ geo: (c as THREE.Mesh).geometry, mat: (c as THREE.Mesh).material as THREE.Material }));
    wheelCache.set(key, parts);
  }
  // Outer group steers (yaw); the inner group spins about the axle, so the spin axis turns with the steering.
  const g = new THREE.Group();
  const spin = new THREE.Group();
  for (const p of parts) spin.add(new THREE.Mesh(p.geo, p.mat));
  g.add(spin);
  g.userData.spin = spin;
  return g;
}

/** Crawler track: frame, sprocket, idler, rollers and a loop of shoes with grousers. */
function track(k: Kit, len: number, w: number, h: number, x: number): void {
  const R = h / 2;
  const a = len / 2 - R;
  if (!k.hi) {
    k.box(w, h, len, M.rubber, x, R, 0);
    for (let i = -2; i <= 2; i++) k.cyl(h * 0.42, h * 0.42, w + 0.05, M.steel, x, R, (i * len) / 5.2, "x", 10);
    k.box(w * 0.7, 0.12, len * 0.9, M.dark, x, h + 0.02, 0);
    return;
  }
  k.rbox(w * 0.5, h * 0.55, len - h * 0.7, M.dark, x, R, 0, 0.06);
  if (k.ultra) trackUltra(k, len, w, h, x);
  k.cyl(R * 0.82, R * 0.82, w * 0.42, M.steel, x, R, a, "x", 22);
  k.cyl(R * 0.55, R * 0.55, w * 0.62, M.dark, x, R, a, "x", 16);
  k.cyl(R * 0.78, R * 0.78, w * 0.4, M.steel, x, R, -a, "x", 22);
  for (let i = 0; i < 12; i++) {
    const an = (i / 12) * Math.PI * 2;
    k.box(w * 0.36, 0.09, 0.1, M.steel, x, R + Math.cos(an) * R * 0.86, -a + Math.sin(an) * R * 0.86, an);
  }
  k.cyl(R * 0.32, R * 0.32, w * 0.65, M.dark, x, R, -a, "x", 12);
  const nRoll = 6;
  for (let i = 0; i < nRoll; i++) {
    const z = -a * 0.78 + (i / (nRoll - 1)) * a * 1.56;
    k.cyl(R * 0.3, R * 0.3, w * 0.55, M.steel, x, R * 0.38, z, "x", 12);
  }
  for (const z of [-a * 0.35, a * 0.35]) k.cyl(R * 0.2, R * 0.2, w * 0.4, M.steel, x, h - R * 0.28, z, "x", 10);
  // Shoes around a stadium loop.
  const P = 4 * a + 2 * Math.PI * R;
  const pitch = 0.32;
  const n = Math.round(P / pitch);
  const step = P / n;
  for (let i = 0; i < n; i++) {
    let s = i * step;
    let py: number, pz: number, ny: number, nz: number;
    if (s < 2 * a) {
      pz = a - s; py = 0; ny = -1; nz = 0;
    } else if ((s -= 2 * a) < Math.PI * R) {
      const f = s / R;
      pz = -a - R * Math.sin(f); py = R - R * Math.cos(f); nz = -Math.sin(f); ny = -Math.cos(f);
    } else if ((s -= Math.PI * R) < 2 * a) {
      pz = -a + s; py = 2 * R; ny = 1; nz = 0;
    } else {
      const f = (s - 2 * a) / R;
      pz = a + R * Math.sin(f); py = R + R * Math.cos(f); nz = Math.sin(f); ny = Math.cos(f);
    }
    const ang = Math.atan2(nz, ny);
    const shoe = new THREE.BoxGeometry(w, 0.07, step * 0.9);
    shoe.translate(0, 0.035, 0);
    const grouser = new THREE.BoxGeometry(w * 0.96, 0.06, 0.05);
    grouser.translate(0, 0.1, -step * 0.2);
    const geos: THREE.BufferGeometry[] = [shoe, grouser];
    if (k.ultra) {
      // Second grouser, four shoe bolts, a pair of chain links and the link pin.
      const g2 = new THREE.BoxGeometry(w * 0.96, 0.035, 0.035);
      g2.translate(0, 0.085, step * 0.25);
      geos.push(g2);
      for (const bx of [-0.2, 0.2]) for (const bz of [-0.18, 0.18]) {
        const b = new THREE.CylinderGeometry(0.02, 0.02, 0.025, 6);
        b.translate(bx * w * 1.6, 0.075, bz * step);
        geos.push(b);
      }
      for (const lx of [-0.17, 0.17]) {
        const link = new THREE.BoxGeometry(0.06, 0.09, step * 0.95);
        link.translate(lx * w * 1.6, -0.045, 0);
        geos.push(link);
      }
      const pin = new THREE.CylinderGeometry(0.03, 0.03, w * 0.62, 8);
      pin.rotateZ(Math.PI / 2);
      pin.translate(0, -0.045, step * 0.47);
      geos.push(pin);
    }
    for (const g of geos) {
      g.rotateX(ang);
      g.translate(x, py, pz);
      k.add(g, g === shoe || g === grouser || geos.indexOf(g) === 2 ? M.rubber : M.dark);
    }
  }
}

/** Close-up undercarriage: sprocket teeth, segment bolts, roller flanges, guards, recoil spring. */
function trackUltra(k: Kit, len: number, w: number, h: number, x: number): void {
  const R = h / 2;
  const a = len / 2 - R;
  const side = Math.sign(x) || 1;
  // Sprocket: toothed segments bolted to a hub (rear, -z), plus final drive housing.
  for (let i = 0; i < 18; i++) {
    const an = (i / 18) * Math.PI * 2;
    const t = new THREE.ConeGeometry(0.06, 0.12, 4);
    t.rotateX(an + Math.PI / 2);
    k.add(t, M.steel, x, R + Math.cos(an) * R * 0.82, -a + Math.sin(an) * R * 0.82);
  }
  for (let i = 0; i < 12; i++) {
    const an = (i / 12) * Math.PI * 2;
    k.bolt(x + side * w * 0.33, R + Math.cos(an) * R * 0.45, -a + Math.sin(an) * R * 0.45, "x", 0.025, M.steel);
  }
  k.cyl(R * 0.4, R * 0.48, w * 0.25, M.dark, x + side * w * 0.42, R, -a, "x", 24);
  for (let i = 0; i < 8; i++) {
    const an = (i / 8) * Math.PI * 2;
    k.box(0.04, 0.05, R * 0.4, M.dark, x + side * w * 0.42, R + Math.cos(an) * R * 0.44, -a + Math.sin(an) * R * 0.44, an);
  }
  // Idler rim and recoil spring housing.
  k.add(new THREE.TorusGeometry(R * 0.72, 0.03, 6, 32).rotateY(Math.PI / 2), M.steel, x - w * 0.12, R, a);
  k.add(new THREE.TorusGeometry(R * 0.72, 0.03, 6, 32).rotateY(Math.PI / 2), M.steel, x + w * 0.12, R, a);
  for (let i = 0; i < 9; i++) k.add(new THREE.TorusGeometry(0.09, 0.022, 6, 14).rotateY(0), M.yellowDark, x, R * 0.95, a * 0.55 - i * 0.07);
  // Roller flanges and the rock guard with its bolts.
  const nRoll = 6;
  for (let i = 0; i < nRoll; i++) {
    const z = -a * 0.78 + (i / (nRoll - 1)) * a * 1.56;
    for (const s of [-1, 1]) k.cyl(R * 0.36, R * 0.36, 0.04, M.steel, x + s * w * 0.2, R * 0.38, z, "x", 18);
    k.bolt(x + side * w * 0.3, R * 0.38, z, "x", 0.03, M.dark);
  }
  k.box(0.04, R * 0.5, a * 1.7, M.dark, x + side * w * 0.3, R * 0.55, 0);
  k.bolts([x + side * w * 0.33, R * 0.72, -a * 0.8], [x + side * w * 0.33, R * 0.72, a * 0.8], 9, "x", 0.022, M.steel);
  // Track frame top: weld seam, grease fitting for the adjuster, mud relief holes (dark plates).
  D.seam(k, [x, R + h * 0.27, -a * 0.9], [x, R + h * 0.27, a * 0.9], M.dark, 0.025);
  D.greasePoint(k, x + side * w * 0.26, R * 1.1, a * 0.4, "x");
  for (let i = 0; i < 3; i++) k.box(0.02, R * 0.25, 0.25, M.rubber, x + side * w * 0.255, R * 1.05, -a * 0.5 + i * a * 0.5);
}

/** Bucket shell profile (z forward, y up) from back-top down to the cutting lip. */
function bucketCurve(L: number, H: number, n: number): [number, number][] {
  const c = new THREE.SplineCurve([
    new THREE.Vector2(0.12 * L, H), new THREE.Vector2(0.03 * L, H * 0.62), new THREE.Vector2(0.1 * L, H * 0.25),
    new THREE.Vector2(0.3 * L, H * 0.04), new THREE.Vector2(0.62 * L, -0.02 * H), new THREE.Vector2(0.96 * L, 0.04 * H),
  ]);
  return c.getPoints(n).map((p) => [p.x, p.y]);
}
/** Curved bucket with side plates, wear strip and teeth. Opening faces +y, lip at +z. */
function bucketShell(k: Kit, width: number, L: number, H: number, teeth: number): void {
  if (!k.hi) {
    k.box(width, 0.2, L * 0.9, M.steel, 0, 0, L * 0.45);
    k.box(width, H, 0.2, M.steel, 0, H / 2, L * 0.1);
    for (const s of [-1, 1]) k.box(0.1, H * 0.78, L * 0.7, M.steel, s * width * 0.47, H * 0.39, L * 0.4);
    return;
  }
  const pts = bucketCurve(L, H, 12);
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, y0] = pts[i]!;
    const [z1, y1] = pts[i + 1]!;
    k.beam([0, y0, z0], [0, y1, z1], width, 0.07, M.steel);
  }
  for (const s of [-1, 1]) k.profile(pts, 0.07, M.steel, s * (width / 2 - 0.035));
  const [lz, ly] = pts[pts.length - 1]!;
  k.box(width * 1.01, 0.09, 0.2, M.dark, 0, ly + 0.02, lz - 0.05);
  k.tube([-width / 2, H, 0.12 * L], [width / 2, H, 0.12 * L], 0.06, M.steel);
  for (let i = 0; i < teeth; i++) {
    const x = (i / (teeth - 1) - 0.5) * width * 0.86;
    k.box(0.12, 0.1, 0.18, M.dark, x, ly + 0.02, lz + 0.08);
    const tip = new THREE.ConeGeometry(0.07, 0.24, 4);
    tip.rotateX(Math.PI / 2);
    tip.rotateZ(Math.PI / 4);
    tip.scale(1, 0.6, 1);
    k.add(tip, M.dark, x, ly + 0.02, lz + 0.28);
  }
  for (const s of [-1, 1]) k.box(0.06, 0.4, 0.35, M.steel, s * 0.25, H + 0.12, 0.12 * L);
  if (k.ultra) D.bucketDetail(k, width, L, H, teeth, lz, ly);
}

/** Load area of a dump body, in the body group's local space, from the simulation's bed spec. */
function bedBox(code: string, bed: THREE.Group): LoadBox {
  const s = BED_SPECS[code]!;
  return { w: s.w, l: s.l, cx: 0, cy: s.floorY - bed.position.y, cz: s.z0 - bed.position.z + s.l / 2, rimH: s.rimH, heapH: s.heapH };
}

function lampPair(k: Kit, x: number, y: number, z: number, size = 0.2, tail = false): void {
  if (k.ultra) {
    for (const s of [-1, 1]) D.lampCluster(k, s * x, y, z, size, tail ? -1 : 1, tail ? M.tail : M.lens);
    return;
  }
  for (const s of [-1, 1]) {
    k.rbox(size * 1.3, size, 0.1, M.dark, s * x, y, z, 0.03);
    k.box(size * 1.1, size * 0.8, 0.03, tail ? M.tail : M.lens, s * x, y, z + (tail ? -0.06 : 0.06));
  }
}

function exhaust(k: Kit, x: number, y: number, z: number, h: number, r = 0.08): void {
  k.cyl(r, r, h, M.dark, x, y + h / 2, z, "y", 12);
  k.cyl(r * 1.15, r * 1.15, 0.08, M.steel, x, y + h, z, "y", 12);
  if (k.hi) k.cyl(r * 1.5, r * 1.5, h * 0.35, M.steel, x, y + h * 0.3, z, "y", 12, true);
  if (k.ultra) D.exhaustDetail(k, x, y, z, h, r);
}

function ladder(k: Kit, x: number, y0: number, y1: number, z0: number, z1: number, w = 0.45): void {
  if (!k.hi) return;
  if (k.ultra) return D.ladderUltra(k, x, y0, y1, z0, z1, w);
  for (const s of [-1, 1]) k.tube([x + (s * w) / 2, y0, z0], [x + (s * w) / 2, y1, z1], 0.025, M.steel);
  const n = Math.max(3, Math.round((y1 - y0) / 0.3));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    k.box(w, 0.03, 0.06, M.steel, x, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t);
  }
}

// ---------------------------------------------------------------------------------------------
// Views and LOD
// ---------------------------------------------------------------------------------------------

interface PartView {
  root: THREE.Group;
  update(v: Vehicle, dt: number): void;
}
export interface VehicleView {
  root: THREE.Group;
  /**
   * Update joints. `camDist` picks the detail level: close-up within `ultraNear`, near within
   * `lodNear`, distant beyond. `ultraNear` 0 turns close-up models off (low quality / phones).
   */
  update(v: Vehicle, dt: number, camDist?: number, lodNear?: number, ultraNear?: number): void;
  /** Triangles per level; `ultra` stays 0 until the close-up model is first needed. */
  readonly triangles: { ultra: number; hi: number; lo: number };
  readonly highDetail: boolean;
  /** Level currently shown: 0 distant, 1 near, 2 close-up. */
  readonly detail: Lod;
}
type Builder = (lod: Lod) => PartView;

/**
 * Three detail levels per machine. The close-up model is several times heavier than the near
 * one, so it is only built the first time the camera comes within `ultraNear` of a machine, and
 * its geometry is shared by every machine of that type (see `withSharedGeometry`).
 */
function lodView(code: string, build: Builder): VehicleView {
  const make = (lod: Lod) => {
    const pv = withSharedGeometry(`${code}|${lod}`, () => build(lod));
    shadow(pv.root);
    return pv;
  };
  const levels: (PartView | null)[] = [make(0), make(1), null];
  const root = new THREE.Group();
  root.add(levels[0]!.root, levels[1]!.root);
  levels[0]!.root.visible = false;
  let cur: Lod = 1;
  const triangles = { ultra: 0, hi: triangleCount(levels[1]!.root), lo: triangleCount(levels[0]!.root) };
  // Hysteresis band so a machine sitting on a threshold doesn't flicker between levels.
  const pick = (d: number, near: number, ultra: number): Lod => {
    const band = (lvl: Lod) => (cur >= lvl ? 1.1 : 0.9);
    if (ultra > 0 && d < ultra * band(2)) return 2;
    return d < near * band(1) ? 1 : 0;
  };
  return {
    root,
    triangles,
    get highDetail() {
      return cur > 0;
    },
    get detail() {
      return cur;
    },
    update(v, dt, camDist = 0, lodNear = 60, ultraNear = 0) {
      const want = pick(camDist, lodNear, ultraNear);
      if (want !== cur) {
        if (!levels[want]) {
          const pv = make(want);
          levels[want] = pv;
          root.add(pv.root);
          triangles.ultra = triangleCount(pv.root);
        }
        levels[cur]!.root.visible = false;
        levels[want]!.root.visible = true;
        cur = want;
      }
      levels[cur]!.update(v, dt);
    },
  };
}

function rig(root: THREE.Group, v: Vehicle) {
  root.position.set(v.x, v.y, v.z);
  root.rotation.set(-v.pitch, v.yaw, v.roll, "YXZ");
}

function spinWheels(wheels: THREE.Group[], v: Vehicle, r: number, dt: number, steerFront = 0) {
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i]!;
    const spin = (w.userData.spin as THREE.Object3D | undefined) ?? w;
    spin.rotation.x += (v.speed * dt) / ((w.userData.r as number | undefined) ?? r);
    if (steerFront && w.userData.front) w.rotation.y = steerFront;
  }
}
function makeWheel(r: number, w: number, lod: Lod, x: number, y: number, z: number, front: boolean): THREE.Group {
  const g = wheel(r, w, lod);
  g.position.set(x, y, z);
  g.userData.front = front;
  g.userData.r = r;
  return g;
}

function updateRams(root: THREE.Object3D, rams: Ram[]): void {
  if (!rams.length) return;
  root.updateMatrixWorld(true);
  for (const r of rams) r.update();
}

// ---------------------------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------------------------

const buildExcavator: Builder = (lod) => {
  const hi = lod > 0;
  const root = new THREE.Group();
  const dims = EX_DIMS;
  const base = new Kit(lod);
  track(base, 4.6, 0.95, 1.0, -1.25);
  track(base, 4.6, 0.95, 1.0, 1.25);
  base.rbox(2.2, 0.5, 2.8, M.dark, 0, 0.85, 0, 0.1);
  if (hi) {
    base.cyl(1.05, 1.1, 0.22, M.dark, 0, 1.05, 0, "y", 32);
    for (const s of [-1, 1]) base.beam([s * 0.5, 0.75, 1.2], [s * 1.1, 0.75, 1.6], 0.3, 0.35, M.dark);
  }
  if (base.ultra) {
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      base.bolt(Math.cos(a) * 0.98, 1.17, Math.sin(a) * 0.98, "y", 0.025, M.steel);
    }
    D.coverPlate(base, [0, 1.1, 0.95], { axis: "y", sign: 1 }, 0.8, 0.35, M.dark);
    for (const s of [-1, 1] as const) {
      D.treadStep(base, s * 1.25, 1.12, 1.85, 0.5, 0.3);
      D.seam(base, [s * 1.1, 1.1, -1.3], [s * 1.1, 1.1, 1.3], M.dark, 0.025);
    }
  }
  base.into(root);

  const house = new THREE.Group();
  house.position.y = 1.15;
  const hk = new Kit(lod);
  if (hi) {
    hk.rbox(2.9, 0.25, 4.3, M.yellowDark, 0, 0.12, -0.3, 0.06);
    hk.rbox(2.9, 0.85, 2.2, M.yellow, 0, 0.67, -1.1, 0.14);
    for (const s of [-1, 1]) hk.slats(7, [s * 0.75, 1.1, -1.9], [s * 0.75, 1.1, -0.4], [0.9, 0.04, 0.09], M.dark);
    hk.rbox(3.0, 1.05, 0.95, M.dark, 0, 0.72, -2.15, 0.3);
    hk.box(3.02, 0.14, 0.2, M.yellow, 0, 0.95, -2.62);
    hk.rbox(1.15, 0.8, 1.6, M.yellow, 0.88, 0.65, 0.95, 0.08);
    hk.slats(4, [1.46, 0.5, 0.5], [1.46, 0.5, 1.4], [0.02, 0.5, 0.06], M.dark);
    hk.rail([[1.38, 1.55, -1.9], [1.38, 1.55, -0.3], [1.38, 1.45, 1.6]], 1.07, M.yellow);
    exhaust(hk, 0.9, 1.1, -1.5, 0.55, 0.09);
    for (const s of [-1, 1]) hk.box(0.1, 1.2, 1.1, M.yellowDark, s * 0.4, 0.75, 0.9);
    hk.cyl(0.22, 0.22, 0.95, M.steel, 0, dims.h - 1.15, dims.fwd, "x", 14);
    hk.box(0.7, 0.05, 0.4, M.steel, 1.0, 0.05, 1.85);
    lampPair(hk, 0.9, 0.55, 1.78, 0.14);
  } else {
    hk.box(2.9, 0.9, 4.0, M.yellow, 0, 0.45, -0.3);
    hk.box(2.9, 1.0, 0.9, M.dark, 0, 0.7, -2.1);
  }
  cabin(hk, 1.2, 1.5, 1.5, M.yellow, -0.85, 0.25, 0.95);
  if (hk.ultra) {
    const top: D.Face = { axis: "y", sign: 1 };
    D.coverPlate(hk, [0.35, 1.1, -1.2], top, 0.9, 0.9, M.yellow);
    D.fillerCap(hk, -0.6, 1.1, -0.35, 0.08);
    D.fillerCap(hk, 1.1, 1.05, 1.55, 0.07);
    for (const s of [-1, 1] as const) {
      D.accessDoor(hk, [s * 1.45, 0.62, -1.25], { axis: "x", sign: s }, 0.9, 0.62, M.yellow);
      D.grille(hk, [s * 1.45, 0.62, -0.45], { axis: "x", sign: s }, 0.5, 0.55, M.dark);
      hk.add(new THREE.TorusGeometry(0.07, 0.022, 6, 14), M.steel, s * 0.9, 1.3, -2.15);
      D.workLight(hk, s * 1.2, 1.35, -2.6, 0.13, -1);
    }
    D.accessDoor(hk, [1.455, 0.62, 0.95], { axis: "x", sign: 1 }, 1.2, 0.55, M.yellow);
    D.chevrons(hk, [0, 0.45, -2.63], { axis: "z", sign: -1 }, 2.4, 0.22, 10);
    D.boltFrame(hk, [0, 0.72, -2.64], { axis: "z", sign: -1 }, 2.6, 0.75, 9, 3, 0.028, M.dark);
  }
  hk.into(house);

  const boom = new THREE.Group();
  boom.position.set(0, dims.h - 1.15, dims.fwd);
  const bk = new Kit(lod);
  const knee: [number, number, number] = [0, 0.75, dims.Lb * 0.48];
  if (hi) {
    bk.beam([0, 0, 0], knee, 0.6, 0.8, M.yellow);
    bk.beam(knee, [0, 0, dims.Lb], 0.52, 0.66, M.yellow);
    bk.rbox(0.62, 0.9, 0.9, M.yellow, 0, knee[1], knee[2], 0.12);
    bk.cyl(0.3, 0.3, 0.7, M.steel, 0, 0, 0, "x", 16);
    bk.cyl(0.26, 0.26, 0.62, M.steel, 0, 0, dims.Lb, "x", 16);
    for (const s of [-1, 1]) {
      bk.tube([s * 0.18, 0.45, 0.2], [s * 0.18, knee[1] + 0.45, knee[2]], 0.035, M.dark);
      bk.tube([s * 0.18, knee[1] + 0.45, knee[2]], [s * 0.18, 0.4, dims.Lb - 0.4], 0.035, M.dark);
      bk.box(0.08, 0.35, 0.3, M.yellowDark, s * 0.34, -0.15, dims.Lb * 0.38);
    }
    bk.box(0.3, 0.3, 0.35, M.yellowDark, 0, knee[1] + 0.5, dims.Lb * 0.42);
  } else bk.box(0.7, 0.8, dims.Lb, M.yellow, 0, 0, dims.Lb / 2);
  if (bk.ultra) {
    D.hoseRun(bk, [[0, 0.48, 0.5], [0, knee[1] + 0.5, knee[2] - 0.6], [0, knee[1] + 0.48, knee[2] + 0.5], [0, 0.4, dims.Lb - 0.6]], 0.12, 0.032);
    for (const s of [-1, 1] as const) {
      D.pinCap(bk, s * 0.36, 0, 0, 0.3, s);
      D.pinCap(bk, s * 0.32, 0, dims.Lb, 0.26, s);
      D.seam(bk, [s * 0.305, -0.35, 0.4], [s * 0.305, knee[1] - 0.4, knee[2]], M.yellowDark, 0.025);
      D.seam(bk, [s * 0.305, knee[1] - 0.4, knee[2]], [s * 0.265, -0.28, dims.Lb - 0.4], M.yellowDark, 0.025);
    }
    D.workLight(bk, 0.32, knee[1] + 0.25, knee[2] + 0.2, 0.16, 1);
    bk.add(new THREE.TorusGeometry(0.08, 0.025, 6, 14), M.steel, 0, knee[1] + 0.47, knee[2] + 0.2);
  }
  bk.into(boom);

  const stick = new THREE.Group();
  stick.position.z = dims.Lb;
  const sk = new Kit(lod);
  if (hi) {
    sk.rbox(0.48, 0.56, dims.Ls + 0.2, M.yellowDark, 0, 0, dims.Ls / 2, 0.08);
    sk.beam([0, 0.6, -0.8], [0, 0.05, 0.4], 0.44, 0.45, M.yellowDark);
    sk.cyl(0.2, 0.2, 0.56, M.steel, 0, 0, dims.Ls, "x", 14);
    for (const s of [-1, 1]) sk.box(0.06, 0.3, 0.9, M.steel, s * 0.22, 0.3, dims.Ls - 0.35);
    sk.tube([0.15, 0.33, -0.5], [0.15, 0.33, dims.Ls - 0.3], 0.03, M.dark);
    sk.box(0.35, 0.2, 0.3, M.yellowDark, 0, 0.35, 0.45);
  } else sk.box(0.5, 0.55, dims.Ls, M.yellowDark, 0, 0, dims.Ls / 2);
  if (sk.ultra) {
    D.hoseRun(sk, [[0, 0.33, -0.3], [0, 0.32, dims.Ls * 0.5], [0, 0.3, dims.Ls - 0.5]], 0.1, 0.028);
    D.wearPlate(sk, [0, -0.28, dims.Ls * 0.5], { axis: "y", sign: -1 }, 0.44, dims.Ls * 0.6);
    for (const s of [-1, 1] as const) {
      D.pinCap(sk, s * 0.29, 0, dims.Ls, 0.2, s);
      D.seam(sk, [s * 0.245, 0.25, 0.1], [s * 0.245, 0.25, dims.Ls - 0.2], M.yellow, 0.02);
    }
  }
  sk.into(stick);

  const bucket = new THREE.Group();
  bucket.position.z = dims.Ls;
  const kk = new Kit(lod);
  bucketShell(kk, 1.7, dims.Lk, 0.95, 5);
  // The shell is modelled opening up with the lip forward. Spin it 180 degrees about the stick axis so the
  // opening faces the cab (a real excavator bucket curls toward the machine); the lip stays at the tip the
  // simulation uses.
  const bucketFlip = new THREE.Group();
  bucketFlip.rotation.z = Math.PI;
  bucketFlip.position.y = 0.95 * 0.7;
  kk.into(bucketFlip);
  const bucketLoad = new BedLoad({ w: 1.5, l: dims.Lk * 0.7, cx: 0, cy: 0.12, cz: dims.Lk * 0.5, rimH: 0.55, heapH: 0.3 }, hi, hi);
  bucketFlip.add(bucketLoad.mesh);
  bucket.add(bucketFlip);
  stick.add(bucket);
  boom.add(stick);
  house.add(boom);
  root.add(house);

  const rams: Ram[] = [];
  if (hi) {
    for (const s of [-1, 1]) rams.push(new Ram(house, anchor(house, s * 0.4, 0.3, 1.75), anchor(boom, s * 0.34, -0.2, dims.Lb * 0.38), 0.13, 1.45, M.yellow, M.chrome, lod, M.rubber));
    rams.push(new Ram(boom, anchor(boom, 0, knee[1] + 0.55, dims.Lb * 0.42), anchor(stick, 0, 0.6, -0.8), 0.12, 2.3, M.yellow, M.chrome, lod, M.rubber));
    rams.push(new Ram(stick, anchor(stick, 0, 0.4, 0.45), anchor(bucket, 0, 0.95 * 0.7 - 1.05, 0.12 * dims.Lk), 0.1, 1.7, M.yellow, M.chrome, lod, M.rubber));
  }
  return {
    root,
    update(v) {
      rig(root, v);
      const d = v.digger!;
      house.rotation.y = d.swing;
      boom.rotation.x = -d.boom;
      stick.rotation.x = -d.stick;
      bucket.rotation.x = -d.bucket;
      bucketLoad.updateMix(d.load, dims.cap);
      updateRams(root, rams);
    },
  };
};

/** Shared dump-bed load heap and update logic for both hauler styles. */
function haulerUpdate(root: THREE.Group, wheels: THREE.Group[], wr: number, bed: THREE.Group, bedLoad: BedLoad, rams: Ram[], steerWheels: boolean, front: THREE.Group | null) {
  return (v: Vehicle, dt: number) => {
    rig(root, v);
    spinWheels(wheels, v, wr, dt, steerWheels ? v.steer : 0);
    if (front) front.rotation.y = v.steer * 0.8;
    bed.rotation.x = -v.j[0] * 0.95;
    // Empty unless material was actually loaded; looks like what was loaded, to percent of capacity.
    bedLoad.updateBed(v);
    updateRams(root, rams);
  };
}

/**
 * HT-60: rigid-frame mine haul truck. Upper deck over the front tyres with the cab on the left,
 * a big black radiator grille, a diagonal stairway across the front, deck rails, rear duals and
 * a ribbed body with a full canopy over the cab.
 */
function buildRigidHauler(lod: Lod): PartView {
  const hi = lod > 0;
  const W = 3.7;
  const L = 7.8;
  const wr = 1.2;
  const ww = 0.9;
  const body = M.yellow;
  const root = new THREE.Group();
  const k = new Kit(lod);
  const wheels: THREE.Group[] = [];
  const fz = L * 0.34;
  const rz = -L * 0.3;
  for (const sd of [-1, 1]) {
    const f = makeWheel(wr, ww, lod, sd * (W / 2 - 0.15), wr, fz, true);
    wheels.push(f);
    root.add(f);
    for (const x of [sd * (W / 2 - 0.15), sd * (W / 2 - 0.15 - ww - 0.05)]) {
      const w = makeWheel(wr, ww, lod, x, wr, rz, false);
      wheels.push(w);
      root.add(w);
    }
  }
  const deckY = wr * 2 + 0.1;
  const deckZ = L * 0.36;
  const front = L / 2;
  // Frame and axles.
  for (const s of [-1, 1]) k.box(0.3, 0.55, L * 0.9, M.dark, s * 0.3, wr + 0.1, -0.1);
  k.rbox(1.0, 0.7, 0.8, M.dark, 0, wr, rz, 0.15);
  k.cyl(0.22, 0.22, W - 0.8, M.dark, 0, wr, rz, "x", 12);
  // Deck over the front tyres.
  k.rbox(W, 0.16, 2.4, body, 0, deckY, deckZ, 0.04);
  for (const s of [-1, 1]) {
    k.beam([s * 0.55, wr + 0.3, front - 0.3], [s * (W / 2 - 0.2), deckY - 0.1, front - 0.2], 0.25, 0.3, body);
    k.beam([s * 0.55, wr + 0.3, deckZ - 1.0], [s * (W / 2 - 0.2), deckY - 0.1, deckZ - 1.1], 0.25, 0.3, body);
  }
  // Radiator housing with the big black grille, under the deck.
  k.rbox(1.9, deckY - 0.5, 1.6, body, 0, (deckY + 0.5) / 2, deckZ + 0.3, 0.08);
  k.box(1.8, deckY - 0.7, 0.08, M.dark, 0, (deckY + 0.6) / 2, front + 0.02);
  k.rbox(W * 0.8, 0.45, 0.45, body, 0, wr * 0.55, front, 0.06);
  for (const s of [-1, 1]) k.rbox(0.45, 0.45, 0.25, M.yellowDark, s * 0.55, wr * 0.55, front + 0.32, 0.05);
  lampPair(k, W * 0.4, deckY - 0.12, front + 0.02, 0.2);
  // Cab on the left (+x), air cleaners and muffler on the right.
  cabin(k, 1.75, 1.55, 1.9, M.dark, 0.9, deckY + 0.08, deckZ - 0.1);
  if (hi) {
    k.slats(11, [0, 0.75, front + 0.07], [0, deckY - 0.25, front + 0.07], [1.7, 0.05, 0.05], M.dark);
    k.slats(4, [-0.6, (deckY + 0.6) / 2, front + 0.08], [0.6, (deckY + 0.6) / 2, front + 0.08], [0.05, deckY - 0.8, 0.06], M.steel);
    for (const s of [0.35, 0.95]) k.cyl(0.28, 0.28, 1.4, M.yellowDark, -s - 0.3, deckY + 0.36, deckZ - 0.2, "z", 14);
    k.cyl(0.25, 0.25, 0.8, M.steel, -1.4, deckY + 0.5, deckZ - 1.0, "x", 12);
    // Rails around the deck.
    const ry = deckY + 1.0;
    k.rail([[-W / 2 + 0.05, ry, front - 0.05], [-0.05, ry, front - 0.05]], deckY, M.dark);
    k.rail([[0.3, ry, front - 0.05], [W / 2 - 0.05, ry, front - 0.05], [W / 2 - 0.05, ry, deckZ - 1.15]], deckY, M.dark);
    k.rail([[-W / 2 + 0.05, ry, front - 0.05], [-W / 2 + 0.05, ry, deckZ - 1.15]], deckY, M.dark);
    // Diagonal stairway across the front: ground on the right (-x) up to the deck centre.
    const a: [number, number, number] = [-W / 2 + 0.2, 0.5, front + 0.45];
    const b: [number, number, number] = [0.15, deckY, front + 0.45];
    for (const dz of [-0.28, 0.28]) k.tube([a[0], a[1], a[2] + dz], [b[0], b[1], b[2] + dz], 0.04, M.dark);
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      k.box(0.24, 0.04, 0.56, M.dark, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2]);
    }
    k.tube([a[0], a[1] + 0.95, a[2] + 0.3], [b[0], b[1] + 0.95, b[2] + 0.3], 0.03, M.dark);
    for (let i = 0; i <= 2; i++) {
      const t = i / 2;
      const p: [number, number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + 0.3];
      k.tube(p, [p[0], p[1] + 0.95, p[2]], 0.025, M.dark);
    }
    // Bumper ladders and front mirror arm.
    for (const s of [-1, 1]) ladder(k, s * (W / 2 - 0.45), 0.1, wr * 0.75, front + 0.15, front + 0.15, 0.4);
    k.tube([-W / 2 + 0.1, deckY, front - 0.1], [-W / 2 - 0.3, deckY + 1.2, front + 0.3], 0.03, M.dark);
    k.rbox(0.1, 0.35, 0.25, M.dark, -W / 2 - 0.32, deckY + 1.35, front + 0.3, 0.03);
    // Mud guards behind the front tyres, fuel and hydraulic tanks between the axles.
    for (const s of [-1, 1]) k.box(0.9, 1.2, 0.08, M.dark, s * (W / 2 - 0.15), wr + 0.3, fz - wr - 0.15);
    k.rbox(0.9, 0.9, 1.6, body, 1.25, wr + 0.2, 0.0, 0.12);
    k.rbox(0.8, 0.8, 1.4, M.dark, -1.25, wr + 0.2, 0.0, 0.1);
    lampPair(k, W * 0.3, wr + 0.3, -L / 2 - 0.05, 0.16, true);
  }
  if (k.ultra) {
    D.grille(k, [0, (deckY + 0.6) / 2, front + 0.1], { axis: "z", sign: 1 }, 1.7, deckY - 0.85, M.dark);
    D.treadStep(k, -0.95, deckY + 0.09, deckZ, 1.75, 2.2, M.yellowDark);
    k.box(W - 0.1, 0.12, 0.025, M.dark, 0, deckY + 0.14, front - 0.03);
    for (const s of [-1, 1] as const) {
      // Front suspension struts, radiator side doors, mud flaps, frame bolts, tow hooks, lights.
      k.cyl(0.17, 0.17, 0.9, M.dark, s * (W / 2 - 0.85), wr + 0.75, fz, "y", 16);
      k.cyl(0.11, 0.11, 0.6, M.chrome, s * (W / 2 - 0.85), wr + 0.25, fz, "y", 16);
      D.accessDoor(k, [s * 0.95, deckY * 0.55 + 0.25, deckZ + 0.3], { axis: "x", sign: s }, 1.1, deckY * 0.42, body);
      k.box(ww * 2 + 0.1, 0.8, 0.03, M.rubber, s * (W / 2 - 0.15 - ww / 2 - 0.03), 0.7, rz - wr - 0.25);
      k.bolts([s * 0.46, wr + 0.25, -3.2], [s * 0.46, wr + 0.25, 3.0], 22, "x", 0.025, M.steel);
      k.add(new THREE.TorusGeometry(0.1, 0.03, 8, 16), M.red, s * 0.9, wr * 0.4, front + 0.28);
      D.workLight(k, s * 1.25, wr * 0.62, front + 0.24, 0.2, 1);
      D.workLight(k, s * (W / 2 - 0.3), deckY + 1.12, front - 0.05, 0.16, 1);
      k.box(0.12, 0.12, 0.02, M.reflector, s * 0.3, wr + 0.1, -L * 0.45 - 0.16);
      // Hoist hoses from the hydraulic tank to each ram.
      k.hose([[-1.0, wr - 0.05, 0.5], [-0.6 + s * 0.1, wr - 0.45, 0.6], [s * 0.75, wr - 0.4, 0.55]], 0.04, M.rubber, 8);
    }
    // Fuel tank straps, filler and gauge; hydraulic tank filler and sight glass.
    for (const z of [-0.45, 0.45]) {
      k.box(0.95, 0.03, 0.07, M.dark, 1.25, wr + 0.66, z);
      k.box(0.03, 0.9, 0.07, M.dark, 1.71, wr + 0.2, z);
    }
    D.fillerCap(k, 1.25, wr + 0.65, 0.0, 0.09);
    k.cyl(0.06, 0.06, 0.02, M.white, 1.71, wr + 0.3, 0.0, "x", 14);
    D.fillerCap(k, -1.25, wr + 0.6, 0.4, 0.07);
    k.box(0.02, 0.4, 0.07, M.lens, -1.66, wr + 0.2, -0.2);
    // Rear differential cover bolts and breather.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      k.bolt(Math.cos(a) * 0.26, wr + Math.sin(a) * 0.26, rz - 0.41, "z", 0.022, M.steel);
    }
    // Air cleaner end caps, bands, precleaners and intake hoses.
    for (const s of [0.35, 0.95]) {
      const x = -s - 0.3;
      k.cyl(0.3, 0.3, 0.06, M.dark, x, deckY + 0.36, deckZ + 0.52, "z", 20);
      for (const z of [deckZ - 0.6, deckZ + 0.2]) k.add(new THREE.TorusGeometry(0.29, 0.018, 6, 24), M.steel, x, deckY + 0.36, z);
      k.cyl(0.12, 0.1, 0.25, M.dark, x, deckY + 0.72, deckZ + 0.3, "y", 14);
      k.hose([[x, deckY + 0.36, deckZ - 0.92], [x, deckY + 0.05, deckZ - 1.08], [x * 0.5, deckY - 0.35, deckZ - 1.0]], 0.09, M.rubber, 10);
    }
    D.coverPlate(k, [-1.25, wr * 0.55, front + 0.23], { axis: "z", sign: 1 }, 0.6, 0.35, M.dark);
    k.cyl(0.06, 0.1, 0.22, M.dark, 0.35, deckY - 0.15, front + 0.05, "z", 14);
  }
  k.into(root);

  const bedLen = L * 0.7;
  const bedH = 1.7;
  const bw = W * 1.0;
  const bed = new THREE.Group();
  bed.position.set(0, wr + 1.1, -L * 0.48);
  const bk = new Kit(lod);
  const canopyLen = front - (bed.position.z + bedLen) + 0.15;
  const cy = bedH + 0.75;
  if (hi) {
    // Floor with a raised tail, sides that slope down to the rear, ribs, front wall and canopy.
    bk.beam([0, 0.1, bedLen], [0, 0.1, 1.5], bw - 0.1, 0.12, body);
    bk.beam([0, 0.1, 1.5], [0, 0.55, 0], bw - 0.1, 0.12, body);
    const side: [number, number][] = [[0, 0.5], [1.5, 0.05], [bedLen, 0.05], [bedLen, bedH + 0.35], [0, bedH - 0.3]];
    for (const s of [-1, 1]) {
      bk.profile(side, 0.1, body, s * (bw / 2 - 0.05));
      bk.tube([s * (bw / 2), bedH - 0.3, 0.05], [s * (bw / 2), bedH + 0.35, bedLen], 0.1, body);
      for (let i = 0; i < 6; i++) {
        const z = 0.5 + (i / 5) * (bedLen - 0.9);
        const top = bedH - 0.3 + (0.65 * z) / bedLen;
        bk.box(0.14, top - 0.15, 0.14, body, s * (bw / 2 + 0.06), (top + 0.15) / 2, z);
      }
      bk.beam([s * (bw / 2 + 0.05), 0.4, 0.4], [s * (bw / 2 + 0.05), 0.15, bedLen - 0.3], 0.14, 0.18, M.yellowDark);
    }
    bk.box(bw, cy, 0.12, body, 0, cy / 2, bedLen);
    bk.slats(4, [0, 0.4, bedLen + 0.08], [0, cy - 0.2, bedLen + 0.08], [bw, 0.1, 0.1], body);
    bk.rbox(bw + 0.25, 0.14, canopyLen, body, 0, cy, bedLen + canopyLen / 2, 0.04);
    bk.slats(5, [0, cy - 0.12, bedLen + 0.3], [0, cy - 0.12, bedLen + canopyLen - 0.2], [bw * 0.95, 0.12, 0.1], M.yellowDark);
    for (const s of [-1, 1]) bk.beam([s * (bw / 2 + 0.05), cy - 0.1, bedLen + canopyLen - 0.1], [s * (bw / 2 + 0.05), cy - 0.6, bedLen], 0.1, 0.14, body);
    bk.slats(5, [0, -0.08, 0.6], [0, -0.08, bedLen - 0.4], [1.6, 0.16, 0.14], M.yellowDark);
    for (const s of [-1, 1]) bk.cyl(0.16, 0.16, 0.4, M.steel, s * 0.6, -0.05, 0.1, "x", 12);
  } else {
    bk.box(bw, 0.14, bedLen, body, 0, 0.07, bedLen / 2);
    for (const s of [-1, 1]) bk.box(0.12, bedH, bedLen, body, s * (bw / 2 - 0.06), bedH / 2, bedLen / 2);
    bk.box(bw, bedH, 0.12, body, 0, bedH / 2, bedLen - 0.06);
    bk.box(bw, 0.14, canopyLen, body, 0, cy, bedLen + canopyLen / 2);
  }
  if (bk.ultra) {
    // Floor liner seams, tail wear strip, body pivot caps, canopy lights, side reflectors.
    for (let i = 1; i < 5; i++) {
      const z = 1.5 + (i * (bedLen - 1.5)) / 5;
      D.seam(bk, [-bw / 2 + 0.15, 0.17, z], [bw / 2 - 0.15, 0.17, z], M.yellowDark, 0.02);
    }
    for (const x of [-0.6, 0.6]) D.seam(bk, [x, 0.17, 1.5], [x, 0.17, bedLen - 0.1], M.yellowDark, 0.02);
    D.wearPlate(bk, [0, 0.62, 0.15], { axis: "y", sign: 1 }, bw - 0.3, 0.3);
    for (const s of [-1, 1] as const) {
      D.pinCap(bk, s * 0.82, -0.05, 0.1, 0.16, s);
      D.workLight(bk, s * 1.2, cy - 0.2, bedLen + canopyLen - 0.15, 0.16, 1);
      bk.box(0.02, 0.1, 0.16, M.reflector, s * (bw / 2 + 0.14), bedH - 0.1, 0.6);
      bk.box(0.5, 0.08, 0.5, M.dark, s * 0.75, -0.12, bedLen * 0.5);
      for (let i = 0; i < 6; i++) {
        const z = 0.5 + (i / 5) * (bedLen - 0.9);
        bk.box(0.12, 0.3, 0.3, body, s * (bw / 2 + 0.06), 0.3, z);
      }
    }
  }
  bk.into(bed);
  const bedLoad = new BedLoad(bedBox("HT-60", bed), hi, hi);
  bed.add(bedLoad.mesh);
  root.add(bed);
  const rams: Ram[] = [];
  if (hi) for (const s of [-1, 1]) rams.push(new Ram(root, anchor(root, s * 0.75, wr - 0.25, 0.4), anchor(bed, s * 0.75, -0.05, bedLen * 0.5), 0.17, 1.3, M.dark, M.chrome, lod, M.rubber));
  return { root, update: haulerUpdate(root, wheels, wr, bed, bedLoad, rams, true, null) };
}

/**
 * DT-20: articulated dump truck. Tractor with a sloping hood and centred cab that steers about a
 * hitch, a rear frame on a tandem bogie, and a high-sided body with side hoist rams.
 */
function buildArticulatedHauler(lod: Lod): PartView {
  const hi = lod > 0;
  const W = 2.7;
  const wr = 0.78;
  const ww = 0.62;
  const body = M.yellow;
  const root = new THREE.Group();
  const wheels: THREE.Group[] = [];
  const hitchZ = 0.62;
  const frontAxle = 2.45;
  const wx = W / 2 - 0.12;
  // Front unit: everything inside `front` yaws about the hitch.
  const front = new THREE.Group();
  front.position.z = hitchZ;
  root.add(front);
  const fInner = new THREE.Group();
  fInner.position.z = -hitchZ;
  front.add(fInner);
  const k = new Kit(lod);
  for (const sd of [-1, 1]) {
    const w = makeWheel(wr, ww, lod, sd * wx, wr, frontAxle, false);
    wheels.push(w);
    fInner.add(w);
  }
  k.box(0.9, 0.45, 2.9, M.dark, 0, wr + 0.05, 2.05);
  const hoodTop = wr + 1.35;
  const nose = 3.6;
  const hood: [number, number][] = [[2.05, wr + 0.25], [nose, wr + 0.25], [nose, wr + 0.85], [nose - 0.2, wr + 1.12], [2.05, hoodTop]];
  if (hi) k.profile(hood, 1.8, body, 0);
  else k.box(1.8, 1.05, 1.55, body, 0, wr + 0.78, 2.8);
  k.rbox(2.3, 0.75, 1.6, body, 0, wr + 0.6, 1.35, 0.1);
  cabin(k, 1.8, 1.5, 1.45, M.dark, 0, wr + 0.97, 1.42);
  k.rbox(2.3, 0.28, 0.3, M.dark, 0, wr + 0.05, nose + 0.08, 0.05);
  lampPair(k, 0.62, wr + 0.6, nose + 0.03, 0.14);
  if (hi) {
    k.box(1.0, 0.5, 0.05, M.dark, 0, wr + 0.6, nose + 0.01);
    k.slats(5, [0, wr + 0.42, nose + 0.04], [0, wr + 0.78, nose + 0.04], [0.9, 0.04, 0.03], M.steel);
    for (const s of [-1, 1]) k.box(0.05, 0.6, 0.9, M.dark, s * 0.91, wr + 0.9, 2.6);
    k.box(0.2, 0.12, 0.25, M.red, 0, wr - 0.12, nose + 0.2);
    // Arched front fenders.
    for (const sd of [-1, 1]) {
      const R = wr + 0.12;
      const seg = 6;
      for (let i = 0; i < seg; i++) {
        const a0 = 0.15 * Math.PI + (i / seg) * 0.7 * Math.PI;
        const a1 = 0.15 * Math.PI + ((i + 1) / seg) * 0.7 * Math.PI;
        k.beam([sd * wx, wr + Math.sin(a0) * R, frontAxle + Math.cos(a0) * R], [sd * wx, wr + Math.sin(a1) * R, frontAxle + Math.cos(a1) * R], ww + 0.18, 0.06, body);
      }
    }
    exhaust(k, 0.75, wr + 0.95, 0.85, 1.1, 0.06);
    ladder(k, 1.25, 0.25, wr + 0.95, 1.75, 1.6, 0.35);
    k.rail([[1.2, wr + 1.95, 1.0], [1.2, wr + 1.95, 2.1]], wr + 0.97, M.dark);
    k.rail([[-1.2, wr + 1.95, 1.0], [-1.2, wr + 1.95, 2.1]], wr + 0.97, M.dark);
    k.cyl(0.18, 0.18, 0.5, M.dark, 0, wr + 0.1, hitchZ, "y", 14);
  }
  if (k.ultra) {
    D.grille(k, [0, wr + 0.6, nose + 0.03], { axis: "z", sign: 1 }, 0.95, 0.45, M.dark, 8);
    for (const s of [-1, 1] as const) {
      D.accessDoor(k, [s * 0.905, wr + 0.55, 3.05], { axis: "x", sign: s }, 0.8, 0.45, body);
      D.grille(k, [s * 0.935, wr + 0.9, 2.6], { axis: "x", sign: s }, 0.85, 0.55, M.dark, 6);
      // Steering rams across the hitch.
      k.cyl(0.07, 0.07, 0.6, M.yellow, s * 0.42, wr + 0.1, hitchZ + 0.55, "z", 14);
      k.cyl(0.035, 0.035, 0.5, M.chrome, s * 0.42, wr + 0.1, hitchZ + 0.05, "z", 10);
      k.box(ww + 0.1, 0.5, 0.03, M.rubber, s * wx, wr * 0.55, frontAxle - wr - 0.15);
      D.seam(k, [s * 0.6, hoodTop + 0.01, 2.1], [s * 0.6, wr + 1.13, nose - 0.25], M.yellowDark, 0.02);
      k.bolts([s * 0.46, wr + 0.05, 0.9], [s * 0.46, wr + 0.05, 3.3], 12, "x", 0.02, M.steel);
      k.add(new THREE.TorusGeometry(0.08, 0.025, 6, 14), M.red, s * 0.7, wr - 0.05, nose + 0.24);
    }
    k.cyl(0.1, 0.12, 0.35, M.dark, -0.55, hoodTop + 0.1, 2.3, "y", 16);
    k.cyl(0.15, 0.15, 0.05, M.dark, -0.55, hoodTop + 0.3, 2.3, "y", 16);
    for (const y of [wr + 0.4, wr - 0.2]) {
      k.cyl(0.13, 0.13, 0.12, M.steel, 0, y, hitchZ, "y", 16);
      D.greasePoint(k, 0, y + 0.07, hitchZ + 0.08, "y");
    }
    k.cyl(0.07, 0.07, 1.4, M.dark, 0, wr - 0.05, hitchZ + 0.5, "z", 12);
    k.cyl(0.05, 0.05, 0.35, M.steel, 0, wr + 0.05, nose + 0.2, "y", 12);
  }
  k.into(fInner);

  // Rear unit on a tandem bogie.
  const rk = new Kit(lod);
  const ax: number[] = [-1.05, -2.75];
  for (const z of ax) for (const sd of [-1, 1]) {
    const w = makeWheel(wr, ww, lod, sd * wx, wr, z, false);
    wheels.push(w);
    root.add(w);
  }
  rk.box(0.9, 0.45, 3.9, M.dark, 0, wr + 0.15, -1.35);
  rk.beam([0, wr + 0.15, 0.6], [0, wr + 0.15, hitchZ - 0.05], 0.6, 0.4, M.dark);
  if (hi) {
    for (const sd of [-1, 1]) {
      rk.rbox(0.25, 0.4, 2.2, body, sd * 0.62, wr, -1.9, 0.06);
      rk.cyl(0.2, 0.2, 0.3, M.steel, sd * 0.62, wr, -1.9, "x", 12);
      rk.box(0.06, 0.7, 0.5, M.dark, sd * wx, wr + 0.15, -3.75);
    }
    for (const z of ax) rk.cyl(0.12, 0.12, W - 0.5, M.dark, 0, wr, z, "x", 10);
    lampPair(rk, 0.9, wr + 0.4, -3.75, 0.12, true);
  }
  if (rk.ultra) {
    for (const s of [-1, 1] as const) {
      D.pinCap(rk, s * 0.77, wr, -1.9, 0.2, s);
      rk.box(ww + 0.1, 0.55, 0.03, M.rubber, s * wx, wr * 0.55, ax[1]! - wr - 0.12);
      rk.bolts([s * 0.46, wr + 0.25, -3.2], [s * 0.46, wr + 0.25, 0.4], 16, "x", 0.02, M.steel);
    }
    for (const z of ax) {
      rk.sphere(0.26, M.dark, 0, wr, z, 16, 0.9);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        rk.bolt(Math.cos(a) * 0.2, wr + Math.sin(a) * 0.2, z - 0.24, "z", 0.016, M.steel);
      }
    }
    D.chevrons(rk, [0, wr + 0.15, -3.31], { axis: "z", sign: -1 }, 0.9, 0.3);
    D.hoseRun(rk, [[0.3, wr + 0.42, 0.5], [0.3, wr + 0.42, -1.0], [0.3, wr + 0.42, -2.6]], 0.07, 0.025);
  }
  rk.into(root);

  const bedLen = 4.05;
  const bedH = 1.3;
  const bw = W + 0.1;
  const bed = new THREE.Group();
  bed.position.set(0, wr + 0.72, -3.45);
  const bk = new Kit(lod);
  if (hi) {
    bk.beam([0, 0.1, bedLen], [0, 0.1, 1.1], bw - 0.4, 0.12, body);
    bk.beam([0, 0.1, 1.1], [0, 0.45, 0], bw - 0.4, 0.12, body);
    const side: [number, number][] = [[0, 0.45], [1.1, 0.05], [bedLen, 0.05], [bedLen, bedH + 0.25], [0.2, bedH]];
    for (const s of [-1, 1]) {
      bk.profile(side, 0.08, body, s * (bw / 2 - 0.04));
      // Lower chamfer panel, top rail and ribs.
      bk.box(0.08, 0.5, bedLen - 1.0, body, s * (bw / 2 - 0.25), 0.2, bedLen / 2 + 0.5, 0, 0, s * 0.7);
      bk.tube([s * (bw / 2 + 0.02), bedH, 0.2], [s * (bw / 2 + 0.02), bedH + 0.25, bedLen], 0.07, body);
      for (let i = 0; i < 4; i++) {
        const z = 0.9 + i * ((bedLen - 1.3) / 3);
        const top = bedH + (0.25 * z) / bedLen;
        bk.box(0.1, top - 0.35, 0.12, body, s * (bw / 2 + 0.04), (top + 0.35) / 2, z);
      }
    }
    bk.box(bw, bedH + 0.45, 0.1, body, 0, (bedH + 0.45) / 2, bedLen);
    bk.rbox(bw, 0.1, 0.55, body, 0, bedH + 0.45, bedLen + 0.25, 0.03);
    bk.slats(3, [0, 0.4, bedLen + 0.07], [0, bedH, bedLen + 0.07], [bw - 0.2, 0.08, 0.08], body);
    bk.slats(4, [0, -0.06, 0.5], [0, -0.06, bedLen - 0.3], [1.1, 0.14, 0.12], M.yellowDark);
    for (const s of [-1, 1]) bk.cyl(0.12, 0.12, 0.3, M.steel, s * 0.45, -0.05, 0.1, "x", 10);
  } else {
    bk.box(bw, 0.14, bedLen, body, 0, 0.07, bedLen / 2);
    for (const s of [-1, 1]) bk.box(0.12, bedH, bedLen, body, s * (bw / 2 - 0.06), bedH / 2, bedLen / 2);
    bk.box(bw, bedH, 0.12, body, 0, bedH / 2, bedLen - 0.06);
  }
  if (bk.ultra) {
    for (let i = 1; i < 4; i++) {
      const z = 1.1 + (i * (bedLen - 1.1)) / 4;
      D.seam(bk, [-bw / 2 + 0.3, 0.17, z], [bw / 2 - 0.3, 0.17, z], M.yellowDark, 0.02);
    }
    D.wearPlate(bk, [0, 0.52, 0.1], { axis: "y", sign: 1 }, bw - 0.6, 0.3);
    for (const s of [-1, 1] as const) {
      D.pinCap(bk, s * 0.62, -0.05, 0.1, 0.12, s);
      bk.box(0.02, 0.08, 0.14, M.reflector, s * (bw / 2 + 0.1), bedH - 0.1, 0.5);
      bk.bolts([s * (bw / 2 + 0.07), bedH + 0.02, 0.4], [s * (bw / 2 + 0.07), bedH + 0.24, bedLen - 0.1], 10, "x", 0.018, M.steel);
    }
  }
  bk.into(bed);
  const bedLoad = new BedLoad(bedBox("DT-20", bed), hi, hi);
  bed.add(bedLoad.mesh);
  root.add(bed);
  const rams: Ram[] = [];
  if (hi) for (const s of [-1, 1]) rams.push(new Ram(root, anchor(root, s * 0.75, wr + 0.2, 0.2), anchor(bed, s * (bw / 2 + 0.1), 0.6, bedLen * 0.5), 0.1, 1.2, M.dark, M.chrome, lod, M.rubber));
  return { root, update: haulerUpdate(root, wheels, wr, bed, bedLoad, rams, false, front) };
}

const buildDozer: Builder = (lod) => {
  const hi = lod > 0;
  const root = new THREE.Group();
  const k = new Kit(lod);
  for (const s of [-1, 1]) track(k, 4.0, 0.8, 0.95, s * 1.3);
  if (hi) {
    k.rbox(2.4, 0.6, 3.0, M.yellow, 0, 1.0, -0.2, 0.1);
    k.rbox(2.0, 0.95, 1.9, M.yellow, 0, 1.45, 0.75, 0.16);
    k.slats(6, [0, 1.15, 1.72], [0, 1.75, 1.72], [1.6, 0.05, 0.05], M.dark);
    k.box(1.7, 0.75, 0.03, M.dark, 0, 1.45, 1.69);
    for (const s of [-1, 1]) k.slats(5, [s * 1.01, 1.75, 0.2], [s * 1.01, 1.75, 1.3], [0.03, 0.35, 0.06], M.dark);
    exhaust(k, 0.55, 1.9, 0.9, 0.7, 0.08);
    k.cyl(0.11, 0.13, 0.35, M.dark, -0.5, 2.05, 1.1, "y", 12);
    for (const s of [-1, 1]) k.rbox(0.5, 0.1, 4.2, M.yellowDark, s * 1.3, 1.02, 0, 0.03);
    k.rail([[-1.1, 2.1, -1.3], [-1.1, 2.1, 0.0]], 1.3, M.yellow);
    // Rear ripper.
    k.rbox(2.2, 0.9, 0.8, M.dark, 0, 1.2, -1.9, 0.12);
    k.beam([0, 1.0, -2.2], [0, 1.1, -3.0], 1.6, 0.25, M.yellowDark);
    k.beam([0, 1.1, -2.95], [0, 0.05, -3.2], 0.18, 0.35, M.yellowDark);
    k.box(0.16, 0.12, 0.3, M.dark, 0, 0.02, -3.25);
    lampPair(k, 0.8, 1.9, 1.75, 0.13);
  } else {
    k.box(2.4, 0.6, 3.0, M.yellow, 0, 1.0, -0.2);
    k.box(2.4, 0.9, 1.7, M.yellow, 0, 1.45, 0.7);
    k.box(2.2, 0.9, 0.8, M.dark, 0, 1.2, -1.9);
  }
  cabin(k, 1.6, 1.5, 1.6, M.yellow, 0, 1.5, -0.7);
  if (k.ultra) {
    D.grille(k, [0, 1.45, 1.7], { axis: "z", sign: 1 }, 1.6, 0.7, M.dark, 10);
    D.coverPlate(k, [0, 1.925, 0.45], { axis: "y", sign: 1 }, 1.2, 0.6, M.yellow);
    D.fillerCap(k, -0.8, 1.3, -1.4, 0.08);
    D.chevrons(k, [0, 1.5, -2.3], { axis: "z", sign: -1 }, 1.6, 0.22);
    k.box(0.2, 0.12, 0.2, M.wear, 0, -0.02, -3.32);
    for (const s of [-1, 1] as const) {
      D.accessDoor(k, [s * 1.0, 1.4, 1.1], { axis: "x", sign: s }, 0.7, 0.55, M.yellow);
      D.treadStep(k, s * 1.3, 1.1, -1.25, 0.45, 0.35);
      k.bolts([s * 1.3, 1.08, -1.9], [s * 1.3, 1.08, 1.9], 14, "y", 0.02, M.steel);
      k.tube([s * 0.55, 1.5, -2.1], [s * 0.55, 1.2, -2.8], 0.08, M.yellow, 14);
      k.tube([s * 0.55, 1.3, -2.55], [s * 0.55, 1.12, -2.95], 0.04, M.chrome, 10);
      D.workLight(k, s * 0.8, 1.75, -2.32, 0.14, -1);
      k.hose([[s * 0.7, 1.95, 1.4], [s * 0.85, 1.85, 1.75], [s * 0.85, 1.6, 2.0]], 0.03, M.rubber, 8);
    }
  }
  k.into(root);
  const arm = new THREE.Group();
  arm.position.set(0, 0.75, 0.8);
  const ak = new Kit(lod);
  for (const s of [-1, 1]) {
    if (hi) {
      ak.rbox(0.22, 0.32, 2.7, M.yellowDark, s * 1.5, 0, 1.2, 0.05);
      ak.cyl(0.16, 0.16, 0.35, M.steel, s * 1.5, 0, -0.1, "x", 12);
    } else ak.box(0.2, 0.3, 2.6, M.steel, s * 1.5, 0, 1.2);
  }
  if (ak.ultra) {
    for (const s of [-1, 1] as const) {
      D.pinCap(ak, s * 1.68, 0, -0.1, 0.16, s);
      ak.bolts([s * 1.62, 0.08, 0.3], [s * 1.62, 0.08, 2.3], 8, "x", 0.02, M.steel);
      D.seam(ak, [s * 1.5, 0.17, 0.1], [s * 1.5, 0.17, 2.4], M.yellow, 0.02);
    }
  }
  ak.into(arm);
  const blade = new THREE.Group();
  blade.position.z = 2.6;
  const bw = DOZER_BLADE.halfWidth * 2;
  const bk = new Kit(lod);
  if (hi) {
    // Curved moldboard from segments plus end bits, top rail and back bracing.
    const segs = 8;
    for (let i = 0; i < segs; i++) {
      const a0 = -0.55 + (i / segs) * 1.5;
      const a1 = -0.55 + ((i + 1) / segs) * 1.5;
      const p = (a: number): [number, number, number] => [0, 0.3 - Math.sin(a) * 0.75, 0.35 - Math.cos(a) * 0.55];
      bk.beam(p(a0), p(a1), bw, 0.08, M.yellowDark);
    }
    bk.box(bw + 0.05, 0.16, 0.35, M.dark, 0, -0.32, 0.1);
    for (const s of [-1, 1]) {
      bk.box(0.08, 1.35, 0.5, M.yellowDark, s * (bw / 2 + 0.01), 0.3, 0.05);
      bk.box(0.1, 0.25, 0.3, M.dark, s * (bw / 2 + 0.01), -0.3, 0.12);
    }
    bk.tube([-bw / 2, 0.95, -0.05], [bw / 2, 0.95, -0.05], 0.07, M.yellowDark);
    bk.slats(5, [-1.4, 0.3, -0.22], [1.4, 0.3, -0.22], [0.1, 1.1, 0.12], M.yellowDark);
  } else {
    bk.box(bw, 1.2, 0.3, M.yellowDark, 0, 0.3, 0);
    bk.box(bw, 0.15, 0.4, M.steel, 0, -0.3, 0.05);
  }
  if (bk.ultra) {
    bk.bolts([-bw / 2 + 0.2, -0.3, 0.29], [bw / 2 - 0.2, -0.3, 0.29], 16, "z", 0.025, M.steel);
    for (const s of [-1, 1] as const) {
      bk.box(0.12, 0.3, 0.32, M.wear, s * (bw / 2 + 0.03), -0.28, 0.14);
      bk.bolts([s * (bw / 2 + 0.1), -0.35, 0.05], [s * (bw / 2 + 0.1), -0.2, 0.22], 3, "x", 0.022, M.steel);
      D.pinCap(bk, s * 1.5, 0, -0.2, 0.14, s);
    }
    for (let i = 0; i < 7; i++) D.seam(bk, [-1.5 + i * 0.5, 0.9, -0.12], [-1.5 + i * 0.5, -0.15, -0.2], M.yellow, 0.02);
  }
  bk.into(blade);
  arm.add(blade);
  root.add(arm);
  const rams: Ram[] = [];
  if (hi) for (const s of [-1, 1]) rams.push(new Ram(root, anchor(root, s * 0.85, 1.9, 1.55), anchor(blade, s * 0.85, 0.85, -0.2), 0.1, 0.9, M.yellow, M.chrome, lod, M.rubber));
  return {
    root,
    update(v) {
      rig(root, v);
      // Put the cutting edge where the simulation cuts: lift offset from the track plane, and tilt.
      const edge = dozerBladeOffset(v.j[0]);
      arm.rotation.x = Math.asin(Math.max(-0.9, Math.min(0.9, (0.75 - 0.375 - edge) / 2.6)));
      blade.rotation.z = dozerBladeTilt(v.j[1]);
      updateRams(root, rams);
    },
  };
};

function loaderRig(kind: "WL" | "SS" | "BH", lod: Lod): PartView {
  const hi = lod > 0;
  const root = new THREE.Group();
  const s = kind === "WL" ? 1 : kind === "SS" ? 0.6 : 0.7;
  const wheels: THREE.Group[] = [];
  const wr = 0.8 * s + 0.1;
  const L = kind === "WL" ? 5.4 : kind === "SS" ? 2.6 : 4.2;
  const W = kind === "WL" ? 2.9 : kind === "SS" ? 1.7 : 2.3;
  const k = new Kit(lod);
  const bodyH = 0.8 * s;
  if (hi) {
    k.rbox(W * 0.62, bodyH, L * 0.8, M.yellow, 0, wr + 0.4, 0, 0.1);
    // Rear engine bonnet with grille and counterweight.
    k.rbox(W * 0.8, 0.9 * s, L * 0.27, M.yellow, 0, wr + 0.55, -L * 0.35, 0.14);
    k.slats(6, [0, wr + 0.3, -L * 0.49], [0, wr + 0.3 + 0.75 * s, -L * 0.49], [W * 0.6, 0.04, 0.04], M.dark);
    k.rbox(W * 0.85, 0.45 * s, 0.3, M.dark, 0, wr + 0.15, -L * 0.48, 0.08);
    for (const sd of [-1, 1]) k.slats(4, [sd * W * 0.405, wr + 0.65, -L * 0.42], [sd * W * 0.405, wr + 0.65, -L * 0.28], [0.03, 0.4 * s, 0.05], M.dark);
    exhaust(k, W * 0.2, wr + 0.55 + 0.45 * s, -L * 0.3, 0.5 * s + 0.2, 0.06 + 0.03 * s);
    lampPair(k, W * 0.33, wr + 0.6, -L * 0.5, 0.12, true);
    if (kind === "WL") {
      k.cyl(0.25, 0.25, 0.7, M.steel, 0, wr + 0.35, 0.1 * L, "y", 14);
      ladder(k, -W * 0.36, 0.3, wr + 0.6, -L * 0.1, -L * 0.13, 0.4);
    }
  } else {
    k.box(W * 0.85, bodyH, L * 0.8, M.yellow, 0, wr + 0.4, 0);
    k.box(W * 0.8, 0.9 * s, L * 0.25, M.dark, 0, wr + 0.5, -L * 0.36);
  }
  cabin(k, W * 0.6, 1.5 * s + 0.3, L * 0.3, M.yellow, 0, wr + 0.8, -L * 0.12);
  const pos: number[] = [L * 0.3, -L * 0.3];
  for (const z of pos) {
    for (const sd of [-1, 1]) {
      const w = makeWheel(wr, 0.55 * s + 0.15, lod, sd * (W / 2 - 0.1), wr, z, false);
      wheels.push(w);
      root.add(w);
      if (hi) k.rbox(0.62 * s + 0.2, 0.08, wr * 1.6, M.yellowDark, sd * (W / 2 - 0.1), wr * 2 + 0.06, z, 0.03);
    }
    if (hi) k.cyl(0.12, 0.12, W - 0.4, M.dark, 0, wr, z, "x", 10);
  }
  const armLen = kind === "WL" ? 3.4 : kind === "SS" ? 2.2 : 2.6;
  const pivotY = wr + (kind === "WL" ? 0.9 : 0.8);
  if (hi) for (const sd of [-1, 1]) k.rbox(0.14, pivotY - wr + 0.3, 0.6, M.yellowDark, sd * W * 0.32, (pivotY + wr) / 2, L * 0.12, 0.04);
  if (k.ultra) {
    D.grille(k, [0, wr + 0.3 + 0.375 * s, -L * 0.49], { axis: "z", sign: -1 }, W * 0.6, 0.75 * s, M.dark);
    D.coverPlate(k, [0, wr + 0.55 + 0.45 * s, -L * 0.37], { axis: "y", sign: 1 }, W * 0.5, L * 0.15, M.yellow);
    D.fillerCap(k, -W * 0.22, wr + 0.4 + bodyH / 2, -L * 0.15, 0.07);
    D.chevrons(k, [0, wr + 0.15, -L * 0.48 - 0.16], { axis: "z", sign: -1 }, W * 0.8, 0.3);
    D.treadStep(k, -W * 0.36, wr * 0.55, -L * 0.05, 0.35, 0.2);
    D.hoseRun(k, [[0, wr + 0.82, -L * 0.1], [0, wr + 0.88, L * 0.1], [0, pivotY - 0.1, L * 0.2]], 0.08, 0.025);
    for (const sd of [-1, 1] as const) {
      D.accessDoor(k, [sd * W * 0.4, wr + 0.6, -L * 0.35], { axis: "x", sign: sd }, L * 0.2, 0.5 * s, M.yellow);
      D.seam(k, [sd * W * 0.31, wr + 0.4 + bodyH / 2, -L * 0.25], [sd * W * 0.31, wr + 0.4 + bodyH / 2, L * 0.35], M.yellowDark, 0.02);
      D.pinCap(k, sd * (W * 0.32 + 0.08), pivotY, L * 0.12, 0.12, sd);
      k.bolts([sd * W * 0.31, wr + 0.15, -L * 0.3], [sd * W * 0.31, wr + 0.15, L * 0.38], 12, "x", 0.02, M.steel);
    }
  }
  k.into(root);
  const arm = new THREE.Group();
  arm.position.set(0, pivotY, L * 0.12);
  const ak = new Kit(lod);
  for (const sd of [-1, 1]) {
    if (hi) {
      ak.beam([sd * W * 0.32, 0, 0], [sd * W * 0.32, 0.22, armLen * 0.55], 0.2, 0.34, M.yellowDark);
      ak.beam([sd * W * 0.32, 0.22, armLen * 0.55], [sd * W * 0.32, 0, armLen], 0.2, 0.3, M.yellowDark);
      ak.cyl(0.13, 0.13, 0.3, M.steel, sd * W * 0.32, 0, 0, "x", 12);
      ak.cyl(0.11, 0.11, 0.3, M.steel, sd * W * 0.32, 0, armLen, "x", 12);
    } else ak.box(0.2, 0.3, armLen, M.yellowDark, sd * W * 0.32, 0, armLen / 2);
  }
  if (hi) ak.beam([-W * 0.32, 0.15, armLen * 0.45], [W * 0.32, 0.15, armLen * 0.45], 0.25, 0.25, M.yellowDark);
  if (ak.ultra) {
    for (const sd of [-1, 1] as const) {
      const hx = sd * (W * 0.32 - 0.13);
      ak.hose([[hx, 0.22, 0.2], [hx, 0.42, armLen * 0.55], [hx, 0.15, armLen - 0.2]], 0.025, M.rubber, 8);
      D.pinCap(ak, sd * (W * 0.32 + 0.12), 0, armLen, 0.1, sd);
      D.pinCap(ak, sd * (W * 0.32 + 0.12), 0, 0, 0.12, sd);
      D.seam(ak, [sd * (W * 0.32 + 0.1), 0.05, 0.3], [sd * (W * 0.32 + 0.1), 0.25, armLen * 0.55], M.yellow, 0.018);
    }
  }
  ak.into(arm);
  const bucket = new THREE.Group();
  bucket.position.z = armLen;
  const bw = W * 1.05;
  const bkt = new THREE.Group();
  const bk = new Kit(lod);
  if (hi) {
    // Loader bucket: same shell as the excavator, rotated so the lip points forward-down.
    bucketShell(bk, bw, 1.5 * s + 0.5, 0.9 * s + 0.3, kind === "WL" ? 7 : 5);
    bk.into(bkt);
    bkt.position.set(0, -0.15, -0.1);
  } else {
    bk.box(bw, 0.12, 1.5 * s + 0.4, M.steel, 0, -0.1, 0.5 * s + 0.1);
    bk.box(bw, 0.9 * s + 0.2, 0.15, M.steel, 0, 0.3, 0);
    for (const sd of [-1, 1]) bk.box(0.1, 0.8 * s + 0.2, 1.3 * s, M.steel, (sd * bw) / 2, 0.25, 0.4 * s + 0.1);
    bk.into(bkt);
  }
  const forks = new THREE.Group();
  const fk = new Kit(lod);
  for (const fx of [-0.4, 0.4]) {
    fk.box(0.15, 0.08, 1.8, M.steel, fx, -0.1, 0.9);
    fk.box(0.15, 0.8, 0.08, M.steel, fx, 0.25, 0.04);
  }
  fk.box(1.3, 0.08, 0.1, M.steel, 0, 0.6, 0);
  fk.box(1.3, 0.08, 0.1, M.steel, 0, 0.0, 0);
  if (hi) fk.slats(5, [-0.55, 0.3, 0], [0.55, 0.3, 0], [0.04, 0.6, 0.04], M.steel);
  fk.into(forks);
  forks.visible = false;
  const loadMesh = new BedLoad({ w: bw * 0.88, l: (1.5 * s + 0.5) * 0.72, cx: 0, cy: -0.02, cz: (1.5 * s + 0.5) * 0.45, rimH: (0.9 * s + 0.3) * 0.55, heapH: 0.25 * s }, hi, hi);
  bucket.add(bkt, loadMesh.mesh, forks);
  arm.add(bucket);
  root.add(arm);
  const rams: Ram[] = [];
  if (hi) {
    for (const sd of [-1, 1]) rams.push(new Ram(root, anchor(root, sd * W * 0.22, wr + 0.35, L * 0.22), anchor(arm, sd * W * 0.22, -0.1, armLen * 0.45), 0.08 + 0.04 * s, 0.7 * s + 0.2, M.yellow, M.chrome, lod, M.rubber));
    rams.push(new Ram(arm, anchor(arm, 0, 0.5, armLen * 0.3), anchor(bucket, 0, 0.75 * s + 0.2, 0.0), 0.07 + 0.03 * s, 0.6 * s + 0.2, M.yellow, M.chrome, lod, M.rubber));
  }
  // Backhoe rear arm
  let rear: THREE.Group | null = null;
  let rBoom: THREE.Group | null = null;
  let rStick: THREE.Group | null = null;
  let rBucket: THREE.Group | null = null;
  let rLoad: BedLoad | null = null;
  if (kind === "BH") {
    rear = new THREE.Group();
    rear.position.set(0, BH_DIMS.h, -L * 0.5);
    rear.rotation.y = Math.PI;
    const BD = BH_DIMS;
    const sk = new Kit(lod);
    if (hi) {
      sk.rbox(0.6, 0.5, 0.5, M.yellowDark, 0, -0.1, 0.05, 0.08);
      sk.cyl(0.2, 0.2, 0.6, M.steel, 0, -0.1, 0.05, "y", 14);
    }
    if (sk.ultra) for (const sd of [-1, 1] as const) D.pinCap(sk, sd * 0.31, -0.1, 0.05, 0.14, sd);
    sk.into(rear);
    // Stabilisers either side of the swing frame.
    if (hi) {
      const st = new Kit(lod);
      for (const sd of [-1, 1]) {
        st.beam([sd * 0.9, BH_DIMS.h - 0.2, -L * 0.47], [sd * 1.35, 0.25, -L * 0.52], 0.18, 0.22, M.yellowDark);
        st.rbox(0.45, 0.08, 0.45, M.dark, sd * 1.4, 0.18, -L * 0.52, 0.03);
      }
      st.into(root);
    }
    rBoom = new THREE.Group();
    const rb = new Kit(lod);
    if (hi) {
      const kn: [number, number, number] = [0, 0.5, BD.Lb * 0.45];
      rb.beam([0, 0, 0], kn, 0.34, 0.42, M.yellow);
      rb.beam(kn, [0, 0, BD.Lb], 0.3, 0.36, M.yellow);
      rb.cyl(0.14, 0.14, 0.4, M.steel, 0, 0, BD.Lb, "x", 12);
    } else rb.box(0.35, 0.4, BD.Lb, M.yellow, 0, 0, BD.Lb / 2);
    if (rb.ultra) {
      D.hoseRun(rb, [[0, 0.25, 0.3], [0, 0.5, BD.Lb * 0.45], [0, 0.22, BD.Lb - 0.3]], 0.08, 0.022);
      for (const sd of [-1, 1] as const) D.pinCap(rb, sd * 0.2, 0, BD.Lb, 0.14, sd);
    }
    rb.into(rBoom);
    rStick = new THREE.Group();
    rStick.position.z = BD.Lb;
    const rs = new Kit(lod);
    if (hi) {
      rs.rbox(0.28, 0.32, BD.Ls + 0.1, M.yellowDark, 0, 0, BD.Ls / 2, 0.05);
      rs.beam([0, 0.4, -0.45], [0, 0.0, 0.2], 0.26, 0.26, M.yellowDark);
    } else rs.box(0.28, 0.3, BD.Ls, M.yellowDark, 0, 0, BD.Ls / 2);
    if (rs.ultra) {
      D.hoseRun(rs, [[0, 0.2, -0.2], [0, 0.19, BD.Ls * 0.5], [0, 0.18, BD.Ls - 0.3]], 0.07, 0.02);
      D.wearPlate(rs, [0, -0.16, BD.Ls * 0.5], { axis: "y", sign: -1 }, 0.26, BD.Ls * 0.5);
    }
    rs.into(rStick);
    rBucket = new THREE.Group();
    rBucket.position.z = BD.Ls;
    const rk = new Kit(lod);
    if (hi) bucketShell(rk, 0.8, BD.Lk, 0.5, 4);
    else {
      rk.box(0.8, 0.1, BD.Lk, M.steel, 0, 0, BD.Lk / 2);
      rk.box(0.8, 0.5, 0.1, M.steel, 0, 0.25, 0.05);
    }
    rk.into(rBucket);
    rLoad = new BedLoad({ w: 0.7, l: BD.Lk * 0.7, cx: 0, cy: 0.08, cz: BD.Lk * 0.5, rimH: 0.32, heapH: 0.2 }, hi, hi);
    rBucket.add(rLoad.mesh);
    rStick.add(rBucket);
    rBoom.add(rStick);
    rear.add(rBoom);
    root.add(rear);
    if (hi) {
      rams.push(new Ram(rear, anchor(rear, 0, -0.25, 0.25), anchor(rBoom, 0, -0.18, BD.Lb * 0.35), 0.07, 0.9, M.yellow, M.chrome, lod, M.rubber));
      rams.push(new Ram(rBoom, anchor(rBoom, 0, 0.75, BD.Lb * 0.45), anchor(rStick, 0, 0.4, -0.45), 0.065, 1.2, M.yellow, M.chrome, lod, M.rubber));
      rams.push(new Ram(rStick, anchor(rStick, 0, 0.28, 0.3), anchor(rBucket, 0, 0.6, 0.1), 0.055, 1.0, M.yellow, M.chrome, lod, M.rubber));
    }
  }
  const armH = kind === "WL" ? 4.4 : 3.0;
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt);
      const mode = v.spec.modes[v.modeIdx];
      const tipY = 0.12 + v.j[0] * armH;
      const sinT = Math.max(-0.9, Math.min(0.95, (tipY - pivotY) / armLen));
      arm.rotation.x = -Math.asin(sinT);
      bucket.rotation.x = v.j[1] * 0.9 + arm.rotation.x * 0.6;
      forks.visible = kind === "SS" && mode === "FORKS";
      bkt.visible = !forks.visible;
      if (forks.visible) loadMesh.mesh.visible = false;
      else loadMesh.updateMix(v.load, v.spec.capacity);
      if (rear && rBoom && rStick && rBucket && v.digger) {
        const d = v.digger;
        rear.rotation.y = Math.PI + d.swing;
        rBoom.rotation.x = -d.boom;
        rStick.rotation.x = -d.stick;
        rBucket.rotation.x = -d.bucket;
        if (rLoad) rLoad.updateMix(d.load, BH_DIMS.cap);
      }
      updateRams(root, rams);
    },
  };
}

const buildGrader: Builder = (lod) => {
  const hi = lod > 0;
  const root = new THREE.Group();
  const wheels: THREE.Group[] = [];
  const wr = 0.85;
  const k = new Kit(lod);
  if (hi) {
    // Arched front frame running forward from the cab to the front axle.
    k.beam([0, 1.55, -1.2], [0, 1.75, 1.2], 0.9, 0.55, M.yellow);
    k.beam([0, 1.75, 1.2], [0, 1.5, 3.4], 0.75, 0.5, M.yellow);
    k.rbox(1.6, 0.5, 2.6, M.yellow, 0, 1.3, -2.4, 0.08);
    k.rbox(2.2, 1.1, 1.6, M.yellow, 0, 1.6, -3.3, 0.15);
    k.slats(6, [0, 1.25, -4.12], [0, 1.95, -4.12], [1.8, 0.05, 0.04], M.dark);
    for (const s of [-1, 1]) k.slats(5, [s * 1.11, 1.7, -3.8], [s * 1.11, 1.7, -2.8], [0.03, 0.5, 0.06], M.dark);
    exhaust(k, 0.6, 2.15, -3.0, 0.6, 0.07);
    k.rbox(1.6, 0.35, 0.3, M.dark, 0, 1.0, 3.75, 0.05);
    lampPair(k, 0.55, 1.85, 3.55, 0.12);
    lampPair(k, 0.75, 1.5, -4.15, 0.12, true);
    for (const s of [-1, 1]) k.rbox(0.8, 0.08, 2.8, M.yellowDark, s * 1.35, wr * 2 + 0.06, -2.4, 0.03);
    k.cyl(0.12, 0.12, 2.4, M.dark, 0, wr, 2.7, "x", 10);
    for (const s of [-1, 1]) k.rbox(0.25, 0.35, 2.2, M.dark, s * 1.0, wr, -2.4, 0.05);
  } else {
    k.box(1.0, 0.5, 7.4, M.yellow, 0, 1.5, 0);
    k.box(2.2, 1.1, 1.6, M.dark, 0, 1.4, -3.2);
  }
  cabin(k, 2.0, 1.8, 2.2, M.yellow, 0, 1.8, -2.4);
  if (k.ultra) {
    D.grille(k, [0, 1.6, -4.12], { axis: "z", sign: -1 }, 1.8, 0.75, M.dark);
    D.fillerCap(k, 0.5, 1.55, -2.0, 0.07);
    D.hoseRun(k, [[0.28, 1.86, -1.0], [0.28, 2.05, 1.2], [0.28, 1.78, 3.2]], 0.08, 0.025);
    D.boltFrame(k, [0, 1.0, 3.9], { axis: "z", sign: 1 }, 1.4, 0.2, 6, 2);
    k.tube([-1.1, wr - 0.1, 2.9], [1.1, wr - 0.1, 2.9], 0.035, M.dark, 10);
    for (const s of [-1, 1] as const) {
      D.accessDoor(k, [s * 1.1, 1.55, -3.0], { axis: "x", sign: s }, 0.7, 0.7, M.yellow);
      k.bolts([s * 1.13, wr + 0.15, -3.3], [s * 1.13, wr + 0.15, -1.5], 10, "x", 0.025, M.steel);
      k.cyl(0.12, 0.12, 0.4, M.dark, s * 1.0, wr, 2.7, "y", 14);
      D.seam(k, [s * 0.38, 1.3, 1.2], [s * 0.32, 1.27, 3.3], M.yellowDark, 0.02);
      D.workLight(k, s * 0.5, 1.95, -4.15, 0.12, -1);
    }
  }
  k.into(root);
  for (const z of [-3.35, -1.45, 2.7]) for (const s of [-1, 1]) {
    const w = makeWheel(wr, 0.7, lod, s * 1.35, wr, z, z > 0);
    wheels.push(w);
    root.add(w);
  }
  const draw = new THREE.Group();
  // Moldboard between the axles, where the simulation cuts (GRADER_BLADE.forward).
  draw.position.set(0, 1.2, GRADER_BLADE.forward - 1.3);
  const dk = new Kit(lod);
  if (hi) {
    dk.beam([0, 0.3, 3.6], [0, 0, 1.3], 0.25, 0.25, M.steel);
    for (const s of [-1, 1]) dk.beam([0, 0.3, 3.6], [s * 0.9, -0.05, 1.1], 0.16, 0.2, M.steel);
    dk.add(new THREE.TorusGeometry(1.05, 0.07, 8, 32).rotateX(Math.PI / 2), M.steel, 0, -0.08, 1.2);
  } else dk.box(0.2, 0.2, 2.2, M.steel, 0, 0, 1.0);
  if (dk.ultra) {
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      dk.box(0.06, 0.1, 0.05, M.steel, Math.cos(a) * 0.95, -0.08, 1.2 + Math.sin(a) * 0.95, 0, -a, 0);
      if (i % 2 === 0) dk.bolt(Math.cos(a) * 1.05, -0.0, 1.2 + Math.sin(a) * 1.05, "y", 0.02, M.dark);
    }
  }
  dk.into(draw);
  const board = new THREE.Group();
  board.position.set(0, 0, 1.3);
  const bk = new Kit(lod);
  if (hi) {
    const segs = 6;
    for (let i = 0; i < segs; i++) {
      const a0 = -0.6 + (i / segs) * 1.4;
      const a1 = -0.6 + ((i + 1) / segs) * 1.4;
      const p = (a: number): [number, number, number] => [0, -0.25 - Math.sin(a) * 0.5, 0.25 - Math.cos(a) * 0.35];
      bk.beam(p(a0), p(a1), GRADER_BLADE.halfWidth * 2, 0.06, M.yellowDark);
    }
    bk.box(3.85, 0.1, 0.12, M.dark, 0, -0.75, 0.06);
    for (const s of [-1, 1]) bk.box(0.06, 0.95, 0.35, M.yellowDark, s * 1.92, -0.3, 0.0);
    bk.tube([-1.6, 0.05, -0.15], [1.6, 0.05, -0.15], 0.05, M.steel);
  } else {
    bk.box(3.8, 0.9, 0.18, M.yellowDark, 0, -0.25, 0);
    bk.box(3.8, 0.12, 0.3, M.steel, 0, -0.75, 0.05);
  }
  if (bk.ultra) {
    bk.bolts([-1.8, -0.72, 0.13], [1.8, -0.72, 0.13], 18, "z", 0.022, M.steel);
    for (const s of [-1, 1] as const) bk.box(0.1, 0.25, 0.2, M.wear, s * 1.95, -0.65, 0.06);
    for (let i = 0; i < 5; i++) D.seam(bk, [-1.6 + i * 0.8, 0.1, -0.1], [-1.6 + i * 0.8, -0.6, -0.12], M.yellow, 0.02);
  }
  bk.into(board);
  draw.add(board);
  root.add(draw);
  const rams: Ram[] = [];
  if (hi) for (const s of [-1, 1]) rams.push(new Ram(root, anchor(root, s * 0.45, 2.1, 0.6), anchor(draw, s * 0.9, 0.0, 1.1), 0.07, 0.8, M.yellow, M.chrome, lod, M.rubber));
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt);
      // Moldboard edge sits at the simulated cutting height, angled so the right end trails.
      draw.position.y = graderBladeOffset(v.j[0]) + 0.81;
      board.rotation.y = graderBladeAngle(v.j[1]);
      updateRams(root, rams);
    },
  };
};

const buildTelehandler: Builder = (lod) => {
  const hi = lod > 0;
  const root = new THREE.Group();
  const wheels: THREE.Group[] = [];
  const wr = 0.75;
  const k = new Kit(lod);
  if (hi) {
    k.rbox(1.5, 0.7, 4.2, M.yellow, 0, 1.0, 0, 0.1);
    k.rbox(0.8, 1.0, 2.6, M.yellow, -0.55, 1.4, -0.6, 0.12);
    k.slats(5, [-0.96, 1.2, -1.6], [-0.96, 1.2, 0.2], [0.03, 0.6, 0.06], M.dark);
    k.rbox(1.9, 0.6, 0.5, M.dark, 0, 1.1, -2.15, 0.1);
    exhaust(k, -0.75, 1.9, -1.4, 0.45, 0.06);
    lampPair(k, 0.75, 1.35, 2.15, 0.12);
    lampPair(k, 0.75, 1.2, -2.42, 0.12, true);
    for (const s of [-1, 1]) {
      k.beam([s * 0.6, 0.9, 1.9], [s * 1.25, 0.25, 2.3], 0.15, 0.2, M.yellowDark);
      k.rbox(0.35, 0.06, 0.35, M.dark, s * 1.3, 0.18, 2.32, 0.02);
    }
    for (const z of [1.3, -1.3]) for (const s of [-1, 1]) k.rbox(0.65, 0.07, 1.4, M.yellowDark, s * 1.1, wr * 2 + 0.05, z, 0.03);
    k.rbox(0.5, 0.6, 0.6, M.yellowDark, -0.3, 1.75, -1.8, 0.08);
  } else k.box(2.0, 0.9, 4.2, M.yellow, 0, 1.1, 0);
  cabin(k, 1.0, 1.6, 1.4, M.yellow, 0.6, 1.4, 0.3);
  if (k.ultra) {
    D.grille(k, [-0.97, 1.3, -0.7], { axis: "x", sign: -1 }, 1.7, 0.55, M.dark);
    D.coverPlate(k, [-0.55, 1.9, -0.6], { axis: "y", sign: 1 }, 0.6, 1.9, M.yellow);
    D.fillerCap(k, 0.45, 1.35, -1.2, 0.07);
    D.chevrons(k, [0, 1.1, -2.41], { axis: "z", sign: -1 }, 1.7, 0.35);
    D.treadStep(k, 1.05, 0.6, 0.2, 0.35, 0.22);
    for (const s of [-1, 1] as const) {
      k.tube([s * 0.55, 1.2, 1.8], [s * 1.1, 0.5, 2.25], 0.05, M.yellow, 12);
      k.bolts([s * 0.76, 1.1, -1.8], [s * 0.76, 1.1, 1.8], 14, "x", 0.02, M.steel);
      D.pinCap(k, s * 1.3, 0.24, 2.32, 0.05, s);
    }
  }
  k.into(root);
  for (const z of [1.3, -1.3]) for (const s of [-1, 1]) {
    const w = makeWheel(wr, 0.6, lod, s * 1.1, wr, z, false);
    wheels.push(w);
    root.add(w);
  }
  const boom = new THREE.Group();
  boom.position.set(-0.3, 1.9, -1.8);
  const bk = new Kit(lod);
  if (hi) {
    bk.rbox(0.7, 0.7, 4.0, M.yellow, 0, 0, 2.0, 0.08);
    bk.cyl(0.22, 0.22, 0.85, M.steel, 0, 0, 0, "x", 14);
    bk.tube([0.38, 0.2, 0.2], [0.38, 0.2, 3.8], 0.03, M.dark);
    bk.box(0.72, 0.06, 0.2, M.dark, 0, 0.36, 3.9);
  } else bk.box(0.7, 0.7, 4.0, M.yellow, 0, 0, 2.0);
  if (bk.ultra) {
    // Drag chain for the extension hoses, wear pads at the mouth, pivot caps.
    for (let i = 0; i < 20; i++) bk.box(0.06, 0.1, 0.13, M.dark, 0.4, 0.05, 0.4 + i * 0.17);
    for (const y of [0.31, -0.31]) bk.box(0.46, 0.03, 0.2, M.wear, 0, y, 3.88);
    for (const s of [-1, 1] as const) {
      D.pinCap(bk, s * 0.43, 0, 0, 0.22, s);
      D.seam(bk, [s * 0.355, 0.25, 0.3], [s * 0.355, 0.25, 3.7], M.yellowDark, 0.02);
    }
  }
  bk.into(boom);
  const inner = new THREE.Group();
  const ik = new Kit(lod);
  ik.rbox(0.58, 0.58, 4.2, M.yellowDark, 0, 0, 0, 0.06);
  if (ik.ultra) for (const s of [-1, 1] as const) ik.bolts([s * 0.3, 0.15, 1.6], [s * 0.3, -0.15, 1.6], 3, "x", 0.02, M.steel);
  ik.into(inner);
  inner.position.z = 2.1;
  boom.add(inner);
  const carriage = new THREE.Group();
  carriage.position.z = 4.2;
  const ck = new Kit(lod);
  ck.box(1.2, 0.08, 0.12, M.steel, 0, 0.45, 0);
  ck.box(1.2, 0.08, 0.12, M.steel, 0, -0.25, 0);
  if (hi) ck.slats(5, [-0.55, 0.1, 0], [0.55, 0.1, 0], [0.05, 0.7, 0.06], M.steel);
  else ck.box(1.2, 0.8, 0.12, M.steel, 0, 0.1, 0);
  for (const fx of [-0.35, 0.35]) {
    ck.box(0.12, 0.08, 1.2, M.steel, fx, -0.3, 0.6);
    ck.box(0.12, 0.6, 0.08, M.steel, fx, 0.0, 0.05);
  }
  ck.into(carriage);
  boom.add(carriage);
  root.add(boom);
  const rams: Ram[] = [];
  if (hi) rams.push(new Ram(root, anchor(root, -0.3, 1.0, -0.2), anchor(boom, 0, -0.3, 1.7), 0.1, 0.8, M.yellow, M.chrome, lod, M.rubber));
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt);
      boom.rotation.x = -(0.05 + v.j[0] * 1.0);
      // The inner section slides out of the outer one rather than stretching.
      const ext = v.j[1];
      carriage.position.z = 4.2 * (0.8 + ext * 0.45);
      inner.position.z = carriage.position.z - 2.1;
      updateRams(root, rams);
    },
  };
};

function buildServiceTruck(kind: "LT" | "MT", lod: Lod): PartView {
  const hi = lod > 0;
  const root = new THREE.Group();
  const wheels: THREE.Group[] = [];
  const wr = 0.7;
  const body = kind === "LT" ? M.orange : M.blue;
  const k = new Kit(lod);
  if (hi) {
    for (const s of [-1, 1]) k.box(0.22, 0.32, 6.3, M.dark, s * 0.5, wr + 0.2, 0);
    k.rbox(1.6, 0.95, 1.3, body, 0, wr + 0.85, 2.85, 0.16);
    k.slats(6, [0, wr + 0.55, 3.51], [0, wr + 1.15, 3.51], [1.15, 0.05, 0.04], M.steel);
    k.rbox(2.25, 0.3, 0.28, M.steel, 0, wr + 0.1, 3.5, 0.06);
    lampPair(k, 0.62, wr + 0.65, 3.5, 0.14);
    lampPair(k, 0.9, wr + 0.3, -3.25, 0.12, true);
    for (const s of [-1, 1]) {
      k.rbox(0.5, 0.08, 1.2, body, s * 1.05, wr * 2 + 0.05, 2.5, 0.03);
      k.rbox(0.55, 0.08, 3.0, M.dark, s * 1.05, wr * 2 + 0.05, -2.15, 0.03);
      k.cyl(0.26, 0.26, 0.8, M.steel, s * 0.95, wr + 0.3, 0.6, "z", 14);
    }
    exhaust(k, 0.95, wr + 1.0, 1.45, 1.4, 0.06);
  } else {
    k.box(2.3, 0.4, 6.4, M.dark, 0, wr + 0.2, 0);
    k.box(1.6, 0.9, 1.3, body, 0, wr + 0.8, 2.85);
  }
  cabin(k, 2.2, 1.7, 1.5, body, 0, wr + 0.5, 1.6);
  for (const [z, front] of [[2.2, true], [-1.35, false], [-2.95, false]] as [number, boolean][]) {
    for (const s of [-1, 1]) {
      const w = makeWheel(wr, 0.5, lod, s * 1.15, wr, z, front);
      wheels.push(w);
      root.add(w);
    }
  }
  let crane: THREE.Group | null = null;
  let cBoom: THREE.Group | null = null;
  let hose: THREE.Group | null = null;
  if (kind === "LT") {
    if (hi) {
      k.lathe([[0, -2.0], [0.7, -2.0], [0.92, -1.9], [0.95, -1.7], [0.95, 1.7], [0.92, 1.9], [0.7, 2.0], [0, 2.0]], M.white, 28, "z", 0, wr + 1.5, -1.4);
      for (const z of [-2.8, -1.4, 0.0]) k.add(new THREE.TorusGeometry(0.96, 0.04, 6, 28), M.steel, 0, wr + 1.5, z);
      for (const z of [-2.2, -0.6]) k.cyl(0.25, 0.25, 0.15, M.steel, 0, wr + 2.5, z, "y", 16);
      k.rail([[-0.6, wr + 2.85, -3.2], [-0.6, wr + 2.85, 0.4]], wr + 2.35, M.steel);
      k.rail([[0.6, wr + 2.85, -3.2], [0.6, wr + 2.85, 0.4]], wr + 2.35, M.steel);
      ladder(k, -0.4, wr + 0.4, wr + 2.4, -3.5, -3.3, 0.4);
      for (const s of [-1, 1]) k.beam([s * 0.7, wr + 0.4, -2.6], [s * 0.7, wr + 0.4, -0.2], 0.12, 0.35, M.dark);
      k.cyl(0.4, 0.4, 0.4, M.red, 0, wr + 0.8, -3.55, "x", 18);
    } else k.cyl(0.95, 0.95, 4.0, M.white, 0, wr + 1.5, -1.4, "z", 16);
    k.rbox(1.9, 0.5, 0.8, M.dark, 0, wr + 0.6, -3.6, 0.06);
    hose = new THREE.Group();
    hose.position.set(0.9, wr + 0.9, -3.3);
    const hk = new Kit(lod);
    hk.cyl(0.06, 0.06, 2, M.dark, 0, 0, 0, "y", 8);
    if (hi) hk.cyl(0.09, 0.07, 0.25, M.steel, 0, -1.05, 0, "y", 8);
    hk.into(hose);
    root.add(hose);
  } else {
    if (hi) {
      // Service body with compartment doors.
      k.rbox(2.2, 1.3, 3.2, M.white, 0, wr + 1.0, -1.6, 0.05);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const z = -2.75 + i * 1.08;
          k.box(0.02, 1.0, 0.98, M.steel, s * 1.105, wr + 1.0, z);
          k.box(0.03, 0.05, 0.2, M.dark, s * 1.12, wr + 1.15, z + 0.3);
        }
      }
      k.rail([[-1.05, wr + 1.95, -3.1], [-1.05, wr + 1.95, -0.1]], wr + 1.65, M.steel);
      k.rail([[1.05, wr + 1.95, -3.1], [1.05, wr + 1.95, -0.1]], wr + 1.65, M.steel);
      k.rbox(1.1, 0.5, 0.8, M.steel, 0.4, wr + 1.9, -1.0, 0.04);
      for (const s of [-1, 1]) k.beam([s * 1.0, wr + 0.5, -2.9], [s * 1.5, 0.15, -3.0], 0.12, 0.14, M.yellowDark);
    } else k.box(2.2, 1.3, 3.2, M.white, 0, wr + 1.0, -1.6);
    crane = new THREE.Group();
    crane.position.set(0, wr + 1.8, -2.7);
    const ck = new Kit(lod);
    ck.cyl(0.3, 0.35, 0.6, M.steel, 0, 0.3, 0, "y", 16);
    if (hi) ck.rbox(0.45, 0.5, 0.5, M.yellow, 0, 0.55, 0, 0.05);
    ck.into(crane);
    cBoom = new THREE.Group();
    cBoom.position.y = 0.6;
    const bk = new Kit(lod);
    if (hi) {
      bk.rbox(0.3, 0.3, 2.0, M.yellow, 0, 0, -1.0, 0.04);
      bk.rbox(0.22, 0.22, 1.6, M.yellowDark, 0, 0, -2.6, 0.03);
      bk.cyl(0.12, 0.12, 0.34, M.steel, 0, 0, 0, "x", 12);
      bk.cyl(0.08, 0.08, 0.26, M.steel, 0, 0, -3.4, "x", 10);
      bk.tube([0, -0.05, -3.42], [0, -0.9, -3.42], 0.01, M.dark, 4);
      bk.box(0.12, 0.18, 0.08, M.yellow, 0, -0.95, -3.42);
      bk.add(new THREE.TorusGeometry(0.06, 0.018, 6, 12, Math.PI * 1.5), M.steel, 0, -1.1, -3.42, 0, Math.PI / 2, 0);
    } else bk.box(0.28, 0.28, 3.4, M.yellow, 0, 0, -1.7);
    bk.into(cBoom);
    crane.add(cBoom);
    root.add(crane);
  }
  if (k.ultra) {
    D.grille(k, [0, wr + 0.85, 3.5], { axis: "z", sign: 1 }, 1.15, 0.6, M.dark);
    k.bolts([-1.0, wr + 0.1, 3.65], [1.0, wr + 0.1, 3.65], 8, "z", 0.02, M.dark);
    k.cyl(0.04, 0.07, 0.35, M.chrome, 0.5, wr + 2.35, 1.3, "z", 12);
    for (const s of [-1, 1] as const) {
      D.grille(k, [s * 0.8, wr + 0.95, 2.75], { axis: "x", sign: s }, 0.6, 0.3, M.dark, 4);
      D.workLight(k, s * 0.9, wr + 0.3, 3.68, 0.16, 1);
      k.bolts([s * 0.62, wr + 0.2, -3.0], [s * 0.62, wr + 0.2, 2.5], 20, "x", 0.02, M.steel);
      for (const z of [0.35, 0.85]) k.add(new THREE.TorusGeometry(0.27, 0.015, 6, 24), M.dark, s * 0.95, wr + 0.3, z);
      D.fillerCap(k, s * 0.95, wr + 0.56, 0.6, 0.05);
      k.box(0.55, 0.5, 0.03, M.rubber, s * 1.15, wr * 0.6, -2.95 - wr - 0.12);
      D.treadStep(k, s * 1.15, wr * 0.7, 1.6, 0.3, 0.25);
    }
    if (kind === "LT") {
      D.chevrons(k, [0, wr + 0.6, -4.0], { axis: "z", sign: -1 }, 1.8, 0.4);
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        k.bolt(Math.cos(a) * 0.85, wr + 1.5 + Math.sin(a) * 0.85, -3.42, "z", 0.02, M.steel);
      }
      for (const z of [-2.2, -0.6]) D.boltFrame(k, [0, wr + 2.58, z], { axis: "y", sign: 1 }, 0.36, 0.36, 3, 3, 0.015);
    } else {
      D.chevrons(k, [0, wr + 0.6, -3.21], { axis: "z", sign: -1 }, 2.0, 0.3);
      for (const s of [-1, 1] as const) for (let i = 0; i <= 3; i++) k.box(0.02, 1.0, 0.03, M.steel, s * 1.12, wr + 1.0, -3.29 + i * 1.08);
    }
  }
  k.into(root);
  return {
    root,
    update(v, dt) {
      rig(root, v);
      spinWheels(wheels, v, wr, dt, v.steer);
      if (crane && cBoom) {
        crane.rotation.y = v.j[1] * 1.4;
        cBoom.rotation.x = -0.2 - v.j[0] * 0.9;
      }
      if (hose) hose.rotation.z = v.j[0] * 1.2;
    },
  };
}

const BUILDERS: Record<VehicleCode, Builder> = {
  "EX-350": buildExcavator,
  "HT-60": buildRigidHauler,
  "DT-20": buildArticulatedHauler,
  "DZ-8": buildDozer,
  "WL-980": (lod) => loaderRig("WL", lod),
  "SS-75": (lod) => loaderRig("SS", lod),
  "BH-420": (lod) => loaderRig("BH", lod),
  "MG-160": buildGrader,
  "TH-120": buildTelehandler,
  "LT-500": (lod) => buildServiceTruck("LT", lod),
  "MT-450": (lod) => buildServiceTruck("MT", lod),
};
export const buildVehicleView = (code: VehicleCode): VehicleView => lodView(code, BUILDERS[code]);
/** Build one machine at a fixed detail level (tests and triangle budgets). */
export const buildVehicleLevel = (code: VehicleCode, lod: Lod): THREE.Group => withSharedGeometry(`${code}|${lod}`, () => BUILDERS[code](lod)).root;

/** Site worker in hi-vis gear. */
export function buildPlayerFigure(): THREE.Group {
  const k = new Kit(true);
  const vest = mat(0xe86a10, 0.8);
  const pants = mat(0x24324a);
  const skin = mat(0xd9a77a);
  const hat = mat(0xf5d90a);
  const boot = mat(0x3a2a1c, 0.9);
  const stripe = mat(0xd8dde0, 0.3, 0.4);
  k.rbox(0.48, 0.72, 0.28, vest, 0, 1.02, 0, 0.1);
  k.box(0.5, 0.05, 0.3, stripe, 0, 0.95, 0);
  k.box(0.5, 0.05, 0.3, stripe, 0, 1.15, 0);
  k.rbox(0.44, 0.12, 0.26, pants, 0, 0.68, 0, 0.04);
  for (const s of [-1, 1]) {
    k.rbox(0.18, 0.62, 0.2, pants, s * 0.12, 0.36, 0, 0.06);
    k.rbox(0.18, 0.12, 0.3, boot, s * 0.12, 0.06, 0.04, 0.04);
    k.rbox(0.12, 0.5, 0.13, vest, s * 0.32, 1.06, 0, 0.05);
    k.sphere(0.065, skin, s * 0.32, 0.77, 0, 10);
  }
  k.cyl(0.07, 0.08, 0.08, skin, 0, 1.42, 0, "y", 10);
  k.sphere(0.14, skin, 0, 1.56, 0, 16, 1.12);
  k.add(new THREE.SphereGeometry(0.17, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), hat, 0, 1.62, 0);
  k.add(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 18), hat, 0, 1.62, 0.02);
  k.box(0.08, 0.06, 0.01, M.lens, 0, 1.69, 0.155);
  const g = k.into(new THREE.Group());
  shadow(g);
  return g;
}
export { diggerDims, mergeGeometries };
