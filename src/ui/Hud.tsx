import { useEffect, useState } from "react";
import type { GameController } from "../game/controller";
import type { Settings } from "../game/settings";
import { useSnapshot } from "./useSnapshot";
import { Sheet, type Tab } from "./Panels";
import { Stick, TButton } from "./Touch";
import { Icon, weatherIcon } from "./kit";
import { setRootEscape } from "./nav";
import { PauseMenu } from "./PauseMenu";
import { sfx } from "./sfx";

const SPEEDS = [1, 10, 60, 300, 1200];
const NAV: { id: Tab; icon: string; label: string }[] = [
  { id: "overview", icon: "pick", label: "Mine" },
  { id: "fleet", icon: "truck", label: "Fleet" },
  { id: "map", icon: "map", label: "Map" },
];

function Meter({ label, value, color, warn }: { label: string; value: number; color?: string; warn?: boolean }) {
  return (
    <div className={`meter ${warn ? "warn" : ""}`}>
      <label>{label}</label>
      <div><u style={{ transform: `scaleX(${Math.max(0, Math.min(1, value))})`, background: color }} /></div>
      <b>{Math.round(value * 100)}</b>
    </div>
  );
}

export function Hud({ ctl, settings, setSettings }: { ctl: GameController; settings: Settings; setSettings: (s: Settings) => void }) {
  const snap = useSnapshot(ctl, 150);
  const [tab, setTab] = useState<Tab | null>(null);
  const [paused, setPausedState] = useState(false);
  const setPaused = (p: boolean) => {
    ctl.setPaused(p);
    setPausedState(p);
  };
  useEffect(() => {
    setRootEscape(() => {
      sfx.select();
      setPaused(true);
    });
    return () => setRootEscape(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctl]);
  const v = snap.inVehicle;
  const night = snap.daylight < 0.3;
  const stickSize = Math.round(132 * settings.controlScale);
  const btn = Math.round(64 * settings.controlScale);
  const armLabel = snap.armMode ? "BUCKET / BOOM" : v ? "IMPLEMENT" : "";
  const leftLabel = snap.armMode ? "SWING / STICK" : v ? "DRIVE" : "MOVE";
  const showRight = !!v && v.code !== "HT-60" && v.code !== "DT-20";
  const cycleSpeed = () => {
    const i = SPEEDS.indexOf(snap.timeScale);
    ctl.world.timeScale = SPEEDS[(i + 1) % SPEEDS.length]!;
    sfx.toggle();
  };
  return (
    <div className={`hud ${settings.leftHanded ? "lefty" : ""} ${paused ? "is-paused" : ""} ${tab ? "has-sheet" : ""}`}>
      <div className="topbar">
        <div className="hud-plate status-strip">
          <div className="clock">
            <b>{snap.clock}</b>
            <small>{snap.date}</small>
          </div>
          <div className="wx">
            <span><Icon name={weatherIcon(snap.weather, night)} size={16} /> {snap.tempC.toFixed(0)}°</span>
            <small>{snap.weather}</small>
          </div>
          <button className="speed" onClick={cycleSpeed} aria-label={`Time speed ${snap.timeScale}×, tap to change`}>
            <b>{snap.timeScale}×</b>
            <small>speed</small>
          </button>
        </div>
        <div className="hud-plate cash cash-top">
          <small>Cash</small>
          <b>${Math.round(snap.stats.cash).toLocaleString()}</b>
        </div>
        <div className="nav">
          {NAV.map((t) => (
            <button key={t.id} onClick={() => (sfx.tab(), setTab(tab === t.id ? null : t.id))} className={tab === t.id ? "on" : ""} aria-label={t.label}>
              <Icon name={t.icon} />
              <span>{t.label}</span>
            </button>
          ))}
          <button onClick={() => (sfx.select(), setTab(null), setPaused(true))} aria-label="Pause">
            <Icon name="pause" />
            <span>Pause</span>
          </button>
        </div>
      </div>
      <div className="leftstack">
        <div className="hud-plate cash cash-side">
          <small>Cash</small>
          <b>${Math.round(snap.stats.cash).toLocaleString()}</b>
        </div>
      {v && (
        <div className="hud-plate gauges">
          <div className="g-head">
            <b>{v.name}</b>
            <small>{snap.hint || (v.mode === "player" ? "Manual control" : "")}</small>
          </div>
          <div className="g-speed">
            <span>{v.speedKmh.toFixed(0)}</span>
            <i>km/h</i>
            {snap.modes.length > 1 && snap.hint !== snap.modeName && <em>{snap.modeName}</em>}
          </div>
          <Meter label="FUEL" value={v.fuel / 100} warn={v.fuel < 15} color={v.fuel < 15 ? "var(--red)" : undefined} />
          <Meter label="HEALTH" value={v.health} warn={v.health < 0.25} />
          {v.capacity > 0 && <Meter label="LOAD" value={v.load / v.capacity} color="var(--steel-hi)" />}
        </div>
      )}
      </div>
      {snap.notice && <div className="toast" key={snap.notice}>{snap.notice}</div>}
      {!v && snap.prompt && !tab && (
        <button className="prompt" onClick={() => (ctl.input.state.interactPressed = true)}>
          <span>{snap.prompt}</span> <kbd>E</kbd>
        </button>
      )}
      {settings.showControls && !tab && !paused && (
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
                  {v.code === "DT-20" && <TButton name="action2" size={btn}>SPREAD</TButton>}
                  {snap.modes.length > 1 && <TButton name="modeDummy" edge="modeEdge" size={btn}>{snap.modeName}</TButton>}
                  <TButton name="viewDummy" edge="viewEdge" size={btn}>VIEW</TButton>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {tab && !paused && <Sheet ctl={ctl} snap={snap} tab={tab} setTab={setTab} close={() => setTab(null)} />}
      {paused && (
        <PauseMenu
          ctl={ctl}
          snap={snap}
          settings={settings}
          setSettings={setSettings}
          resume={() => setPaused(false)}
          openTab={(t) => {
            setPaused(false);
            setTab(t);
          }}
        />
      )}
    </div>
  );
}
