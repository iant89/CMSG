import { useState } from "react";
import { getController } from "../state/controller";
import { setState } from "../state/store";
import { useUiState } from "./useUiState";

export function GlbModal() {
  const s = useUiState();
  const [target, setTarget] = useState("0");

  return (
    <div className={"modal-backdrop" + (s.glbOpen ? " open" : "")} id="glb-modal">
      <div className="modal-card">
        <div className="modal-head">
          <h2>CUSTOM .GLB MODEL LOADER</h2>
          <button className="hud-btn red" id="close-glb" onClick={() => setState({ glbOpen: false })}>CLOSE</button>
        </div>
        <div className="glb-row">
          <label style={{ fontSize: 13, color: "#cbd5e1" }}>Target Equipment Slot:</label>
          <select id="glb-target" value={target} onChange={(e) => setTarget(e.target.value)}>
            {s.units.map((u, i) => (
              <option key={u.code} value={i}>
                {u.code} — {u.name}
              </option>
            ))}
          </select>
          <input
            type="file"
            id="glb-file"
            accept=".glb,.gltf"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) getController().loadGlb(parseInt(target, 10) || 0, file);
            }}
          />
          <p style={{ fontSize: 12, color: "#94a3b8", margin: 0 }}>
            Replaces the selected machine's visual mesh with your local .GLB model while keeping terrain adherence, rutting, and controls active.
          </p>
        </div>
      </div>
    </div>
  );
}
