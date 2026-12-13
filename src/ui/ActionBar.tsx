import { useUiState } from "./useUiState";

export function ActionBar() {
  const s = useUiState();
  return (
    <div id="action-bar">
      {s.actions.map((a, i) => (
        <button key={i} className={"act-btn " + a.cls} onClick={a.onClick}>
          {a.label}
        </button>
      ))}
    </div>
  );
}
