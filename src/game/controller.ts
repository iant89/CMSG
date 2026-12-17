import { emptyInput, setMode, canAutomate } from "../sim/controls";
import { SAVE_KEY, loadWorld, localStore, saveWorld } from "../sim/save";
import { daylight } from "../sim/solar";
import { WEATHER_LABEL, type WeatherKind } from "../sim/weather";
import { World } from "../sim/world";
import { totalVolume } from "../sim/materials";
import { PLANT, beltTonnes, rejectBeltTonnes } from "../sim/plant";
import { VALLEY, valleyRoom, valleyStatus } from "../sim/valleyGeom";
import type { Vehicle } from "../sim/vehicles";
import { GameView } from "../render/view";
import { InputManager } from "../input/input";
import { saveSettings, type Settings } from "./settings";
import { backendName } from "../render/gpu";
import type * as THREE from "three/webgpu";

export interface VehicleInfo {
  id: string;
  code: string;
  name: string;
  role: string;
  mode: string;
  status: string;
  fuel: number;
  health: number;
  load: number;
  capacity: number;
  controlled: boolean;
  automatable: boolean;
  speedKmh: number;
}

export interface PlantInfo {
  hopperT: number;
  hopperCapT: number;
  feedTph: number;
  beltT: number;
  productT: number;
  rejectT: number;
  producedT: number;
  feederOn: boolean;
  siloT: number;
  siloCapT: number;
  rejectBeltT: number;
  loadedOutT: number;
  /** Valley fill: current lift (1-based), lifts in all, metres of platform built, volume still to place. */
  valleyLift: number;
  valleyLifts: number;
  valleyFront: number;
  valleyRoomM3: number;
  valleyFull: boolean;
}

export interface Snapshot {
  clock: string;
  date: string;
  daylight: number;
  sunDeg: number;
  weather: string;
  tempC: number;
  wind: number;
  precip: number;
  snow: number;
  timeScale: number;
  stats: World["stats"];
  plant: PlantInfo;
  inVehicle: VehicleInfo | null;
  prompt: string | null;
  vehicles: VehicleInfo[];
  fps: number;
  backend: string;
  quality: string;
  pixelRatio: number;
  hint: string;
  armMode: boolean;
  modes: string[];
  modeName: string;
  actionLabel: string | null;
  canBrake: boolean;
  firstPerson: boolean;
  savedAt: number | null;
  notice: string | null;
}

const ACTION_LABEL: Record<string, string> = {
  "HT-60": "TIP BED",
  "DT-20": "TIP BED",
  "LT-500": "REFUEL",
  "MT-450": "REPAIR",
};

/** Glue between simulation, rendering, input and UI. Owns the frame loop. */
export class GameController {
  readonly world: World;
  readonly view: GameView;
  readonly input: InputManager;
  settings: Settings;
  private raf = 0;
  private last = performance.now();
  private fpsAvg = 60;
  private pixelRatio = 1;
  private saveTimer = 0;
  private lastSave: number | null = null;
  private notice: { text: string; until: number } | null = null;
  private lowFrames = 0;
  private highFrames = 0;
  private running = true;
  /** Set by the pause menu: the sim and input stop, and the frozen scene re-renders only now and then. */
  private paused = false;
  private pausedRender = 0;
  private resizeObs: ResizeObserver;

  constructor(readonly canvas: HTMLCanvasElement, private renderer: THREE.WebGPURenderer, world: World, settings: Settings) {
    this.world = world;
    this.settings = settings;
    this.view = new GameView(world, renderer);
    this.view.setQuality(settings.quality);
    this.input = new InputManager(canvas);
    this.input.sensitivity = settings.lookSensitivity;
    this.pixelRatio = Math.min(devicePixelRatio, this.view.pixelRatioCap);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.resize();
    document.addEventListener("visibilitychange", this.onVisibility);
    addEventListener("pagehide", this.onHide);
    this.raf = requestAnimationFrame(this.frame);
  }

