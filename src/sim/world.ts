import { generateWorld, LAYOUT } from "./generate";
import { mulberry32 } from "./rng";
import { sunPosition, DEFAULT_SITE, type SunState } from "./solar";
import { Terrain, DEFAULT_TERRAIN, type TerrainConfig } from "./terrain";
import type { RoadNetwork } from "./roads";
import { initialWeather, setWeather, stepWeather, wetnessTarget, type WeatherKind, type WeatherState } from "./weather";
import { emptyInput, setMode, stepVehicle, type VehicleInput } from "./controls";
import { createVehicle, newStats, type Env, type FxKind, type Stats, type Vehicle, type VehicleCode } from "./vehicles";
import { LAYER_COUNT, type Mat } from "./materials";
import { newPlant, stepPlant, PLANT, type PlantState } from "./plant";
import { VALLEY, valleyPoint, type ValleyGeom } from "./valleyGeom";

const VALLEY_START = { dozer: valleyPoint(30, 0), truck: valleyPoint(VALLEY.loopD + 6, VALLEY.lane) };

/** Default start: early morning in mid October at the property. */
export const START_UTC_MS = Date.UTC(2025, 9, 14, 12, 15, 0);

export interface Player {
  x: number;
  y: number;
  z: number;
  /** View yaw (radians; forward = (sin, cos)). */
  yaw: number;
  pitch: number;
  vy: number;
  grounded: boolean;
  crouch: boolean;
  running: boolean;
  speed: number;
  inVehicle: string | null;
}

export interface PlayerInput {
  /** Strafe (right +) and forward (+) in -1..1. */
  mx: number;
  mz: number;
  run: boolean;
  jump: boolean;
  crouch: boolean;
}

export type FxSink = (kind: FxKind, x: number, y: number, z: number, n: number, mat?: Mat, y2?: number) => void;

export const FLEET_START: { id: string; code: VehicleCode; x: number; z: number; yaw: number; mode: "idle" | "auto" }[] = [
  { id: "ex1", code: "EX-350", x: LAYOUT.excavator.x, z: LAYOUT.excavator.z, yaw: LAYOUT.excavator.yaw, mode: "auto" },
  { id: "ht1", code: "HT-60", x: 84, z: 92, yaw: Math.PI, mode: "auto" },
  { id: "ht2", code: "HT-60", x: 97, z: 92, yaw: Math.PI, mode: "auto" },
  // Valley crew: the dozer starts on the fill platform, between the truck lanes, facing down the valley.
  { id: "dz1", code: "DZ-8", x: VALLEY_START.dozer.x, z: VALLEY_START.dozer.z, yaw: Math.PI, mode: "auto" },
  { id: "wl1", code: "WL-980", x: 79, z: 107, yaw: Math.PI, mode: "idle" },
  { id: "mg1", code: "MG-160", x: 86, z: 107, yaw: Math.PI, mode: "idle" },
  // Reject silo truck: starts on the up lane south of the loop, heading for the silo queue.
  { id: "dt1", code: "DT-20", x: VALLEY_START.truck.x, z: VALLEY_START.truck.z, yaw: 0, mode: "auto" },
  { id: "bh1", code: "BH-420", x: 100, z: 107, yaw: Math.PI, mode: "idle" },
  { id: "ss1", code: "SS-75", x: 107, z: 107, yaw: Math.PI, mode: "idle" },
  { id: "th1", code: "TH-120", x: 76, z: 112, yaw: Math.PI, mode: "idle" },
  { id: "lt1", code: "LT-500", x: 84, z: 112, yaw: Math.PI, mode: "idle" },
  { id: "mt1", code: "MT-450", x: 92, z: 112, yaw: Math.PI, mode: "idle" },
];

