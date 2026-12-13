"use strict";
// =========================================================================
// 9. UI, TOAST, ACTION BAR, FLEET DRAWER, SCADA MAP & .GLB LOADER
// =========================================================================
let activeIdx = 0;
let camMode = "ORBIT"; // ORBIT | CHASE | CAB
let weather = "SUNNY"; // SUNNY | RAIN
let camYaw = 0.65, camPitch = 0.36, camDist = 14.5;

const toastEl = document.getElementById("toast");
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

const unitStrip = document.getElementById("unit-strip");
const fleetGrid = document.getElementById("fleet-grid");
const glbTarget = document.getElementById("glb-target");
const actionBar = document.getElementById("action-bar");
const joyLeftLabel = document.getElementById("joy-left-label");
const joyRightLabel = document.getElementById("joy-right-label");

units.forEach((u, idx) => {
  const b = document.createElement("button");
  b.className = "hud-btn unit-pill";
  b.textContent = u.code;
  b.onclick = () => selectUnit(idx);
  unitStrip.appendChild(b);

  const opt = document.createElement("option");
  opt.value = idx;
  opt.textContent = u.code + " — " + u.name;
  glbTarget.appendChild(opt);
});

function renderFleetDrawer() {
  fleetGrid.innerHTML = "";
  units.forEach((u, idx) => {
    const card = document.createElement("button");
    card.className = "fleet-card" + (idx === activeIdx ? " active" : "");
    card.innerHTML = `<div class="fc-code">${u.code}</div><div class="fc-name">${u.name}</div><div class="fc-meta">${u.role}<br>Fuel ${Math.round(u.fuel)}% · Wear ${Math.round(u.wear)}%</div>`;
    card.onclick = () => {
      selectUnit(idx);
      document.getElementById("fleet-drawer").classList.remove("open");
    };
    fleetGrid.appendChild(card);
  });
}

