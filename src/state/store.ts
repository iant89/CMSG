// Small external store shared by the game loop (writer) and the React HUD (reader).

export interface UnitSummary {
  code: string;
  name: string;
  role: string;
  fuel: number;
  wear: number;
}

export interface ActionButton {
  label: string;
  cls: string;
  onClick: () => void;
}

export interface HudStats {
  spd: string;
  inputs: string;
  tris: string;
  coal: string;
  gravel: string;
  cash: string;
  fuel: string;
  wear: string;
}

export interface BootError {
  title: string;
  detail: string;
}

export interface UiState {
  units: UnitSummary[];
  activeIndex: number;
  activeName: string;
  camLabel: string;
  weatherLabel: string;
  stats: HudStats;
  toast: string;
  toastVisible: boolean;
  actions: ActionButton[];
  joyLeftLabel: string;
  joyRightLabel: string;
  fleetOpen: boolean;
  mapOpen: boolean;
  glbOpen: boolean;
  bootError: BootError | null;
}

const initialStats: HudStats = {
  spd: "0.0",
  inputs: "0,0",
  tris: "0k",
  coal: "0t",
  gravel: "40t",
  cash: "$25,000",
  fuel: "100%",
  wear: "0%"
};

let state: UiState = {
  units: [],
  activeIndex: 0,
  activeName: "",
  camLabel: "CAM: ORBIT [C]",
  weatherLabel: "SUNNY",
  stats: initialStats,
  toast: "",
  toastVisible: false,
  actions: [],
  joyLeftLabel: "DRIVE / STEER (WASD)",
  joyRightLabel: "BOOM / STICK (IJKL)",
  fleetOpen: false,
  mapOpen: false,
  glbOpen: false,
  bootError: null
};

const listeners = new Set<() => void>();

export function getState(): UiState {
  return state;
}

export function setState(patch: Partial<UiState>): void {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function showBootError(title: string, detail: string): void {
  setState({ bootError: { title, detail } });
}
