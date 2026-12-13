import { describe, expect, it } from "vitest";
import { sunPosition, daylight, DEFAULT_SITE } from "../solar";
import { initialWeather, setWeather, stepWeather, baselineTemp, isSnowing, visibility } from "../weather";

const DEG = Math.PI / 180;
describe("solar position", () => {
  it("is high at local solar noon in summer and low in winter", () => {
    const summer = sunPosition(Date.UTC(2025, 5, 21, 17, 0), DEFAULT_SITE); // ~noon local
    const winter = sunPosition(Date.UTC(2025, 11, 21, 17, 0), DEFAULT_SITE);
    expect(summer.elevation / DEG).toBeGreaterThan(70);
    expect(winter.elevation / DEG).toBeLessThan(35);
    expect(summer.dayLengthHours).toBeGreaterThan(winter.dayLengthHours + 3);
  });
  it("rises in the east, sets in the west and is dark at night", () => {
    const morning = sunPosition(Date.UTC(2025, 9, 14, 13, 0));
    const evening = sunPosition(Date.UTC(2025, 9, 14, 22, 0));
    expect(Math.sin(morning.azimuth)).toBeGreaterThan(0);
    expect(Math.sin(evening.azimuth)).toBeLessThan(0);
    const night = sunPosition(Date.UTC(2025, 9, 14, 6, 0));
    expect(night.elevation).toBeLessThan(0);
    expect(daylight(night.elevation)).toBe(0);
    expect(daylight(summerNoon())).toBe(1);
  });
  it("axial tilt gives declination near +/-23.4 deg at solstices", () => {
    expect(sunPosition(Date.UTC(2025, 5, 21, 12)).declination / DEG).toBeCloseTo(23.4, 0);
    expect(sunPosition(Date.UTC(2025, 11, 21, 12)).declination / DEG).toBeCloseTo(-23.4, 0);
  });
});
const summerNoon = () => sunPosition(Date.UTC(2025, 5, 21, 17, 0)).elevation;

describe("weather", () => {
  it("blends towards a requested front", () => {
    const w = initialWeather();
    setWeather(w, "thunderstorm");
    for (let i = 0; i < 40; i++) stepWeather(w, 30, 180, 14);
    expect(w.precip).toBeGreaterThan(0.8);
    expect(w.fog).toBeGreaterThan(0.2);
    expect(visibility(w)).toBeLessThan(1000);
  });
  it("snows when freezing and cover builds up", () => {
    const w = initialWeather();
    w.tempC = -4;
    setWeather(w, "snow");
    for (let i = 0; i < 40; i++) stepWeather(w, 30, 20, 15);
    expect(isSnowing(w)).toBe(true);
    expect(w.snowCover).toBeGreaterThan(0.05);
  });
  it("has seasonal temperature swing", () => {
    expect(baselineTemp(200, 15)).toBeGreaterThan(baselineTemp(20, 15) + 15);
  });
});
