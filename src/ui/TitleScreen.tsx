import { useRef, useState, type ReactNode } from "react";
import type { Settings } from "../game/settings";
import { Hazard, Hints, MenuItem } from "./kit";
import { useNavLayer } from "./nav";
import { SettingsScreen } from "./Settings";

export const VERSION = "v2.0";

/** Animated industrial backdrop shared by the title, loading and error screens. Pure CSS/SVG. */
export function Backdrop({ dim = false }: { dim?: boolean }) {
  return (
    <div className={`backdrop ${dim ? "dim" : ""}`} aria-hidden="true">
      <div className="bd-sky" />
      <div className="bd-sun" />
      <svg className="bd-far" viewBox="0 0 1600 400" preserveAspectRatio="xMidYMax slice">
        <path d="M0 260 L120 230 L260 245 L380 200 L520 215 L640 170 L780 190 L900 160 L1040 185 L1180 150 L1320 175 L1460 140 L1600 165 L1600 400 L0 400Z" />
      </svg>
      <svg className="bd-mid" viewBox="0 0 1600 400" preserveAspectRatio="xMidYMax slice">
        {/* benched highwall, plant tower + conveyor, excavator */}
        <path d="M0 300 L180 300 L200 280 L360 280 L380 258 L560 258 L580 236 L760 236 L760 400 L0 400Z" />
        <path d="M1040 400 L1040 210 L1060 210 L1060 160 L1110 160 L1110 210 L1180 210 L1180 250 L1260 250 L1260 400Z" />
        <path d="M1060 172 L1420 300 L1428 292 L1068 162Z" />
        <path d="M1400 300 L1460 300 L1430 270Z" />
        <rect x="1078" y="176" width="10" height="10" className="bd-lamp" />
        <rect x="1130" y="222" width="8" height="8" className="bd-lamp" />
        <path d="M820 330 L940 330 L940 312 L900 312 L900 296 L860 296 L860 312 L820 312Z" />
        <path d="M900 300 L960 250 L1000 262 L1006 256 L962 238 L894 292Z" />
        <path d="M996 258 L1010 290 L1024 284 L1012 254Z" />
      </svg>
      <svg className="bd-near" viewBox="0 0 1600 400" preserveAspectRatio="xMidYMax slice">
        <path d="M0 350 Q300 320 620 340 T1200 336 T1600 330 L1600 400 L0 400Z" />
        <path d="M220 342 L250 342 L262 352 L330 352 L330 330 L290 330 L280 316 L240 316 L232 330 L220 330Z" />
        <circle cx="244" cy="356" r="9" />
        <circle cx="314" cy="356" r="9" />
      </svg>
      <div className="bd-dust">
        {Array.from({ length: 14 }, (_, i) => <i key={i} style={{ ["--d" as string]: i }} />)}
      </div>
      <div className="bd-grain" />
      <div className="bd-vignette" />
    </div>
  );
}

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <div className={`logo ${small ? "small" : ""}`}>
      <span className="logo-kicker">Family owned · Est. 1961</span>
      <h1>
        <span className="logo-coal">COAL</span>
        <span className="logo-ops">OPERATIONS</span>
      </h1>
      <Hazard />
    </div>
  );
}

const savedAt = (key: string): number | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const m = /"savedAt":(\d+)/.exec(raw);
    return m ? Number(m[1]) : 0;
  } catch {
    return null;
  }
};

const fmtSave = (t: number) =>
  t ? new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Saved game";

type Sub = "main" | "settings" | "story" | "confirm";

