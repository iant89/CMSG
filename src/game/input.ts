import { canvas } from "./renderer";
import { keys } from "../state/input";
import { cam, world } from "./state";
import {
  cycleCamera, enterNearestFromWalk, loadAtCrusher, primaryAction, selectUnit, serviceNearby,
  showToast, toggleForkPallet, toggleSpreadGravel, toggleUnitMode, unstuckActive, updateActionBar
} from "./actions";
import { units } from "./fleet";
import { getState, setState } from "../state/store";

// 10. Canvas drag-to-orbit, pinch zoom, wheel zoom and keyboard controls.
// Joysticks are React components; they write their axes into the shared input state.

const activePointers = new Map<number, { x: number; y: number }>();
let lastPinchDist: number | null = null;

canvas.addEventListener("pointerdown", (e) => {
  window.focus();
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
});

window.addEventListener("pointermove", (e) => {
  const prev = activePointers.get(e.pointerId);
  if (!prev) return;
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 1) {
    cam.yaw -= dx * 0.0065;
    cam.pitch = Math.max(0.08, Math.min(1.28, cam.pitch + dy * 0.0055));
  } else if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (lastPinchDist !== null) {
      cam.dist = Math.max(5.5, Math.min(48, cam.dist - (d - lastPinchDist) * 0.05));
    }
    lastPinchDist = d;
  }
});

function clearPointer(e: PointerEvent): void {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) lastPinchDist = null;
}
window.addEventListener("pointerup", clearPointer);
window.addEventListener("pointercancel", clearPointer);

canvas.addEventListener(
  "wheel",
  (e) => {
    cam.dist = Math.max(5.5, Math.min(48, cam.dist + e.deltaY * 0.012));
  },
  { passive: true }
);

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  const u = units[world.activeIdx];
  if (k === "tab") {
    e.preventDefault();
    setState({ mapOpen: !getState().mapOpen });
  } else if (k === "m") toggleUnitMode(u);
  else if (k === " ") {
    e.preventDefault();
    if (u.isWalk) enterNearestFromWalk();
    else primaryAction(u);
  } else if (k === "c") cycleCamera();
  else if (k === "u") unstuckActive();
  else if (k === "f" && (u.code === "TH-120" || (u.code === "SS-75" && u.mode === "FORKS"))) toggleForkPallet(u);
  else if (k === "r" && (u.code === "MT-450" || u.code === "LT-500")) serviceNearby(u, u.code === "MT-450");
  else if (k === "l" && u.code === "DT-20") loadAtCrusher(u);
  else if (k === "g" && u.code === "DT-20") toggleSpreadGravel(u);
  else if (k === "h" && u.code === "HT-60") {
    u.autoHaul = !u.autoHaul;
    showToast(u.autoHaul ? "HT-60 Auto Haul ON" : "HT-60 Auto Haul OFF");
    updateActionBar();
  } else if (k >= "1" && k <= "9") selectUnit(parseInt(k, 10) - 1);
  else if (k === "0") selectUnit(11);
});

window.addEventListener("keyup", (e) => {
  keys[e.key.toLowerCase()] = false;
});

