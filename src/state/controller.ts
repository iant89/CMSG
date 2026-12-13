// Handlers the game registers at startup so React controls can call into the simulation.
// Kept free of game imports so UI components never evaluate the game modules.

export interface GameController {
  selectUnit: (index: number) => void;
  cycleCamera: () => void;
  unstuck: () => void;
  toggleWeather: () => void;
  drawMap: () => void;
  loadGlb: (unitIndex: number, file: File) => void;
}

let controller: GameController | null = null;

export function registerController(c: GameController): void {
  controller = c;
}

export function getController(): GameController {
  if (!controller) throw new Error("Game controller is not ready yet");
  return controller;
}
