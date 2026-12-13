import { getController } from "../state/controller";
import { setState } from "../state/store";
import { useUiState } from "./useUiState";

export function FleetDrawer() {
  const s = useUiState();
  return (
    <div className={"modal-backdrop" + (s.fleetOpen ? " open" : "")} id="fleet-drawer">
      <div className="modal-card">
        <div className="modal-head">
          <h2>FLEET DISPATCH — 12 UNITS</h2>
          <button className="hud-btn red" id="close-fleet" onClick={() => setState({ fleetOpen: false })}>CLOSE</button>
        </div>
        <div className="fleet-grid" id="fleet-grid">
          {s.units.map((u, i) => (
            <button
              key={u.code}
              className={"fleet-card" + (i === s.activeIndex ? " active" : "")}
              onClick={() => {
                getController().selectUnit(i);
                setState({ fleetOpen: false });
              }}
            >
              <div className="fc-code">{u.code}</div>
              <div className="fc-name">{u.name}</div>
              <div className="fc-meta">
                {u.role}
                <br />
                Fuel {Math.round(u.fuel)}% · Wear {Math.round(u.wear)}%
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
