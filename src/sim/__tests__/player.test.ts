import { describe, it, expect } from "vitest";
import { World } from "../world";

const walk = (yaw: number, mx: number, mz: number) => {
  const w = new World();
  w.player.yaw = yaw;
  const { x, z } = w.player;
  for (let i = 0; i < 5; i++) w.stepPlayer({ mx, mz, run: false, jump: false, crouch: false }, 0.1);
  return { dx: w.player.x - x, dz: w.player.z - z };
};

describe("on-foot movement follows the camera", () => {
  it.each([0, 0.8, -1.9, 2.6])("forward walks along the view direction (yaw %f)", (yaw) => {
    const { dx, dz } = walk(yaw, 0, 1);
    const len = Math.hypot(dx, dz);
    expect(len).toBeGreaterThan(0.3);
    expect(dx / len).toBeCloseTo(Math.sin(yaw), 2);
    expect(dz / len).toBeCloseTo(Math.cos(yaw), 2);
  });
  it.each([0, 0.8, -1.9])("strafe right moves to the camera's right (yaw %f)", (yaw) => {
    const { dx, dz } = walk(yaw, 1, 0);
    const len = Math.hypot(dx, dz);
    // camera right = (-cos yaw, sin yaw)
    expect(dx / len).toBeCloseTo(-Math.cos(yaw), 2);
    expect(dz / len).toBeCloseTo(Math.sin(yaw), 2);
  });
});
