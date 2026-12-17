import * as THREE from "three/webgpu";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

/**
 * Geometry kit for procedural models.
 *
 * Parts are added with a transform and a material, then `into(group)` merges every part that
 * shares a material into one mesh. That lets a model carry a lot of small detail (bolts, rails,
 * track shoes, lugs) while costing one draw call per material per articulated part.
 *
 * A kit is built at one detail level: `hi` models get rounded panels, more segments and the
 * small parts; low-detail kits fall back to plain boxes and coarse cylinders for distant LOD.
 */
export type Axis = "x" | "y" | "z";
export type V3 = [number, number, number];
/** Detail level: 0 distant, 1 near, 2 close-up (fine detail: bolts, hoses, seams, interiors). */
export type Lod = 0 | 1 | 2;

/**
 * Geometry sharing between models built at the same detail level. Models are built
 * deterministically, so the n-th kit of a given build always holds the same parts; when a scope
 * is open, `into()` reuses the merged geometry of an earlier build instead of keeping a copy.
 * Close-up models are large, so several trucks of one type share a single set of buffers.
 */
let scope: { key: string; n: number } | null = null;
const shared = new Map<string, THREE.BufferGeometry>();
export function withSharedGeometry<T>(key: string, build: () => T): T {
  const prev = scope;
  scope = { key, n: 0 };
  try {
    return build();
  } finally {
    scope = prev;
  }
}

const ONE = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();

export class Kit {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  readonly lod: Lod;
  readonly hi: boolean;
  /** Close-up detail level. */
  readonly ultra: boolean;
  private shareKey: string | null;
  constructor(lod: Lod | boolean) {
    this.lod = lod === true ? 1 : lod === false ? 0 : lod;
    this.hi = this.lod > 0;
    this.ultra = this.lod > 1;
    this.shareKey = scope ? `${scope.key}|${scope.n++}` : null;
  }

  /** Segment count for round parts at this detail level. */
  seg(n: number, min = 6): number {
    if (this.ultra) return Math.round(n * 1.75);
    return this.hi ? n : Math.max(min, Math.round(n / 1.6));
  }

  add(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    if (rx || ry || rz) {
      _q.setFromEuler(_e.set(rx, ry, rz, "XYZ"));
      _m.compose(_p.set(x, y, z), _q, ONE);
      geo.applyMatrix4(_m);
    } else if (x || y || z) geo.translate(x, y, z);
    const list = this.parts.get(mat);
    if (list) list.push(geo);
    else this.parts.set(mat, [geo]);
    return this;
  }

