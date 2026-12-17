import { useEffect, useState, type ReactNode } from "react";
import { sfx } from "./sfx";
import { lastInput, onInputKind } from "./nav";

/* ---------- Icons (inline SVG, stroke = currentColor) ---------- */
const P: Record<string, ReactNode> = {
  pick: <><path d="M4 7c5-4 11-4 16 0" /><path d="M12 5v15" /></>,
  truck: <><path d="M2 15V8h10l3 3h5v4" /><path d="M2 11h10" /><circle cx="6" cy="17" r="2" /><circle cx="17" cy="17" r="2" /></>,
  map: <><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" /><path d="M9 4v14M15 6v14" /></>,
  pause: <><path d="M8 5v14M16 5v14" /></>,
  gear: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
  site: <><path d="M3 20h18" /><path d="M5 20V10l4-3v13M9 12h6v8M15 9l4 2v9" /></>,
  close: <><path d="M6 6l12 12M18 6L6 18" /></>,
  play: <path d="M7 4l12 8-12 8z" />,
  save: <><path d="M5 3h11l3 3v15H5z" /><path d="M8 3v6h8V3M8 21v-7h8v7" /></>,
  load: <><path d="M4 12a8 8 0 1 0 3-6.2" /><path d="M4 4v5h5" /></>,
  exit: <><path d="M14 4h5v16h-5" /><path d="M10 8l-4 4 4 4M6 12h10" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" /></>,
  moon: <path d="M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z" />,
  cloud: <path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7z" />,
  rain: <><path d="M7 15h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 8a3.5 3.5 0 0 0 1 7z" /><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3" /></>,
  snow: <><path d="M12 3v18M4 7.5l16 9M20 7.5l-16 9" /></>,
  fuel: <><path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h14M15 9h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8l-3-3" /><path d="M7 7h6v4H7z" /></>,
  wrench: <path d="M14.5 5.5a4 4 0 0 0 4.9 4.9L21 12l-9 9-4-4 9-9-1.5-1.6zM3 21l5-5" />,
  chev: <path d="M9 5l7 7-7 7" />,
  left: <path d="M15 5l-7 7 7 7" />,
};
export function Icon({ name, size = 22 }: { name: keyof typeof P | string; size?: number }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}

export const weatherIcon = (label: string, night: boolean) => {
  const l = label.toLowerCase();
  if (l.includes("snow") || l.includes("sleet")) return "snow";
  if (l.includes("rain") || l.includes("storm") || l.includes("drizzle") || l.includes("shower")) return "rain";
  if (l.includes("cloud") || l.includes("overcast") || l.includes("fog")) return "cloud";
  return night ? "moon" : "sun";
};

/* ---------- Menu item (title / pause lists) ---------- */
export function MenuItem({ label, sub, icon, onClick, autoFocus, danger, disabled, index }: { label: string; sub?: string; icon?: string; onClick: () => void; autoFocus?: boolean; danger?: boolean; disabled?: boolean; index?: number }) {
  return (
    <button
      className={`mi ${danger ? "danger" : ""}`}
      data-nav
      data-autofocus={autoFocus || undefined}
      disabled={disabled}
      onClick={() => {
        sfx.select();
        onClick();
      }}
      onMouseEnter={(e) => lastInput === "mouse" && e.currentTarget.focus({ preventScroll: true })}
      style={index !== undefined ? ({ ["--i" as string]: index } as React.CSSProperties) : undefined}
    >
      <span className="mi-bar" />
      {icon && <Icon name={icon} size={20} />}
      <span className="mi-text">
        <b>{label}</b>
        {sub && <small>{sub}</small>}
      </span>
      <span className="mi-chev"><Icon name="chev" size={18} /></span>
    </button>
  );
}

/* ---------- Option rows (settings) ---------- */
interface RowProps {
  label: string;
  desc: string;
  onFocusDesc?: (d: string) => void;
  autoFocus?: boolean;
}

