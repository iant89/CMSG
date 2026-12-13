import { useUiState } from "./useUiState";

export function BootErrorOverlay() {
  const s = useUiState();
  const text = s.bootError ? s.bootError.title + "\n" + s.bootError.detail : "";
  return (
    <div id="boot-error" className={s.bootError ? "open" : ""}>
      <h2 style={{ margin: 0, color: "#f87171" }}>SIMULATOR BOOT / RUNTIME ERROR</h2>
      <pre id="boot-error-text">{text}</pre>
      <div style={{ display: "flex", gap: 10 }}>
        <button className="hud-btn amber" onClick={() => navigator.clipboard?.writeText(text)}>COPY ERROR</button>
        <button className="hud-btn cyan" onClick={() => location.reload()}>RELOAD</button>
      </div>
    </div>
  );
}
