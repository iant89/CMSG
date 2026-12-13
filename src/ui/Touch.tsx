import { useRef, useState, type CSSProperties, type PointerEvent as RPE, type ReactNode } from "react";
import { touch } from "../input/input";

/** Virtual analogue stick. Writes into the shared touch input source. */
export function Stick({ target, label, size }: { target: "stickL" | "stickR"; label: string; size: number }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const id = useRef<number | null>(null);
  const move = (e: RPE) => {
    const r = base.current!.getBoundingClientRect();
    const R = r.width / 2;
    let dx = e.clientX - (r.left + R);
    let dy = e.clientY - (r.top + R);
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    setKnob({ x: dx, y: dy });
    const dead = 0.08;
    const nx = dx / R;
    const ny = -dy / R;
    touch[target].x = Math.abs(nx) < dead ? 0 : nx;
    touch[target].y = Math.abs(ny) < dead ? 0 : ny;
  };
  const end = () => {
    id.current = null;
    setKnob({ x: 0, y: 0 });
    touch[target].x = 0;
    touch[target].y = 0;
  };
  return (
    <div
      ref={base}
      className="stick"
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        id.current = e.pointerId;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => id.current === e.pointerId && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
      aria-label={label}
      role="slider"
    >
      <span className="stick-label">{label}</span>
      <div className="knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)`, width: size * 0.42, height: size * 0.42 }} />
    </div>
  );
}

/** Touch button. `hold` buttons stay on while pressed; others fire an edge event. */
export function TButton({ name, edge, children, size = 64, className = "", style }: { name: string; edge?: string; children: ReactNode; size?: number; className?: string; style?: CSSProperties }) {
  const [down, setDown] = useState(false);
  const set = (v: boolean) => {
    setDown(v);
    touch.buttons[name] = v;
    if (v && edge) touch.buttons[edge] = true;
  };
  return (
    <button
      className={`tbtn ${className} ${down ? "down" : ""}`}
      style={{ width: size, height: size, ...style }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}
