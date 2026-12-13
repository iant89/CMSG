import { useEffect, useState } from "react";
import type { GameController, Snapshot } from "../game/controller";

/** Polls the controller for a UI snapshot (the sim runs outside React). */
export function useSnapshot(ctl: GameController, intervalMs = 150): Snapshot {
  const [snap, setSnap] = useState<Snapshot>(() => ctl.snapshot());
  useEffect(() => {
    const id = setInterval(() => setSnap(ctl.snapshot()), intervalMs);
    return () => clearInterval(id);
  }, [ctl, intervalMs]);
  return snap;
}