function updateActionBar() {
  const u = units[activeIdx];
  actionBar.innerHTML = "";
  const addBtn = (label, cls, fn) => {
    const b = document.createElement("button");
    b.className = "act-btn " + cls;
    b.textContent = label;
    b.onclick = fn;
    actionBar.appendChild(b);
  };

  if (u.code === "EX-350") {
    addBtn(u.mode === "BOOM" ? "MODE: BOOM / DIG [M]" : "MODE: DRIVE TRACKS [M]",
      u.mode === "BOOM" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
    addBtn("DIG / DUMP [SPACE]", "primary", () => primaryAction(u));
    joyLeftLabel.textContent = u.mode === "BOOM" ? "SWING / STICK (WASD)" : "TRACK DRIVE (WASD)";
    joyRightLabel.textContent = u.mode === "BOOM" ? "BOOM / BUCKET (IJKL)" : "BOOM LIFT (IJKL)";
  } else if (u.code === "BH-420") {
    addBtn(u.mode === "REAR" ? "MODE: REAR BOOM [M]" : "MODE: FRONT LOADER [M]",
      u.mode === "REAR" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
    addBtn("DIG / DUMP [SPACE]", "primary", () => primaryAction(u));
    joyLeftLabel.textContent = u.mode === "REAR" ? "REAR SWING/BOOM" : "DRIVE / STEER";
    joyRightLabel.textContent = u.mode === "REAR" ? "REAR STICK/BUCKET" : "FRONT ARM / CURL";
  } else if (u.code === "TH-120") {
    addBtn(u.mode === "BOOM" ? "MODE: TELE BOOM [M]" : "MODE: DRIVE [M]",
      u.mode === "BOOM" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
    addBtn(u.carriedPallet ? "DROP PALLET [F]" : "FORK GRAB [F]", "primary", () => toggleForkPallet(u));
    joyLeftLabel.textContent = "DRIVE / STEER (WASD)";
    joyRightLabel.textContent = u.mode === "BOOM" ? "BOOM LIFT / EXTEND" : "CAMERA ORBIT";
  } else if (u.code === "MT-450") {
    addBtn(u.mode === "CRANE" ? "MODE: CRANE [M]" : "MODE: DRIVE [M]",
      u.mode === "CRANE" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
    addBtn("REPAIR / OVERHAUL [R]", "primary", () => serviceNearby(u, true));
    joyLeftLabel.textContent = u.mode === "CRANE" ? "CRANE SLEW / MAIN" : "DRIVE / STEER";
    joyRightLabel.textContent = u.mode === "CRANE" ? "JIB / OUTRIGGERS" : "CAMERA ORBIT";
  } else if (u.code === "SS-75") {
    addBtn(u.mode === "FORKS" ? "ATTACH: FORKS [M]" : "ATTACH: BUCKET [M]",
      u.mode === "FORKS" ? "mode-amber" : "mode-cyan", () => toggleUnitMode(u));
    addBtn(u.mode === "FORKS" ? (u.carriedPallet ? "DROP PALLET [F]" : "FORK GRAB [F]") : "SCOOP / DUMP [SPACE]",
      "primary", () => u.mode === "FORKS" ? toggleForkPallet(u) : primaryAction(u));
    joyLeftLabel.textContent = "SKID DRIVE (WASD)";
    joyRightLabel.textContent = "ARM LIFT / TILT";
  } else if (u.code === "HT-60") {
    addBtn("RAISE / LOWER BED [SPACE]", "primary", () => primaryAction(u));
    addBtn(u.autoHaul ? "AUTO HAUL: ON [H]" : "AUTO HAUL: OFF [H]", u.autoHaul ? "mode-amber" : "", () => {
      u.autoHaul = !u.autoHaul;
      showToast(u.autoHaul ? "HT-60 Autonomous Haul Loop ENGAGED" : "HT-60 Manual Control");
      updateActionBar();
    });
    joyLeftLabel.textContent = "DRIVE / STEER (WASD)";
    joyRightLabel.textContent = "BED HOIST (I/K)";
  } else if (u.code === "DT-20") {
    addBtn("LOAD AT CRUSHER [L]", "mode-cyan", () => loadAtCrusher(u));
    addBtn(u.spreading ? "SPREADING GRAVEL [G]" : "SPREAD GRAVEL [G]", u.spreading ? "mode-amber" : "primary", () => toggleSpreadGravel(u));
    addBtn("BED [SPACE]", "", () => primaryAction(u));
    joyLeftLabel.textContent = "DRIVE / STEER (WASD)";
    joyRightLabel.textContent = "BED HOIST (I/K)";
  } else if (u.code === "MG-160") {
    addBtn(u.grading ? "BLADE: GRADING [SPACE]" : "BLADE: RAISED [SPACE]", u.grading ? "mode-amber" : "primary", () => primaryAction(u));
    joyLeftLabel.textContent = "DRIVE / STEER (WASD)";
    joyRightLabel.textContent = "BLADE HEIGHT / ANGLE";
  } else if (u.code === "DZ-8") {
    addBtn(u.bladeCutting ? "BLADE: CUTTING [SPACE]" : "BLADE: FLOAT [SPACE]", u.bladeCutting ? "mode-amber" : "primary", () => primaryAction(u));
    joyLeftLabel.textContent = "TRACK DRIVE (WASD)";
    joyRightLabel.textContent = "BLADE LIFT / TILT";
  } else if (u.code === "WL-980") {
    addBtn("SCOOP / DUMP [SPACE]", "primary", () => primaryAction(u));
    joyLeftLabel.textContent = "DRIVE / STEER (WASD)";
    joyRightLabel.textContent = "LOADER ARM / CURL";
  } else if (u.code === "LT-500") {
    addBtn("REFUEL & LUBE NEARBY [R]", "primary", () => serviceNearby(u, false));
    joyLeftLabel.textContent = "DRIVE / STEER (WASD)";
    joyRightLabel.textContent = "CAMERA ORBIT";
  } else {
    addBtn("ENTER NEAREST UNIT [SPACE]", "mode-amber", () => enterNearestFromWalk());
    joyLeftLabel.textContent = "WALK / STRAFE (WASD)";
    joyRightLabel.textContent = "LOOK / ORBIT";
  }
}

function selectUnit(idx) {
  activeIdx = (idx + units.length) % units.length;
  const u = units[activeIdx];
  document.getElementById("active-unit-label").textContent = u.name.toUpperCase();
  document.querySelectorAll(".unit-pill").forEach((el, i) => el.classList.toggle("active", i === activeIdx));
  updateActionBar();
  showToast("Active: " + u.name);
}

function toggleUnitMode(u) {
  if (u.code === "EX-350") u.mode = u.mode === "BOOM" ? "DRIVE" : "BOOM";
  else if (u.code === "BH-420") u.mode = u.mode === "REAR" ? "FRONT" : "REAR";
  else if (u.code === "TH-120") u.mode = u.mode === "BOOM" ? "DRIVE" : "BOOM";
  else if (u.code === "MT-450") u.mode = u.mode === "CRANE" ? "DRIVE" : "CRANE";
  else if (u.code === "SS-75") {
    if (u.carriedPallet) { showToast("Drop pallet before switching attachments"); return; }
    u.mode = u.mode === "FORKS" ? "BUCKET" : "FORKS";
    u.parts.bucket.visible = (u.mode === "BUCKET");
    u.parts.forks.visible = (u.mode === "FORKS");
  }
  showToast(u.code + " Mode: " + u.mode);
  updateActionBar();
}

function primaryAction(u) {
  if (u.code === "EX-350") {
    const wp = new THREE.Vector3();
    u.parts.bucketTip.getWorldPosition(wp);
    if (u.payload < u.capacity * 0.7) {
      const y = modifyTerrain(wp.x, wp.z, 2.8, -0.35, "dig");
      u.payload = Math.min(u.capacity, u.payload + Math.max(1.5, y * 4));
      showToast("EX-350 Scooped " + u.payload.toFixed(1) + "t");
    } else {
      // Check nearby HT-60 or dump to ground
      const ht = units.find(x => x.code === "HT-60");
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
        const ht = units.find(x => x.code === "HT-60");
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
        totalCoal += u.payload;
        cash += earn;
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

function toggleForkPallet(u) {
  if (!u.parts.forkTip) return;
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
        cash += 1500;
        showToast("Delivered " + pal.name + " to " + dz.name + " (+$1,500)");
        updateActionBar();
        return;
      }
    }
    showToast("Dropped " + pal.name);
    updateActionBar();
  } else {
    let best = null, bestD = 3.2;
    for (const pal of pallets) {
      if (pal.carriedBy) continue;
      const d = pal.mesh.position.distanceTo(tip);
      if (d < bestD) { bestD = d; best = pal; }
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

function loadAtCrusher(u) {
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

function toggleSpreadGravel(u) {
  if (u.payload <= 0.1) { showToast("Load gravel at CRUSHER-01 [L] first"); return; }
  u.spreading = !u.spreading;
  u.bedTarget = u.spreading ? 0.42 : 0;
  showToast(u.spreading ? "DT-20 SPREADING ROAD GRAVEL" : "Gravel Spreader Stopped");
  updateActionBar();
}

function serviceNearby(u, fullRepair) {
  const names = [];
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

function enterNearestFromWalk() {
  const w = units[activeIdx];
  let best = -1, bestD = 9.0;
  units.forEach((u, i) => {
    if (u.isWalk) return;
    const d = u.root.position.distanceTo(w.root.position);
    if (d < bestD) { bestD = d; best = i; }
  });
  if (best >= 0) selectUnit(best);
  else showToast("Walk closer to a machine to board");
}

function unstuckActive() {
  const u = units[activeIdx];
  u.root.position.x += Math.sin(u.root.rotation.y + 1.2) * 1.6;
  u.root.position.z += Math.cos(u.root.rotation.y + 1.2) * 1.6;
  u.root.position.y = getTerrainHeight(u.root.position.x, u.root.position.z) + 0.15;
  alignEquipmentToTerrain(u, 1.0, true);
  showToast("Unstuck: " + u.code + " re-grounded");
}

// Top HUD Buttons
document.getElementById("btn-prev").onclick = () => selectUnit(activeIdx - 1);
document.getElementById("btn-next").onclick = () => selectUnit(activeIdx + 1);
document.getElementById("btn-fleet").onclick = () => {
  renderFleetDrawer();
  document.getElementById("fleet-drawer").classList.add("open");
};
document.getElementById("close-fleet").onclick = () => document.getElementById("fleet-drawer").classList.remove("open");
document.getElementById("btn-map").onclick = () => {
  document.getElementById("map-modal").classList.add("open");
  drawMap();
};
document.getElementById("close-map").onclick = () => document.getElementById("map-modal").classList.remove("open");
document.getElementById("btn-glb").onclick = () => document.getElementById("glb-modal").classList.add("open");
document.getElementById("close-glb").onclick = () => document.getElementById("glb-modal").classList.remove("open");
document.getElementById("btn-unstuck").onclick = unstuckActive;
document.getElementById("btn-cam").onclick = cycleCamera;
document.getElementById("btn-weather").onclick = () => {
  weather = weather === "SUNNY" ? "RAIN" : "SUNNY";
  document.getElementById("btn-weather").textContent = weather === "RAIN" ? "RAINSTORM" : "SUNNY";
  scene.background.setHex(weather === "RAIN" ? 0x4b5c6b : 0x88b4d8);
  scene.fog.color.setHex(weather === "RAIN" ? 0x4b5c6b : 0x88b4d8);
  sunLight.intensity = weather === "RAIN" ? 0.72 : 1.45;
  showToast(weather === "RAIN" ? "Rainstorm: Terrain ruts deepen faster!" : "Clear Appalachian Sky");
};

function cycleCamera() {
  camMode = camMode === "ORBIT" ? "CHASE" : (camMode === "CHASE" ? "CAB" : "ORBIT");
  document.getElementById("btn-cam").textContent = "CAM: " + camMode + " [C]";
}

// .GLB Loader
document.getElementById("glb-file").addEventListener("change", (ev) => {
  const file = ev.target.files && ev.target.files[0];
  if (!file || typeof THREE.GLTFLoader === "undefined") return;
  const idx = parseInt(glbTarget.value, 10) || 0;
  const url = URL.createObjectURL(file);
  new THREE.GLTFLoader().load(url, (gltf) => {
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
    document.getElementById("glb-modal").classList.remove("open");
    showToast("Loaded .GLB into " + u.code);
  }, undefined, () => showToast("Failed to parse .GLB file"));
});

