"""Pack CC0 Poly Haven terrain textures into two RGBA maps for the terrain shader.

Usage: python3 -I scripts/pack_terrain_textures.py <download_dir> <out_dir>

<download_dir> holds the 1k JPGs from polyhaven.com named <asset>_diff.jpg and <asset>_disp.jpg
(see public/textures/terrain/SOURCES.md). Output, at 1024 and 512 px:
  terrain_detail_<n>.webp  R rock, G dirt, B coal, A grass: luminance detail, mean 0.5
  terrain_height_512.webp  same channel order: displacement, stretched to 0..1
The shader tints each detail channel per geological layer, so one rock map serves sandstone,
shale and limestone, and one dirt map serves soil, clay, mud and spoil.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

CHANNELS = ["cliff_side", "brown_mud_dry", "dark_rock_02", "forrest_ground_01"]


def load(path: Path, size: int) -> np.ndarray:
    im = Image.open(path).convert("RGB").resize((size, size), Image.LANCZOS)
    a = np.asarray(im, dtype=np.float32) / 255.0
    return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722


def detail(lum: np.ndarray) -> np.ndarray:
    # Linear-light luminance, rescaled so the mean sits at 0.5; contrast is kept (clipped at 1).
    lin = lum ** 2.2
    return np.clip(lin / lin.mean() * 0.5, 0, 1) ** (1 / 2.2)


def stretch(h: np.ndarray) -> np.ndarray:
    lo, hi = np.percentile(h, [1, 99])
    return np.clip((h - lo) / max(hi - lo, 1e-4), 0, 1)


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for size in (1024, 512):
        det = np.stack([detail(load(src / f"{c}_diff.jpg", size)) for c in CHANNELS], -1)
        hgt = np.stack([stretch(load(src / f"{c}_disp.jpg", size)) for c in CHANNELS], -1)
        # Height drives a screen-space bump only, so 512 px is plenty at every quality tier.
        maps = (("detail", det), ("height", hgt)) if size == 512 else (("detail", det),)
        for name, arr in maps:
            img = Image.fromarray((arr * 255 + 0.5).astype(np.uint8), "RGBA")
            p = out / f"terrain_{name}_{size}.webp"
            img.save(p, "WEBP", quality=72, alpha_quality=72, method=6, exact=True)
            print(p, p.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