  private onVisibility = (): void => {
    if (document.hidden) this.save(true);
  };
  private onHide = (): void => this.save(true);

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    removeEventListener("pagehide", this.onHide);
  }

  resize(): void {
    const el = this.canvas.parentElement ?? this.canvas;
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.view.resize(w, h);
  }

  applySettings(s: Settings): void {
    this.settings = s;
    saveSettings(s);
    this.view.setQuality(s.quality);
    this.input.sensitivity = s.lookSensitivity;
    this.pixelRatio = Math.min(devicePixelRatio, this.view.pixelRatioCap);
    this.resize();
  }

  get isPaused(): boolean {
    return this.paused;
  }
  setPaused(p: boolean): void {
    if (p === this.paused) return;
    this.paused = p;
    this.pausedRender = 1;
    // Drop anything pressed while the menu was up so the machine does not lurch on resume.
    this.input.poll();
    this.input.consumeLook();
    this.input.consumeEdges();
  }

  say(text: string): void {
    this.notice = { text, until: performance.now() + 3500 };
  }

  save(silent = false): void {
    try {
      const { bytes } = saveWorld(this.world, localStore());
      this.lastSave = Date.now();
      if (!silent) this.say(`Saved (${(bytes / 1024).toFixed(0)} KB)`);
    } catch (e) {
      this.say(`Save failed: ${(e as Error).message}`);
    }
  }

  load(): boolean {
    try {
      const ok = loadWorld(this.world, localStore());
      if (ok) {
        this.view.resyncVehicles();
        this.say("Save loaded");
      } else this.say("No save found");
      return ok;
    } catch (e) {
      this.say(`Load failed: ${(e as Error).message}`);
      return false;
    }
  }
  hasSave(): boolean {
    try {
      return !!localStorage.getItem(SAVE_KEY);
    } catch {
      return false;
    }
  }
  deleteSave(): void {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      /* ignore */
    }
  }

  /** Start or stop the underground feeder under the dump pocket. */
  /** Valley fill progress, recomputed every few seconds (it scans the terrain). */
  private valleyCache: { at: number; info: Pick<PlantInfo, "valleyLift" | "valleyLifts" | "valleyFront" | "valleyRoomM3" | "valleyFull"> } | null = null;
  private valleyInfo(): Pick<PlantInfo, "valleyLift" | "valleyLifts" | "valleyFront" | "valleyRoomM3" | "valleyFull"> {
    const w = this.world;
    if (!this.valleyCache || w.elapsed - this.valleyCache.at > 5) {
      const st = valleyStatus(w.terrain, w.valley);
      this.valleyCache = {
        at: w.elapsed,
        info: { valleyLift: st.lift + 1, valleyLifts: VALLEY.lifts.length, valleyFront: Math.max(0, st.dFront - st.dHead), valleyRoomM3: valleyRoom(w.terrain, w.valley), valleyFull: st.full },
      };
    }
    return this.valleyCache.info;
  }

  toggleFeeder(): void {
    this.world.plant.feederOn = !this.world.plant.feederOn;
    this.say(this.world.plant.feederOn ? "Feeder started" : "Feeder stopped");
  }

  setWeather(k: WeatherKind): void {
    this.world.setWeatherNow(k);
  }

  enterVehicle(id: string): void {
    const v = this.world.vehicle(id);
    if (v) {
      this.world.enter(v);
      this.view.cam.yaw = v.yaw;
      this.view.cam.pitch = 0.35;
    }
  }
  exitVehicle(): void {
    this.world.exit();
  }
  toggleAuto(id: string): void {
    const v = this.world.vehicle(id);
    if (!v || !canAutomate(v)) return;
    if (v.mode === "player") return;
    setMode(v, v.mode === "auto" ? "idle" : "auto");
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (dt <= 0) return;
    this.fpsAvg += (1 / dt - this.fpsAvg) * 0.05;
    if (this.paused) {
      // Keep the frozen frame fresh (resizes, orientation changes) without burning the battery.
      this.pausedRender += dt;
      if (this.pausedRender < 0.25) return;
      this.pausedRender = 0;
      this.view.render();
      return;
    }
    this.adaptResolution();
    this.tick(dt);
    this.view.update(dt);
    this.view.render();
    this.saveTimer += dt;
    if (this.saveTimer > 60) {
      this.saveTimer = 0;
      this.save(true);
    }
  };

  /** Dynamic resolution scaling (SRS 3.7): trade pixel ratio for frame rate. */
  private adaptResolution(): void {
    if (!this.settings.autoResolution) return;
    const cap = Math.min(devicePixelRatio, this.view.pixelRatioCap);
    if (this.fpsAvg < 28) this.lowFrames++;
    else this.lowFrames = 0;
    if (this.fpsAvg > 55) this.highFrames++;
    else this.highFrames = 0;
    if (this.lowFrames > 60 && this.pixelRatio > 0.5) {
      this.pixelRatio = Math.max(0.5, this.pixelRatio - 0.15);
      this.lowFrames = 0;
      this.resize();
    } else if (this.highFrames > 240 && this.pixelRatio < cap) {
      this.pixelRatio = Math.min(cap, this.pixelRatio + 0.1);
      this.highFrames = 0;
      this.resize();
    }
  }

  private tick(dt: number): void {
    const w = this.world;
    const inp = this.input.poll();
    const look = this.input.consumeLook();
    const cam = this.view.cam;
    const veh = w.controlled();
    if (inp.viewToggle) cam.mode = cam.mode === "third" ? "first" : "third";
    cam.dist = Math.max(6, Math.min(40, cam.dist + look.zoom * 1.2));
    if (veh) {
      cam.yaw -= look.dx;
      cam.pitch = Math.max(-0.1, Math.min(1.3, cam.pitch + look.dy * 0.8));
      // Chase camera swings behind a moving wheeled vehicle when the player is not looking around.
      if (Math.abs(veh.speed) > 1 && Math.abs(look.dx) < 0.002) {
        const d = ((veh.yaw - cam.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        cam.yaw += d * Math.min(1, dt * 1.2);
      }
    } else {
      w.player.yaw -= look.dx;
      w.player.pitch = Math.max(-1.2, Math.min(1.2, w.player.pitch - look.dy));
      cam.pitch = Math.max(0.05, Math.min(1.1, cam.pitch + look.dy * 0.6));
      cam.yaw = w.player.yaw;
    }
    if (inp.interactPressed) {
      if (veh) w.exit();
      else {
        const near = w.nearestVehicle();
        if (near) this.enterVehicle(near.id);
      }
    }
    const v = inp ? w.controlled() : null;
    const vin = emptyInput();
    if (v) {
      vin.lx = inp.stickL.x;
      vin.ly = inp.stickL.y;
      vin.rx = inp.stickR.x;
      vin.ry = inp.stickR.y;
      vin.brake = inp.brake;
      vin.action = inp.action;
      vin.action2 = inp.action2;
      vin.actionPressed = inp.actionPressed;
      vin.modeToggle = inp.modeToggle;
    } else {
      w.stepPlayer({ mx: inp.stickL.x, mz: inp.stickL.y, run: inp.run, jump: inp.jump, crouch: inp.crouch }, dt);
    }
    this.input.consumeEdges();
    w.step(dt, vin);
    if (v) w.stepPlayer({ mx: 0, mz: 0, run: false, jump: false, crouch: false }, dt);
    void daylight;
  }

  private info(v: Vehicle): VehicleInfo {
    return {
      id: v.id, code: v.spec.code, name: v.spec.name, role: v.spec.role,
      mode: v.mode, status: v.mode === "idle" ? "Parked" : v.msg || v.mode,
      fuel: v.fuel, health: v.health, load: totalVolume(v.load) + (v.digger ? totalVolume(v.digger.load) : 0),
      capacity: v.spec.capacity, controlled: v.mode === "player", automatable: canAutomate(v), speedKmh: Math.abs(v.speed) * 3.6,
    };
  }

  snapshot(): Snapshot {
    const w = this.world;
    const c = new Date(w.utcMs + w.site.tzHours * 3600000);
    const veh = w.controlled();
    const near = veh ? null : w.nearestVehicle();
    const mode = veh ? veh.spec.modes[veh.modeIdx]! : "";
    const armMode = !!veh && ((veh.spec.code === "EX-350" && mode === "DIG") || (veh.spec.code === "BH-420" && mode === "REAR"));
    const now = performance.now();
    return {
      clock: `${String(c.getUTCHours()).padStart(2, "0")}:${String(c.getUTCMinutes()).padStart(2, "0")}`,
      date: c.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }),
      daylight: daylight(w.sun.elevation),
      sunDeg: (w.sun.elevation * 180) / Math.PI,
      weather: WEATHER_LABEL[w.weather.kind],
      tempC: w.weather.tempC,
      wind: w.weather.windSpeed,
      precip: w.weather.precip,
      snow: w.weather.snowCover,
      timeScale: w.timeScale,
      stats: { ...w.stats },
      plant: {
        hopperT: w.plant.hopperT,
        hopperCapT: PLANT.hopperCapT,
        feedTph: w.plant.feedRate * 3600,
        beltT: beltTonnes(w.plant),
        productT: w.plant.productT,
        rejectT: w.plant.rejectT,
        producedT: w.plant.producedT,
        feederOn: w.plant.feederOn,
        siloT: w.plant.siloT,
        siloCapT: PLANT.siloCapT,
        rejectBeltT: rejectBeltTonnes(w.plant),
        loadedOutT: w.plant.loadedOutT,
        ...this.valleyInfo(),
      },
      inVehicle: veh ? this.info(veh) : null,
      prompt: near ? `Enter ${near.spec.name}` : null,
      vehicles: w.vehicles.map((x) => this.info(x)),
      fps: this.fpsAvg,
      backend: backendName(this.renderer),
      quality: this.view.qualityName,
      pixelRatio: this.pixelRatio,
      hint: veh ? veh.msg : "",
      armMode,
      modes: veh ? veh.spec.modes : [],
      modeName: mode,
      actionLabel: veh ? (ACTION_LABEL[veh.spec.code] ?? (veh.spec.code === "DZ-8" || veh.spec.code === "MG-160" ? null : null)) : null,
      canBrake: !!veh,
      firstPerson: this.view.cam.mode === "first",
      savedAt: this.lastSave,
      notice: this.notice && this.notice.until > now ? this.notice.text : null,
    };
  }
}
