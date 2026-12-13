/** Astronomical sun position (SRS 9): latitude, longitude, date, time, axial tilt via NOAA formulae. */
export interface Site {
  latitudeDeg: number;
  longitudeDeg: number;
  /** Civil time zone offset in hours from UTC (no DST handling). */
  tzHours: number;
}
/** Property is in the central Appalachian coalfield (eastern Kentucky). */
export const DEFAULT_SITE: Site = { latitudeDeg: 37.2, longitudeDeg: -82.9, tzHours: -5 };

export interface SunState {
  /** Radians above the horizon (negative = below). */
  elevation: number;
  /** Radians clockwise from north. */
  azimuth: number;
  declination: number;
  /** Day length in hours at this date and latitude. */
  dayLengthHours: number;
}

const DEG = Math.PI / 180;

/** @param utcMs milliseconds since the Unix epoch (UTC). */
export function sunPosition(utcMs: number, site: Site = DEFAULT_SITE): SunState {
  const d = new Date(utcMs);
  const startOfYear = Date.UTC(d.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((utcMs - startOfYear) / 86400000) + 1;
  const civilMs = utcMs + site.tzHours * 3600000;
  const c = new Date(civilMs);
  const hour = c.getUTCHours() + c.getUTCMinutes() / 60 + c.getUTCSeconds() / 3600;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hour - 12) / 24);
  const eqTime =
    229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const offset = eqTime + 4 * site.longitudeDeg - 60 * site.tzHours;
  const tst = hour * 60 + offset;
  const H = (tst / 4 - 180) * DEG;
  const lat = site.latitudeDeg * DEG;
  const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
  const elevation = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const azimuth = (Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI) % (2 * Math.PI);
  const cosH0 = -Math.tan(lat) * Math.tan(decl);
  const dayLengthHours = cosH0 >= 1 ? 0 : cosH0 <= -1 ? 24 : (2 * Math.acos(cosH0)) / DEG / 15;
  return { elevation, azimuth, declination: decl, dayLengthHours };
}

/** Unit vector pointing to the sun in world space (+x east, +y up, -z north). */
export function sunDirection(s: SunState): [number, number, number] {
  const ce = Math.cos(s.elevation);
  return [ce * Math.sin(s.azimuth), Math.sin(s.elevation), -ce * Math.cos(s.azimuth)];
}

/** 0 = full night, 1 = full day, smooth through civil/nautical twilight. */
export function daylight(elevation: number): number {
  const deg = elevation / DEG;
  const t = Math.max(0, Math.min(1, (deg + 12) / 18));
  return t * t * (3 - 2 * t);
}

export type TimePhase = "night" | "dawn" | "day" | "dusk";
export function phaseOf(sun: SunState, morning: boolean): TimePhase {
  const deg = sun.elevation / DEG;
  if (deg > 4) return "day";
  if (deg < -12) return "night";
  return morning ? "dawn" : "dusk";
}
