"use strict";
// =========================================================================
// 12. MAIN SIMULATION LOOP
// =========================================================================
selectUnit(0);
const clock = new THREE.Clock();
let rutAccum = 0;
let hudTick = 0;

function stepSimulation(dt) {
  const u = units[activeIdx];
  let inLX = joy.lx + (keys["d"] ? 1 : 0) - (keys["a"] ? 1 : 0);
  let inLY = joy.ly + (keys["w"] ? 1 : 0) - (keys["s"] ? 1 : 0);
  let inRX = joy.rx + (keys["l"] || keys["arrowright"] ? 1 : 0) - (keys["j"] || keys["arrowleft"] ? 1 : 0);
  let inRY = joy.ry + (keys["i"] || keys["arrowup"] ? 1 : 0) - (keys["k"] || keys["arrowdown"] ? 1 : 0);
  inLX = Math.max(-1, Math.min(1, inLX));
  inLY = Math.max(-1, Math.min(1, inLY));
  inRX = Math.max(-1, Math.min(1, inRX));
  inRY = Math.max(-1, Math.min(1, inRY));

  if (keys["q"]) camYaw += 1.6 * dt;
  if (keys["e"]) camYaw -= 1.6 * dt;

  // Determine whether Left Stick drives or operates boom/crane
  const boomLeftControl = (u.code === "EX-350" && u.mode === "BOOM") ||
                          (u.code === "BH-420" && u.mode === "REAR") ||
                          (u.code === "MT-450" && u.mode === "CRANE");

  if (!boomLeftControl && !u.autoHaul) {
    const targetSpd = inLY * u.maxSpeed;
    u.speed += (targetSpd - u.speed) * Math.min(1, dt * 5.0);
    if (Math.abs(inLX) > 0.05) {
      const steerSign = (u.tracked || u.isWalk || Math.abs(u.speed) < 0.2) ? 1 : (u.speed >= 0 ? 1 : -1);
      const turnRate = u.tracked ? 1.35 : (u.isWalk ? 2.4 : 1.55 * Math.min(1, Math.abs(u.speed) / 2.2 + 0.25));
      u.root.rotation.y -= inLX * turnRate * steerSign * dt;
    }
    u.root.position.x += Math.sin(u.root.rotation.y) * u.speed * dt;
    u.root.position.z += Math.cos(u.root.rotation.y) * u.speed * dt;
    if (u.parts.wheels) {
      for (const w of u.parts.wheels) w.rotation.x += u.speed * dt * 1.4;
    }
    if (Math.abs(u.speed) > 0.3 && !u.isWalk) {
      u.fuel = Math.max(0, u.fuel - dt * 0.14);
      u.wear = Math.min(100, u.wear + dt * 0.09);
    }
  } else if (!u.autoHaul) {
    u.speed *= 0.85;
  }

  // Machine-Specific Articulation & Hydraulics
  if (u.code === "EX-350") {
    if (u.mode === "BOOM") {
      u.parts.house.rotation.y -= inLX * 1.15 * dt;
      u.parts.stickPivot.rotation.x = Math.max(0.35, Math.min(2.05, u.parts.stickPivot.rotation.x - inLY * 1.1 * dt));
      u.parts.boomPivot.rotation.x = Math.max(-1.15, Math.min(0.25, u.parts.boomPivot.rotation.x - inRY * 0.95 * dt));
      u.parts.bucketPivot.rotation.x = Math.max(-0.65, Math.min(1.65, u.parts.bucketPivot.rotation.x + inRX * 1.45 * dt));
    } else {
      u.parts.boomPivot.rotation.x = Math.max(-1.15, Math.min(0.25, u.parts.boomPivot.rotation.x - inRY * 0.85 * dt));
    }
  } else if (u.code === "WL-980") {
    u.parts.armPivot.rotation.x = Math.max(-0.92, Math.min(0.35, u.parts.armPivot.rotation.x - inRY * 1.0 * dt));
    u.parts.bucketPivot.rotation.x = Math.max(-0.85, Math.min(0.85, u.parts.bucketPivot.rotation.x + inRX * 1.2 * dt));
  } else if (u.code === "SS-75") {
    u.parts.armPivot.rotation.x = Math.max(-0.88, Math.min(0.25, u.parts.armPivot.rotation.x - inRY * 1.1 * dt));
    u.parts.attachPivot.rotation.x = Math.max(-0.65, Math.min(0.65, u.parts.attachPivot.rotation.x + inRX * 1.2 * dt));
  } else if (u.code === "TH-120") {
    if (u.mode === "BOOM") {
      u.parts.boomPivot.rotation.x = Math.max(-0.95, Math.min(0.18, u.parts.boomPivot.rotation.x - inRY * 0.85 * dt));
      u.boomExt = Math.max(0, Math.min(2.8, u.boomExt + inRX * 1.8 * dt));
      u.parts.innerBoom.position.z = 2.2 + u.boomExt;
    } else {
      camYaw -= inRX * 1.6 * dt;
    }
  } else if (u.code === "BH-420") {
    if (u.mode === "REAR") {
      u.parts.rearSwing.rotation.y = Math.max(-1.1, Math.min(1.1, u.parts.rearSwing.rotation.y - inLX * 1.1 * dt));
      u.parts.rearBoom.rotation.x = Math.max(0.1, Math.min(1.25, u.parts.rearBoom.rotation.x + inLY * 0.9 * dt));
      u.parts.rearStick.rotation.x = Math.max(-1.9, Math.min(-0.35, u.parts.rearStick.rotation.x + inRY * 1.1 * dt));
    } else {
      u.parts.frontArm.rotation.x = Math.max(-0.82, Math.min(0.25, u.parts.frontArm.rotation.x - inRY * 0.95 * dt));
    }
  } else if (u.code === "MT-450") {
    if (u.mode === "CRANE") {
      u.parts.craneSlew.rotation.y -= inLX * 1.2 * dt;
      u.parts.craneMain.rotation.x = Math.max(-1.25, Math.min(-0.1, u.parts.craneMain.rotation.x - inLY * 0.9 * dt));
      u.parts.craneJib.rotation.x = Math.max(0.15, Math.min(1.9, u.parts.craneJib.rotation.x + inRY * 1.0 * dt));
    } else {
      camYaw -= inRX * 1.6 * dt;
    }
  } else if (u.code === "MG-160") {
    u.parts.moldboard.rotation.y = Math.max(-0.75, Math.min(0.75, u.parts.moldboard.rotation.y + inRX * 0.9 * dt));
    u.parts.drawbar.position.y = u.grading ? 0.82 : 1.08;
  } else if (u.code === "DZ-8") {
    u.parts.armPivot.rotation.x = Math.max(-0.28, Math.min(0.22, u.parts.armPivot.rotation.x - inRY * 0.6 * dt));
  } else if (u.code === "HT-60") {
    const tgt = u.bedRaised ? 0.78 : 0;
    u.parts.bedPivot.rotation.x += (tgt - u.parts.bedPivot.rotation.x) * Math.min(1, dt * 3.5);
  } else if (u.code === "DT-20") {
    u.parts.bedPivot.rotation.x += (u.bedTarget - u.parts.bedPivot.rotation.x) * Math.min(1, dt * 3.5);
  }

  // Autonomous HT-60 Haul Loop
  const ht = units.find(x => x.code === "HT-60");
  if (ht && ht.autoHaul) {
    const wp = ht.autoLeg === 0 ? { x: 24, z: -16 } : { x: -46, z: 36 };
    const dx = wp.x - ht.root.position.x, dz = wp.z - ht.root.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 6.5) {
      if (ht.autoLeg === 0) {
        ht.payload = 60; ht.parts.loadMesh.visible = true; ht.autoLeg = 1;
      } else {
        totalCoal += ht.payload; cash += Math.round(ht.payload * 95);
        ht.payload = 0; ht.parts.loadMesh.visible = false; ht.autoLeg = 0;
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

  // Dynamic Terrain Rutting, MG-160 Grading & DT-20 Gravel Spreading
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
          u.spreading = false; u.bedTarget = 0; u.parts.gravelMesh.visible = false;
          showToast("DT-20 Gravel Bed Empty"); updateActionBar();
        }
      } else if (u.code === "DZ-8" && u.bladeCutting) {
        const fx = p.x + Math.sin(u.root.rotation.y) * 3.2;
        const fz = p.z + Math.cos(u.root.rotation.y) * 3.2;
        modifyTerrain(fx, fz, 2.7, -0.14, "dig");
      } else {
        // Wheel / track terrain rutting
        const wet = weather === "RAIN" ? 1.85 : 1.0;
        const depth = -0.012 * wet * Math.min(2.2, (u.mass + u.payload) / 25);
        const sin = Math.sin(u.root.rotation.y), cos = Math.cos(u.root.rotation.y);
        modifyTerrain(p.x - u.halfW * 0.8 * cos, p.z + u.halfW * 0.8 * sin, 1.35, depth, "rut");
        modifyTerrain(p.x + u.halfW * 0.8 * cos, p.z - u.halfW * 0.8 * sin, 1.35, depth, "rut");
      }
    }
  }

  // Rock Crusher Processing (4 t/sec)
  if (crusher.overburden > 0.05) {
    const proc = Math.min(crusher.overburden, crusher.rate * dt);
    crusher.overburden -= proc;
    crusher.gravelStock += proc;
    crusher.rotor.rotation.x += dt * 9.0;
    const sc = 0.7 + Math.min(1.2, crusher.gravelStock / 80);
    crusher.pileMesh.scale.set(sc, sc, sc);
  }

  // Carried Pallets Follow Forks
  for (const pal of pallets) {
    if (pal.carriedBy && pal.carriedBy.parts.forkTip) {
      const tip = new THREE.Vector3();
      pal.carriedBy.parts.forkTip.getWorldPosition(tip);
      pal.mesh.position.copy(tip);
      pal.mesh.rotation.y = pal.carriedBy.root.rotation.y;
    }
  }

  // Knocked-Down Tree Fall Animation
  for (const tr of trees) {
    if (tr.fallen && tr.fallAngle < Math.PI / 2) {
      tr.fallAngle = Math.min(Math.PI / 2, tr.fallAngle + dt * 2.2);
      tr.mesh.rotation.x = Math.cos(tr.fallDir) * tr.fallAngle;
      tr.mesh.rotation.z = -Math.sin(tr.fallDir) * tr.fallAngle;
    }
  }

  // Particles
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

  // Update 4-bar / Z-bar Kinematics & All Pin-to-Pin 2-Phase Hydraulics
  for (const unit of units) {
    if (unit.updateKinematics) unit.updateKinematics();
  }
  scene.updateMatrixWorld(true);
  for (const h of allHydraulics) h.update();

  // Camera Update
  const target = u.root.position.clone();
  target.y += u.isWalk ? 1.5 : 2.1;
  if (camMode === "ORBIT") {
    camera.position.set(
      target.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
      Math.max(getTerrainHeight(target.x, target.z) + 1.0, target.y + Math.sin(camPitch) * camDist),
      target.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist
    );
    camera.lookAt(target);
  } else if (camMode === "CHASE") {
    const cy = u.root.rotation.y + Math.PI;
    camera.position.lerp(new THREE.Vector3(
      target.x + Math.sin(cy) * 12.5,
      target.y + 5.2,
      target.z + Math.cos(cy) * 12.5
    ), Math.min(1, dt * 6));
    camera.lookAt(target);
  } else {
    const cy = u.root.rotation.y;
    camera.position.set(target.x, target.y + 1.15, target.z);
    camera.lookAt(target.x + Math.sin(cy) * 18, target.y + 0.6, target.z + Math.cos(cy) * 18);
  }

  // HUD Telemetry (10Hz)
  hudTick += dt;
  if (hudTick > 0.1) {
    hudTick = 0;
    document.getElementById("stat-spd").textContent = Math.abs(u.speed).toFixed(1);
    document.getElementById("stat-in").textContent = `${inLX.toFixed(1)},${inLY.toFixed(1)}`;
    document.getElementById("stat-tris").textContent = (renderer.info.render.triangles / 1000).toFixed(1) + "k";
    document.getElementById("stat-coal").textContent = Math.round(totalCoal) + "t";
    document.getElementById("stat-gravel").textContent = Math.round(crusher.gravelStock) + "t";
    document.getElementById("stat-cash").textContent = "$" + cash.toLocaleString();
    document.getElementById("stat-fuel").textContent = Math.round(u.fuel) + "%";
    document.getElementById("stat-wear").textContent = Math.round(u.wear) + "%";
  }
}

function animate() {
  requestAnimationFrame(animate);
  try {
    const dt = Math.min(0.05, clock.getDelta());
    stepSimulation(dt);
    renderer.render(scene, camera);
  } catch (err) {
    window.__showBootError("Simulation Loop Error", err && err.stack ? err.stack : String(err));
  }
}
animate();

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
