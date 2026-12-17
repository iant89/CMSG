import { useRef } from "react";
import type { GameController, Snapshot } from "../game/controller";
import { MapView } from "./Map";
import { Hazard, Hints, Icon } from "./kit";
import { useNavLayer } from "./nav";
import { sfx } from "./sfx";

export type Tab = "overview" | "fleet" | "map";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "overview", label: "Mine", icon: "pick" },
  { id: "fleet", label: "Fleet", icon: "truck" },
  { id: "map", label: "Map", icon: "map" },
];

/** Operations panel: slides in from the right (landscape) or up from the bottom (portrait). */
export function Sheet({ ctl, snap, tab, setTab, close }: { ctl: GameController; snap: Snapshot; tab: Tab; setTab: (t: Tab) => void; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const cycle = (d: -1 | 1) => {
    const i = TABS.findIndex((t) => t.id === tab);
    setTab(TABS[(i + d + TABS.length) % TABS.length]!.id);
  };
  useNavLayer(ref, { onBack: close, onTab: cycle, focus: true });
  return (
    <div className="sheet" role="dialog" aria-label="Operations" ref={ref}>
      <div className="sheet-head">
        <nav className="tabbar" role="tablist" aria-label="Operations">
          <kbd className="pad-sh">LB</kbd>
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={t.id === tab} className={t.id === tab ? "on" : ""} onClick={() => (sfx.tab(), setTab(t.id))}>
              <Icon name={t.icon} size={18} />
              {t.label}
            </button>
          ))}
          <kbd className="pad-sh">RB</kbd>
        </nav>
        <button className="x" data-nav onClick={() => (sfx.back(), close())} aria-label="Close"><Icon name="close" /></button>
      </div>
      <Hazard />
      <div className="sheet-body" key={tab}>
        {tab === "overview" && <Overview ctl={ctl} snap={snap} />}
        {tab === "fleet" && <Fleet ctl={ctl} snap={snap} close={close} />}
        {tab === "map" && <MapView ctl={ctl} />}
      </div>
      <Hints items={["move", "select", "tabs", ["back", "Close"]]} />
    </div>
  );
}

const Stat = ({ k, v, unit }: { k: string; v: string; unit?: string }) => (
  <div className="stat"><span>{k}</span><b>{v}{unit && <i> {unit}</i>}</b></div>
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
      <h4 className="sub"><span />Prep plant</h4>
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
      <h4 className="sub"><span />Valley fill</h4>
      <div className="grid">
        <Stat k="Lift" v={p.valleyFull ? "Full" : `${p.valleyLift} of ${p.valleyLifts}`} />
        <Stat k="Platform built" v={p.valleyFront.toFixed(0)} unit="m" />
        <Stat k="Room left" v={p.valleyRoomM3.toFixed(0)} unit="m³" />
        <Stat k="Reject loads" v={String(s.rejectLoads ?? 0)} />
      </div>
      <button className="btn wide" data-nav onClick={() => ctl.toggleFeeder()}>{p.feederOn ? "Stop feeder" : "Start feeder"}</button>
      <details open>
        <summary data-nav>Grandfather&apos;s note</summary>
        <p className="note">
          &ldquo;The seam runs thicker to the west, past the old highwall. Keep the haul road graded, keep the trucks fed, and never let the
          shovel sit idle. Coal pays the bills, but it&apos;s the people and the iron that make a mine. — Pop&rdquo;
        </p>
      </details>
      <details>
        <summary data-nav>Not yet operational</summary>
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
              <Icon name="fuel" size={13} /> {v.fuel.toFixed(0)}% <Icon name="wrench" size={13} /> {(v.health * 100).toFixed(0)}%
              {v.capacity > 0 ? ` · load ${v.load.toFixed(1)}/${v.capacity} m³` : ""}
            </span>
          </div>
          <div className="row">
            {!v.controlled && <button className="btn primary" data-nav onClick={() => { ctl.enterVehicle(v.id); close(); }}>Take control</button>}
            {v.controlled && <button className="btn" data-nav onClick={() => { ctl.exitVehicle(); }}>Exit</button>}
            {v.automatable && !v.controlled && <button className="btn" data-nav onClick={() => ctl.toggleAuto(v.id)}>{v.mode === "auto" ? "Park" : "Dispatch"}</button>}
          </div>
        </li>
      ))}
    </ul>
  );
}
