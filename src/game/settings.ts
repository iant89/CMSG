/** Persisted user settings: graphics, controls layout. */
export interface Settings {
  quality: "low" | "medium" | "high";
  autoResolution: boolean;
  leftHanded: boolean;
  controlScale: number;
  lookSensitivity: number;
  showControls: boolean;
  /** Short synthesised clicks when moving through menus. */
  uiSounds: boolean;
}
const KEY = "cmsg.settings.v1";
export const defaultSettings = (): Settings => {
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  return { quality: coarse ? "low" : "medium", autoResolution: true, leftHanded: false, controlScale: 1, lookSensitivity: 1, showControls: coarse, uiSounds: true };
};
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaultSettings(), ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* ignore */
  }
  return defaultSettings();
}
export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
