import { useState } from "react";
import type { GameController } from "../game/controller";
import type { Settings } from "../game/settings";
import { useSnapshot } from "./useSnapshot";
import { Sheet, type Tab } from "./Panels";
import { Stick, TButton } from "./Touch";

export function Hud({ ctl, settings, setSettings }: { ctl: GameController; settings: Settings; setSettings: (s: Settings) => void }) {
  const snap = useSnapshot(ctl, 150);
  const [tab, setTab] = useState<Tab | null>(null);
  const v = snap.inVehicle;
  const night = snap.daylight < 0.3;
  const stickSize = Math.round(132 * settings.controlScale);
  const btn = Math.round(64 * settings.controlScale);
  const armLabel = snap.armMode ? "BUCKET / BOOM" : v ? "IMPLEMENT" : "";
  const leftLabel = snap.armMode ? "SWING / STICK" : v ? "DRIVE" : "MOVE";
  const showRight = !!v && v.code !== "HT-60" && v.code !== "DT-20";
  return (
    <div className={`hud ${settings.leftHanded ? "lefty" : ""}`}>
      <div className="topbar">
        <div className="clock">
          <b>{snap.clock}</b>
          <small>{snap.date}</small>
        </div>
        <div className="wx">
          {snap.weather} · {snap.tempC.toFixed(0)}°C{snap.tempC <= 0 ? " ❄" : ""}
          <small>{night ? "Night" : snap.sunDeg < 8 ? "Twilight" : "Day"} · wind {snap.wind.toFixed(0)} m/s · {snap.timeScale}×</small>
        </div>
        <div className="nav">
          {(["overview", "fleet", "map", "menu"] as Tab[]).map((t) => (
            <button key={t} onClick={() => setTab(tab === t ? null : t)} className={tab === t ? "on" : ""} aria-label={t}>
              {t === "overview" ? "⛏" : t === "fleet" ? "🚜" : t === "map" ? "🗺" : "☰"}
            </button>
          ))}
        </div>
      </div>
      {v && (
        <div className="gauges">
          <div>
            <b>{v.name}</b>
            <small>{snap.hint}</small>
          </div>
          <div className="g"><span>{v.speedKmh.toFixed(0)}</span><i>km/h</i></div>
          <div className="bar"><label>FUEL</label><div><u style={{ width: `${v.fuel}%`, background: v.fuel < 15 ? "#ff3b30" : undefined }} /></div></div>
          <div className="bar"><label>HEALTH</label><div><u style={{ width: `${v.health * 100}%` }} /></div></div>
          {v.capacity > 0 && <div className="bar"><label>LOAD</label><div><u style={{ width: `${Math.min(100, (v.load / v.capacity) * 100)}%`, background: "#8b8f94" }} /></div></div>}
        </div>
      )}
      {snap.notice && <div className="toast">{snap.notice}</div>}
      {!v && snap.prompt && (
        <button className="prompt" onClick={() => (ctl.input.state.interactPressed = true)}>
          {snap.prompt} <kbd>E</kbd>
        </button>
      )}
      {settings.showControls && !tab && (
        <div className="controls" style={{ ["--s" as string]: settings.controlScale }}>
          <div className="zone left">
            <Stick target="stickL" label={leftLabel} size={stickSize} />
          </div>
          <div className="zone right">
            {showRight && <Stick target="stickR" label={armLabel} size={stickSize} />}
            <div className="cluster">
              {!v ? (
                <>
                  <TButton name="jump" size={btn}>JUMP</TButton>
                  <TButton name="run" size={btn}>RUN</TButton>
                  <TButton name="crouch" size={btn}>DUCK</TButton>
                  <TButton name="viewDummy" edge="viewEdge" size={btn}>VIEW</TButton>
                  {snap.prompt && <TButton name="enter" edge="interactEdge" size={btn} className="accent">ENTER</TButton>}
                </>
              ) : (
                <>
                  <TButton name="exit" edge="interactEdge" size={btn} className="accent">EXIT</TButton>
                  <TButton name="brake" size={btn} className="warn">BRAKE</TButton>
                  {snap.actionLabel && <TButton name="action" edge="actionEdge" size={btn}>{snap.actionLabel}</TButton>}
                  {(v.code === "DT-20") && <TButton name="action2" size={btn}>SPREAD</TButton>}
                  {snap.modes.length > 1 && <TButton name="modeDummy" edge="modeEdge" size={btn}>{snap.modeName}</TButton>}
                  <TButton name="viewDummy" edge="viewEdge" size={btn}>VIEW</TButton>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {tab && <Sheet ctl={ctl} snap={snap} tab={tab} setTab={setTab} close={() => setTab(null)} settings={settings} setSettings={setSettings} />}
    </div>
  );
}
