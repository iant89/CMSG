import { useRef, useState } from "react";
import type { GameController, Snapshot } from "../game/controller";
import type { Settings } from "../game/settings";
import { Hazard, Hints, MenuItem } from "./kit";
import { useNavLayer } from "./nav";
import type { Tab } from "./Panels";
import { SettingsScreen } from "./Settings";
import { Confirm } from "./TitleScreen";

type Sub = "main" | "settings" | "load" | "new" | "quit";

const ago = (t: number | null) => {
  if (!t) return "Not saved this session";
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? "Saved just now" : `Saved ${Math.round(s / 60)} min ago`;
};

export function PauseMenu({ ctl, snap, settings, setSettings, resume, openTab }: { ctl: GameController; snap: Snapshot; settings: Settings; setSettings: (s: Settings) => void; resume: () => void; openTab: (t: Tab) => void }) {
  const [sub, setSub] = useState<Sub>("main");
  const s = snap.stats;
  const working = snap.vehicles.filter((v) => v.mode === "auto").length;
  return (
    <div className="pause" role="dialog" aria-label="Paused">
      <div className="pause-scrim" />
      {sub === "main" && (
        <PauseMain ctl={ctl} resume={resume} openTab={openTab} setSub={setSub} savedAt={snap.savedAt}>
          <div className="pause-intel">
            <div className="intel-head">
              <small>{snap.date}</small>
              <b>{snap.clock}</b>
              <span>{snap.weather} · {snap.tempC.toFixed(0)}°C</span>
            </div>
            <dl>
              <div><dt>Cash</dt><dd>${Math.round(s.cash).toLocaleString()}</dd></div>
              <div><dt>Coal delivered</dt><dd>{s.coalDeliveredT.toFixed(0)} t</dd></div>
              <div><dt>Truck loads</dt><dd>{s.loadsHauled}</dd></div>
              <div><dt>Machines working</dt><dd>{working} / {snap.vehicles.length}</dd></div>
              <div><dt>Clean coal stock</dt><dd>{snap.plant.productT.toFixed(0)} t</dd></div>
            </dl>
          </div>
        </PauseMain>
      )}
      {sub === "settings" && <SettingsScreen ctl={ctl} settings={settings} setSettings={setSettings} onBack={() => setSub("main")} />}
      {sub === "load" && (
        <Confirm title="Load saved game?" body="Anything since the last save will be lost." yes="Load" onNo={() => setSub("main")} onYes={() => (ctl.load(), resume())} />
      )}
      {sub === "new" && (
        <Confirm title="Start a new operation?" body="This deletes your saved mine and restarts from day one. It cannot be undone." yes="Delete and restart" onNo={() => setSub("main")} onYes={() => (ctl.deleteSave(), location.reload())} />
      )}
      {sub === "quit" && (
        <Confirm title="Quit to title?" body="The mine is saved before you leave." yes="Save and quit" onNo={() => setSub("main")} onYes={() => (ctl.save(true), location.reload())} />
      )}
    </div>
  );
}

function PauseMain({ ctl, resume, openTab, setSub, savedAt, children }: { ctl: GameController; resume: () => void; openTab: (t: Tab) => void; setSub: (s: Sub) => void; savedAt: number | null; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useNavLayer(ref, { onBack: resume });
  let i = 0;
  return (
    <div className="pause-main" ref={ref}>
      <div className="pause-col">
        <div className="pause-title">
          <small>Operation suspended</small>
          <h2>Paused</h2>
          <Hazard />
        </div>
        <nav className="menu-list" aria-label="Pause menu">
          <MenuItem index={i++} autoFocus icon="play" label="Resume" onClick={resume} />
          <MenuItem index={i++} icon="pick" label="Operations" sub="Production, plant and valley fill" onClick={() => openTab("overview")} />
          <MenuItem index={i++} icon="truck" label="Fleet" sub="Dispatch, park or drive machines" onClick={() => openTab("fleet")} />
          <MenuItem index={i++} icon="map" label="Site map" onClick={() => openTab("map")} />
          <MenuItem index={i++} icon="gear" label="Settings" onClick={() => setSub("settings")} />
          <MenuItem index={i++} icon="save" label="Save game" sub={ago(savedAt)} onClick={() => ctl.save()} />
          <MenuItem index={i++} icon="load" label="Load game" disabled={!ctl.hasSave()} onClick={() => setSub("load")} />
          <MenuItem index={i++} icon="plus" label="New operation" danger onClick={() => setSub("new")} />
          <MenuItem index={i++} icon="exit" label="Quit to title" onClick={() => setSub("quit")} />
        </nav>
      </div>
      {children}
      <Hints items={["move", "select", ["back", "Resume"]]} onBack={resume} />
    </div>
  );
}
