import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { setState, type ActionButton } from "../state/store";
import { cam, world } from "./state";
import { scene, sunLight } from "./renderer";
import { getTerrainHeight, modifyTerrain } from "./terrain";
import { alignEquipmentToTerrain } from "./terrainAdherence";
import { crusher, dropZones, pallets } from "./environment";
import { economy, findHt60, units } from "./fleet";
import { spawnParticles } from "./particles";
import type { Dt20, Ss75, Th120, Unit } from "./types";

// 9. Gameplay actions: unit selection, modes, loading, delivery, HUD labels and the GLB loader.

let toastTimer: number | undefined;

export function showToast(msg: string): void {
  setState({ toast: msg, toastVisible: true });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => setState({ toastVisible: false }), 2600);
}

export function selectUnit(idx: number): void {
  world.activeIdx = (idx + units.length) % units.length;
  const u = units[world.activeIdx];
  setState({ activeIndex: world.activeIdx, activeName: u.name.toUpperCase() });
  updateActionBar();
  showToast("Active: " + u.name);
}

function activeUnit(): Unit {
  return units[world.activeIdx];
}

// Rebuilds the bottom action bar and joystick labels for the active unit.
export function updateActionBar(): void {
  const u = activeUnit();
  const actions: ActionButton[] = [];
  const addBtn = (label: string, cls: string, onClick: () => void) => actions.push({ label, cls, onClick });
  let joyLeft = "";
  let joyRight = "";

  switch (u.code) {
    case "EX-350":
      addBtn(u.mode === "BOOM" ? "MODE: BOOM / DIG [M]" : "MODE: DRIVE TRACKS [M]",
        u.mode === "BOOM" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
      addBtn("DIG / DUMP [SPACE]", "primary", () => primaryAction(u));
      joyLeft = u.mode === "BOOM" ? "SWING / STICK (WASD)" : "TRACK DRIVE (WASD)";
      joyRight = u.mode === "BOOM" ? "BOOM / BUCKET (IJKL)" : "BOOM LIFT (IJKL)";
      break;
    case "BH-420":
      addBtn(u.mode === "REAR" ? "MODE: REAR BOOM [M]" : "MODE: FRONT LOADER [M]",
        u.mode === "REAR" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
      addBtn("DIG / DUMP [SPACE]", "primary", () => primaryAction(u));
      joyLeft = u.mode === "REAR" ? "REAR SWING/BOOM" : "DRIVE / STEER";
      joyRight = u.mode === "REAR" ? "REAR STICK/BUCKET" : "FRONT ARM / CURL";
      break;
    case "TH-120":
      addBtn(u.mode === "BOOM" ? "MODE: TELE BOOM [M]" : "MODE: DRIVE [M]",
        u.mode === "BOOM" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
      addBtn(u.carriedPallet ? "DROP PALLET [F]" : "FORK GRAB [F]", "primary", () => toggleForkPallet(u));
      joyLeft = "DRIVE / STEER (WASD)";
      joyRight = u.mode === "BOOM" ? "BOOM LIFT / EXTEND" : "CAMERA ORBIT";
      break;
    case "MT-450":
      addBtn(u.mode === "CRANE" ? "MODE: CRANE [M]" : "MODE: DRIVE [M]",
        u.mode === "CRANE" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
      addBtn("REPAIR / OVERHAUL [R]", "primary", () => serviceNearby(u, true));
      joyLeft = u.mode === "CRANE" ? "CRANE SLEW / MAIN" : "DRIVE / STEER";
      joyRight = u.mode === "CRANE" ? "JIB / OUTRIGGERS" : "CAMERA ORBIT";
      break;
    case "SS-75":
      addBtn(u.mode === "FORKS" ? "ATTACH: FORKS [M]" : "ATTACH: BUCKET [M]",
        u.mode === "FORKS" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
      addBtn(u.mode === "FORKS" ? (u.carriedPallet ? "DROP PALLET [F]" : "FORK GRAB [F]") : "SCOOP / DUMP [SPACE]",
        "primary", () => (u.mode === "FORKS" ? toggleForkPallet(u) : primaryAction(u)));
      joyLeft = "SKID DRIVE (WASD)";
      joyRight = "ARM LIFT / TILT";
      break;
    case "HT-60":
      addBtn("RAISE / LOWER BED [SPACE]", "primary", () => primaryAction(u));
      addBtn(u.autoHaul ? "AUTO HAUL: ON [H]" : "AUTO HAUL: OFF [H]", u.autoHaul ? "mode-amber" : "", () => {
        u.autoHaul = !u.autoHaul;
        showToast(u.autoHaul ? "HT-60 Autonomous Haul Loop ENGAGED" : "HT-60 Manual Control");
        updateActionBar();
      });
      joyLeft = "DRIVE / STEER (WASD)";
      joyRight = "BED HOIST (I/K)";
      break;
    case "DT-20":
      addBtn("LOAD AT CRUSHER [L]", "mode-cyan", () => loadAtCrusher(u));
      addBtn(u.spreading ? "SPREADING GRAVEL [G]" : "SPREAD GRAVEL [G]", u.spreading ? "mode-amber" : "primary", () => toggleSpreadGravel(u));
      addBtn("BED [SPACE]", "", () => primaryAction(u));
      joyLeft = "DRIVE / STEER (WASD)";
      joyRight = "BED HOIST (I/K)";
      break;
    case "MG-160":
      addBtn(u.grading ? "BLADE: GRADING [SPACE]" : "BLADE: RAISED [SPACE]", u.grading ? "mode-amber" : "primary", () => primaryAction(u));
      joyLeft = "DRIVE / STEER (WASD)";
      joyRight = "BLADE HEIGHT / ANGLE";
      break;
    case "DZ-8":
      addBtn(u.bladeCutting ? "BLADE: CUTTING [SPACE]" : "BLADE: FLOAT [SPACE]", u.bladeCutting ? "mode-amber" : "primary", () => primaryAction(u));
      joyLeft = "TRACK DRIVE (WASD)";
      joyRight = "BLADE LIFT / TILT";
      break;
    case "WL-980":
      addBtn("SCOOP / DUMP [SPACE]", "primary", () => primaryAction(u));
      joyLeft = "DRIVE / STEER (WASD)";
      joyRight = "LOADER ARM / CURL";
      break;
    case "LT-500":
      addBtn("REFUEL & LUBE NEARBY [R]", "primary", () => serviceNearby(u, false));
      joyLeft = "DRIVE / STEER (WASD)";
      joyRight = "CAMERA ORBIT";
      break;
    default:
      addBtn("ENTER NEAREST UNIT [SPACE]", "mode-amber", () => enterNearestFromWalk());
      joyLeft = "WALK / STRAFE (WASD)";
      joyRight = "LOOK / ORBIT";
  }

  setState({ actions, joyLeftLabel: joyLeft, joyRightLabel: joyRight });
}

export function toggleUnitMode(u: Unit): void {
  if (u.code === "EX-350") u.mode = u.mode === "BOOM" ? "DRIVE" : "BOOM";
  else if (u.code === "BH-420") u.mode = u.mode === "REAR" ? "FRONT" : "REAR";
  else if (u.code === "TH-120") u.mode = u.mode === "BOOM" ? "DRIVE" : "BOOM";
  else if (u.code === "MT-450") u.mode = u.mode === "CRANE" ? "DRIVE" : "CRANE";
  else if (u.code === "SS-75") {
    if (u.carriedPallet) {
      showToast("Drop pallet before switching attachments");
      return;
    }
    u.mode = u.mode === "FORKS" ? "BUCKET" : "FORKS";
    u.parts.bucket.visible = u.mode === "BUCKET";
    u.parts.forks.visible = u.mode === "FORKS";
  }
  showToast(u.code + " Mode: " + u.mode);
  updateActionBar();
}

export function primaryAction(u: Unit): void {
  if (u.code === "EX-350") {
    const wp = new THREE.Vector3();
    u.parts.bucketTip.getWorldPosition(wp);
    if (u.payload < u.capacity * 0.7) {
      const y = modifyTerrain(wp.x, wp.z, 2.8, -0.35, "dig");
      u.payload = Math.min(u.capacity, u.payload + Math.max(1.5, y * 4));
      showToast("EX-350 Scooped " + u.payload.toFixed(1) + "t");
    } else {
      // Check for a nearby HT-60, otherwise dump to the ground.
      const ht = findHt60();
      if (ht && ht.root.position.distanceTo(wp) < 8.5) {
        ht.payload = Math.min(ht.capacity, ht.payload + u.payload);
        ht.parts.loadMesh.visible = ht.payload > 1;
        showToast("Loaded HT-60 (" + ht.payload.toFixed(0) + "t / 60t)");
      } else {
        modifyTerrain(wp.x, wp.z, 2.4, 0.25, "dig");
        showToast("EX-350 Dumped Spoil");
      }
      u.payload = 0;
    }
  } else if (u.code === "WL-980") {
    const p = u.root.position;
    const fx = p.x + Math.sin(u.root.rotation.y) * 4.2;
    const fz = p.z + Math.cos(u.root.rotation.y) * 4.2;
    if (u.payload < 4) {
      modifyTerrain(fx, fz, 2.6, -0.25, "dig");
      u.payload = 10;
      u.parts.loadMesh.visible = true;
      showToast("WL-980 Bucket Loaded (10t Overburden/Coal)");
    } else {
      if (Math.hypot(fx - crusher.x, fz - crusher.z) < 9.5) {
        crusher.overburden += u.payload;
        showToast("Fed " + u.payload + "t into CRUSHER-01!");
      } else {
        const ht = findHt60();
        if (ht && Math.hypot(fx - ht.root.position.x, fz - ht.root.position.z) < 8) {
          ht.payload = Math.min(ht.capacity, ht.payload + u.payload);
          ht.parts.loadMesh.visible = true;
          showToast("Loaded HT-60 (" + ht.payload.toFixed(0) + "t)");
        } else {
          modifyTerrain(fx, fz, 2.4, 0.22, "dig");
          showToast("WL-980 Dumped Load");
        }
      }
      u.payload = 0;
      u.parts.loadMesh.visible = false;
    }
  } else if (u.code === "HT-60") {
    u.bedRaised = !u.bedRaised;
    if (u.bedRaised && u.payload > 0) {
      if (Math.hypot(u.root.position.x + 56, u.root.position.z - 40) < 22) {
        const earn = Math.round(u.payload * 95);
        economy.totalCoal += u.payload;
        economy.cash += earn;
        showToast("Prep Plant Delivery: +" + u.payload.toFixed(0) + "t Coal (+$" + earn + ")");
      } else {
        showToast("HT-60 Dumped " + u.payload.toFixed(0) + "t");
      }
      u.payload = 0;
      u.parts.loadMesh.visible = false;
    }
  } else if (u.code === "DT-20") {
    u.bedTarget = u.bedTarget > 0.2 ? 0 : 0.72;
    if (u.bedTarget === 0) u.spreading = false;
    updateActionBar();
  } else if (u.code === "MG-160") {
    u.grading = !u.grading;
    showToast(u.grading ? "GRADING ROAD — SMOOTHING RUTS" : "Grader Moldboard Raised");
    updateActionBar();
  } else if (u.code === "DZ-8") {
    u.bladeCutting = !u.bladeCutting;
    showToast(u.bladeCutting ? "DZ-8 Blade Cutting Engaged" : "DZ-8 Blade Float");
    updateActionBar();
  } else if (u.code === "SS-75" || u.code === "BH-420") {
    const p = u.root.position;
    const fx = p.x + Math.sin(u.root.rotation.y) * 2.6;
    const fz = p.z + Math.cos(u.root.rotation.y) * 2.6;
    modifyTerrain(fx, fz, 1.8, -0.18, "dig");
    showToast(u.code + " Excavated");
  }
}

export function toggleForkPallet(u: Ss75 | Th120 | Unit): void {
  if (u.code !== "SS-75" && u.code !== "TH-120") return;
  const tip = new THREE.Vector3();
  u.parts.forkTip.getWorldPosition(tip);
  if (u.carriedPallet) {
    const pal = u.carriedPallet;
    u.carriedPallet = null;
    pal.carriedBy = null;
    pal.mesh.position.set(tip.x, getTerrainHeight(tip.x, tip.z), tip.z);
    for (const dz of dropZones) {
      if (!pal.delivered && Math.hypot(tip.x - dz.x, tip.z - dz.z) < dz.r) {
        pal.delivered = true;
        economy.cash += 1500;
        showToast("Delivered " + pal.name + " to " + dz.name + " (+$1,500)");
        updateActionBar();
        return;
      }
    }
    showToast("Dropped " + pal.name);
    updateActionBar();
  } else {
    let best: (typeof pallets)[number] | null = null;
    let bestD = 3.2;
    for (const pal of pallets) {
      if (pal.carriedBy) continue;
      const d = pal.mesh.position.distanceTo(tip);
      if (d < bestD) {
        bestD = d;
        best = pal;
      }
    }
    if (best) {
      u.carriedPallet = best;
      best.carriedBy = u;
      showToast("Picked up " + best.name);
      updateActionBar();
    } else {
      showToast("Move forks closer to a supply pallet");
    }
  }
}

export function loadAtCrusher(u: Dt20): void {
  if (Math.hypot(u.root.position.x - crusher.x, u.root.position.z - crusher.z) > 15) {
    showToast("Drive within 15m of CRUSHER-01 to load gravel");
    return;
  }
  const take = Math.min(u.capacity - u.payload, crusher.gravelStock);
  if (take <= 0.1) {
    showToast("No gravel available or bed full");
    return;
  }
  u.payload += take;
  crusher.gravelStock -= take;
  u.parts.gravelMesh.visible = true;
  showToast("Loaded " + take.toFixed(1) + "t Crushed Gravel into DT-20");
}

export function toggleSpreadGravel(u: Dt20): void {
  if (u.payload <= 0.1) {
    showToast("Load gravel at CRUSHER-01 [L] first");
    return;
  }
  u.spreading = !u.spreading;
  u.bedTarget = u.spreading ? 0.42 : 0;
  showToast(u.spreading ? "DT-20 SPREADING ROAD GRAVEL" : "Gravel Spreader Stopped");
  updateActionBar();
}

export function serviceNearby(u: Unit, fullRepair: boolean): void {
  const names: string[] = [];
  for (const target of units) {
    if (target === u || target.isWalk) continue;
    if (target.root.position.distanceTo(u.root.position) <= 13) {
      target.fuel = 100;
      if (fullRepair) target.wear = 0;
      else target.wear = Math.max(0, target.wear - 35);
      names.push(target.code);
      spawnParticles(target.root.position.x, target.root.position.y + 1.5, target.root.position.z, 0xffd43b, 16);
    }
  }
  if (names.length) {
    showToast((fullRepair ? "Overhauled: " : "Serviced: ") + names.join(", "));
  } else {
    showToast("Park within 13m of a machine to " + (fullRepair ? "repair" : "refuel"));
  }
}

export function enterNearestFromWalk(): void {
  const w = activeUnit();
  let best = -1;
  let bestD = 9.0;
  units.forEach((u, i) => {
    if (u.isWalk) return;
    const d = u.root.position.distanceTo(w.root.position);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  if (best >= 0) selectUnit(best);
  else showToast("Walk closer to a machine to board");
}

export function unstuckActive(): void {
  const u = activeUnit();
  u.root.position.x += Math.sin(u.root.rotation.y + 1.2) * 1.6;
  u.root.position.z += Math.cos(u.root.rotation.y + 1.2) * 1.6;
  u.root.position.y = getTerrainHeight(u.root.position.x, u.root.position.z) + 0.15;
  alignEquipmentToTerrain(u, 1.0, true);
  showToast("Unstuck: " + u.code + " re-grounded");
}

export function cycleCamera(): void {
  cam.mode = cam.mode === "ORBIT" ? "CHASE" : cam.mode === "CHASE" ? "CAB" : "ORBIT";
  setState({ camLabel: "CAM: " + cam.mode + " [C]" });
}

const SUN_BY_WEATHER = { SUNNY: 0x88b4d8, RAIN: 0x4b5c6b };

export function toggleWeather(): void {
  world.weather = world.weather === "SUNNY" ? "RAIN" : "SUNNY";
  const sky = SUN_BY_WEATHER[world.weather];
  if (scene.background instanceof THREE.Color) scene.background.setHex(sky);
  if (scene.fog instanceof THREE.FogExp2) scene.fog.color.setHex(sky);
  sunLight.intensity = world.weather === "RAIN" ? 0.72 : 1.45;
  setState({ weatherLabel: world.weather === "RAIN" ? "RAINSTORM" : "SUNNY" });
  showToast(world.weather === "RAIN" ? "Rainstorm: Terrain ruts deepen faster!" : "Clear Appalachian Sky");
}

// Loads a user-supplied .GLB into a unit's visual slot, keeping its terrain adherence and controls.
export function loadGlb(idx: number, file: File): void {
  const url = URL.createObjectURL(file);
  new GLTFLoader().load(
    url,
    (gltf) => {
      const u = units[idx];
      while (u.root.children.length) u.root.remove(u.root.children[0]);
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const scale = 4.2 / Math.max(size.x, size.y, size.z, 0.1);
      model.scale.setScalar(scale);
      const box2 = new THREE.Box3().setFromObject(model);
      model.position.y -= box2.min.y;
      u.root.add(model);
      URL.revokeObjectURL(url);
      setState({ glbOpen: false });
      showToast("Loaded .GLB into " + u.code);
    },
    undefined,
    () => showToast("Failed to parse .GLB file")
  );
}

