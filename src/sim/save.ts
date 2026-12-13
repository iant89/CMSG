import { newVolumes, MAT_COUNT } from "./materials";
import type { Mat } from "./materials";
import { setMode } from "./controls";
import { newShovelAI, newTruckAI, type TruckAI } from "./ai";
import { createVehicle, type Vehicle, type VehicleCode } from "./vehicles";
import { World } from "./world";
import { LAYER_COUNT } from "./materials";
import type { WeatherState } from "./weather";
import { loadPlant, savePlant, type PlantState } from "./plant";

/** Versioned persistence (SRS 22). Terrain is stored as a delta against the generated world. */
export const SAVE_VERSION = 1;
export const SAVE_KEY = "cmsg.save.v1";

export interface SaveFile {
  version: number;
  savedAt: number;
  utcMs: number;
  timeScale: number;
  weather: WeatherState;
  stats: World["stats"];
  /** Optional so saves written before the plant existed still load. */
  plant?: PlantState;
  player: World["player"];
  vehicles: SavedVehicle[];
  terrain: { n: number; changed: number; data: string };
}
interface SavedVehicle {
  id: string;
  code: VehicleCode;
  x: number;
  z: number;
  yaw: number;
  fuel: number;
  wear: number;
  mode: "idle" | "auto";
  modeIdx: number;
  j: [number, number, number, number];
  load: number[];
  digger: { swing: number; boom: number; stick: number; bucket: number; load: number[] } | null;
  truck: { state: string; cargoDest: string; loads: number } | null;
}

const STRIDE = 4 + LAYER_COUNT * 4 + 2;

export function encodeTerrain(w: World): { n: number; changed: number; data: string } {
  const t = w.terrain;
  const b = w.baseline;
  const idx: number[] = [];
  for (let i = 0; i < t.N * t.N; i++) {
    let diff = t.spoilMat[i] !== b.spoilMat[i] || t.road[i] !== b.road[i];
    for (let l = 0; l < LAYER_COUNT && !diff; l++) if (Math.abs(t.tops[l]![i]! - b.tops[l]![i]!) > 1e-4) diff = true;
    if (diff) idx.push(i);
  }
  const buf = new ArrayBuffer(idx.length * STRIDE);
  const dv = new DataView(buf);
  idx.forEach((i, k) => {
    let o = k * STRIDE;
    dv.setUint32(o, i, true);
    o += 4;
    for (let l = 0; l < LAYER_COUNT; l++) {
      dv.setFloat32(o, t.tops[l]![i]!, true);
      o += 4;
    }
    dv.setUint8(o++, t.spoilMat[i]!);
    dv.setUint8(o, t.road[i]!);
  });
  return { n: t.N, changed: idx.length, data: toBase64(new Uint8Array(buf)) };
}

export function applyTerrain(w: World, s: SaveFile["terrain"]): void {
  const t = w.terrain;
  if (s.n !== t.N) throw new Error("save terrain size mismatch");
  // Reset to baseline then apply delta.
  for (let l = 0; l < LAYER_COUNT; l++) t.tops[l]!.set(w.baseline.tops[l]!);
  t.spoilMat.set(w.baseline.spoilMat);
  t.road.set(w.baseline.road);
  const bytes = fromBase64(s.data);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let k = 0; k < s.changed; k++) {
    let o = k * STRIDE;
    const i = dv.getUint32(o, true);
    o += 4;
    for (let l = 0; l < LAYER_COUNT; l++) {
      t.tops[l]![i] = dv.getFloat32(o, true);
      o += 4;
    }
    t.spoilMat[i] = dv.getUint8(o++);
    t.road[i] = dv.getUint8(o);
  }
  for (let c = 0; c < t.chunksPerSide * t.chunksPerSide; c++) t.dirty.add(c);
  t.version++;
}

const arr = (v: Float64Array): number[] => Array.from(v, (x) => Math.round(x * 1e4) / 1e4);

