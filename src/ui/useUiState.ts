import { useSyncExternalStore } from "react";
import { getState, subscribe, type UiState } from "../state/store";

export function useUiState(): UiState {
  return useSyncExternalStore(subscribe, getState);
}
