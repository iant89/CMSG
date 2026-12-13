import { mulberry32 } from "./rng";

/** Dynamic weather (SRS 8): a Markov chain of fronts blended smoothly into continuous parameters. */
export type WeatherKind = "clear" | "cloudy" | "overcast" | "rain" | "heavy_rain" | "thunderstorm" | "fog" | "snow";

export const WEATHER_LABEL: Record<WeatherKind, string> = {
  clear: "Clear",
  cloudy: "Cloudy",
  overcast: "Overcast",
  rain: "Rain",
  heavy_rain: "Heavy rain",
  thunderstorm: "Thunderstorm",
  fog: "Fog",
  snow: "Snow",
};

interface Profile {
  cloud: number;
  precip: number;
  fog: number;
  wind: number;
}
const PROFILES: Record<WeatherKind, Profile> = {
  clear: { cloud: 0.05, precip: 0, fog: 0, wind: 2 },
  cloudy: { cloud: 0.5, precip: 0, fog: 0.05, wind: 4 },
  overcast: { cloud: 0.9, precip: 0, fog: 0.15, wind: 5 },
  rain: { cloud: 0.95, precip: 0.45, fog: 0.25, wind: 6 },
  heavy_rain: { cloud: 1, precip: 0.9, fog: 0.4, wind: 9 },
  thunderstorm: { cloud: 1, precip: 1, fog: 0.4, wind: 13 },
  fog: { cloud: 0.7, precip: 0, fog: 0.85, wind: 1 },
  snow: { cloud: 0.95, precip: 0.5, fog: 0.35, wind: 5 },
};

const NEXT: Record<WeatherKind, [WeatherKind, number][]> = {
  clear: [["clear", 3], ["cloudy", 3], ["fog", 1]],
  cloudy: [["clear", 2], ["cloudy", 2], ["overcast", 3], ["rain", 1]],
  overcast: [["cloudy", 2], ["overcast", 2], ["rain", 3], ["fog", 1], ["snow", 1]],
  rain: [["overcast", 3], ["rain", 2], ["heavy_rain", 2], ["cloudy", 1]],
  heavy_rain: [["rain", 3], ["thunderstorm", 2], ["heavy_rain", 1]],
  thunderstorm: [["heavy_rain", 3], ["rain", 2]],
  fog: [["clear", 2], ["cloudy", 2], ["overcast", 1]],
  snow: [["overcast", 3], ["snow", 2], ["cloudy", 1]],
};

export interface WeatherState {
  kind: WeatherKind;
  /** Kind the system is blending toward. */
  target: WeatherKind;
  cloud: number;
  /** 0..1 precipitation intensity (rain or snow). */
  precip: number;
  fog: number;
  /** Wind speed m/s and direction (radians; direction the wind blows toward, in world x/z). */
  windSpeed: number;
  windDir: number;
  /** Air temperature in degrees C. */
  tempC: number;
  /** Snow depth cover 0..1. */
  snowCover: number;
  /** Seconds (game time) until the next front is chosen. */
  nextChange: number;
  /** Lightning flash intensity 0..1 (decays). */
  lightning: number;
  lightningTimer: number;
  rngState: number;
}

export function initialWeather(seed = 7): WeatherState {
  const p = PROFILES.cloudy;
  return {
    kind: "cloudy",
    target: "cloudy",
    cloud: p.cloud,
    precip: 0,
    fog: p.fog,
    windSpeed: p.wind,
    windDir: 0.9,
    tempC: 12,
    snowCover: 0,
    nextChange: 900,
    lightning: 0,
    lightningTimer: 12,
    rngState: seed,
  };
}

/** Seasonal + diurnal temperature baseline for the site. */
export function baselineTemp(dayOfYear: number, hour: number): number {
  const seasonal = 13.5 - 14 * Math.cos(((dayOfYear - 15) / 365) * 2 * Math.PI);
  const diurnal = -4.5 * Math.cos(((hour - 15) / 24) * 2 * Math.PI);
  return seasonal + diurnal;
}

