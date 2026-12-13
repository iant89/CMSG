import { showBootError } from "./state/store";

// Early boot and runtime error trap. Shows the boot-error overlay for any uncaught failure.
window.onerror = (msg, src, line, col, err) => {
  showBootError(
    "Runtime Error: " + String(msg),
    (src || "") + ":" + line + ":" + col + "\n" + (err && err.stack ? err.stack : "")
  );
  return false;
};

window.addEventListener("unhandledrejection", (ev: PromiseRejectionEvent) => {
  const r: unknown = ev.reason;
  const stack = r && typeof r === "object" && "stack" in r ? String((r as { stack: unknown }).stack) : String(r);
  showBootError("Unhandled Promise Rejection", stack);
});