export class World {
  terrain: Terrain;
  roads: RoadNetwork;
  /** Pristine terrain used to compute save deltas. */
  baseline: { tops: Float32Array[]; spoilMat: Uint8Array; road: Uint8Array };
  vehicles: Vehicle[] = [];
  player: Player;
  weather: WeatherState;
  stats: Stats = newStats();
  /** Coal preparation plant fed by the dump pocket and underground feeder. */
  plant: PlantState = newPlant();
  /** Valley fill geometry for the reject silo truck and the valley dozer. */
  valley: ValleyGeom;
  utcMs = START_UTC_MS;
  /** Game seconds per real second. */
  timeScale = 60;
  sun: SunState;
  site = DEFAULT_SITE;
  /** Wall-clock seconds simulated. */
  elapsed = 0;
  fx: FxSink = () => {};
  notices: string[] = [];
  private rand = mulberry32(4242);
  private roadTimer = 0;
  private wetTimer = 0;
  private env: Env;

  constructor(cfg: TerrainConfig = DEFAULT_TERRAIN, withFleet = true) {
    const w = generateWorld(cfg);
    this.terrain = w.terrain;
    this.roads = w.roads;
    this.valley = w.valley;
    this.baseline = {
      tops: w.terrain.tops.map((a) => new Float32Array(a)),
      spoilMat: new Uint8Array(w.terrain.spoilMat),
      road: new Uint8Array(w.terrain.road),
    };
    this.weather = initialWeather();
    this.sun = sunPosition(this.utcMs, this.site);
    const p = LAYOUT.player;
    this.player = { x: p.x, y: this.terrain.heightAt(p.x, p.z), z: p.z, yaw: Math.PI * 0.75, pitch: 0, vy: 0, grounded: true, crouch: false, running: false, speed: 0, inVehicle: null };
    this.env = {
      terrain: this.terrain,
      vehicles: this.vehicles,
      weather: this.weather,
      stats: this.stats,
      plant: this.plant,
      valley: this.valley,
      fx: (k, x, y, z, n, m, y2) => this.fx(k, x, y, z, n, m, y2),
      rand: this.rand,
    };
    if (withFleet) for (const f of FLEET_START) this.addVehicle(f.id, f.code, f.x, f.z, f.yaw, f.mode);
  }

  addVehicle(id: string, code: VehicleCode, x: number, z: number, yaw: number, mode: "idle" | "auto"): Vehicle {
    const v = createVehicle(id, code, x, z, yaw, this.terrain);
    this.vehicles.push(v);
    setMode(v, mode);
    return v;
  }

  get env_(): Env {
    return this.env;
  }

  /** Replace the stats / weather references after loading a save. */
  rebindEnv(): void {
    this.env.stats = this.stats;
    this.env.weather = this.weather;
  }

  vehicle(id: string): Vehicle | undefined {
    return this.vehicles.find((v) => v.id === id);
  }

  controlled(): Vehicle | null {
    return this.player.inVehicle ? this.vehicle(this.player.inVehicle) ?? null : null;
  }

  nearestVehicle(maxDist = 6): Vehicle | null {
    let best: Vehicle | null = null;
    let bd = maxDist;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - this.player.x, v.z - this.player.z) - Math.max(v.spec.halfL, v.spec.halfW) * 0.6;
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  enter(v: Vehicle): void {
    const cur = this.controlled();
    if (cur) this.exit();
    v.prevMode = v.mode === "player" ? "idle" : v.mode;
    v.mode = "player";
    this.player.inVehicle = v.id;
    this.player.speed = 0;
  }

  exit(): void {
    const v = this.controlled();
    if (!v) return;
    const rx = Math.cos(v.yaw);
    const rz = -Math.sin(v.yaw);
    const off = v.spec.halfW + 1.4;
    this.player.x = v.x - rx * off;
    this.player.z = v.z - rz * off;
    this.player.y = this.terrain.heightAt(this.player.x, this.player.z);
    this.player.inVehicle = null;
    v.mode = "idle";
    setMode(v, v.prevMode === "auto" ? "auto" : "idle");
    v.speed = 0;
  }

