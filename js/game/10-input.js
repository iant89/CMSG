"use strict";
// =========================================================================
// 10. MULTI-TOUCH ZERO-STICK JOYSTICKS, CANVAS ORBIT & KEYBOARD INPUT
// =========================================================================
const joy = { lx: 0, ly: 0, rx: 0, ry: 0 };
function bindJoystick(padId, knobId, axisX, axisY) {
  const pad = document.getElementById(padId);
  const knob = document.getElementById(knobId);
  let pid = null;
  const maxR = 38;
  function updateFromClient(cx, cy) {
    const r = pad.getBoundingClientRect();
    let dx = cx - (r.left + r.width / 2);
    let dy = cy - (r.top + r.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    joy[axisX] = dx / maxR;
    joy[axisY] = -dy / maxR;
  }
  function reset() {
    pid = null;
    knob.style.transform = "translate(0px, 0px)";
    joy[axisX] = 0;
    joy[axisY] = 0;
  }
  pad.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    pid = e.pointerId;
    updateFromClient(e.clientX, e.clientY);
  });
  window.addEventListener("pointermove", (e) => {
    if (e.pointerId === pid) updateFromClient(e.clientX, e.clientY);
  });
  window.addEventListener("pointerup", (e) => { if (e.pointerId === pid) reset(); });
  window.addEventListener("pointercancel", (e) => { if (e.pointerId === pid) reset(); });
  window.addEventListener("blur", reset);
}
bindJoystick("joy-left", "knob-left", "lx", "ly");
bindJoystick("joy-right", "knob-right", "rx", "ry");

// Canvas Drag-to-Orbit & 2-Finger Pinch-Zoom
const activePointers = new Map();
let lastPinchDist = null;
canvas.addEventListener("pointerdown", (e) => {
  window.focus();
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
window.addEventListener("pointermove", (e) => {
  if (!activePointers.has(e.pointerId)) return;
  const prev = activePointers.get(e.pointerId);
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 1) {
    camYaw -= dx * 0.0065;
    camPitch = Math.max(0.08, Math.min(1.28, camPitch + dy * 0.0055));
  } else if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (lastPinchDist !== null) {
      camDist = Math.max(5.5, Math.min(48, camDist - (d - lastPinchDist) * 0.05));
    }
    lastPinchDist = d;
  }
});
function clearPointer(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) lastPinchDist = null;
}
window.addEventListener("pointerup", clearPointer);
window.addEventListener("pointercancel", clearPointer);
canvas.addEventListener("wheel", (e) => {
  camDist = Math.max(5.5, Math.min(48, camDist + e.deltaY * 0.012));
}, { passive: true });

// Keyboard Controls
const keys = {};
window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  const u = units[activeIdx];
  if (k === "tab") {
    e.preventDefault();
    const m = document.getElementById("map-modal");
    m.classList.toggle("open");
    if (m.classList.contains("open")) drawMap();
  } else if (k === "m") toggleUnitMode(u);
  else if (k === " ") { e.preventDefault(); u.isWalk ? enterNearestFromWalk() : primaryAction(u); }
  else if (k === "c") cycleCamera();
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
window.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });

