import { useEffect, useRef, type RefObject } from "react";
import { sfx } from "./sfx";

/**
 * Console-style menu navigation. Every open menu registers a layer; only the top layer reacts.
 * Arrow keys / d-pad / left stick move focus spatially between `[data-nav]` elements, Enter / A
 * activates, Escape / B goes back, PageUp/PageDown / LB/RB (or [ and ]) switch tabs. Gamepad input is
 * turned into the same keyboard events, so components only handle one path.
 */
interface Layer {
  el: RefObject<HTMLElement | null>;
  onBack?: () => void;
  onTab?: (dir: -1 | 1) => void;
}
const layers: Layer[] = [];
/** Called for Escape / Start when no menu is open (the HUD opens the pause menu). */
let rootEscape: (() => void) | null = null;
export const setRootEscape = (f: (() => void) | null) => {
  rootEscape = f;
};
export const menuOpen = () => layers.length > 0;

const SEL = "[data-nav]:not([disabled])";

function candidates(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(SEL)].filter((e) => e.offsetParent !== null || e.getClientRects().length > 0);
}

function focusEl(e: HTMLElement | undefined) {
  if (!e) return;
  e.focus({ preventScroll: true });
  e.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** Pick the nearest candidate in the pressed direction; the off-axis distance counts double. */
function move(root: HTMLElement, dx: number, dy: number) {
  const list = candidates(root);
  if (!list.length) return;
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !root.contains(cur) || !cur.matches(SEL)) {
    focusEl(root.querySelector<HTMLElement>("[data-autofocus]") ?? list[0]);
    return;
  }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best: HTMLElement | undefined;
  let bestD = Infinity;
  for (const e of list) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    const bx = b.left + b.width / 2;
    const by = b.top + b.height / 2;
    const along = (bx - ax) * dx + (by - ay) * dy;
    if (along <= 2) continue;
    const across = Math.abs((bx - ax) * dy) + Math.abs((by - ay) * dx);
    const d = along + across * 2;
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  if (!best && dy !== 0) {
    // Wrap vertically like a console menu.
    best = dy > 0 ? list[0] : list[list.length - 1];
  }
  if (best && best !== cur) {
    focusEl(best);
    sfx.move();
  }
}

function onKey(e: KeyboardEvent) {
  const top = layers[layers.length - 1];
  if (!top) {
    if (e.key === "Escape" && rootEscape) {
      e.preventDefault();
      rootEscape();
    }
    return;
  }
  const root = top.el.current;
  if (!root) return;
  const act = document.activeElement as HTMLElement | null;
  const lr = !!act?.closest("[data-lr]");
  const typing = act?.tagName === "SELECT";
  switch (e.key) {
    case "ArrowUp":
      if (typing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      move(root, 0, -1);
      break;
    case "ArrowDown":
      if (typing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      move(root, 0, 1);
      break;
    case "ArrowLeft":
    case "ArrowRight":
      if (lr || typing) return; // the focused control (selector, slider) handles it
      e.preventDefault();
      e.stopImmediatePropagation();
      move(root, e.key === "ArrowLeft" ? -1 : 1, 0);
      break;
    case "Escape":
    case "Backspace":
      if (e.key === "Backspace" && act?.tagName === "INPUT") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (top.onBack) {
        sfx.back();
        top.onBack();
      }
      break;
    case "PageUp":
    case "PageDown":
    case "[":
    case "]":
      if (top.onTab) {
        e.preventDefault();
        sfx.tab();
        top.onTab(e.key === "PageUp" || e.key === "[" ? -1 : 1);
      }
      break;
  }
}

/** Register a menu layer. Focuses `[data-autofocus]` (or the first item) on mount. */
export function useNavLayer(el: RefObject<HTMLElement | null>, opts: { onBack?: () => void; onTab?: (dir: -1 | 1) => void; focus?: boolean } = {}) {
  const layer = useRef<Layer>({ el });
  layer.current.onBack = opts.onBack;
  layer.current.onTab = opts.onTab;
  useEffect(() => {
    const l = layer.current;
    layers.push(l);
    const prev = document.activeElement as HTMLElement | null;
    if (opts.focus !== false) {
      const root = el.current;
      // Only grab focus for keyboard / gamepad players; touch users get no highlighted item.
      if (root && lastInput !== "touch") focusEl(root.querySelector<HTMLElement>("[data-autofocus]") ?? candidates(root)[0]);
    }
    return () => {
      const i = layers.indexOf(l);
      if (i >= 0) layers.splice(i, 1);
      if (prev && document.contains(prev) && lastInput !== "touch") prev.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** The kind of input used last: drives button-hint glyphs and whether menus grab focus. */
export let lastInput: "touch" | "mouse" | "keys" | "pad" = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches ? "touch" : "mouse";
const inputListeners = new Set<() => void>();
const setInput = (k: typeof lastInput) => {
  if (k === lastInput) return;
  lastInput = k;
  document.documentElement.dataset.input = k;
  inputListeners.forEach((f) => f());
};
export const onInputKind = (f: () => void) => {
  inputListeners.add(f);
  return () => void inputListeners.delete(f);
};

// ---- Gamepad → keyboard events -----------------------------------------------------------------
const PAD_KEYS: Record<number, string> = { 0: "Enter", 1: "Escape", 9: "Escape", 4: "PageUp", 5: "PageDown", 12: "ArrowUp", 13: "ArrowDown", 14: "ArrowLeft", 15: "ArrowRight" };
let padPrev: boolean[] = [];
let stickDir = "";
let stickNext = 0;

function send(key: string) {
  const target = (document.activeElement as HTMLElement | null) ?? document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  if (key === "Enter" && target.matches?.("button, [role=switch], [role=tab]")) target.click();
}

function pollPad(now: number) {
  requestAnimationFrame(pollPad);
  const gp = navigator.getGamepads?.()[0];
  if (!gp) return;
  const pressed = gp.buttons.map((b) => b.pressed);
  const open = layers.length > 0;
  for (const [i, key] of Object.entries(PAD_KEYS)) {
    const n = Number(i);
    if (pressed[n] && !padPrev[n]) {
      // In game only Start does anything here (opens the pause menu); the rest drive the machines.
      if (!open && n !== 9) continue;
      setInput("pad");
      send(key);
    }
  }
  padPrev = pressed;
  if (!open) return;
  const x = gp.axes[0] ?? 0;
  const y = gp.axes[1] ?? 0;
  const dir = Math.abs(x) > 0.6 || Math.abs(y) > 0.6 ? (Math.abs(x) > Math.abs(y) ? (x > 0 ? "ArrowRight" : "ArrowLeft") : y > 0 ? "ArrowDown" : "ArrowUp") : "";
  if (dir && (dir !== stickDir || now > stickNext)) {
    setInput("pad");
    send(dir);
    stickNext = now + (dir === stickDir ? 140 : 380);
  }
  stickDir = dir;
}

let installed = false;
export function installNav() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  document.documentElement.dataset.input = lastInput;
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keydown", (e) => e.isTrusted && setInput("keys"), true);
  window.addEventListener("pointerdown", (e) => setInput(e.pointerType === "mouse" ? "mouse" : "touch"), true);
  requestAnimationFrame(pollPad);
}
