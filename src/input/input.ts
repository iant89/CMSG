/**
 * Unified input state (SRS 3, 4.1). Touch controls, keyboard/mouse and gamepads all write into this
 * object; the game controller reads it once per frame.
 */
export interface InputState {
  stickL: { x: number; y: number };
  stickR: { x: number; y: number };
  lookDX: number;
  lookDY: number;
  zoom: number;
  run: boolean;
  jump: boolean;
  crouch: boolean;
  brake: boolean;
  action: boolean;
  action2: boolean;
  actionPressed: boolean;
  modeToggle: boolean;
  interactPressed: boolean;
  viewToggle: boolean;
}

export const newInput = (): InputState => ({
  stickL: { x: 0, y: 0 }, stickR: { x: 0, y: 0 }, lookDX: 0, lookDY: 0, zoom: 0,
  run: false, jump: false, crouch: false, brake: false, action: false, action2: false,
  actionPressed: false, modeToggle: false, interactPressed: false, viewToggle: false,
});

/** Sources are kept separate so a released key does not cancel a held touch control. */
interface Src {
  stickL: { x: number; y: number };
  stickR: { x: number; y: number };
  buttons: Record<string, boolean>;
}
const kb: Src = { stickL: { x: 0, y: 0 }, stickR: { x: 0, y: 0 }, buttons: {} };
const keys = new Set<string>();
export const touch: Src = { stickL: { x: 0, y: 0 }, stickR: { x: 0, y: 0 }, buttons: {} };
export const pad: Src = { stickL: { x: 0, y: 0 }, stickR: { x: 0, y: 0 }, buttons: {} };

const axis = (neg: string[], pos: string[]) => (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

export class InputManager {
  readonly state = newInput();
  private pressed = new Set<string>();
  private locked = false;
  private dragging = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  sensitivity = 1;

  constructor(canvas: HTMLElement) {
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("keyup", this.onKey, true);
    window.addEventListener("blur", () => keys.clear());
    canvas.addEventListener("click", () => {
      if (!("ontouchstart" in window) && !this.locked && document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
    });
    document.addEventListener("pointerlockchange", () => (this.locked = document.pointerLockElement === canvas));
    document.addEventListener("mousemove", (e) => {
      if (this.locked) {
        this.state.lookDX += e.movementX;
        this.state.lookDY += e.movementY;
      }
    });
    canvas.addEventListener("wheel", (e) => {
      this.state.zoom += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });
    // Touch / pointer drag on the 3D view orbits the camera; two fingers pinch to zoom.
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse") return;
      this.dragging.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      const prev = this.dragging.get(e.pointerId);
      if (!prev) return;
      if (this.dragging.size === 2) {
        const pts = [...this.dragging.values()];
        const d = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
        if (this.pinch) this.state.zoom += (this.pinch - d) * 0.03;
        this.pinch = d;
      } else {
        this.state.lookDX += (e.clientX - prev.x) * 1.4;
        this.state.lookDY += (e.clientY - prev.y) * 1.4;
      }
      prev.x = e.clientX;
      prev.y = e.clientY;
    });
    const end = (e: PointerEvent) => {
      this.dragging.delete(e.pointerId);
      this.pinch = 0;
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  private onKey = (e: KeyboardEvent): void => {
    if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
    const down = e.type === "keydown";
    if (down) {
      if (!keys.has(e.code)) this.pressed.add(e.code);
      keys.add(e.code);
    } else keys.delete(e.code);
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code)) e.preventDefault();
  };

  /** Merge all sources into `state`. Call once per frame, before reading. */
  poll(): InputState {
    const s = this.state;
    kb.stickL.x = axis(["KeyA"], ["KeyD"]);
    kb.stickL.y = axis(["KeyS"], ["KeyW"]);
    kb.stickR.x = axis(["KeyJ", "ArrowLeft"], ["KeyL", "ArrowRight"]);
    kb.stickR.y = axis(["KeyK", "ArrowDown"], ["KeyI", "ArrowUp"]);
    this.pollPad();
    s.stickL.x = clamp1(kb.stickL.x + touch.stickL.x + pad.stickL.x);
    s.stickL.y = clamp1(kb.stickL.y + touch.stickL.y + pad.stickL.y);
    s.stickR.x = clamp1(kb.stickR.x + touch.stickR.x + pad.stickR.x);
    s.stickR.y = clamp1(kb.stickR.y + touch.stickR.y + pad.stickR.y);
    s.run = keys.has("ShiftLeft") || keys.has("ShiftRight") || !!touch.buttons.run || !!pad.buttons.run;
    s.crouch = keys.has("KeyX") || keys.has("ControlLeft") || !!touch.buttons.crouch;
    s.jump = keys.has("Space") || !!touch.buttons.jump || !!pad.buttons.jump;
    s.brake = keys.has("Space") || !!touch.buttons.brake || !!pad.buttons.brake;
    s.action = keys.has("KeyF") || !!touch.buttons.action || !!pad.buttons.action;
    s.action2 = keys.has("KeyG") || !!touch.buttons.action2;
    if (this.pressed.has("KeyF") || touch.buttons.actionEdge || pad.buttons.actionEdge) s.actionPressed = true;
    if (this.pressed.has("KeyM") || touch.buttons.modeEdge) s.modeToggle = true;
    if (this.pressed.has("KeyE") || touch.buttons.interactEdge || pad.buttons.interactEdge) s.interactPressed = true;
    if (this.pressed.has("KeyV") || touch.buttons.viewEdge) s.viewToggle = true;
    touch.buttons.actionEdge = touch.buttons.modeEdge = touch.buttons.interactEdge = touch.buttons.viewEdge = false;
    pad.buttons.actionEdge = pad.buttons.interactEdge = false;
    this.pressed.clear();
    return s;
  }

  consumeLook(): { dx: number; dy: number; zoom: number } {
    const s = this.state;
    const r = { dx: s.lookDX * 0.005 * this.sensitivity, dy: s.lookDY * 0.005 * this.sensitivity, zoom: s.zoom };
    s.lookDX = s.lookDY = s.zoom = 0;
    return r;
  }
  consumeEdges(): void {
    const s = this.state;
    s.actionPressed = s.modeToggle = s.interactPressed = s.viewToggle = false;
  }

  private padPrev: boolean[] = [];
  private pollPad(): void {
    const gp = navigator.getGamepads?.()[0];
    if (!gp) {
      pad.stickL.x = pad.stickL.y = pad.stickR.x = pad.stickR.y = 0;
      return;
    }
    const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
    pad.stickL.x = dz(gp.axes[0] ?? 0);
    pad.stickL.y = -dz(gp.axes[1] ?? 0);
    pad.stickR.x = dz(gp.axes[2] ?? 0);
    pad.stickR.y = -dz(gp.axes[3] ?? 0);
    const b = (i: number) => !!gp.buttons[i]?.pressed;
    pad.buttons.jump = b(0);
    pad.buttons.brake = b(0);
    pad.buttons.action = b(7) || b(2);
    pad.buttons.run = b(10);
    const edge = (i: number) => b(i) && !this.padPrev[i];
    if (edge(3) || edge(1)) pad.buttons.interactEdge = true;
    if (edge(2)) pad.buttons.actionEdge = true;
    this.padPrev = gp.buttons.map((x) => x.pressed);
  }
}