/** ◀ value ▶ selector. Left/right (keys, d-pad) cycle; tapping the arrows does the same. */
export function Selector<T extends string | number>({ label, desc, onFocusDesc, value, options, onChange, autoFocus }: RowProps & { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  const i = Math.max(0, options.findIndex((o) => o.v === value));
  const step = (d: number) => {
    const n = (i + d + options.length) % options.length;
    sfx.toggle();
    onChange(options[n]!.v);
  };
  return (
    <div
      className="opt"
      data-nav
      data-lr
      tabIndex={0}
      data-autofocus={autoFocus || undefined}
      role="group"
      aria-label={label}
      onFocus={() => onFocusDesc?.(desc)}
      onPointerDown={() => onFocusDesc?.(desc)}
      onMouseEnter={() => onFocusDesc?.(desc)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") (e.preventDefault(), step(-1));
        else if (e.key === "ArrowRight" || e.key === "Enter") (e.preventDefault(), step(1));
      }}
    >
      <span className="opt-label">{label}</span>
      <span className="sel">
        <button tabIndex={-1} aria-label={`Previous ${label}`} onClick={() => step(-1)}><Icon name="left" size={16} /></button>
        <span className="sel-val">
          <b key={String(value)}>{options[i]?.label}</b>
          <span className="pips">{options.map((o, k) => <i key={String(o.v)} className={k === i ? "on" : ""} />)}</span>
        </span>
        <button tabIndex={-1} aria-label={`Next ${label}`} onClick={() => step(1)}><Icon name="chev" size={16} /></button>
      </span>
    </div>
  );
}

export function Toggle({ label, desc, onFocusDesc, value, onChange, autoFocus }: RowProps & { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      className="opt"
      data-nav
      data-lr
      data-autofocus={autoFocus || undefined}
      role="switch"
      aria-checked={value}
      onFocus={() => onFocusDesc?.(desc)}
      onPointerDown={() => onFocusDesc?.(desc)}
      onMouseEnter={() => onFocusDesc?.(desc)}
      onClick={() => {
        sfx.toggle();
        onChange(!value);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          if ((e.key === "ArrowRight") !== value) {
            sfx.toggle();
            onChange(e.key === "ArrowRight");
          }
        }
      }}
    >
      <span className="opt-label">{label}</span>
      <span className={`sw ${value ? "on" : ""}`}>
        <span>OFF</span>
        <span>ON</span>
        <i />
      </span>
    </button>
  );
}

export function Slider({ label, desc, onFocusDesc, value, min, max, step, onChange, fmt }: RowProps & { value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt: (v: number) => string }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="opt slider" data-lr onMouseEnter={() => onFocusDesc?.(desc)} onPointerDown={() => onFocusDesc?.(desc)}>
      <span className="opt-label">{label}</span>
      <span className="sl">
        <input
          type="range"
          data-nav
          min={min}
          max={max}
          step={step}
          value={value}
          style={{ ["--p" as string]: `${pct}%` }}
          onFocus={() => onFocusDesc?.(desc)}
          onKeyDown={(e) => {
            // Gamepad d-pad arrives as synthetic key events, which a native range ignores.
            if (e.nativeEvent.isTrusted || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
            const n = Math.max(min, Math.min(max, value + (e.key === "ArrowRight" ? step : -step)));
            sfx.move();
            onChange(Math.round(n / step) * step);
          }}
          onChange={(e) => {
            sfx.move();
            onChange(Number(e.target.value));
          }}
        />
        <b>{fmt(value)}</b>
      </span>
    </label>
  );
}

/* ---------- Button hints (console style) ---------- */
function useInputKind() {
  const [k, setK] = useState(lastInput);
  useEffect(() => onInputKind(() => setK(lastInput)), []);
  return k;
}

const GLYPH: Record<string, { pad: string; keys: string }> = {
  select: { pad: "A", keys: "Enter" },
  back: { pad: "B", keys: "Esc" },
  tabs: { pad: "LB/RB", keys: "[ ]" },
  move: { pad: "✥", keys: "↑↓" },
  adjust: { pad: "◀▶", keys: "←→" },
};

/** Bottom hint bar for keyboard and controller players. */
export function Hints({ items, onBack }: { items: (keyof typeof GLYPH | [keyof typeof GLYPH, string])[]; onBack?: () => void }) {
  const kind = useInputKind();
  // Touch and mouse players get on-screen back/close buttons instead of glyph hints.
  if (kind === "touch" || kind === "mouse") return null;
  return (
    <div className="hints">
      {items.map((it) => {
        const [k, label] = Array.isArray(it) ? it : [it, it[0]!.toUpperCase() + it.slice(1)];
        const g = GLYPH[k]!;
        return (
          <span key={k} className="hint" onClick={k === "back" ? onBack : undefined}>
            <kbd className={kind === "pad" ? `pad pad-${g.pad}` : ""}>{kind === "pad" ? g.pad : g.keys}</kbd>
            {label}
          </span>
        );
      })}
    </div>
  );
}

/** Thin hazard stripe used as an accent. */
export const Hazard = ({ className = "" }: { className?: string }) => <div className={`hazard ${className}`} aria-hidden="true" />;
