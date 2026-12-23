# Rage of Fight — 11-Map `renderer.info` Performance Baseline

**Code SHA:** `534b757` (using opt-in `?test=1` `window.gameState()` hook via `tools/profile-maps.mjs`)  
**Environment:** Headless Chromium 131.0.6778.0 (`390×844` mobile touch emulation, `autostart=tdm&touch&fastload&nohdri&test=1`)  
**Limitation:** Software WebGL (SwiftShader) measures exact scene complexity (`calls`, `triangles`, `geometries`, `textures`), not physical Android GPU FPS/thermals.

## Full 11-Map Measurements

| Map | Calls | Triangles | Geometries | Textures | Notes |
|---|---:|---:|---:|---:|---|
| `alcatraz` | 74 | **155,068** | 83 | 23 | Highest triangle count (~3.3× `shahrak`) |
| `island` | 85 | 99,851 | 88 | 39 | High triangles + textures |
| `lenj` | **88** | 94,479 | **100** | **47** | Highest draw calls, geometries, and textures |
| `harbor` | 57 | 94,220 | 59 | 16 | Lowest texture count |
| `outpost` | **44** | 92,590 | 53 | 34 | Lowest draw calls |
| `range` | 46 | 68,064 | 46 | 28 | Lowest geometry count |
| `persepolis` | 68 | 57,166 | 79 | 25 | Balanced |
| `qayen` | 57 | 55,494 | 56 | 38 | Balanced; higher texture count |
| `bazaar` | 78 | 54,744 | 97 | 35 | Higher draw calls & geometries |
| `metro` | 69 | 52,722 | 72 | 22 | Low triangles & textures |
| `shahrak` | 47 | **46,510** | 67 | 33 | Lightest triangle count |

## Takeaways
1. **Draw calls are well-controlled across all 11 maps (`44–88`)**, well under the typical mobile WebGL CPU bottleneck threshold (`500`).
2. **Primary optimization targets for mobile GPUs:**
   - **`alcatraz`** (`155,068` triangles) — geometry/LOD reduction first priority.
   - **`lenj`** (`88` calls, `100` geometries, `47` textures) and **`island`** (`85` calls, `99,851` triangles, `39` textures) — texture atlasing/KTX2 compression and geometry batching.
3. **Reproduce:** `node tools/profile-maps.mjs [map1,map2,...]`
