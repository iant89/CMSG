import * as THREE from "three/webgpu";
import { LAYOUT, treePositions } from "../sim/generate";
import { MATERIALS, Mat } from "../sim/materials";
import { daylight, sunDirection } from "../sim/solar";
import { isSnowing, rainRate, visibility } from "../sim/weather";
import type { World } from "../sim/world";
import type { Vehicle } from "../sim/vehicles";
import { M, buildPlayerFigure, buildVehicleView, type VehicleView } from "./models";
import { ParticleSystem } from "./particles";
import { buildShop, treeGeometries } from "./props";
import { triangleCount } from "./kit";
import { TerrainView } from "./terrainView";
import { PlantView } from "./plantView";
import { RejectView } from "./rejectView";

export interface Quality {
  name: "low" | "medium" | "high";
  pixelRatioCap: number;
  shadows: boolean;
  shadowMap: number;
  particles: number;
  trees: number;
  viewDistance: number;
  /** Machines closer than this (m) use the high-detail model. */
  vehicleLod: number;
  /** Close-up machine detail (bolts, hoses, cab interiors) within this distance; 0 = off. */
  vehicleUltra: number;
  /** Terrain chunks closer than this (m) are drawn at `terrainSubdiv` x resolution. */
  terrainDetail: number;
  terrainSubdiv: number;
  /** Terrain chunks closer than this (m) are drawn at `terrainNearSubdiv` x resolution. */
  terrainNear: number;
  terrainNearSubdiv: number;
  /** Terrain texture size, and whether the terrain shader uses bump and noise variation. */
  terrainTex: 512 | 1024;
  terrainBump: boolean;
  /** Trees closer than this (m) use the detailed tree. */
  treeLod: number;
  /** Plant and shop closer than this (m) use their detailed builds. */
  propLod: number;
}
export const QUALITY: Record<Quality["name"], Quality> = {
  low: { name: "low", pixelRatioCap: 1, shadows: false, shadowMap: 1024, particles: 0.35, trees: 80, viewDistance: 420, vehicleLod: 80, vehicleUltra: 0, terrainDetail: 70, terrainSubdiv: 2, terrainNear: 30, terrainNearSubdiv: 3, terrainTex: 512, terrainBump: false, treeLod: 35, propLod: 90 },
  medium: { name: "medium", pixelRatioCap: 1.5, shadows: true, shadowMap: 2048, particles: 0.7, trees: 180, viewDistance: 600, vehicleLod: 140, vehicleUltra: 15, terrainDetail: 120, terrainSubdiv: 2, terrainNear: 45, terrainNearSubdiv: 4, terrainTex: 1024, terrainBump: true, treeLod: 70, propLod: 180 },
  high: { name: "high", pixelRatioCap: 2, shadows: true, shadowMap: 4096, particles: 1, trees: 260, viewDistance: 900, vehicleLod: 240, vehicleUltra: 30, terrainDetail: 220, terrainSubdiv: 3, terrainNear: 60, terrainNearSubdiv: 4, terrainTex: 1024, terrainBump: true, treeLod: 140, propLod: 400 },
};

export type CameraMode = "third" | "first";