export function serialize(w: World): SaveFile {
  return {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    utcMs: w.utcMs,
    timeScale: w.timeScale,
    weather: { ...w.weather },
    stats: { ...w.stats },
    plant: savePlant(w.plant),
    player: { ...w.player },
    vehicles: w.vehicles.map((v) => ({
      id: v.id, code: v.spec.code, x: v.x, z: v.z, yaw: v.yaw, fuel: v.fuel, wear: v.wear,
      mode: v.mode === "auto" || (v.mode === "player" && v.prevMode === "auto") ? "auto" : "idle",
      modeIdx: v.modeIdx, j: [...v.j] as SavedVehicle["j"], load: arr(v.load),
      digger: v.digger ? { swing: v.digger.swing, boom: v.digger.boom, stick: v.digger.stick, bucket: v.digger.bucket, load: arr(v.digger.load) } : null,
      truck: v.ai && (v.ai as TruckAI).cargoDest !== undefined && v.spec.code === "HT-60" ? { state: (v.ai as TruckAI).state, cargoDest: (v.ai as TruckAI).cargoDest, loads: (v.ai as TruckAI).loads } : null,
    })),
    terrain: encodeTerrain(w),
  };
}

export function deserialize(w: World, s: SaveFile): void {
  if (s.version !== SAVE_VERSION) throw new Error(`unsupported save version ${s.version}`);
  applyTerrain(w, s.terrain);
  w.utcMs = s.utcMs;
  w.timeScale = s.timeScale;
  Object.assign(w.weather, s.weather);
  Object.assign(w.stats, s.stats);
  loadPlant(w.plant, s.plant);
  Object.assign(w.player, s.player);
  w.vehicles.length = 0;
  for (const sv of s.vehicles) {
    const v: Vehicle = createVehicle(sv.id, sv.code, sv.x, sv.z, sv.yaw, w.terrain);
    v.fuel = sv.fuel;
    v.wear = sv.wear;
    v.health = Math.max(0, 1 - v.wear * 1.1);
    v.modeIdx = sv.modeIdx;
    v.j = [...sv.j] as Vehicle["j"];
    v.load = newVolumes();
    for (let i = 0; i < MAT_COUNT; i++) v.load[i] = sv.load[i] ?? 0;
    if (v.digger && sv.digger) {
      Object.assign(v.digger, { swing: sv.digger.swing, boom: sv.digger.boom, stick: sv.digger.stick, bucket: sv.digger.bucket });
      for (let i = 0; i < MAT_COUNT; i++) v.digger.load[i] = sv.digger.load[i] ?? 0;
    }
    w.vehicles.push(v);
    setMode(v, sv.mode);
    if (sv.truck && v.ai) {
      const ai = v.ai as TruckAI;
      ai.cargoDest = sv.truck.cargoDest;
      ai.loads = sv.truck.loads;
      // Standing at the excavator or tipping: carry on. Anything mid-manoeuvre (bay, dump pocket, spoil tip)
      // resumes the way setMode chose from the load: a loaded truck delivers, an empty one heads for the pit.
      if (sv.truck.state === "loading" || sv.truck.state === "dumping") ai.state = sv.truck.state;
    }
    if (sv.code === "EX-350" && sv.mode === "auto") v.ai = newShovelAI();
  }
  w.player.inVehicle = null;
  w.rebindEnv();
  void newTruckAI;
}

export interface SaveStore {
  get(): string | null;
  set(value: string): void;
  clear(): void;
}
export const localStore = (): SaveStore => ({
  get: () => localStorage.getItem(SAVE_KEY),
  set: (v) => localStorage.setItem(SAVE_KEY, v),
  clear: () => localStorage.removeItem(SAVE_KEY),
});

export function saveWorld(w: World, store: SaveStore): { bytes: number } {
  const text = JSON.stringify(serialize(w));
  store.set(text);
  return { bytes: text.length };
}
export function loadWorld(w: World, store: SaveStore): boolean {
  const text = store.get();
  if (!text) return false;
  deserialize(w, JSON.parse(text) as SaveFile);
  return true;
}

function toBase64(b: Uint8Array): string {
  let s = "";
  const CH = 0x8000;
  for (let i = 0; i < b.length; i += CH) s += String.fromCharCode(...b.subarray(i, i + CH));
  return btoa(s);
}
function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export type { Mat };
