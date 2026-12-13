import * as THREE from "three";
import { keys, joy } from "../state/input";
import { setState } from "../state/store";
import { cam, world } from "./state";
import { camera, renderer, scene } from "./renderer";
import { getTerrainHeight, modifyTerrain } from "./terrain";
import { alignEquipmentToTerrain, resolveCollisions } from "./terrainAdherence";
import { crusher, pallets, trees } from "./environment";
import { economy, findHt60, units, wheelsOf } from "./fleet";
import { particles, spawnParticles } from "./particles";
import { allHydraulics } from "./machines";
import { showToast, updateActionBar } from "./actions";
import type { Unit } from "./types";

// 12. Main simulation step and render loop.

const clock = new THREE.Clock();
let rutAccum = 0;
let hudTick = 0;
const clampN = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function stepSimulation(dt: number): void {
  const u: Unit = units[world.activeIdx];
  let inLX = joy.lx + (keys["d"] ? 1 : 0) - (keys["a"] ? 1 : 0);
  let inLY = joy.ly + (keys["w"] ? 1 : 0) - (keys["s"] ? 1 : 0);
  let inRX = joy.rx + (keys["l"] || keys["arrowright"] ? 1 : 0) - (keys["j"] || keys["arrowleft"] ? 1 : 0);
  let inRY = joy.ry + (keys["i"] || keys["arrowup"] ? 1 : 0) - (keys["k"] || keys["arrowdown"] ? 1 : 0);
  inLX = clampN(inLX, -1, 1);
  inLY = clampN(inLY, -1, 1);
  inRX = clampN(inRX, -1, 1);
  inRY = clampN(inRY, -1, 1);

  if (keys["q"]) cam.yaw += 1.6 * dt;
  if (keys["e"]) cam.yaw -= 1.6 * dt;

  // Whether the left stick drives or operates the boom or crane.
  const boomLeftControl =
    (u.code === "EX-350" && u.mode === "BOOM") ||
    (u.code === "BH-420" && u.mode === "REAR") ||
    (u.code === "MT-450" && u.mode === "CRANE");

  if (!boomLeftControl && !u.autoHaul) {
    const targetSpd = inLY * u.maxSpeed;
    u.speed += (targetSpd - u.speed) * Math.min(1, dt * 5.0);
    if (Math.abs(inLX) > 0.05) {
      const steerSign = u.tracked || u.isWalk || Math.abs(u.speed) < 0.2 ? 1 : u.speed >= 0 ? 1 : -1;
      const turnRate = u.tracked ? 1.35 : u.isWalk ? 2.4 : 1.55 * Math.min(1, Math.abs(u.speed) / 2.2 + 0.25);
      u.root.rotation.y -= inLX * turnRate * steerSign * dt;
    }
    u.root.position.x += Math.sin(u.root.rotation.y) * u.speed * dt;
    u.root.position.z += Math.cos(u.root.rotation.y) * u.speed * dt;
    for (const w of wheelsOf(u)) w.rotation.x += u.speed * dt * 1.4;
    if (Math.abs(u.speed) > 0.3 && !u.isWalk) {
      u.fuel = Math.max(0, u.fuel - dt * 0.14);
      u.wear = Math.min(100, u.wear + dt * 0.09);
    }
  } else if (!u.autoHaul) {
    u.speed *= 0.85;
  }

  // Machine-specific articulation and hydraulics.
  if (u.code === "EX-350") {
    const p = u.parts;
    if (u.mode === "BOOM") {
      p.house.rotation.y -= inLX * 1.15 * dt;
      p.stickPivot.rotation.x = clampN(p.stickPivot.rotation.x - inLY * 1.1 * dt, 0.35, 2.05);
      p.boomPivot.rotation.x = clampN(p.boomPivot.rotation.x - inRY * 0.95 * dt, -1.15, 0.25);
      p.bucketPivot.rotation.x = clampN(p.bucketPivot.rotation.x + inRX * 1.45 * dt, -0.65, 1.65);
    } else {
      p.boomPivot.rotation.x = clampN(p.boomPivot.rotation.x - inRY * 0.85 * dt, -1.15, 0.25);
    }
  } else if (u.code === "WL-980") {
    const p = u.parts;
    p.armPivot.rotation.x = clampN(p.armPivot.rotation.x - inRY * 1.0 * dt, -0.92, 0.35);
    p.bucketPivot.rotation.x = clampN(p.bucketPivot.rotation.x + inRX * 1.2 * dt, -0.85, 0.85);
  } else if (u.code === "SS-75") {
    const p = u.parts;
    p.armPivot.rotation.x = clampN(p.armPivot.rotation.x - inRY * 1.1 * dt, -0.88, 0.25);
    p.attachPivot.rotation.x = clampN(p.attachPivot.rotation.x + inRX * 1.2 * dt, -0.65, 0.65);
  } else if (u.code === "TH-120") {
    if (u.mode === "BOOM") {
      u.parts.boomPivot.rotation.x = clampN(u.parts.boomPivot.rotation.x - inRY * 0.85 * dt, -0.95, 0.18);
      u.boomExt = clampN(u.boomExt + inRX * 1.8 * dt, 0, 2.8);
      u.parts.innerBoom.position.z = 2.2 + u.boomExt;
    } else {
      cam.yaw -= inRX * 1.6 * dt;
    }
  } else if (u.code === "BH-420") {
    const p = u.parts;
    if (u.mode === "REAR") {
      p.rearSwing.rotation.y = clampN(p.rearSwing.rotation.y - inLX * 1.1 * dt, -1.1, 1.1);
      p.rearBoom.rotation.x = clampN(p.rearBoom.rotation.x + inLY * 0.9 * dt, 0.1, 1.25);
      p.rearStick.rotation.x = clampN(p.rearStick.rotation.x + inRY * 1.1 * dt, -1.9, -0.35);
    } else {
      p.frontArm.rotation.x = clampN(p.frontArm.rotation.x - inRY * 0.95 * dt, -0.82, 0.25);
    }
  } else if (u.code === "MT-450") {
    const p = u.parts;
    if (u.mode === "CRANE") {
      p.craneSlew.rotation.y -= inLX * 1.2 * dt;
      p.craneMain.rotation.x = clampN(p.craneMain.rotation.x - inLY * 0.9 * dt, -1.25, -0.1);
      p.craneJib.rotation.x = clampN(p.craneJib.rotation.x + inRY * 1.0 * dt, 0.15, 1.9);
    } else {
      cam.yaw -= inRX * 1.6 * dt;
    }
  } else if (u.code === "MG-160") {
    u.parts.moldboard.rotation.y = clampN(u.parts.moldboard.rotation.y + inRX * 0.9 * dt, -0.75, 0.75);
    u.parts.drawbar.position.y = u.grading ? 0.82 : 1.08;
  } else if (u.code === "DZ-8") {
    u.parts.armPivot.rotation.x = clampN(u.parts.armPivot.rotation.x - inRY * 0.6 * dt, -0.28, 0.22);
  } else if (u.code === "HT-60") {
    const tgt = u.bedRaised ? 0.78 : 0;
    u.parts.bedPivot.rotation.x += (tgt - u.parts.bedPivot.rotation.x) * Math.min(1, dt * 3.5);
  } else if (u.code === "DT-20") {
    u.parts.bedPivot.rotation.x += (u.bedTarget - u.parts.bedPivot.rotation.x) * Math.min(1, dt * 3.5);
  }

  // Autonomous HT-60 haul loop.
  const ht = findHt60();
  if (ht && ht.autoHaul) {
    const wp = ht.autoLeg === 0 ? { x: 24, z: -16 } : { x: -46, z: 36 };
    const dx = wp.x - ht.root.position.x, dz = wp.z - ht.root.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 6.5) {
      if (ht.autoLeg === 0) {
        ht.payload = 60;
        ht.parts.loadMesh.visible = true;
        ht.autoLeg = 1;
      } else {
        economy.totalCoal += ht.payload;
        economy.cash += Math.round(ht.payload * 95);
        ht.payload = 0;
        ht.parts.loadMesh.visible = false;
        ht.autoLeg = 0;
      }
    } else {
      const ang = Math.atan2(dx, dz);
      let diff = ang - ht.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      ht.root.rotation.y += Math.max(-1.4 * dt, Math.min(1.4 * dt, diff));
      ht.speed = 8.5;
      ht.root.position.x += Math.sin(ht.root.rotation.y) * ht.speed * dt;
      ht.root.position.z += Math.cos(ht.root.rotation.y) * ht.speed * dt;
      for (const w of ht.parts.wheels) w.rotation.x += ht.speed * dt * 1.4;
    }
    resolveCollisions(ht);
    alignEquipmentToTerrain(ht, 0.28, false);
  }

  // Dynamic terrain rutting, grader work and gravel spreading.
  rutAccum += dt;
  if (rutAccum > 0.12) {
    rutAccum = 0;
    if (!u.isWalk && Math.abs(u.speed) > 0.45) {
      const p = u.root.position;
      if (u.code === "MG-160" && u.grading) {
        modifyTerrain(p.x, p.z, 3.1, 0, "grade");
      } else if (u.code === "DT-20" && u.spreading && u.payload > 0.1) {
        const rx = p.x - Math.sin(u.root.rotation.y) * 3.2;
        const rz = p.z - Math.cos(u.root.rotation.y) * 3.2;
        modifyTerrain(rx, rz, 2.8, 0, "gravel");
        u.payload = Math.max(0, u.payload - 0.35);
        spawnParticles(rx, p.y + 0.8, rz, 0x9aa0a6, 4);
        if (u.payload <= 0.1) {
          u.spreading = false;
          u.bedTarget = 0;
          u.parts.gravelMesh.visible = false;
          showToast("DT-20 Gravel Bed Empty");
          updateActionBar();
        }
      } else if (u.code === "DZ-8" && u.bladeCutting) {
        const fx = p.x + Math.sin(u.root.rotation.y) * 3.2;
        const fz = p.z + Math.cos(u.root.rotation.y) * 3.2;
        modifyTerrain(fx, fz, 2.7, -0.14, "dig");
      } else {
        // Wheel and track rutting.
        const wet = world.weather === "RAIN" ? 1.85 : 1.0;
        const depth = -0.012 * wet * Math.min(2.2, (u.mass + u.payload) / 25);
        const sin = Math.sin(u.root.rotation.y), cos = Math.cos(u.root.rotation.y);
        modifyTerrain(p.x - u.halfW * 0.8 * cos, p.z + u.halfW * 0.8 * sin, 1.35, depth, "rut");
        modifyTerrain(p.x + u.halfW * 0.8 * cos, p.z - u.halfW * 0.8 * sin, 1.35, depth, "rut");
      }
    }
  }

  // Rock crusher processing (4 t/sec).
  if (crusher.overburden > 0.05) {
    const proc = Math.min(crusher.overburden, crusher.rate * dt);
    crusher.overburden -= proc;
    crusher.gravelStock += proc;
    crusher.rotor.rotation.x += dt * 9.0;
    const s = 0.7 + Math.min(1.2, crusher.gravelStock / 80);
    crusher.pileMesh.scale.set(s, s, s);
  }

  // Carried pallets follow the forks.
  for (const pal of pallets) {
    const carrier = pal.carriedBy;
    if (carrier && (carrier.code === "SS-75" || carrier.code === "TH-120")) {
      const tip = new THREE.Vector3();
      carrier.parts.forkTip.getWorldPosition(tip);
      pal.mesh.position.copy(tip);
      pal.mesh.rotation.y = carrier.root.rotation.y;
    }
  }

  // Knocked-down tree fall animation.
  for (const tr of trees) {
    if (tr.fallen && tr.fallAngle < Math.PI / 2) {
      tr.fallAngle = Math.min(Math.PI / 2, tr.fallAngle + dt * 2.2);
      tr.mesh.rotation.x = Math.cos(tr.fallDir) * tr.fallAngle;
      tr.mesh.rotation.z = -Math.sin(tr.fallDir) * tr.fallAngle;
    }
  }

  // Particles.
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    pt.vy -= 9.8 * dt;
    pt.mesh.position.x += pt.vx * dt;
    pt.mesh.position.y += pt.vy * dt;
    pt.mesh.position.z += pt.vz * dt;
    if (pt.life <= 0) {
      scene.remove(pt.mesh);
      particles.splice(i, 1);
    }
  }

  resolveCollisions(u);
  alignEquipmentToTerrain(u, 0.28, false);

  // 4-bar and Z-bar kinematics, then all pin-to-pin two-phase hydraulics.
  for (const unit of units) {
    if (unit.updateKinematics) unit.updateKinematics();
  }
  scene.updateMatrixWorld(true);
  for (const h of allHydraulics) h.update();

  // Camera.
  const target = u.root.position.clone();
  target.y += u.isWalk ? 1.5 : 2.1;
  if (cam.mode === "ORBIT") {
    camera.position.set(
      target.x + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist,
      Math.max(getTerrainHeight(target.x, target.z) + 1.0, target.y + Math.sin(cam.pitch) * cam.dist),
      target.z + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist
    );
    camera.lookAt(target);
  } else if (cam.mode === "CHASE") {
    const cy = u.root.rotation.y + Math.PI;
    camera.position.lerp(
      new THREE.Vector3(target.x + Math.sin(cy) * 12.5, target.y + 5.2, target.z + Math.cos(cy) * 12.5),
      Math.min(1, dt * 6)
    );
    camera.lookAt(target);
  } else {
    const cy = u.root.rotation.y;
    camera.position.set(target.x, target.y + 1.15, target.z);
    camera.lookAt(target.x + Math.sin(cy) * 18, target.y + 0.6, target.z + Math.cos(cy) * 18);
  }

  // HUD telemetry at 10 Hz.
  hudTick += dt;
  if (hudTick > 0.1) {
    hudTick = 0;
    setState({
      stats: {
        spd: Math.abs(u.speed).toFixed(1),
        inputs: `${inLX.toFixed(1)},${inLY.toFixed(1)}`,
        tris: (renderer.info.render.triangles / 1000).toFixed(1) + "k",
        coal: Math.round(economy.totalCoal) + "t",
        gravel: Math.round(crusher.gravelStock) + "t",
        cash: "$" + economy.cash.toLocaleString(),
        fuel: Math.round(u.fuel) + "%",
        wear: Math.round(u.wear) + "%"
      },
      units: units.map((x) => ({ code: x.code, name: x.name, role: x.role, fuel: x.fuel, wear: x.wear }))
    });
  }
}

function animate(): void {
  requestAnimationFrame(animate);
  try {
    const dt = Math.min(0.05, clock.getDelta());
    stepSimulation(dt);
    renderer.render(scene, camera);
  } catch (err) {
    setState({
      bootError: {
        title: "Simulation Loop Error",
        detail: err instanceof Error && err.stack ? err.stack : String(err)
      }
    });
  }
}

export function startLoop(): void {
  animate();
}
