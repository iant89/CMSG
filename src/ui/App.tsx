import { useEffect, useRef, useState } from "react";
import { GameController } from "../game/controller";
import { loadSettings, type Settings } from "../game/settings";
import { checkWebGPU, createRenderer, type GpuCheck } from "../render/gpu";
import { World } from "../sim/world";
import { SAVE_KEY } from "../sim/save";
import { Hud } from "./Hud";
import { installNav } from "./nav";
import { setUiSounds } from "./sfx";
import { StatusScreen, TitleScreen } from "./TitleScreen";

type Phase = "checking" | "compat" | "intro" | "loading" | "play" | "error";

const TIPS = [
  "Keep the shovel fed: an idle excavator is the most expensive machine on site.",
  "Open the Fleet panel to dispatch parked machines back to work.",
  "Trucks back into the loading bay one at a time. Give them room.",
  "The prep plant pays on clean coal. Watch the dump hopper level.",
  "Pause any time with the pause button, Esc or Start.",
];
const yieldFrame = () => new Promise((r) => setTimeout(r, 30));

export function App() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [gpu, setGpu] = useState<GpuCheck | null>(null);
  const [forceWebGL, setForceWebGL] = useState(() => new URLSearchParams(location.search).get("renderer") === "webgl");
  const [error, setError] = useState("");
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [ctl, setCtl] = useState<GameController | null>(null);
  const [load, setLoad] = useState({ p: 0, label: "" });
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]!);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const started = useRef(false);

  useEffect(() => {
    installNav();
  }, []);
  useEffect(() => setUiSounds(settings.uiSounds), [settings.uiSounds]);

  useEffect(() => {
    void checkWebGPU().then((r) => {
      setGpu(r);
      setPhase(r.ok || new URLSearchParams(location.search).get("renderer") === "webgl" ? "intro" : "compat");
    });
  }, []);

  const start = async (useSave: boolean) => {
    if (started.current) return;
    started.current = true;
    setPhase("loading");
    try {
      setLoad({ p: 0.1, label: "Starting the graphics engine" });
      await yieldFrame();
      const canvas = canvasRef.current!;
      const renderer = await createRenderer(canvas, forceWebGL || !gpu?.ok);
      setLoad({ p: 0.35, label: "Surveying the property" });
      await yieldFrame();
      const world = new World();
      setLoad({ p: 0.7, label: "Fuelling the fleet" });
      await yieldFrame();
      const c = new GameController(canvas, renderer, world, settings);
      if (useSave) {
        setLoad({ p: 0.9, label: "Reading the shift log" });
        await yieldFrame();
        c.load();
      }
      setLoad({ p: 1, label: "Shift start" });
      await yieldFrame();
      (window as unknown as { __game: GameController }).__game = c;
      setCtl(c);
      setPhase("play");
    } catch (e) {
      started.current = false;
      setError((e as Error).message);
      setPhase("error");
    }
  };

  useEffect(() => () => ctl?.dispose(), [ctl]);

  return (
    <div className="app">
      <div className="viewport">
        <canvas ref={canvasRef} className="gl" />
      </div>
      {phase === "play" && ctl && <Hud ctl={ctl} settings={settings} setSettings={setSettings} />}
      {phase === "checking" && <StatusScreen title="Checking graphics" progress={0.05}><p className="dim">Testing for WebGPU support…</p></StatusScreen>}
      {phase === "loading" && <StatusScreen title={load.label} progress={load.p} tip={tip} />}
      {phase === "compat" && gpu && (
        <StatusScreen title="WebGPU not available">
          <p>Coal Operations is built for WebGPU. {gpu.reason}</p>
          <p className="dim">Try a recent Chrome, Edge or Safari (iOS 26 / macOS 26) with hardware acceleration on. You can continue in a reduced <b>WebGL 2 compatibility mode</b>; it renders the same world through the same pipeline but is slower and not a supported target.</p>
          <button className="btn primary" data-nav data-autofocus onClick={() => { setForceWebGL(true); setPhase("intro"); }}>Continue in compatibility mode</button>
        </StatusScreen>
      )}
      {phase === "intro" && (
        <TitleScreen
          saveKey={SAVE_KEY}
          onStart={(s) => void start(s)}
          settings={settings}
          setSettings={setSettings}
          rendererLabel={gpu?.ok && !forceWebGL ? `WebGPU ${gpu.adapterInfo ?? ""}`.trim() : "Compatibility mode (WebGL 2)"}
        />
      )}
      {phase === "error" && (
        <StatusScreen title="Could not start">
          <p>{error}</p>
          <button className="btn primary" data-nav data-autofocus onClick={() => location.reload()}>Reload</button>
        </StatusScreen>
      )}
    </div>
  );
}
