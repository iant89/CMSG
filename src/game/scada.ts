import { TERRAIN_SIZE, SEG, VERTS, coalSeamMap, gravelMap, wearMap } from "./terrain";
import { crusher } from "./environment";
import { dropZones } from "./environment";
import { units } from "./fleet";
import { world } from "./state";

// 11. 2D SCADA tactical map, drawn when the map modal opens.

export function drawMap(): void {
  const mc = document.getElementById("map-canvas") as HTMLCanvasElement | null;
  if (!mc) return;
  const ctx = mc.getContext("2d")!;
  const W = mc.width, H = mc.height;
  ctx.fillStyle = "#121a21";
  ctx.fillRect(0, 0, W, H);

  const step = 4;
  for (let iz = 0; iz < SEG; iz += step) {
    for (let ix = 0; ix < SEG; ix += step) {
      const idx = iz * VERTS + ix;
      const px = (ix / SEG) * W;
      const py = (iz / SEG) * H;
      const sz = (step / SEG) * W + 1;
      if (wearMap[idx] > 0.18) {
        ctx.fillStyle = wearMap[idx] > 0.55 ? "rgba(239,68,68,0.75)" : "rgba(245,158,11,0.6)";
      } else if (gravelMap[idx] > 0.35) {
        ctx.fillStyle = "rgba(180,190,200,0.45)";
      } else if (coalSeamMap[idx] > 0.2) {
        ctx.fillStyle = "rgba(30,35,45,0.85)";
      } else {
        ctx.fillStyle = "rgba(45,75,48,0.45)";
      }
      ctx.fillRect(px, py, sz, sz);
    }
  }
  const toMap = (x: number, z: number): [number, number] => [
    ((x + TERRAIN_SIZE / 2) / TERRAIN_SIZE) * W,
    ((z + TERRAIN_SIZE / 2) / TERRAIN_SIZE) * H
  ];

  // Drop zones.
  for (const dz of dropZones) {
    const [mx, my] = toMap(dz.x, dz.z);
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mx, my, 10, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Crusher.
  const [cx, cy] = toMap(crusher.x, crusher.z);
  ctx.fillStyle = "#a855f7";
  ctx.fillRect(cx - 6, cy - 6, 12, 12);
  ctx.fillStyle = "#e9d5ff";
  ctx.font = "bold 10px sans-serif";
  ctx.fillText("CRUSHER-01", cx + 8, cy + 4);

  // Units.
  units.forEach((u, i) => {
    const [ux, uy] = toMap(u.root.position.x, u.root.position.z);
    const active = i === world.activeIdx;
    ctx.fillStyle = active ? "#f5a623" : "#38bdf8";
    ctx.beginPath();
    ctx.arc(ux, uy, active ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 9px sans-serif";
    ctx.fillText(u.code, ux + 6, uy + 3);
  });
}
