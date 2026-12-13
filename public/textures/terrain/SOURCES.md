# Terrain texture sources

All source textures are from [Poly Haven](https://polyhaven.com) and are released under
**CC0 1.0** (public domain, no attribution required). Credits are listed anyway.

| Packed channel | Used for | Poly Haven asset | Authors |
|---|---|---|---|
| R | Sandstone, shale, limestone strata; rock spoil | [Cliff Side](https://polyhaven.com/a/cliff_side) | James Ray Cock, Dario Barresi (photography), Jenelle van Heerden (processing) |
| G | Soil, clay, dirt spoil, roads | [Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry) | Rob Tuytel |
| B | Coal seam and coal spoil | [Dark Rock 02](https://polyhaven.com/a/dark_rock_02) | Amal Kumar |
| A | Topsoil / grass | [Forest Ground 01](https://polyhaven.com/a/forrest_ground_01) | Rob Tuytel |

License: https://polyhaven.com/license (CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/).

## Files

| File | Size | Used by |
|---|---|---|
| `terrain_detail_1024.webp` | ~0.9 MB | medium, high |
| `terrain_detail_512.webp` | ~0.23 MB | low |
| `terrain_height_512.webp` | ~0.14 MB | medium, high (bump) |

`detail` holds each texture's luminance rescaled to mean 0.5; `height` holds its displacement map
stretched to 0..1. The shader tints the detail per geological layer. Regenerate with
`python3 -I scripts/pack_terrain_textures.py <dir with 1k *_diff.jpg and *_disp.jpg> public/textures/terrain`
(1k JPGs from `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/<asset>/<asset>_{diff,disp}_1k.jpg`).
