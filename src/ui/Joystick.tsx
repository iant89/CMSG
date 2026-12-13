import { useEffect, useRef, useState } from "react";
import { joy } from "../state/input";

type Axis = "lx" | "ly" | "rx" | "ry";

interface JoystickProps {
  id: string;
  axisX: Axis;
  axisY: Axis;
  label: string;
  ring?: string;
}

const MAX_RADIUS = 38;

// Zero-stick virtual joystick. Writes its axes into the shared input state.
export function Joystick({ id, axisX, axisY, label, ring }: JoystickProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const pointerId = useRef<number | null>(null);

  useEffect(() => {
    const update = (cx: number, cy: number) => {
      const pad = padRef.current;
      if (!pad) return;
      const r = pad.getBoundingClientRect();
      let dx = cx - (r.left + r.width / 2);
      let dy = cy - (r.top + r.height / 2);
      const dist = Math.hypot(dx, dy);
      if (dist > MAX_RADIUS) {
        dx = (dx / dist) * MAX_RADIUS;
        dy = (dy / dist) * MAX_RADIUS;
      }
      setOffset({ x: dx, y: dy });
      joy[axisX] = dx / MAX_RADIUS;
      joy[axisY] = -dy / MAX_RADIUS;
    };
    const reset = () => {
      pointerId.current = null;
      setOffset({ x: 0, y: 0 });
      joy[axisX] = 0;
      joy[axisY] = 0;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId === pointerId.current) update(e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId === pointerId.current) reset();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", reset);
    joyUpdaters.set(id, update);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", reset);
      joyUpdaters.delete(id);
    };
  }, [id, axisX, axisY]);

  return (
    <div className="joy-wrap">
      <div
        className={"joy-pad" + (ring ? " " + ring : "")}
        id={id}
        ref={padRef}
        onPointerDown={(e) => {
          e.stopPropagation();
          pointerId.current = e.pointerId;
          joyUpdaters.get(id)?.(e.clientX, e.clientY);
        }}
      >
        <div
          className="joy-knob"
          id={id === "joy-left" ? "knob-left" : "knob-right"}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
        />
      </div>
      <div className="joy-label" id={id + "-label"}>{label}</div>
    </div>
  );
}

const joyUpdaters = new Map<string, (cx: number, cy: number) => void>();
