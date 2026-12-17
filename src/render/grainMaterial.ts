import * as THREE from "three/webgpu";
import { Fn, attribute, mx_noise_float, normalView, positionLocal, positionView } from "three/tsl";

/**
 * Material for loose payloads (bucket fills and truck-bed loads) that reads as dirt or gravel up close.
 * The geometry only carries centimetre-scale relief, so the grains come from the shader: two octaves
 * of 3D noise at about 3 cm and 1.2 cm modulate colour and drive a screen-space bump, which gives
 * the surface a gritty, speckled look instead of smooth lumps. Vertex colours still carry the material.
 */
export function createGrainMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.97 });
  const p = positionLocal;
  const coarse = mx_noise_float(p.mul(34));
  const fine = mx_noise_float(p.mul(95));
  const grain = coarse.mul(0.55).add(fine.mul(0.45));
  const vc = attribute("color", "vec3");
  m.colorNode = vc.mul(grain.mul(0.5).add(0.9));
  const height = grain.mul(0.014);
  m.normalNode = Fn(() => {
    const sx = positionView.dFdx().normalize();
    const sy = positionView.dFdy().normalize();
    const nv = normalView;
    const r1 = sy.cross(nv);
    const r2 = nv.cross(sx);
    const det = sx.dot(r1);
    const grad = det.sign().mul(height.dFdx().mul(r1).add(height.dFdy().mul(r2)));
    return det.abs().mul(nv).sub(grad).normalize();
  })();
  return m;
}
