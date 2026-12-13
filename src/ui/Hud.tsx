import { getController } from "../state/controller";
import { setState } from "../state/store";
import { Joystick } from "./Joystick";
import { useUiState } from "./useUiState";

export function Hud() {
  const s = useUiState();
  const c = () => getController();

  return (
    <div id="hud">
      <div className="top-hud">
        <div className="hud-row">
          <button className="hud-btn" id="btn-prev" onClick={() => c().selectUnit(s.activeIndex - 1)}>◀</button>
          <span className="unit-badge" id="active-unit-label">{s.activeName}</span>
          <button className="hud-btn" id="btn-next" onClick={() => c().selectUnit(s.activeIndex + 1)}>▶</button>
          <button className="hud-btn amber" id="btn-fleet" onClick={() => setState({ fleetOpen: true })}>
            FLEET (12) ▾
          </button>
          <span className="stat-pill">SPD <b id="stat-spd">{s.stats.spd}</b></span>
          <span className="stat-pill cyan">IN <b id="stat-in">{s.stats.inputs}</b></span>
          <span className="stat-pill">TRIS <b id="stat-tris">{s.stats.tris}</b></span>
          <span className="stat-pill amber">COAL <b id="stat-coal">{s.stats.coal}</b></span>
          <span className="stat-pill cyan">GRAVEL <b id="stat-gravel">{s.stats.gravel}</b></span>
          <span className="stat-pill green">CASH <b id="stat-cash">{s.stats.cash}</b></span>
          <span className="stat-pill">FUEL <b id="stat-fuel">{s.stats.fuel}</b></span>
          <span className="stat-pill">WEAR <b id="stat-wear">{s.stats.wear}</b></span>
        </div>
        <div className="hud-row" id="unit-strip">
          <button className="hud-btn cyan" id="btn-map" onClick={() => setState({ mapOpen: true })}>MAP [TAB]</button>
          <button className="hud-btn" id="btn-cam" onClick={() => c().cycleCamera()}>{s.camLabel}</button>
          <button className="hud-btn" id="btn-weather" onClick={() => c().toggleWeather()}>{s.weatherLabel}</button>
          <button className="hud-btn red" id="btn-unstuck" onClick={() => c().unstuck()}>UNSTUCK [U]</button>
          <button className="hud-btn" id="btn-glb" onClick={() => setState({ glbOpen: true })}>.GLB</button>
          {s.units.map((u, i) => (
            <button
              key={u.code}
              className={"hud-btn unit-pill" + (i === s.activeIndex ? " active" : "")}
              onClick={() => c().selectUnit(i)}
            >
              {u.code}
            </button>
          ))}
        </div>
      </div>

      <div className="bottom-controls">
        <Joystick id="joy-left" axisX="lx" axisY="ly" label={s.joyLeftLabel} />
        <Joystick id="joy-right" axisX="rx" axisY="ry" label={s.joyRightLabel} ring="cyan-ring" />
      </div>
    </div>
  );
}
