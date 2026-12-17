import { useEffect, useRef, useState } from "react";
import type { GameController } from "../game/controller";
import { saveSettings, type Settings } from "../game/settings";
import { WEATHER_LABEL, type WeatherKind } from "../sim/weather";
import { Hazard, Hints, Icon, Selector, Slider, Toggle } from "./kit";
import { lastInput, useNavLayer } from "./nav";
import { setUiSounds, sfx } from "./sfx";

type Cat = "game" | "display" | "controls" | "audio";
const CATS: { id: Cat; label: string; inGame?: boolean }[] = [
  { id: "game", label: "Operation", inGame: true },
  { id: "display", label: "Display" },
  { id: "controls", label: "Controls" },
  { id: "audio", label: "Interface" },
];
const WEATHERS = Object.keys(WEATHER_LABEL) as WeatherKind[];

/** Full-screen settings. Works from the title screen (no controller) and in game. */
export function SettingsScreen({ ctl, settings, setSettings, onBack }: { ctl: GameController | null; settings: Settings; setSettings: (s: Settings) => void; onBack: () => void }) {
  const cats = CATS.filter((c) => !c.inGame || ctl);
  const [cat, setCat] = useState<Cat>(cats[0]!.id);
  const [desc, setDesc] = useState("");
  const [, force] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const tab = (d: -1 | 1) => {
    const i = cats.findIndex((c) => c.id === cat);
    setCat(cats[(i + d + cats.length) % cats.length]!.id);
    setDesc("");
  };
  useNavLayer(ref, { onBack, onTab: tab });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (lastInput !== "touch" && lastInput !== "mouse") ref.current?.querySelector<HTMLElement>(".opts [data-autofocus]")?.focus({ preventScroll: true });
  }, [cat]);
  const diag = cat === "audio" && ctl ? ctl.snapshot() : null;
  const set = (p: Partial<Settings>) => {
    const next = { ...settings, ...p };
    setSettings(next);
    if (ctl) ctl.applySettings(next);
    else saveSettings(next);
    if (p.uiSounds !== undefined) setUiSounds(p.uiSounds);
  };
  const d = { onFocusDesc: setDesc };
  return (
    <div className="screen settings" ref={ref} role="dialog" aria-label="Settings">
      <header className="scr-head">
        <button className="scr-back" onClick={() => (sfx.back(), onBack())} aria-label="Back"><Icon name="left" /></button>
        <div className="scr-title">
          <small>System</small>
          <h2>Settings</h2>
        </div>
      </header>
      <Hazard />
      <nav className="cats" role="tablist">
        <kbd className="pad-sh">LB</kbd>
        {cats.map((c) => (
          <button key={c.id} role="tab" aria-selected={c.id === cat} className={c.id === cat ? "on" : ""} onClick={() => (sfx.tab(), setCat(c.id), setDesc(""))}>
            {c.label}
          </button>
        ))}
        <kbd className="pad-sh">RB</kbd>
      </nav>
      <div className="opts" key={cat}>
        {cat === "game" && ctl && (
          <>
            <Selector {...d} autoFocus label="Time speed" desc="How fast the clock runs. Machines, weather and the sun all follow it. 1× is real time." value={ctl.world.timeScale} options={[1, 10, 60, 300, 1200].map((n) => ({ v: n, label: `${n}×` }))} onChange={(v) => ((ctl.world.timeScale = v), force((n) => n + 1))} />
            <Selector<string> {...d} label="Weather" desc="Force the weather now. The forecast takes over again as conditions change." value="" options={[{ v: "", label: "Forecast" }, ...WEATHERS.map((k) => ({ v: k, label: WEATHER_LABEL[k] }))]} onChange={(v) => v && (ctl.setWeather(v as WeatherKind), ctl.say(`Weather: ${WEATHER_LABEL[v as WeatherKind]}`))} />
          </>
        )}
        {cat === "display" && (
          <>
            <Selector {...d} autoFocus label="Graphics quality" desc="Low suits phones. Medium and High add view distance, model detail and the close-up models." value={settings.quality} options={[{ v: "low", label: "Low" }, { v: "medium", label: "Medium" }, { v: "high", label: "High" }]} onChange={(v) => set({ quality: v as Settings["quality"] })} />
            <Toggle {...d} label="Dynamic resolution" desc="Lowers the render resolution when the frame rate drops, and raises it again when there is headroom." value={settings.autoResolution} onChange={(v) => set({ autoResolution: v })} />
          </>
        )}
        {cat === "controls" && (
          <>
            <Toggle {...d} autoFocus label="Touch controls" desc="On-screen sticks and buttons. Turn off when playing with a keyboard or controller." value={settings.showControls} onChange={(v) => set({ showControls: v })} />
            <Toggle {...d} label="Left-handed layout" desc="Swaps the drive stick and the button cluster." value={settings.leftHanded} onChange={(v) => set({ leftHanded: v })} />
            <Slider {...d} label="Control size" desc="Scales the touch sticks and buttons." value={settings.controlScale} min={0.8} max={1.4} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ controlScale: v })} />
            <Slider {...d} label="Look sensitivity" desc="How fast the camera turns for drags, mouse and right stick." value={settings.lookSensitivity} min={0.4} max={2.5} step={0.1} fmt={(v) => v.toFixed(1)} onChange={(v) => set({ lookSensitivity: v })} />
            <div className="keys">
              <h4>Keyboard</h4>
              <p><kbd>WASD</kbd> move / drive <kbd>IJKL</kbd> arms <kbd>Shift</kbd> run <kbd>Space</kbd> jump / brake <kbd>E</kbd> enter / exit <kbd>F</kbd> action <kbd>M</kbd> mode <kbd>V</kbd> view <kbd>X</kbd> crouch <kbd>Esc</kbd> pause</p>
              <h4>Controller</h4>
              <p><kbd>LS</kbd> drive <kbd>RS</kbd> arms <kbd>A</kbd> jump / brake <kbd>Y</kbd>/<kbd>B</kbd> enter / exit <kbd>X</kbd>/<kbd>RT</kbd> action <kbd>Start</kbd> pause</p>
            </div>
          </>
        )}
        {cat === "audio" && (
          <>
            <Toggle {...d} autoFocus label="Menu sounds" desc="Short mechanical clicks when moving through menus." value={settings.uiSounds} onChange={(v) => set({ uiSounds: v })} />
            {diag && <div className="keys"><h4>Diagnostics</h4><p>Renderer {diag.backend} · {diag.fps.toFixed(0)} fps · pixel ratio {diag.pixelRatio.toFixed(2)}</p></div>}
          </>
        )}
      </div>
      <footer className="desc">
        <p>{desc || "\u00a0"}</p>
        <Hints items={["move", "adjust", "tabs", "back"]} onBack={onBack} />
      </footer>
    </div>
  );
}
