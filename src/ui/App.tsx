import { useEffect, useRef, useState } from "react";
import { GameController } from "../game/controller";
import { loadSettings, type Settings } from "../game/settings";
import { checkWebGPU, createRenderer, type GpuCheck } from "../render/gpu";
import { World } from "../sim/world";
import { SAVE_KEY } from "../sim/save";
import { Hud } from "./Hud";

type Phase = "checking" | "compat" | "intro" | "loading" | "play" | "error";

const hasSave = () => {
  try {
    return !!localStorage.getItem(SAVE_KEY);
  } catch {
    return false;
  }
};

export function App() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [gpu, setGpu] = useState<GpuCheck | null>(null);
  const [forceWebGL, setForceWebGL] = useState(() => new URLSearchParams(location.search).get("renderer") === "webgl");
  const [error, setError] = useState("");
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [ctl, setCtl] = useState<GameController | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const started = useRef(false);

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
      await new Promise((r) => setTimeout(r, 30));
      const canvas = canvasRef.current!;
      const renderer = await createRenderer(canvas, forceWebGL || !gpu?.ok);
      const world = new World();
      const c = new GameController(canvas, renderer, world, settings);
      if (useSave) c.load();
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
      {phase === "checking" && <Splash title="COAL OPERATIONS">Checking graphics capabilities…</Splash>}
      {phase === "loading" && <Splash title="COAL OPERATIONS">Surveying the property…</Splash>}
      {phase === "compat" && gpu && (
        <Splash title="WebGPU not available">
          <p>Coal Operations is built for WebGPU. {gpu.reason}</p>
          <p className="dim">Try a recent Chrome, Edge or Safari (iOS 26 / macOS 26) with hardware acceleration on. You can continue in a reduced <b>WebGL 2 compatibility mode</b>; it renders the same world through the same pipeline but is slower and not a supported target.</p>
          <button onClick={() => { setForceWebGL(true); setPhase("intro"); }}>Continue in compatibility mode</button>
        </Splash>
      )}
      {phase === "intro" && (
        <Splash title="COAL OPERATIONS">
          <p className="story">
            Your grandfather gave his whole life to coal. He started with almost nothing and built a strip mine, a small drift mine, a prep plant and the roads between them — one good hire and one worn-out dozer at a time.
          </p>
          <p className="story">
            Now it&rsquo;s yours: the land, the mineral rights, the iron, the people and the debts. The shovel is already digging. Keep the trucks rolling, and keep his legacy alive.
          </p>
          <div className="row">
            {hasSave() && <button onClick={() => void start(true)}>Continue</button>}
            <button className={hasSave() ? "ghost" : ""} onClick={() => void start(false)}>{hasSave() ? "New operation" : "Take over the mine"}</button>
          </div>
          <p className="dim">{gpu?.ok && !forceWebGL ? `WebGPU ready ${gpu.adapterInfo ?? ""}` : "Compatibility mode (WebGL 2)"}</p>
        </Splash>
      )}
      {phase === "error" && (
        <Splash title="Could not start">
          <p>{error}</p>
          <button onClick={() => location.reload()}>Reload</button>
        </Splash>
      )}
    </div>
  );
}

function Splash({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="splash">
      <div className="card">
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}
