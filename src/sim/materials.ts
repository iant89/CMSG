/** Geological / construction materials and their physical properties (SRS 5, 6.1). */
export enum Mat {
  Topsoil = 0,
  Soil = 1,
  Clay = 2,
  Sandstone = 3,
  Shale = 4,
  Limestone = 5,
  Coal = 6,
  Rock = 7,
  Gravel = 8,
  Mud = 9,
}
export const MAT_COUNT = 10;

export type MatClass = "soil" | "rock" | "coal" | "aggregate";

export interface MaterialProps {
  name: string;
  /** kg/m^3 (bank). */
  density: number;
  /** 1 (soft) .. 10 (very hard). Slows digging. */
  hardness: number;
  /** In-situ moisture fraction 0..1. */
  moisture: number;
  /** Dry friction coefficient for tyres / tracks. */
  friction: number;
  /** kPa. */
  cohesion: number;
  cls: MatClass;
  color: number;
}

export const MATERIALS: readonly MaterialProps[] = [
  { name: "Topsoil", density: 1400, hardness: 1, moisture: 0.25, friction: 0.55, cohesion: 5, cls: "soil", color: 0x5d5a32 },
  { name: "Weathered soil", density: 1700, hardness: 2, moisture: 0.18, friction: 0.6, cohesion: 10, cls: "soil", color: 0x9a7a50 },
  { name: "Clay", density: 1900, hardness: 3, moisture: 0.3, friction: 0.45, cohesion: 40, cls: "soil", color: 0xa4684a },
  { name: "Sandstone", density: 2300, hardness: 6, moisture: 0.05, friction: 0.7, cohesion: 500, cls: "rock", color: 0xd2b98a },
  { name: "Shale", density: 2400, hardness: 5, moisture: 0.08, friction: 0.6, cohesion: 300, cls: "rock", color: 0x6b727e },
  { name: "Limestone", density: 2600, hardness: 7, moisture: 0.02, friction: 0.75, cohesion: 700, cls: "rock", color: 0xc4c5bc },
  { name: "Coal", density: 1350, hardness: 3, moisture: 0.06, friction: 0.5, cohesion: 100, cls: "coal", color: 0x26272d },
  { name: "Rock", density: 2700, hardness: 8, moisture: 0.02, friction: 0.75, cohesion: 800, cls: "rock", color: 0x7d7d7d },
  { name: "Gravel", density: 1800, hardness: 1, moisture: 0.05, friction: 0.68, cohesion: 0, cls: "aggregate", color: 0x93908a },
  { name: "Mud", density: 1600, hardness: 1, moisture: 0.5, friction: 0.2, cohesion: 2, cls: "soil", color: 0x3b2e22 },
];

/** Stratigraphic column, bottom to top. The last entry (spoil) takes its material per cell. */
export const L_LIMESTONE = 0;
export const L_COAL = 1;
export const L_SHALE = 2;
export const L_SANDSTONE = 3;
export const L_CLAY = 4;
export const L_SOIL = 5;
export const L_TOPSOIL = 6;
export const L_SPOIL = 7;
export const LAYER_COUNT = 8;
export const LAYER_MATERIAL: readonly Mat[] = [
  Mat.Limestone,
  Mat.Coal,
  Mat.Shale,
  Mat.Sandstone,
  Mat.Clay,
  Mat.Soil,
  Mat.Topsoil,
  Mat.Gravel, // placeholder, overridden by Terrain.spoilMat
];

/** Volumes (bank m^3) per material. */
export type Volumes = Float64Array;
export const newVolumes = (): Volumes => new Float64Array(MAT_COUNT);
export const totalVolume = (v: Volumes): number => {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i]!;
  return s;
};
export const mass = (v: Volumes): number => {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i]! * MATERIALS[i]!.density;
  return s;
};
export function addVolumes(into: Volumes, from: Volumes, scale = 1): void {
  for (let i = 0; i < into.length; i++) into[i]! += from[i]! * scale;
}
export function dominantMaterial(v: Volumes): Mat {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i]! > v[best]!) best = i;
  return best as Mat;
}