  box(w: number, h: number, l: number, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, l), mat, x, y, z, rx, ry, rz);
  }

  /** Rounded box on high detail, plain box on low. */
  rbox(w: number, h: number, l: number, mat: THREE.Material, x = 0, y = 0, z = 0, r = 0.08, rx = 0, ry = 0, rz = 0): this {
    const rr = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, l / 2 - 0.001);
    const g = this.hi && rr > 0.005 ? new RoundedBoxGeometry(w, h, l, this.ultra ? 2 : 1, rr) : new THREE.BoxGeometry(w, h, l);
    return this.add(g, mat, x, y, z, rx, ry, rz);
  }

  cyl(rt: number, rb: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, axis: Axis = "y", seg = 16, open = false): this {
    const g = new THREE.CylinderGeometry(rt, rb, h, this.seg(seg), 1, open);
    if (axis === "x") g.rotateZ(Math.PI / 2);
    if (axis === "z") g.rotateX(Math.PI / 2);
    return this.add(g, mat, x, y, z);
  }

  sphere(r: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 14, sy = 1): this {
    const g = new THREE.SphereGeometry(r, this.seg(seg), this.seg(Math.ceil(seg * 0.7), 4));
    if (sy !== 1) g.scale(1, sy, 1);
    return this.add(g, mat, x, y, z);
  }

  /** Box spanning two points (a beam or strut), with cross-section w x h. */
  beam(a: V3, b: V3, w: number, h: number, mat: THREE.Material): this {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const g = new THREE.BoxGeometry(w, h, len);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize());
    _m.compose(_p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, ONE);
    g.applyMatrix4(_m);
    return this.add(g, mat);
  }

  /** Round tube between two points. */
  tube(a: V3, b: V3, r: number, mat: THREE.Material, seg = 8): this {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const g = new THREE.CylinderGeometry(r, r, len, this.seg(seg, 4), 1, true);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.normalize());
    _m.compose(_p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, ONE);
    g.applyMatrix4(_m);
    return this.add(g, mat);
  }

  /** Tube along a polyline, with a post at every point down to `floorY` (a handrail). */
  rail(points: V3[], floorY: number | null, mat: THREE.Material, r = 0.03): this {
    for (let i = 0; i < points.length - 1; i++) this.tube(points[i]!, points[i + 1]!, r, mat, 6);
    if (floorY !== null) for (const p of points) this.tube([p[0], floorY, p[2]], p, r, mat, 6);
    return this;
  }

  /** Flat profile (in the z/y plane) extruded `depth` along x, centred on x. */
  profile(pts: [number, number][], depth: number, mat: THREE.Material, x = 0): this {
    const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: this.seg(8, 2) });
    g.rotateY(-Math.PI / 2);
    g.translate(x + depth / 2, 0, 0);
    return this.add(g, mat);
  }

  /** Lathe around the y axis, optionally turned onto another axis. */
  lathe(pts: [number, number][], mat: THREE.Material, seg: number, axis: Axis = "y", x = 0, y = 0, z = 0): this {
    const g = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), this.seg(seg));
    if (axis === "x") g.rotateZ(-Math.PI / 2);
    if (axis === "z") g.rotateX(Math.PI / 2);
    return this.add(g, mat, x, y, z);
  }

  /** Evenly spaced parallel slats (grilles, louvres, ribs). */
  slats(n: number, from: V3, to: V3, size: V3, mat: THREE.Material): this {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      this.box(size[0], size[1], size[2], mat, from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t);
    }
    return this;
  }

  /** Smooth tube along a curve through `points` (hoses, cables, bent pipes). */
  hose(points: V3[], r: number, mat: THREE.Material, radial = 8): this {
    if (points.length < 2) return this;
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const tub = Math.max(4, Math.round(curve.getLength() / (this.ultra ? 0.08 : 0.25)));
    return this.add(new THREE.TubeGeometry(curve, Math.min(64, tub), r, this.seg(radial, 4), false), mat);
  }

  /** Hex bolt head (or nut) with its axis along `axis`. */
  bolt(x: number, y: number, z: number, axis: Axis, r: number, mat: THREE.Material): this {
    const g = new THREE.CylinderGeometry(r, r, r * 0.9, 6);
    if (axis === "x") g.rotateZ(Math.PI / 2);
    if (axis === "z") g.rotateX(Math.PI / 2);
    return this.add(g, mat, x, y, z);
  }

  /** Row of `n` bolt heads from `a` to `b`. */
  bolts(a: V3, b: V3, n: number, axis: Axis, r: number, mat: THREE.Material): this {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      this.bolt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, axis, r, mat);
    }
    return this;
  }

  /** Merge parts by material and add the resulting meshes to `g`. */
  into<T extends THREE.Object3D>(g: T): T {
    let i = 0;
    for (const [mat, geos] of this.parts) {
      const key = this.shareKey ? `${this.shareKey}|${i++}|${geos.length}` : null;
      let geo = key ? shared.get(key) : undefined;
      if (geo) for (const x of geos) x.dispose();
      else {
        geo = mergeGeometries(geos);
        if (key) shared.set(key, geo);
      }
      g.add(new THREE.Mesh(geo, mat));
    }
    this.parts.clear();
    return g;
  }

  /** Merge into a standalone geometry (single material kits, e.g. instancing). */
  geometry(): THREE.BufferGeometry {
    const all: THREE.BufferGeometry[] = [];
    for (const geos of this.parts.values()) all.push(...geos);
    this.parts.clear();
    return mergeGeometries(all);
  }
}

/** Concatenate position/normal attributes and indices. */
export function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const g of geos) {
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    vCount += g.getAttribute("position").count;
    iCount += g.index ? g.index.count : g.getAttribute("position").count;
  }
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let vo = 0;
  let io = 0;
  for (const g of geos) {
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      pos[(vo + i) * 3] = p.getX(i);
      pos[(vo + i) * 3 + 1] = p.getY(i);
      pos[(vo + i) * 3 + 2] = p.getZ(i);
      nor[(vo + i) * 3] = n.getX(i);
      nor[(vo + i) * 3 + 1] = n.getY(i);
      nor[(vo + i) * 3 + 2] = n.getZ(i);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo;
    else for (let i = 0; i < p.count; i++) idx[io++] = i + vo;
    vo += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

/** Count triangles under an object (for LOD budgeting and the stats overlay). */
export function triangleCount(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.geometry) n += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute("position").count) / 3;
  });
  return Math.round(n);
}