const pick = (rand: () => number, opts: [WeatherKind, number][]): WeatherKind => {
  const total = opts.reduce((s, o) => s + o[1], 0);
  let r = rand() * total;
  for (const [k, w] of opts) {
    r -= w;
    if (r <= 0) return k;
  }
  return opts[0]![0];
};

export function setWeather(w: WeatherState, kind: WeatherKind): void {
  w.target = kind;
  w.nextChange = 1200 + 600 * mulberry32(w.rngState++ )();
}

/** Advance weather by `dt` game-seconds. */
export function stepWeather(w: WeatherState, dt: number, dayOfYear: number, hour: number): void {
  w.nextChange -= dt;
  if (w.nextChange <= 0) {
    const rand = mulberry32(w.rngState++ * 7919 + 13);
    let next = pick(rand, NEXT[w.target]);
    const baseT = baselineTemp(dayOfYear, hour);
    if (next === "snow" && baseT > 3) next = "rain";
    if ((next === "rain" || next === "heavy_rain") && baseT < -1) next = "snow";
    if (next === "thunderstorm" && baseT < 8) next = "heavy_rain";
    w.target = next;
    w.nextChange = 900 + rand() * 2400;
  }
  const p = PROFILES[w.target];
  const k = 1 - Math.exp(-dt / 240);
  w.cloud += (p.cloud - w.cloud) * k;
  w.precip += (p.precip - w.precip) * k;
  w.fog += (p.fog - w.fog) * k;
  w.windSpeed += (p.wind - w.windSpeed) * k;
  w.windDir += Math.sin(w.rngState * 1.7 + dayOfYear + hour * 0.3) * 0.0004 * dt;
  const baseT = baselineTemp(dayOfYear, hour) - w.cloud * 1.5 - w.precip * 1.5;
  w.tempC += (baseT - w.tempC) * (1 - Math.exp(-dt / 600));
  // The label tracks whichever profile is nearer so UI text follows what is visible.
  w.kind = Math.abs(w.cloud - p.cloud) + Math.abs(w.precip - p.precip) < 0.35 ? w.target : w.kind;
  // Snow cover builds in snowfall below freezing and melts above it.
  const snowing = w.tempC <= 0.5 && w.precip > 0.05;
  if (snowing) w.snowCover = Math.min(1, w.snowCover + w.precip * dt * 0.0002);
  else if (w.tempC > 0.5) w.snowCover = Math.max(0, w.snowCover - dt * 0.00008 * (1 + w.tempC * 0.2));
  // Lightning during thunderstorms.
  w.lightning = Math.max(0, w.lightning - dt * 2.5);
  if (w.target === "thunderstorm" && w.precip > 0.6) {
    w.lightningTimer -= dt;
    if (w.lightningTimer <= 0) {
      w.lightning = 1;
      w.lightningTimer = 5 + mulberry32(w.rngState++ * 31)() * 18;
    }
  }
}

export const isSnowing = (w: WeatherState): boolean => w.tempC <= 0.5 && w.precip > 0.05;
export const rainRate = (w: WeatherState): number => (w.tempC > 0.5 ? w.precip : 0);

/** Visibility in metres (fog + precipitation). */
export function visibility(w: WeatherState): number {
  return Math.max(35, 1600 * (1 - w.fog * 0.95) * (1 - w.precip * 0.45));
}

/** Update surface wetness (called with game-seconds). Rain wets, dry air drains. */
export function wetnessTarget(w: WeatherState): { rate: number; drain: number } {
  return { rate: rainRate(w) * 0.0045 + (isSnowing(w) ? 0.0006 : 0), drain: 0.00008 * (1 - w.cloud * 0.5) * (w.tempC < 0 ? 0.2 : 1) };
}

export function unusedWeatherProfile(k: WeatherKind): Profile {
  return PROFILES[k];
}
