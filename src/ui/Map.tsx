import { useEffect, useRef } from "react";
import type { GameController } from "../game/controller";
import { MATERIALS } from "../sim/materials";
import { LAYOUT } from "../sim/generate";

/** Top-down world map: surface material shaded by slope, roads, machines, player. */
export function MapView({ ctl }: { ctl: GameController }) {
  const ref = useRef<HTMLCanvasElement>(null);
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
      g.drawImage(base, 0, 0);
      g.lineWidth = 1;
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
        g.fillRect(x - 2, y - 2, 4, 4);
        g.font = "9px sans-serif";
        g.fillStyle = "#fff";
        if (n.kind !== "junction") g.fillText(n.kind.toUpperCase(), x + 4, y - 3);
      }
      const [px0, py0] = toPx(LAYOUT.pitCenter.x, LAYOUT.pitCenter.z);
      g.fillStyle = "#fff";
      g.fillText("STRIP PIT", px0 - 22, py0 - 30);
      for (const v of w.vehicles) {
        const [x, y] = toPx(v.x, v.z);
        g.fillStyle = v.mode === "player" ? "#31ff7a" : v.mode === "auto" ? "#ffb400" : "#cfd5db";
        g.beginPath();
        g.arc(x, y, v.spec.hauler || v.spec.code === "EX-350" ? 3.5 : 2.5, 0, 7);
        g.fill();
      }
      const [x, y] = toPx(w.player.x, w.player.z);
      g.save();
      g.translate(x, y);
      g.rotate(-w.player.yaw + Math.PI);
      g.fillStyle = "#31ff7a";
      g.beginPath();
      g.moveTo(0, -6);
      g.lineTo(4, 5);
      g.lineTo(-4, 5);
      g.closePath();
      g.fill();
      g.restore();
    }, 200);
    return () => {
      clearInterval(redraw);
      clearInterval(loop);
    };
  }, [ctl]);
  return <canvas ref={ref} className="mapcanvas" />;
}