export function TitleScreen({ saveKey, onStart, settings, setSettings, rendererLabel }: { saveKey: string; onStart: (useSave: boolean) => void; settings: Settings; setSettings: (s: Settings) => void; rendererLabel: string }) {
  const [sub, setSub] = useState<Sub>("main");
  const [save] = useState(() => savedAt(saveKey));
  const has = save !== null;
  return (
    <div className="title">
      <Backdrop />
      {sub === "main" && (
        <TitleMain
          has={has}
          save={save}
          onContinue={() => onStart(true)}
          onNew={() => (has ? setSub("confirm") : onStart(false))}
          onSettings={() => setSub("settings")}
          onStory={() => setSub("story")}
          rendererLabel={rendererLabel}
        />
      )}
      {sub === "settings" && <SettingsScreen ctl={null} settings={settings} setSettings={setSettings} onBack={() => setSub("main")} />}
      {sub === "story" && <Story onBack={() => setSub("main")} />}
      {sub === "confirm" && (
        <Confirm
          title="Start a new operation?"
          body="Your saved mine will be overwritten the first time the new one saves."
          yes="Start over"
          onYes={() => onStart(false)}
          onNo={() => setSub("main")}
        />
      )}
    </div>
  );
}

function TitleMain({ has, save, onContinue, onNew, onSettings, onStory, rendererLabel }: { has: boolean; save: number | null; onContinue: () => void; onNew: () => void; onSettings: () => void; onStory: () => void; rendererLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useNavLayer(ref);
  let i = 0;
  return (
    <div className="title-main" ref={ref}>
      <Logo />
      <nav className="menu-list" aria-label="Main menu">
        {has && <MenuItem index={i++} autoFocus icon="play" label="Continue" sub={fmtSave(save ?? 0)} onClick={onContinue} />}
        <MenuItem index={i++} autoFocus={!has} icon="plus" label={has ? "New operation" : "Take over the mine"} sub={has ? "Start the inheritance again" : "Begin your grandfather's legacy"} onClick={onNew} />
        <MenuItem index={i++} icon="gear" label="Settings" onClick={onSettings} />
        <MenuItem index={i++} icon="info" label="The legacy" onClick={onStory} />
      </nav>
      <footer className="title-foot">
        <span>{rendererLabel}</span>
        <span>{VERSION}</span>
      </footer>
    </div>
  );
}

function Story({ onBack }: { onBack: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useNavLayer(ref, { onBack });
  return (
    <div className="screen story-screen" ref={ref}>
      <div className="plate story-plate">
        <small className="eyebrow">The legacy</small>
        <h2>Pop&rsquo;s mine</h2>
        <Hazard />
        <p className="story">
          Your grandfather gave his whole life to coal. He started with almost nothing and built a strip mine, a small drift mine, a prep plant and the roads between them, one good hire and one worn-out dozer at a time.
        </p>
        <p className="story">
          Now it&rsquo;s yours: the land, the mineral rights, the iron, the people and the debts. The shovel is already digging. Keep the trucks rolling, and keep his legacy alive.
        </p>
        <button className="btn primary" data-nav data-autofocus onClick={onBack}>Back</button>
      </div>
      <Hints items={["back"]} onBack={onBack} />
    </div>
  );
}

/** Modal yes/no. "No" is focused first so a stray press never destroys anything. */
export function Confirm({ title, body, yes, onYes, onNo }: { title: string; body: ReactNode; yes: string; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useNavLayer(ref, { onBack: onNo });
  return (
    <div className="modal" role="alertdialog" aria-label={title}>
      <div className="plate modal-plate" ref={ref}>
        <Hazard className="warn" />
        <h3>{title}</h3>
        <p>{body}</p>
        <div className="modal-btns">
          <button className="btn" data-nav data-autofocus onClick={onNo}>Cancel</button>
          <button className="btn danger" data-nav onClick={onYes}>{yes}</button>
        </div>
      </div>
    </div>
  );
}

/** Full-screen status card: compatibility notice, loading, errors. */
export function StatusScreen({ title, children, progress, tip }: { title: string; children?: ReactNode; progress?: number; tip?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useNavLayer(ref);
  return (
    <div className="title">
      <Backdrop dim />
      <div className="status" ref={ref}>
        <Logo small />
        <div className="plate status-plate">
          <h3>{title}</h3>
          {children}
          {progress !== undefined && (
            <div className="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)}>
              <u style={{ transform: `scaleX(${progress})` }} />
            </div>
          )}
          {tip && <p className="tip"><b>Tip</b> {tip}</p>}
        </div>
      </div>
    </div>
  );
}
