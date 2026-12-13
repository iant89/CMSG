import * as THREE from "three/webgpu";

/** WebGPU availability check (SRS 4.3): adapter and device must be obtainable. */
export interface GpuCheck {
  ok: boolean;
  reason: string;
  adapterInfo?: string;
}
export async function checkWebGPU(): Promise<GpuCheck> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string } } | null> } }).gpu;
  if (!gpu) return { ok: false, reason: "This browser does not expose the WebGPU API (navigator.gpu)." };
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { ok: false, reason: "No compatible GPU adapter was found." };
    const info = adapter.info;
    return { ok: true, reason: "WebGPU is available.", adapterInfo: info ? `${info.vendor ?? ""} ${info.architecture ?? ""}`.trim() : undefined };
  } catch (e) {
    return { ok: false, reason: `WebGPU initialisation failed: ${(e as Error).message}` };
  }
}

export async function createRenderer(canvas: HTMLCanvasElement, forceWebGL: boolean): Promise<THREE.WebGPURenderer> {
  const r = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, powerPreference: "high-performance" });
  await r.init();
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.25;
  return r;
}
export const backendName = (r: THREE.WebGPURenderer): string => {
  const b = (r as unknown as { backend?: { isWebGPUBackend?: boolean; isWebGLBackend?: boolean } }).backend;
  return b?.isWebGPUBackend ? "WebGPU" : b?.isWebGLBackend ? "WebGL 2 (compatibility)" : "unknown";
};
