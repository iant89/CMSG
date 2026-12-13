import { useUiState } from "./useUiState";

export function Toast() {
  const s = useUiState();
  return <div id="toast" className={s.toastVisible ? "show" : ""}>{s.toast}</div>;
}
