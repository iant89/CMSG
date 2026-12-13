"use strict";
if (typeof THREE === "undefined") throw new Error("Three.js failed to load. Check your internet connection to cdn.jsdelivr.net.");
// =========================================================================
// 1. RENDERER, SCENE, LIGHTING & PROCEDURAL HDR ENVIRONMENT
// =========================================================================
const canvas = document.getElementById("webgl-canvas");
const isTouch = ("ontouchstart" in window) || (navigator.maxTouchPoints > 0);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  window.__showBootError("WebGL Context Lost", "GPU memory was reclaimed by the browser. Tap RELOAD.");
});

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x88b4d8);
scene.fog = new THREE.FogExp2(0x88b4d8, 0.0026);

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.25, 650);

// Procedural equirectangular HDR environment via PMREMGenerator
(function buildEnvMap() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d");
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
})();

const hemiLight = new THREE.HemisphereLight(0xcbe6ff, 0x4b4236, 0.72);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff4dc, 1.45);
sunLight.position.set(85, 115, 65);
sunLight.castShadow = true;
const shadowRes = isTouch ? 1024 : 2048;
sunLight.shadow.mapSize.set(shadowRes, shadowRes);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 340;
const sc = 130;
sunLight.shadow.camera.left = -sc;
sunLight.shadow.camera.right = sc;
sunLight.shadow.camera.top = sc;
sunLight.shadow.camera.bottom = -sc;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

