import { useEffect, useRef } from "react";
import type { PointerEvent as RPE } from "react";
import type { GameController } from "../game/controller";
import { MATERIALS } from "../sim/materials";
import { LAYOUT } from "../sim/generate";

/** Top-down world map: surface material shaded by slope, roads, machines, player. */
export function MapView({ ctl }: { ctl: GameController }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Pan/zoom view in base-image pixels: (ox, oy) is the map point at the canvas centre.
  const view = useRef({ zoom: 1, ox: 144, oy: 144 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const S0 = 288;
  const clampView = () => {
    const v = view.current;
    v.zoom = Math.max(1, Math.min(12, v.zoom));
    const half = S0 / 2 / v.zoom;
    v.ox = Math.max(half, Math.min(S0 - half, v.ox));
    v.oy = Math.max(half, Math.min(S0 - half, v.oy));
  };
  const zoomAt = (factor: number, cx: number, cy: number) => {
    // cx, cy: canvas-buffer coordinates that must stay fixed under the cursor.
    const v = view.current;
    const mx = v.ox + (cx - S0 / 2) / v.zoom;
    const my = v.oy + (cy - S0 / 2) / v.zoom;
    v.zoom *= factor;
    clampView();
    v.ox = mx - (cx - S0 / 2) / v.zoom;
    v.oy = my - (cy - S0 / 2) / v.zoom;
    clampView();
  };
  const bufPos = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * S0, y: ((e.clientY - r.top) / r.height) * S0 };
  };
  const onDown = (e: RPE) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, bufPos(e));
    pinch.current = 0;
  };
  const onMove = (e: RPE) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = bufPos(e);
    pointers.current.set(e.pointerId, cur);
    const pts = [...pointers.current.values()];
    const v = view.current;
    if (pts.length >= 2) {
      const d = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      if (pinch.current > 0 && d > 0) zoomAt(d / pinch.current, (pts[0]!.x + pts[1]!.x) / 2, (pts[0]!.y + pts[1]!.y) / 2);
      pinch.current = d;
    } else {
      v.ox -= (cur.x - prev.x) / v.zoom;
      v.oy -= (cur.y - prev.y) / v.zoom;
      clampView();
    }
  };
  const onUp = (e: RPE) => {
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
  };
  useEffect(() => {
    const el = ref.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = bufPos(e);
      zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, p.x, p.y);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext("2d")!;
    const w = ctl.world;
    const t = w.terrain;
    const S = 288;
    canvas.width = canvas.height = S;
    const base = document.createElement("canvas");
    base.width = base.height = S;
    const bg = base.getContext("2d")!;
    const draw = () => {
      const img = bg.createImageData(S, S);
      for (let py = 0; py < S; py++)
        for (let px = 0; px < S; px++) {
          const x = ((px + 0.5) / S) * 2 * t.half - t.half;
          const z = ((py + 0.5) / S) * 2 * t.half - t.half;
          const i = t.nearestIndex(x, z);
          const c = MATERIALS[t.surfaceMaterial(i)]!.color;
          const h = t.heightAt(x, z);
          const shade = 0.78 + (h - t.heightAt(x - 2, z - 2)) * 0.18;
          const k = (py * S + px) * 4;
          const road = t.road[i];
          img.data[k] = (road ? 150 : (c >> 16) & 255) * shade;
          img.data[k + 1] = (road ? 148 : (c >> 8) & 255) * shade;
          img.data[k + 2] = (road ? 140 : c & 255) * shade;
          img.data[k + 3] = 255;
        }
      bg.putImageData(img, 0, 0);
    };
    draw();
    const toPx = (x: number, z: number): [number, number] => [((x + t.half) / (2 * t.half)) * S, ((z + t.half) / (2 * t.half)) * S];
    const redraw = setInterval(draw, 4000);
    const loop = setInterval(() => {
      const vw = view.current;
      const k = vw.zoom;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = "#0b0d0f";
      g.fillRect(0, 0, S, S);
      g.setTransform(k, 0, 0, k, S / 2 - vw.ox * k, S / 2 - vw.oy * k);
      g.imageSmoothingEnabled = false;
      g.drawImage(base, 0, 0);
      g.lineWidth = 1 / k;
      for (const e of w.roads.edges) {
        g.strokeStyle = e.blocked ? "#ff3b30" : "rgba(255,255,255,0.0)";
        if (!e.blocked) continue;
        g.beginPath();
        e.pts.forEach((p, i) => {
          const [x, y] = toPx(p.x, p.z);
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        });
        g.stroke();
      }
      for (const n of w.roads.nodes.values()) {
        const [x, y] = toPx(n.x, n.z);
        g.fillStyle = "#ffffff";
        g.fillRect(x - 2 / k, y - 2 / k, 4 / k, 4 / k);
        g.font = `${9 / k}px sans-serif`;
        g.fillStyle = "#fff";
        if (n.kind !== "junction") g.fillText(n.kind.toUpperCase(), x + 4 / k, y - 3 / k);
      }
      const [px0, py0] = toPx(LAYOUT.pitCenter.x, LAYOUT.pitCenter.z);
      g.fillStyle = "#fff";
      g.fillText("STRIP PIT", px0 - 22 / k, py0 - 30 / k);
      for (const v of w.vehicles) {
        const [x, y] = toPx(v.x, v.z);
        g.fillStyle = v.mode === "player" ? "#31ff7a" : v.mode === "auto" ? "#ffb400" : "#cfd5db";
        g.beginPath();
        g.arc(x, y, (v.spec.hauler || v.spec.code === "EX-350" ? 3.5 : 2.5) / k, 0, 7);
        g.fill();
      }
      const [x, y] = toPx(w.player.x, w.player.z);
      g.save();
      g.translate(x, y);
      g.rotate(-w.player.yaw + Math.PI);
      g.scale(1 / k, 1 / k);
      g.fillStyle = "#31ff7a";
      g.beginPath();
      g.moveTo(0, -6);
      g.lineTo(4, 5);
      g.lineTo(-4, 5);
      g.closePath();
      g.fill();
      g.restore();
      g.setTransform(1, 0, 0, 1, 0, 0);
    }, 100);
    return () => {
      clearInterval(redraw);
      clearInterval(loop);
    };
  }, [ctl]);
  const centreOnPlayer = () => {
    const t = ctl.world.terrain;
    const p = ctl.world.player;
    view.current.ox = ((p.x + t.half) / (2 * t.half)) * S0;
    view.current.oy = ((p.z + t.half) / (2 * t.half)) * S0;
    if (view.current.zoom < 3) view.current.zoom = 3;
    clampView();
  };
  return (
    <div className="mapwrap">
      <canvas
        ref={ref}
        className="mapcanvas"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={() => {
          view.current = { zoom: 1, ox: S0 / 2, oy: S0 / 2 };
        }}
      />
      <div className="mapbtns">
        <button onClick={() => zoomAt(1.5, S0 / 2, S0 / 2)} aria-label="Zoom in">+</button>
        <button onClick={() => zoomAt(1 / 1.5, S0 / 2, S0 / 2)} aria-label="Zoom out">−</button>
        <button onClick={centreOnPlayer} aria-label="Centre on player">◎</button>
        <button onClick={() => (view.current = { zoom: 1, ox: S0 / 2, oy: S0 / 2 })} aria-label="Reset map">⟲</button>
      </div>
    </div>
  );
}