  /** Move the on-foot character. Yaw is the camera yaw. */
  stepPlayer(inp: PlayerInput, dt: number): void {
    const p = this.player;
    if (p.inVehicle) {
      const v = this.controlled();
      if (v) {
        p.x = v.x;
        p.z = v.z;
        p.y = v.y;
      }
      return;
    }
    p.crouch = inp.crouch;
    p.running = inp.run && !inp.crouch;
    const sp = p.crouch ? 1.1 : p.running ? 5.2 : 2.0;
    const sx = Math.sin(p.yaw);
    const cz = Math.cos(p.yaw);
    const len = Math.hypot(inp.mx, inp.mz);
    const n = len > 1 ? 1 / len : 1;
    // Camera forward is (sin yaw, cos yaw); camera right (mx > 0) is (-cos yaw, sin yaw).
    const wx = (sx * inp.mz - cz * inp.mx) * n;
    const wz = (cz * inp.mz + sx * inp.mx) * n;
    const wetSlow = 1 - this.terrain.wet[this.terrain.nearestIndex(p.x, p.z)]! * 0.15;
    const nx = p.x + wx * sp * wetSlow * dt;
    const nz = p.z + wz * sp * wetSlow * dt;
    const t = this.terrain;
    const here = t.heightAt(p.x, p.z);
    const there = t.heightAt(nx, nz);
    const step = Math.hypot(nx - p.x, nz - p.z);
    if (step < 1e-6 || (there - here) / step < 1.0 || p.y > there + 0.3) {
      p.x = Math.max(-t.half + 2, Math.min(t.half - 2, nx));
      p.z = Math.max(-t.half + 2, Math.min(t.half - 2, nz));
    }
    p.speed = Math.hypot(wx, wz) * sp;
    const ground = t.heightAt(p.x, p.z);
    if (inp.jump && p.grounded && !p.crouch) {
      p.vy = 4.2;
      p.grounded = false;
    }
    p.vy -= 9.81 * dt;
    p.y += p.vy * dt;
    if (p.y <= ground) {
      p.y = ground;
      p.vy = 0;
      p.grounded = true;
    }
  }

  setWeatherNow(kind: WeatherKind): void {
    setWeather(this.weather, kind);
    // Jump most of the way so the change is immediately visible.
    this.weather.kind = kind;
  }

  localHour(): number {
    const c = new Date(this.utcMs + this.site.tzHours * 3600000);
    return c.getUTCHours() + c.getUTCMinutes() / 60 + c.getUTCSeconds() / 3600;
  }
  dayOfYear(): number {
    const d = new Date(this.utcMs);
    return Math.floor((this.utcMs - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1;
  }

  /** Advance the whole simulation by `dt` real seconds. */
  step(dt: number, controlInput: VehicleInput = emptyInput()): void {
    const sub = Math.max(1, Math.ceil(dt / 0.05));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this.substep(h, controlInput);
    controlInput.actionPressed = false;
    controlInput.modeToggle = false;
  }

  private substep(dt: number, controlInput: VehicleInput): void {
    this.elapsed += dt;
    const gdt = dt * this.timeScale;
    this.utcMs += gdt * 1000;
    this.sun = sunPosition(this.utcMs, this.site);
    stepWeather(this.weather, gdt, this.dayOfYear(), this.localHour());
    this.wetTimer += gdt;
    if (this.wetTimer > 30) {
      this.stepWetness(this.wetTimer);
      this.wetTimer = 0;
    }
    this.plant.siloGate = false;
    for (const v of this.vehicles) {
      const inp = v.mode === "player" ? controlInput : emptyInput();
      stepVehicle(v, this.env, this.roads, inp, dt);
    }
    // Clean coal off the plant is sold as it reaches the product stockpile.
    this.stats.cash += stepPlant(this.plant, dt) * PLANT.pricePerT;
    this.terrain.relax(250);
    this.roadTimer += dt;
    if (this.roadTimer > 2) {
      this.roadTimer = 0;
      this.roads.refreshBlocked(this.terrain);
    }
  }

  private stepWetness(gsec: number): void {
    const { rate, drain } = wetnessTarget(this.weather);
    const t = this.terrain;
    const d = (rate - drain) * gsec;
    for (let i = 0; i < t.wet.length; i++) {
      const roadDrain = t.road[i] ? 1.3 : 1;
      const w = t.wet[i]! + (d > 0 ? d : d * roadDrain);
      t.wet[i] = w < 0 ? 0 : w > 1 ? 1 : w;
    }
  }
}

export { LAYER_COUNT };
