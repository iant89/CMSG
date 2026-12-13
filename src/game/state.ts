// Mutable simulation state shared between the game modules.

export type CamMode = "ORBIT" | "CHASE" | "CAB";
export type Weather = "SUNNY" | "RAIN";

export const cam = {
  mode: "ORBIT" as CamMode,
  yaw: 0.65,
  pitch: 0.36,
  dist: 14.5
};

export const world = {
  activeIdx: 0,
  weather: "SUNNY" as Weather
};