export interface CameraRig {
  yaw: number;
  pitch: number;
  dist: number;
  mode: CameraMode;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Owns the Three.js scene: terrain, machines, sky, weather effects, camera. */
export class GameView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(65, 1, 0.3, 1200);
  readonly cam: CameraRig = { yaw: 0, pitch: 0.35, dist: 14, mode: "third" };
  private terrain: TerrainView;
  private vehicleViews = new Map<string, VehicleView>();
  private player = buildPlayerFigure();
  private sun = new THREE.DirectionalLight(0xffffff, 2);
  private hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a3b2a, 0.7);
  private sunDisc: THREE.Mesh;
  private moon: THREE.Mesh;
  private stars: THREE.Points;
  private fogColor = new THREE.Color();
  private dust: ParticleSystem;
  private grain: ParticleSystem;
  private debris: ParticleSystem;
  private smoke: ParticleSystem;
  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  private snowPts: ParticleSystem;
  private plant: PlantView;
  private reject: RejectView;
  private quality: Quality = QUALITY.medium;
  private lastSnow = 0;
  private lastWetRefresh = 0;
  private tmpC = new THREE.Color();
  private trees: { pos: THREE.Matrix4[]; at: THREE.Vector3[]; hi: THREE.InstancedMesh[]; lo: THREE.InstancedMesh[]; lastX: number; lastZ: number } | null = null;
  private props: { hi: THREE.Group; lo: THREE.Group; at: THREE.Vector3 }[] = [];
  private rng = Math.random;
  private camPos = new THREE.Vector3();
  private shake = 0;

  constructor(private world: World, private renderer: THREE.WebGPURenderer) {
    this.scene.fog = new THREE.FogExp2(0xaebdcc, 0.0012);
    this.scene.background = new THREE.Color(0x87aedd);
    this.terrain = new TerrainView(world.terrain);
    this.scene.add(this.terrain.group);
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;

    const sd = new THREE.SphereGeometry(10, 16, 12);
    this.sunDisc = new THREE.Mesh(sd, new THREE.MeshBasicMaterial({ color: 0xfff1c0, fog: false }));
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(7, 12, 10), new THREE.MeshBasicMaterial({ color: 0xdfe6f0, fog: false }));
    const starGeo = new THREE.BufferGeometry();
    const sp = new Float32Array(600 * 3);
    for (let i = 0; i < 600; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(Math.random() * 0.95 + 0.05);
      sp[i * 3] = Math.sin(ph) * Math.cos(th) * 900;
      sp[i * 3 + 1] = Math.cos(ph) * 900;
      sp[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * 900;
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }));
    this.stars.frustumCulled = false;
    this.scene.add(this.sunDisc, this.moon, this.stars);

    this.dust = new ParticleSystem(700, 2.6, 0.55, -0.15, 1.4, 0.9);
    this.debris = new ParticleSystem(500, 0.35, 1, 9, 0.3, 0.1, false);
    this.grain = new ParticleSystem(1600, 0.3, 1, 9.8, 0.08, 0, false, true);
    this.smoke = new ParticleSystem(300, 1.2, 0.5, -0.5, 0.8, 0.8);
    this.snowPts = new ParticleSystem(1800, 0.22, 0.9, 0.0, 0.0, 0.2, false);
    this.snowPts.points.visible = false;
    this.scene.add(this.grain.points, this.dust.points, this.debris.points, this.smoke.points, this.snowPts.points);
    const rp = new Float32Array(2200 * 6);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.BufferAttribute(rp, 3));
    this.rainPos = rp;
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaec4d8, transparent: true, opacity: 0.7, fog: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);
    for (let i = 0; i < 2200; i++) this.seedRain(i, 0, 0, 0);

    // Prep plant: static steel and concrete swap hi/lo with distance; moving parts always update.
    this.plant = new PlantView(world);
    const plantStatic = this.buildPropLod(this.plant.hi, this.plant.lo, LAYOUT.plant.building.x, LAYOUT.plant.building.z - 25);
    const shop = this.buildPropLod(buildShop(world.terrain, true), buildShop(world.terrain, false), LAYOUT.shopNode.x, LAYOUT.shopNode.z);
    // Reject conveyors and the truck loadout silo over the valley fill.
    this.reject = new RejectView(world);
    const rejectStatic = this.buildPropLod(this.reject.hi, this.reject.lo, this.reject.centre.x, this.reject.centre.z + 20);
    this.scene.add(plantStatic, this.plant.group, rejectStatic, this.reject.group, shop, this.player);
    this.buildTrees();
    for (const v of world.vehicles) this.addVehicleView(v);
    world.fx = (k, x, y, z, n, mat, y2) => this.emit(k, x, y, z, n, mat, y2);
    this.setQuality("medium");
  }

  setQuality(q: Quality["name"]): void {
    this.quality = QUALITY[q];
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.sun.castShadow = this.quality.shadows;
    this.sun.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      (this.sun.shadow as unknown as { map: unknown }).map = null;
    }
    this.dust.quality = this.quality.particles;
    this.debris.quality = this.quality.particles;
    this.grain.quality = Math.max(0.5, this.quality.particles);
    this.smoke.quality = this.quality.particles;
    this.camera.far = this.quality.viewDistance + 300;
    this.camera.updateProjectionMatrix();
    this.terrain.subdiv = this.quality.terrainSubdiv;
    this.terrain.detailDistance = this.quality.terrainDetail;
    this.terrain.nearSubdiv = this.quality.terrainNearSubdiv;
    this.terrain.nearDistance = this.quality.terrainNear;
    this.terrain.setTextureQuality(this.quality.terrainTex, this.quality.terrainBump, this.quality.name !== "low");
    if (this.trees) this.trees.lastX = Infinity;
  }
  get qualityName(): Quality["name"] {
    return this.quality.name;
  }
  get pixelRatioCap(): number {
    return this.quality.pixelRatioCap;
  }

  addVehicleView(v: Vehicle): void {
    const view = buildVehicleView(v.spec.code);
    this.vehicleViews.set(v.id, view);
    this.scene.add(view.root);
  }

  /** Rebuild after loading a save (vehicle list may have been replaced). */
  resyncVehicles(): void {
    for (const view of this.vehicleViews.values()) this.scene.remove(view.root);
    this.vehicleViews.clear();
    for (const v of this.world.vehicles) this.addVehicleView(v);
    this.terrain.reload();
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    // Portrait screens get a wider vertical FOV so the machine stays framed.
    this.camera.fov = w / h < 1 ? 75 : 62;
    this.camera.updateProjectionMatrix();
  }

  /** Trees as two instanced sets (detailed near the camera, simple further out). */
  private buildTrees(): void {
    const t = this.world.terrain;
    const list = treePositions(t, 260);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x2e5a2a, roughness: 1 });
    const make = (hi: boolean) =>
      treeGeometries(hi).map((g, i) => {
        const im = new THREE.InstancedMesh(g, i === 0 ? trunkMat : crownMat, list.length);
        im.castShadow = true;
        im.receiveShadow = hi;
        im.frustumCulled = false;
        im.count = 0;
        this.scene.add(im);
        return im;
      });
    const pos: THREE.Matrix4[] = [];
    const at: THREE.Vector3[] = [];
    const q = new THREE.Quaternion();
    list.forEach((p, i) => {
      const v = new THREE.Vector3(p.x, t.heightAt(p.x, p.z), p.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.399);
      pos.push(new THREE.Matrix4().compose(v, q, new THREE.Vector3(p.s, p.s, p.s)));
      at.push(v);
    });
    this.trees = { pos, at, hi: make(true), lo: make(false), lastX: Infinity, lastZ: Infinity };
  }

  /** Re-sort trees into the detailed and simple sets when the camera has moved far enough. */
  private updateTrees(): void {
    const tr = this.trees;
    if (!tr) return;
    const c = this.camera.position;
    if (Math.hypot(c.x - tr.lastX, c.z - tr.lastZ) < 8) return;
    tr.lastX = c.x;
    tr.lastZ = c.z;
    const limit = Math.floor(tr.pos.length * Math.min(1, this.quality.trees / 260));
    const near = this.quality.treeLod;
    let nh = 0;
    let nl = 0;
    for (let i = 0; i < limit; i++) {
      const p = tr.at[i]!;
      if (Math.hypot(p.x - c.x, p.z - c.z) < near) {
        for (const im of tr.hi) im.setMatrixAt(nh, tr.pos[i]!);
        nh++;
      } else {
        for (const im of tr.lo) im.setMatrixAt(nl, tr.pos[i]!);
        nl++;
      }
    }
    for (const im of tr.hi) {
      im.count = nh;
      im.instanceMatrix.needsUpdate = true;
    }
    for (const im of tr.lo) {
      im.count = nl;
      im.instanceMatrix.needsUpdate = true;
    }
  }

  private buildPropLod(hi: THREE.Group, lo: THREE.Group, x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    lo.visible = false;
    g.add(hi, lo);
    this.props.push({ hi, lo, at: new THREE.Vector3(x, 0, z) });
    return g;
  }

  /** Triangle counts for the stats overlay and tests. */
  detailStats(): { terrain: number; vehicles: number; vehiclesHigh: number; vehiclesCloseUp: number; scene: number } {
    let vehicles = 0;
    let vehiclesHigh = 0;
    let vehiclesCloseUp = 0;
    for (const v of this.vehicleViews.values()) {
      vehicles += v.detail === 2 ? v.triangles.ultra : v.detail === 1 ? v.triangles.hi : v.triangles.lo;
      if (v.highDetail) vehiclesHigh++;
      if (v.detail === 2) vehiclesCloseUp++;
    }
    return { terrain: this.terrain.triangles, vehicles, vehiclesHigh, vehiclesCloseUp, scene: triangleCount(this.scene) };
  }

  private emit(kind: string, x: number, y: number, z: number, n: number, mat?: Mat, y2?: number): void {
    const r = this.rng;
    const col = this.tmpC;
    for (let i = 0; i < n; i++) {
      switch (kind) {
        case "dust": {
          const base = mat !== undefined ? MATERIALS[mat]!.color : 0x8a7a62;
          col.setHex(base).lerp(this.tmpC.clone().setHex(0xb8aa92), 0.5);
          this.dust.spawn(x + (r() - 0.5) * 1.6, y, z + (r() - 0.5) * 1.6, (r() - 0.5) * 1.2, 0.6 + r() * 0.8, (r() - 0.5) * 1.2, 1.6 + r() * 1.4, col);
          break;
        }
        case "rock":
        case "coal":
        case "mud": {
          col.setHex(kind === "coal" ? 0x202024 : mat !== undefined ? MATERIALS[mat]!.color : 0x7a6a50);
          for (let k = 0; k < 4; k++) this.debris.spawn(x + (r() - 0.5), y, z + (r() - 0.5), (r() - 0.5) * 3, 1 + r() * 3, (r() - 0.5) * 3, 0.9 + r() * 0.6, col);
          break;
        }
        case "pour": {
          // Loose material streaming off the bucket lip: grains in a narrow sheet that falls under
          // gravity, tinted per grain, and removed when they reach the surface they are falling onto.
          const base = mat !== undefined ? MATERIALS[mat]!.color : 0x7a6a50;
          const land = y2 ?? y - 3;
          const fall = Math.max(0.05, Math.sqrt(Math.max(0.01, (2 * (y - land)) / 9.8)));
          const reach = 0.8;
          for (let k = 0; k < 2; k++) {
            const sh = 0.8 + r() * 0.9;
            col.setHex(base).multiplyScalar(sh);
            this.grain.spawn(x + (r() - 0.5) * 1.3, y - r() * 0.15, z + (r() - 0.5) * 0.5, (r() - 0.5) * reach, -0.5 - r() * 1.5, (r() - 0.5) * reach, fall * (0.95 + r() * 0.1), col);
          }
          break;
        }
        case "exhaust":
          col.setHex(0x55575b);
          this.smoke.spawn(x, y, z, (r() - 0.5) * 0.3, 1.1 + r() * 0.5, (r() - 0.5) * 0.3, 1.8 + r(), col);
          break;
        case "spark":
          col.setHex(0xffd27a);
          for (let k = 0; k < 6; k++) this.debris.spawn(x, y, z, (r() - 0.5) * 5, 1 + r() * 3, (r() - 0.5) * 5, 0.5, col);
          break;
      }
    }
  }

  private seedRain(i: number, cx: number, cz: number, cy: number): void {
    const x = cx + (Math.random() - 0.5) * 60;
    const z = cz + (Math.random() - 0.5) * 60;
    const y = cy + Math.random() * 35;
    this.rainPos.set([x, y, z, x, y - 1.2, z], i * 6);
  }

  /** Camera follows the player or the vehicle being operated. */
  private updateCamera(dt: number): void {
    const w = this.world;
    const veh = w.controlled();
    const tx = veh ? veh.x : w.player.x;
    const tz = veh ? veh.z : w.player.z;
    const ty = (veh ? veh.y + veh.spec.halfW * 1.6 + 1.2 : w.player.y + (w.player.crouch ? 1.0 : 1.55));
    if (!veh && this.cam.mode === "first") {
      this.camera.position.set(tx, ty, tz);
      this.camera.rotation.set(-w.player.pitch, w.player.yaw + Math.PI, 0, "YXZ");
      this.camera.rotation.y = w.player.yaw + Math.PI;
      this.camera.rotation.x = -this.cam.pitch * 0;
      this.camera.rotation.x = w.player.pitch;
      this.player.visible = false;
      return;
    }
    this.player.visible = !veh;
    const yaw = veh ? this.cam.yaw : w.player.yaw;
    const pitch = this.cam.pitch;
    const dist = veh ? this.cam.dist + Math.max(veh.spec.halfL * 1.4, 5) : this.cam.dist * 0.4 + 2.5;
    const cx = tx - Math.sin(yaw) * Math.cos(pitch) * dist;
    const cz = tz - Math.cos(yaw) * Math.cos(pitch) * dist;
    let cy = ty + Math.sin(pitch) * dist;
    const ground = w.terrain.heightAt(cx, cz) + 0.8;
    if (cy < ground) cy = ground;
    const k = 1 - Math.exp(-dt * 14);
    this.camPos.set(lerp(this.camPos.x || cx, cx, k), lerp(this.camPos.y || cy, cy, k), lerp(this.camPos.z || cz, cz, k));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(tx, ty, tz);
  }

  /** Per-frame update. */
  update(dt: number): void {
    const w = this.world;
    const t = w.terrain;
    const cp = this.camera.position;
    this.terrain.update(8, cp.x, cp.z);
    this.updateTrees();
    for (const p of this.props) {
      const far = Math.hypot(p.at.x - cp.x, p.at.z - cp.z) > this.quality.propLod;
      p.hi.visible = !far;
      p.lo.visible = far;
    }
    // Snow cover and wet look
    const wet = t.averageWet();
    // Snow is a shader uniform, so it can follow the weather smoothly without rebuilding chunks.
    this.lastSnow = w.weather.snowCover;
    this.terrain.snow = this.lastSnow;
    if (Math.abs(wet - this.lastWetRefresh) > 0.12) {
      this.lastWetRefresh = wet;
      this.terrain.refreshAll();
    }
    this.terrain.setWet(wet);

    for (const v of w.vehicles) {
      let view = this.vehicleViews.get(v.id);
      if (!view) {
        this.addVehicleView(v);
        view = this.vehicleViews.get(v.id)!;
      }
      view.update(v, dt, Math.hypot(v.x - cp.x, v.y - cp.y, v.z - cp.z), this.quality.vehicleLod, this.quality.vehicleUltra);
    }
    const p = w.player;
    this.player.position.set(p.x, p.y, p.z);
    this.player.rotation.y = p.yaw;
    this.player.scale.y = p.crouch ? 0.75 : 1;
    this.player.visible = !p.inVehicle;
    this.updateCamera(dt);
    this.updateSky(dt);
    this.updateWeatherFx(dt);
    const wx = Math.sin(w.weather.windDir) * w.weather.windSpeed;
    const wz = Math.cos(w.weather.windDir) * w.weather.windSpeed;
    this.dust.update(dt, wx, wz);
    this.debris.update(dt, wx, wz);
    this.grain.update(dt, 0, 0);
    this.smoke.update(dt, wx, wz);
    this.plant.update(dt, 1 - daylight(w.sun.elevation));
    this.reject.update(dt);
  }

  private updateSky(dt: number): void {
    const w = this.world;
    const sun = w.sun;
    const dir = sunDirection(sun);
    const day = daylight(sun.elevation);
    const cloud = w.weather.cloud;
    const target = this.camera.position;
    this.sun.position.set(target.x + dir[0] * 200, target.y + dir[1] * 200, target.z + dir[2] * 200);
    this.sun.target.position.copy(target);
    const sc = this.sun.shadow.camera;
    const ext = 90;
    sc.left = -ext;
    sc.right = ext;
    sc.top = ext;
    sc.bottom = -ext;
    sc.far = 500;
    sc.updateProjectionMatrix();
    const horizon = Math.max(0, 1 - Math.abs(sun.elevation) / 0.35);
    const sunIntensity = Math.max(0, Math.sin(Math.max(0, sun.elevation))) ** 0.6 * (1 - cloud * 0.6) * 3.6;
    const nightness = 1 - day;
    const moonUp = nightness > 0.5;
    if (moonUp) {
      this.sun.position.set(target.x - dir[0] * 200, target.y + Math.abs(dir[1]) * 200 + 40, target.z - dir[2] * 200);
    }
    this.sun.intensity = sunIntensity + (moonUp ? 0.55 * nightness * (1 - cloud * 0.6) : 0);
    this.sun.color.setRGB(1, 0.78 + 0.22 * (1 - horizon), 0.55 + 0.45 * (1 - horizon));
    if (moonUp) this.sun.color.setRGB(0.62, 0.72, 1);
    // Moon provides faint cool fill at night
    const flash = w.weather.lightning;
    this.hemi.intensity = 0.1 + 1.55 * day * (1 - cloud * 0.25) + nightness * 0.85 + flash * 2.5;
    this.hemi.color.setHex(0xbfd8ff).lerp(this.tmpC.setHex(0x5b78b0), nightness);
    this.hemi.groundColor.setHex(0x4a3b2a).lerp(this.tmpC.setHex(0x1c2330), nightness);

    // Sky colour: blue by day, orange near the horizon at sunrise/sunset, dark at night; overcast greys it.
    const skyDay = this.tmpC.setHex(0x7fb0e6);
    const sky = new THREE.Color().copy(skyDay);
    const dusk = new THREE.Color(0xf09a5c);
    const night = new THREE.Color(0x05070f);
    sky.lerp(dusk, horizon * 0.65 * (1 - cloud * 0.5));
    sky.lerp(night, nightness);
    const gray = new THREE.Color(0x8d98a3).multiplyScalar(0.25 + 0.75 * day);
    sky.lerp(gray, cloud * 0.7 * (day > 0.05 ? 1 : 0.2));
    if (flash > 0) sky.lerp(new THREE.Color(0xdde8ff), flash * 0.5);
    (this.scene.background as THREE.Color).copy(sky);
    const fogCol = this.fogColor.copy(sky).lerp(new THREE.Color(0xc4ccd2).multiplyScalar(0.2 + 0.8 * day), w.weather.fog * 0.7);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(fogCol);
    const vis = visibility(w.weather);
    fog.density = Math.max(0.0007, 2.8 / vis);

    this.sunDisc.position.set(target.x + dir[0] * 800, target.y + dir[1] * 800, target.z + dir[2] * 800);
    this.sunDisc.visible = sun.elevation > -0.05 && cloud < 0.9;
    this.moon.position.set(target.x - dir[0] * 800, target.y - dir[1] * 800, target.z - dir[2] * 800);
    this.moon.visible = nightness > 0.5 && cloud < 0.8;
    this.stars.position.copy(target);
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, nightness - 0.4) * (1 - cloud) * 1.4;
    void dt;
  }

  private updateWeatherFx(dt: number): void {
    const w = this.world.weather;
    const rr = rainRate(w);
    const snowing = isSnowing(w);
    const cam = this.camera.position;
    const wx = Math.sin(w.windDir) * w.windSpeed * 0.25;
    const wz = Math.cos(w.windDir) * w.windSpeed * 0.25;
    this.rain.visible = rr > 0.03;
    if (this.rain.visible) {
      const count = Math.floor(2200 * Math.min(1, rr) * this.quality.particles);
      (this.rain.geometry as THREE.BufferGeometry).setDrawRange(0, count * 2);
      const speed = 30 + rr * 12;
      for (let i = 0; i < 2200; i++) {
        const o = i * 6;
        this.rainPos[o + 1]! -= speed * dt;
        this.rainPos[o + 4]! -= speed * dt;
        this.rainPos[o]! += wx * dt;
        this.rainPos[o + 3]! += wx * dt;
        this.rainPos[o + 2]! += wz * dt;
        this.rainPos[o + 5]! += wz * dt;
        if (this.rainPos[o + 1]! < cam.y - 15 || Math.abs(this.rainPos[o]! - cam.x) > 32 || Math.abs(this.rainPos[o + 2]! - cam.z) > 32) {
          const x = cam.x + (Math.random() - 0.5) * 60;
          const z = cam.z + (Math.random() - 0.5) * 60;
          const y = cam.y + 8 + Math.random() * 25;
          this.rainPos[o] = x;
          this.rainPos[o + 1] = y;
          this.rainPos[o + 2] = z;
          this.rainPos[o + 3] = x - wx * 0.04;
          this.rainPos[o + 4] = y - 1.3;
          this.rainPos[o + 5] = z - wz * 0.04;
        }
      }
      (this.rain.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    }
    this.snowPts.points.visible = snowing;
    if (snowing) {
      const n = Math.floor(14 * w.precip * this.quality.particles);
      for (let i = 0; i < n; i++)
        this.snowPts.spawn(cam.x + (Math.random() - 0.5) * 50, cam.y + 12 + Math.random() * 8, cam.z + (Math.random() - 0.5) * 50, wx + (Math.random() - 0.5), -1.8 - Math.random(), wz + (Math.random() - 0.5), 9, this.tmpC.setHex(0xffffff));
      this.snowPts.update(dt, wx, wz);
    }
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
  get shakeAmount(): number {
    return this.shake;
  }
}
export { M };
