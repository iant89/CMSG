import { useState } from "react";
import type { GameController, Snapshot } from "../game/controller";
import type { Settings } from "../game/settings";
import { MapView } from "./Map";
import { WEATHER_LABEL, type WeatherKind } from "../sim/weather";

export type Tab = "overview" | "fleet" | "map" | "menu";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "overview", label: "Mine", icon: "⛏" },
  { id: "fleet", label: "Fleet", icon: "🚜" },
  { id: "map", label: "Map", icon: "🗺" },
  { id: "menu", label: "Menu", icon: "⚙" },
];

export function Sheet({ ctl, snap, tab, setTab, close, settings, setSettings }: { ctl: GameController; snap: Snapshot; tab: Tab; setTab: (t: Tab) => void; close: () => void; settings: Settings; setSettings: (s: Settings) => void }) {
  return (
    <div className="sheet" role="dialog" aria-label="Management">
      <div className="sheet-head">
        <strong>{TABS.find((t) => t.id === tab)!.label}</strong>
        <button className="x" onClick={close} aria-label="Close">✕</button>
      </div>
      <div className="sheet-body">
        {tab === "overview" && <Overview ctl={ctl} snap={snap} />}
        {tab === "fleet" && <Fleet ctl={ctl} snap={snap} close={close} />}
        {tab === "map" && <MapView ctl={ctl} />}
        {tab === "menu" && <Menu ctl={ctl} snap={snap} settings={settings} setSettings={setSettings} />}
      </div>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={t.id === tab ? "on" : ""} onClick={() => setTab(t.id)}>
            <span>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

const Stat = ({ k, v, unit }: { k: string; v: string; unit?: string }) => (
  <div className="stat"><span>{k}</span><b>{v}</b>{unit && <i>{unit}</i>}</div>
);

function Overview({ ctl, snap }: { ctl: GameController; snap: Snapshot }) {
  const s = snap.stats;
  const p = snap.plant;
  return (
    <>
      <div className="grid">
        <Stat k="Cash" v={`$${Math.round(s.cash).toLocaleString()}`} />
        <Stat k="Coal delivered" v={s.coalDeliveredT.toFixed(0)} unit="t" />
        <Stat k="Coal mined" v={s.coalMinedT.toFixed(0)} unit="t" />
        <Stat k="Overburden moved" v={s.overburdenM3.toFixed(0)} unit="m³" />
        <Stat k="Spoil dumped" v={s.spoilDumpedM3.toFixed(0)} unit="m³" />
        <Stat k="Truck loads" v={String(s.loadsHauled)} />
        <Stat k="Fuel used" v={s.fuelUsed.toFixed(0)} unit="L" />
        <Stat k="Weather" v={`${snap.weather}, ${snap.tempC.toFixed(0)}°C`} />
      </div>
      <h4 className="sub">Prep plant</h4>
      <div className="grid">
        <Stat k="Dump hopper" v={`${p.hopperT.toFixed(0)} / ${p.hopperCapT}`} unit="t" />
        <Stat k="Feeder" v={p.feederOn ? p.feedTph.toFixed(0) : "Stopped"} unit={p.feederOn ? "t/h" : undefined} />
        <Stat k="On feeder belt" v={p.beltT.toFixed(1)} unit="t" />
        <Stat k="Clean coal stockpile" v={p.productT.toFixed(0)} unit="t" />
        <Stat k="Clean coal produced" v={p.producedT.toFixed(0)} unit="t" />
        <Stat k="Rejects on belts" v={p.rejectBeltT.toFixed(1)} unit="t" />
        <Stat k="Reject silo" v={`${p.siloT.toFixed(0)} / ${p.siloCapT}`} unit="t" />
        <Stat k="Loaded out" v={p.loadedOutT.toFixed(0)} unit="t" />
        <Stat k="Silo overflow bin" v={p.rejectT.toFixed(0)} unit="t" />
      </div>
      <h4 className="sub">Valley fill</h4>
      <div className="grid">
        <Stat k="Lift" v={p.valleyFull ? "Full" : `${p.valleyLift} of ${p.valleyLifts}`} />
        <Stat k="Platform built" v={p.valleyFront.toFixed(0)} unit="m" />
        <Stat k="Room left" v={p.valleyRoomM3.toFixed(0)} unit="m³" />
        <Stat k="Reject loads" v={String(s.rejectLoads ?? 0)} />
      </div>
      <button className="wide" onClick={() => ctl.toggleFeeder()}>{p.feederOn ? "Stop feeder" : "Start feeder"}</button>
      <details open>
        <summary>Grandfather&apos;s note</summary>
        <p className="note">
          &ldquo;The seam runs thicker to the west, past the old highwall. Keep the haul road graded, keep the trucks fed, and never let the
          shovel sit idle. Coal pays the bills, but it&apos;s the people and the iron that make a mine. — Pop&rdquo;
        </p>
      </details>
      <details>
        <summary>Not yet operational</summary>
        <p className="note">Employees, MSHA inspections, underground mine, contracts, property expansion and finance screens are planned but not built in this milestone. See docs/IMPLEMENTATION_STATUS.md.</p>
      </details>
    </>
  );
}

function Fleet({ ctl, snap, close }: { ctl: GameController; snap: Snapshot; close: () => void }) {
  return (
    <ul className="fleet">
      {snap.vehicles.map((v) => (
        <li key={v.id} className={v.controlled ? "me" : ""}>
          <div className="row">
            <b>{v.name}</b>
            <span className={`pill ${v.mode}`}>{v.mode === "auto" ? "AUTO" : v.mode === "player" ? "YOU" : "PARKED"}</span>
          </div>
          <small>{v.role}</small>
          <div className="row small">
            <span>{v.status}</span>
            <span>
              ⛽ {v.fuel.toFixed(0)}% · 🔧 {(v.health * 100).toFixed(0)}%
              {v.capacity > 0 ? ` · load ${v.load.toFixed(1)}/${v.capacity} m³` : ""}
            </span>
          </div>
          <div className="row">
            {!v.controlled && <button onClick={() => { ctl.enterVehicle(v.id); close(); }}>Take control</button>}
            {v.controlled && <button onClick={() => { ctl.exitVehicle(); }}>Exit</button>}
            {v.automatable && !v.controlled && <button onClick={() => ctl.toggleAuto(v.id)}>{v.mode === "auto" ? "Park" : "Dispatch"}</button>}
          </div>
        </li>
      ))}
    </ul>
  );
}

const WEATHERS = Object.keys(WEATHER_LABEL) as WeatherKind[];

function Menu({ ctl, snap, settings, setSettings }: { ctl: GameController; snap: Snapshot; settings: Settings; setSettings: (s: Settings) => void }) {
  const [confirm, setConfirm] = useState(false);
  const set = (p: Partial<Settings>) => {
    const next = { ...settings, ...p };
    setSettings(next);
    ctl.applySettings(next);
  };
  return (
    <div className="menu">
      <label>Time speed
        <select value={snap.timeScale} onChange={(e) => (ctl.world.timeScale = Number(e.target.value))}>
          {[1, 10, 60, 300, 1200].map((n) => (
            <option key={n} value={n}>{n}× {n === 1 ? "(real time)" : n === 60 ? "(1 min / sec)" : ""}</option>
          ))}
        </select>
      </label>
      <label>Weather (override)
        <select value="" onChange={(e) => e.target.value && ctl.setWeather(e.target.value as WeatherKind)}>
          <option value="">Auto — {snap.weather}</option>
          {WEATHERS.map((k) => (
            <option key={k} value={k}>{WEATHER_LABEL[k]}</option>
          ))}
        </select>
      </label>
      <label>Graphics quality
        <select value={settings.quality} onChange={(e) => set({ quality: e.target.value as Settings["quality"] })}>
          <option value="low">Low (phones)</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
      </label>
      <label className="check"><input type="checkbox" checked={settings.autoResolution} onChange={(e) => set({ autoResolution: e.target.checked })} /> Dynamic resolution scaling</label>
      <label className="check"><input type="checkbox" checked={settings.showControls} onChange={(e) => set({ showControls: e.target.checked })} /> Show touch controls</label>
      <label className="check"><input type="checkbox" checked={settings.leftHanded} onChange={(e) => set({ leftHanded: e.target.checked })} /> Left-handed layout</label>
      <label>Control size
        <input type="range" min="0.8" max="1.4" step="0.05" value={settings.controlScale} onChange={(e) => set({ controlScale: Number(e.target.value) })} />
      </label>
      <label>Look sensitivity
        <input type="range" min="0.4" max="2.5" step="0.1" value={settings.lookSensitivity} onChange={(e) => set({ lookSensitivity: Number(e.target.value) })} />
      </label>
      <div className="row">
        <button onClick={() => ctl.save()}>Save</button>
        <button onClick={() => ctl.load()} disabled={!ctl.hasSave()}>Load</button>
        <button className="danger" onClick={() => (confirm ? (ctl.deleteSave(), location.reload()) : setConfirm(true))}>{confirm ? "Tap again: delete save & restart" : "New game"}</button>
      </div>
      <p className="note">
        Renderer: {snap.backend} · {snap.fps.toFixed(0)} fps · pixel ratio {snap.pixelRatio.toFixed(2)}
        <br />
        Keys: WASD move/drive · IJKL arms · Shift run · Space jump/brake · E enter/exit · F action · M mode · V view · X crouch
      </p>
    </div>
  );
}
