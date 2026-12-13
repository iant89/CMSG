import * as THREE from "three/webgpu";

/** CPU particle pool rendered as sprites in one Points draw call. Wind-driven. */
export class ParticleSystem {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private head = 0;
  private geo: THREE.BufferGeometry;
  private mat: THREE.PointsMaterial;
  /** 0..1 fraction of the pool that spawn() may use (quality scaling). */
  quality = 1;

  constructor(readonly count: number, size: number, opacity: number, private gravity: number, private drag: number, private windInfluence: number, private fade = true) {
    this.pos = new Float32Array(count * 3).fill(-9999);
    this.col = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count).fill(1);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.PointsMaterial({ size, vertexColors: true, transparent: true, opacity, depthWrite: false, sizeAttenuation: true, map: softSprite() });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: THREE.Color): void {
    const usable = Math.max(1, Math.floor(this.count * this.quality));
    const i = this.head++ % usable;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.col[i * 3] = color.r;
    this.col[i * 3 + 1] = color.g;
    this.col[i * 3 + 2] = color.b;
  }

  update(dt: number, windX: number, windZ: number): void {
    const d = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.count; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i]! -= dt;
      if (this.life[i]! <= 0) {
        this.pos[i * 3 + 1] = -9999;
        continue;
      }
      this.vel[i * 3]! = this.vel[i * 3]! * d + (windX * this.windInfluence - this.vel[i * 3]! * 0) * dt * (1 - d);
      this.vel[i * 3 + 1]! -= this.gravity * dt;
      this.vel[i * 3 + 2]! = this.vel[i * 3 + 2]! * d + windZ * this.windInfluence * dt * (1 - d);
      this.pos[i * 3]! += this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1]! += this.vel[i * 3 + 1]! * dt;
      this.pos[i * 3 + 2]! += this.vel[i * 3 + 2]! * dt;
      if (this.fade) {
        const f = this.life[i]! / this.maxLife[i]!;
        // fade by moving colour toward black-ish alpha substitute (no per-vertex alpha in PointsMaterial)
        this.col[i * 3]! *= 1 - dt * (1 - f) * 0.4;
        this.col[i * 3 + 1]! *= 1 - dt * (1 - f) * 0.4;
        this.col[i * 3 + 2]! *= 1 - dt * (1 - f) * 0.4;
      }
    }
    (this.geo.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
  }

  get material(): THREE.PointsMaterial {
    return this.mat;
  }
}

let sprite: THREE.Texture | null = null;
function softSprite(): THREE.Texture {
  if (sprite) return sprite;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.5, "rgba(255,255,255,0.45)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  sprite = new THREE.CanvasTexture(c);
  return sprite;
}
