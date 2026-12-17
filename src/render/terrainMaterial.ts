import * as THREE from "three/webgpu";
import {
  Fn,
  abs,
  attribute,
  clamp,
  color,
  dot,
  float,
  max,
  mix,
  mx_noise_float,
  normalView,
  normalWorld,
  positionView,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

/**
 * Terrain surface shader.
 *
 * The material at each pixel is chosen from the geology, not from a per-vertex colour: every
 * vertex carries the elevations of the seven stratum tops (attributes `geoA`, `geoB`) and the
 * fragment compares its own world height against them. A highwall spanning one simulation cell
 * therefore shows every seam it cuts through, in the right order and thickness, instead of a
 * smear between the crest and toe colours. Spoil and roads are overlays on top of that.
 *
 * Textures (CC0, Poly Haven, see public/textures/terrain/SOURCES.md) are packed four to a map:
 * R rock strata, G dirt, B coal, A grass. Detail is luminance with mean 0.5, so each geological
 * layer applies its own tint, and one rock texture serves sandstone, shale and limestone.
 * Mapping is triplanar with a finer scale on the ground (top view) than on walls.
 */
export interface TerrainTextures {
  detail: THREE.Texture;
  /** Displacement, same channel layout; null disables bump (low quality). */
  height: THREE.Texture | null;
}

export interface TerrainMaterialHandles {
  material: THREE.MeshStandardNodeMaterial;
  snow: { value: number };
  wet: { value: number };
}

/** Stratum tints (sRGB), bottom to top, matching LAYER_MATERIAL order 0..6. */
const TINT = {
  limestone: 0xb4b0a2,
  coalDull: 0x18181b,
  coalBright: 0x2a2b30,
  shale: 0x4e4c49,
  sandstone: 0xb3955f,
  clay: 0x8f6448,
  soil: 0x8a6843,
  topsoilDry: 0x6d6440,
  topsoilGreen: 0x4f5a2c,
  road: 0x8d877c,
};

export function createTerrainMaterial(tex: TerrainTextures | null, opts: { noise: boolean }): TerrainMaterialHandles {
  const uSnow = uniform(0);
  const uWet = uniform(0);
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });

  const p = positionWorld;
  const geoA = attribute("geoA", "vec4");
  const geoB = attribute("geoB", "vec4");
  const surf = attribute("surf", "vec4"); // road, wetness, spoil rockiness, spoil coaliness
  const spoilTint = attribute("color", "vec3");

  // Shared terms.
  const n = normalWorld;
  const warp = opts.noise ? mx_noise_float(p.xz.mul(0.035)).mul(0.5) : float(0);
  const macro = opts.noise ? mx_noise_float(p.xz.mul(0.018)).mul(0.14).add(mx_noise_float(p.xz.mul(0.09)).mul(0.07)).add(mx_noise_float(p.xz.mul(0.7)).mul(0.06)).add(1) : float(1);
  // Elevation used for the stratum test: a hair below the surface so a floor cut exactly to a
  // seam top reads as that seam, and bedding undulates a little rather than running dead level.
  const y = p.y.sub(0.08);
  const yw = p.y.add(warp);

  // Triplanar weights and coordinates. Ground (top) tiles every 3.2 m, walls every 6 m.
  const bw0 = pow(abs(n), vec3(4));
  const bw = bw0.div(bw0.x.add(bw0.y).add(bw0.z));
  const uvTop = p.xz.div(3.2);
  const uvX = vec2(p.z, p.y.negate()).div(6);
  const uvZ = vec2(p.x, p.y.negate()).div(6);
  const tri = (t: THREE.Texture) =>
    texture(t, uvTop).mul(bw.y).add(texture(t, uvX).mul(bw.x)).add(texture(t, uvZ).mul(bw.z));

  // Detail in linear light with mean ~1 (packed in sRGB-ish gamma with mean 0.5).
  const dRaw = tex ? tri(tex.detail) : vec4(0.5);
  const dBase = pow(dRaw, vec4(2.2)).div(0.2176);
  // Second, finer top-down layer (0.55 m tile at a different phase) so the ground shows grain close
  // up and the 3.2 m texture repeat disappears; fades out with distance to avoid shimmer.
  const near = float(1).sub(smoothstep(25, 70, positionView.z.negate()));
  const fineW = bw.y.mul(near).mul(0.35);
  const uvFine = p.xz.div(0.55).add(vec2(0.37, 0.71));
  const dFine = tex ? pow(texture(tex.detail, uvFine), vec4(2.2)).div(0.2176) : vec4(1);
  const d = mix(dBase, dBase.mul(dFine), fineW);
  const hBase = tex?.height ? tri(tex.height) : vec4(0.5);
  const h = tex?.height ? hBase.add(texture(tex.height, uvFine).sub(0.5).mul(fineW.mul(1.1))) : hBase;
  const dRock = d.x;
  const dDirt = d.y;
  const dCoal = d.z;
  const dGrass = d.w;

  // Stratum weights from the seven boundaries (soft 10 cm contacts).
  const b = [geoA.x, geoA.y, geoA.z, geoA.w, geoB.x, geoB.y, geoB.z];
  const e = 0.05;
  const above = b.map((bl) => smoothstep(bl.sub(e), bl.add(e), y));
  const w = [
    float(1).sub(above[0]!),
    above[0]!.sub(above[1]!),
    above[1]!.sub(above[2]!),
    above[2]!.sub(above[3]!),
    above[3]!.sub(above[4]!),
    above[4]!.sub(above[5]!),
    above[5]!,
  ];

  // Bedding patterns on the walls. They depend on height, so on gentle ground they would draw
  // contour lines; fade them in only on cut faces.
  const face = float(1).sub(smoothstep(0.5, 0.78, n.y));
  const bed = (x: THREE.Node<"float">) => mix(float(1), x, face);
  const vitrainRaw = smoothstep(0.35, 0.85, sin(yw.mul(19)).mul(0.5).add(0.5).mul(sin(yw.mul(6.1).add(1.3)).mul(0.35).add(0.65)));
  const vitrain = mix(float(0.35), vitrainRaw, face);
  const shaleLamRaw = sin(yw.mul(48)).mul(0.07).add(sin(yw.mul(9.3)).mul(0.08)).add(0.92);
  const shaleLam = bed(shaleLamRaw);
  const sandBedsRaw = sin(yw.mul(3.3)).mul(0.06).add(1).mul(float(1).sub(smoothstep(0.93, 0.99, sin(yw.mul(2.1).add(0.7))).mul(0.22)));
  const sandBeds = bed(sandBedsRaw);
  const limeBedsRaw = sin(yw.mul(2.4)).mul(0.07).add(1).mul(float(1).sub(smoothstep(0.95, 0.995, sin(yw.mul(1.7))).mul(0.3)));
  const limeBeds = bed(limeBedsRaw);
  const grassMix = opts.noise ? smoothstep(-0.25, 0.35, mx_noise_float(p.xz.mul(0.06))) : float(0.5);

  const coalCol = mix(color(TINT.coalDull), color(TINT.coalBright), vitrain).mul(dCoal);
  const geoCol = color(TINT.limestone).mul(dRock).mul(limeBeds).mul(w[0]!)
    .add(coalCol.mul(w[1]!))
    .add(color(TINT.shale).mul(dRock).mul(shaleLam).mul(w[2]!))
    .add(color(TINT.sandstone).mul(dRock).mul(sandBeds).mul(w[3]!))
    .add(color(TINT.clay).mul(dDirt).mul(w[4]!))
    .add(color(TINT.soil).mul(dDirt).mul(w[5]!))
    .add(mix(color(TINT.topsoilDry), color(TINT.topsoilGreen), grassMix).mul(dGrass).mul(w[6]!));
  // Coal: glassy vitrain bands, duller durain between. Rocks are matte, soils fully rough.
  const geoRough = float(0.82).mul(w[0]!)
    .add(mix(float(0.62), float(0.2), vitrain).mul(w[1]!))
    .add(float(0.72).mul(w[2]!))
    .add(float(0.88).mul(w[3]!))
    .add(float(0.86).mul(w[4]!))
    .add(float(0.94).mul(w[5]!.add(w[6]!)));
  // Bump strength per texture channel; coal and rock get strong relief.
  const geoBump = dot(h, vec4(w[0]!.add(w[2]!).add(w[3]!).mul(1.4), w[4]!.add(w[5]!).mul(0.7), w[1]!.mul(1.6), w[6]!.mul(0.6)));

  // Spoil: tinted by its own material, coal spoil and rock spoil use those textures.
  const sRock = surf.z;
  const sCoal = surf.w;
  const sDirt = float(1).sub(sRock).sub(sCoal).max(0);
  const spoilCol = spoilTint.mul(dDirt.mul(sDirt).add(dRock.mul(sRock)).add(dCoal.mul(sCoal)));
  const spoilRough = mix(float(0.9), float(0.4), sCoal);
  const spoilBump = dot(h, vec4(sRock.mul(1.2), sDirt.mul(0.8), sCoal.mul(1.4), 0));
  const sW = smoothstep(0.03, 0.12, geoB.w);
  const rW = surf.x;

  let col = mix(mix(geoCol, spoilCol, sW), color(TINT.road).mul(dDirt), rW);
  let rough = mix(mix(geoRough, spoilRough, sW), float(0.85), rW);
  const bumpAmt = mix(mix(geoBump, spoilBump, sW), h.y.mul(0.5), rW);
  // Cheap cavity shading from the height map: crevices darker, ridges catch light.
  const cav = tex?.height ? mix(float(0.72), float(1.12), clamp(dot(h, vec4(0.25)), 0, 1)) : float(1);
  col = col.mul(macro).mul(cav);

  // Wet ground darkens and turns glossy; snow settles on flat ground only.
  const wet = clamp(uWet.mul(0.8).add(max(surf.y.sub(0.5), 0).mul(1.6)), 0, 1);
  col = col.mul(float(1).sub(wet.mul(0.35)));
  rough = mix(rough, float(0.28), wet);
  const snowW = clamp(uSnow.mul(smoothstep(0.72, 0.92, n.y)).mul(1.4), 0, 1);
  col = mix(col, color(0xeef2f6), snowW);
  rough = mix(rough, float(0.75), snowW);

  m.colorNode = col;
  m.roughnessNode = rough;
  if (tex?.height) {
    // Screen-space bump (Mikkelsen) from the blended height; two derivatives, no extra fetches.
    const strength = float(0.09);
    m.normalNode = Fn(() => {
      const hb = bumpAmt.mul(strength).mul(float(1).sub(snowW.mul(0.8)));
      const sx = positionView.dFdx().normalize();
      const sy = positionView.dFdy().normalize();
      const nv = normalView;
      const r1 = sy.cross(nv);
      const r2 = nv.cross(sx);
      const det = sx.dot(r1);
      const grad = det.sign().mul(hb.dFdx().mul(r1).add(hb.dFdy().mul(r2)));
      return det.abs().mul(nv).sub(grad).normalize();
    })();
  }
  return { material: m, snow: uSnow, wet: uWet };
}

/** Load the packed terrain textures for a quality tier. */
export function loadTerrainTextures(size: 512 | 1024, withHeight: boolean): Promise<TerrainTextures> {
  const base = `${import.meta.env.BASE_URL}textures/terrain/`;
  const loader = new THREE.TextureLoader();
  const load = (name: string) =>
    loader.loadAsync(base + name).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.NoColorSpace;
      t.anisotropy = 4;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      return t;
    });
  return Promise.all([load(`terrain_detail_${size}.webp`), withHeight ? load("terrain_height_512.webp") : Promise.resolve(null)]).then(
    ([detail, height]) => ({ detail, height }),
  );
}
