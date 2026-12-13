import { useEffect } from "react";
import { getController } from "../state/controller";
import { setState } from "../state/store";
import { useUiState } from "./useUiState";

export function MapModal() {
  const s = useUiState();

  // Redraw the SCADA map each time it opens, as the original did.
  useEffect(() => {
    if (s.mapOpen) getController().drawMap();
  }, [s.mapOpen]);

  return (
    <div className={"modal-backdrop" + (s.mapOpen ? " open" : "")} id="map-modal">
      <div className="modal-card">
        <div className="modal-head">
          <h2>SCADA TACTICAL MAP — 280m × 280m VALLEY</h2>
          <button className="hud-btn red" id="close-map" onClick={() => setState({ mapOpen: false })}>CLOSE</button>
        </div>
        <canvas id="map-canvas" width={520} height={520} />
        <div className="map-legend">
          <span>🟡 Active Unit</span>
          <span>🔵 Fleet Unit</span>
          <span>🟠 Rutted / Worn Road</span>
          <span>⬜ Compacted Gravel</span>
          <span>🟣 Crusher-01</span>
          <span>🟢 Drop Zones / Pallets</span>
        </div>
      </div>
    </div>
  );
}
