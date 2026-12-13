import * as THREE from "three";
import { showBootError } from "../state/store";

// 1. Renderer, scene, lighting and procedural HDR environment.

export const canvas = document.getElementById("webgl-canvas") as HTMLCanvasElement;
export const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;

export const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  showBootError("WebGL Context Lost", "GPU memory was reclaimed by the browser. Tap RELOAD.");
});

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x88b4d8);
scene.fog = new THREE.FogExp2(0x88b4d8, 0.0026);

export const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.25, 650);

// Procedural equirectangular HDR environment via PMREMGenerator.
function buildEnvMap(): void {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, "#2f6ea8");
  grad.addColorStop(0.45, "#a9cfe8");
  grad.addColorStop(0.52, "#6c6252");
  grad.addColorStop(1.0, "#2a2722");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  pmrem.dispose();
}
buildEnvMap();

export const hemiLight = new THREE.HemisphereLight(0xcbe6ff, 0x4b4236, 0.72);
scene.add(hemiLight);

export const sunLight = new THREE.DirectionalLight(0xfff4dc, 1.45);
sunLight.position.set(85, 115, 65);
sunLight.castShadow = true;
const shadowRes = isTouch ? 1024 : 2048;
sunLight.shadow.mapSize.set(shadowRes, shadowRes);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 340;
const shadowExtent = 130;
sunLight.shadow.camera.left = -shadowExtent;
sunLight.shadow.camera.right = shadowExtent;
sunLight.shadow.camera.top = shadowExtent;
sunLight.shadow.camera.bottom = -shadowExtent;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);