/**
 * A hydraulic ram between an anchor in one part and an anchor in a part that moves relative to it.
 * The barrel keeps its length (shrinking only if the anchors get closer than it) and the chrome
 * rod stretches to reach the far anchor, so the ram stays attached through the whole joint range.
 */
export class Ram {
  private barrel: THREE.Mesh;
  private rod: THREE.Mesh;
  private pa = new THREE.Vector3();
  private pb = new THREE.Vector3();
  private dir = new THREE.Vector3();
  constructor(private parent: THREE.Object3D, private a: THREE.Object3D, private b: THREE.Object3D, r: number, private barrelLen: number, body: THREE.Material, chrome: THREE.Material, lod: Lod | boolean, hoseMat?: THREE.Material) {
    const level = lod === true ? 1 : lod === false ? 0 : lod;
    const seg = level > 1 ? 24 : level > 0 ? 12 : 6;
    const bg = new THREE.CylinderGeometry(r, r, barrelLen, seg);
    bg.translate(0, barrelLen / 2, 0);
    if (level > 0) {
      const cap = new THREE.CylinderGeometry(r * 1.25, r * 1.25, r * 1.4, seg);
      cap.translate(0, r * 0.7, 0);
      const gland = new THREE.CylinderGeometry(r * 1.15, r * 1.15, r * 0.9, seg);
      gland.translate(0, barrelLen - r * 0.45, 0);
      const parts: THREE.BufferGeometry[] = [bg, cap, gland];
      if (level > 1) {
        // Clevis eye, gland bolts, and the two service ports with hoses running along the barrel.
        const eye = new THREE.TorusGeometry(r * 0.75, r * 0.3, 8, 16);
        eye.rotateY(Math.PI / 2);
        eye.translate(0, -r * 0.4, 0);
        parts.push(eye);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const b = new THREE.CylinderGeometry(r * 0.12, r * 0.12, r * 0.25, 6);
          b.rotateX(Math.PI / 2);
          b.translate(Math.cos(a) * r * 1.0, barrelLen - r * 0.05, Math.sin(a) * r * 1.0);
          parts.push(b);
        }
        for (const y of [r * 1.8, barrelLen - r * 1.6]) {
          const port = new THREE.BoxGeometry(r * 0.7, r * 0.7, r * 0.6);
          port.translate(0, y, r * 1.15);
          parts.push(port);
        }
      }
      this.barrel = new THREE.Mesh(mergeGeometries(parts), body);
      if (level > 1) {
        // Service hoses from the ports, running along the barrel in black rubber.
        const hk: THREE.BufferGeometry[] = [];
        for (const [y, h, sx] of [[r * 1.8, barrelLen - r * 2.6, -1], [barrelLen - r * 1.6, r * 0.6, 1]] as const) {
          const hs = new THREE.CylinderGeometry(r * 0.22, r * 0.22, Math.max(0.05, h), 8);
          hs.translate(r * 0.35 * sx, y + h / 2, r * 1.32);
          hk.push(hs);
        }
        this.barrel.add(new THREE.Mesh(mergeGeometries(hk), hoseMat ?? body));
      }
    } else this.barrel = new THREE.Mesh(bg, body);
    const rg = new THREE.CylinderGeometry(r * 0.55, r * 0.55, 1, seg, level > 1 ? 4 : 1);
    rg.translate(0, 0.5, 0);
    this.rod = new THREE.Mesh(rg, chrome);
    this.barrel.traverse((m) => (m.castShadow = true));
    this.rod.castShadow = true;
    parent.add(this.barrel, this.rod);
  }
  update(): void {
    this.a.getWorldPosition(this.pa);
    this.b.getWorldPosition(this.pb);
    this.parent.worldToLocal(this.pa);
    this.parent.worldToLocal(this.pb);
    this.dir.subVectors(this.pb, this.pa);
    const dist = this.dir.length();
    this.dir.multiplyScalar(1 / Math.max(1e-4, dist));
    const bl = Math.min(this.barrelLen, dist * 0.9);
    this.barrel.scale.y = bl / this.barrelLen;
    this.barrel.position.copy(this.pa);
    this.barrel.quaternion.setFromUnitVectors(UP, this.dir);
    this.rod.position.copy(this.pb);
    this.rod.scale.y = Math.max(0.05, dist - bl * 0.85);
    this.rod.quaternion.setFromUnitVectors(UP, this.dir.negate());
  }
}

/** Empty marker object at a position inside a part (a ram anchor). */
export function anchor(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}
