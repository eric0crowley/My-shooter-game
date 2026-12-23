# Agent Collaboration & Handoff — Rage of Fight

**Branch:** `arena/40b6e92f-my-shooter-game`  
**Latest Code Commit (`CODE_REV`):** `534b757` (full SHA in `docs/agent-sync/SYNC-MANIFEST.md`)  
**Docs / Baseline Commit:** `1df9e32` (`docs/MAP-PERF-BASELINE.md`)  

## Quick Start
```bash
git fetch origin arena/40b6e92f-my-shooter-game
git checkout arena/40b6e92f-my-shooter-game
npm ci
npm run lint
npm run build
node tools/check-agent-sync.mjs
# Optional browser tests / map profiler:
npm run browser:install
node --test test/hudLayout.test.js test/hudControlTargets.test.js
node tools/profile-maps.mjs range,bazaar,metro,harbor,alcatraz
```

## Completed & Verified in This Cycle
| Commit | Summary |
|---|---|
| `a3022af` | `PW-01b` fix: moved `#streak-btn` in `@media (orientation: portrait) and (max-width: 359.98px)` clear of `#top-bar`; added `['top-bar', 'streak-btn']` to `FORBIDDEN_OVERLAPS` and `640x360` to `hudLayout.test.js` (14/14 pass, lint/build pass) |
| `6b538ea` | Sync 8: added `ENG-RPT-20261222-MASTER-AUDIT-01.md` and indexed external QA `PARTIAL` report (`1c4mvj0a_H2qWreUVfsWiWkrtXC7G1YyO`) |
| `e5b5427` | Added opt-in `?test=1` read-only `window.gameState()` hook + `renderer.info` telemetry (`src/dev/TestHook.js`, `src/main.js`, `test/testHook.test.js` 4/4 pass) |
| `99b7f6a` | Sync 9: resolved `AUD-GOV-01` (advanced `CODE_REV` in manifest & status board) |
| `534b757` | Added `tools/profile-maps.mjs` real-browser `renderer.info` profiler |
| `1df9e32` | Completed 11-map `renderer.info` baseline (`docs/MAP-PERF-BASELINE.md`) |

## Key Findings for Next Work
- **All 11 maps keep draw calls low (`44–88`).**
- **Top optimization targets:**
  1. `alcatraz` — **155,068 triangles** (3.3× `shahrak`'s 46,510)
  2. `lenj` — **88 calls / 100 geometries / 47 textures**
  3. `island` — **85 calls / 99,851 triangles / 39 textures**
- **Open items:**
  - `PW-01` remains **PARTIAL** (collision did not reproduce on `a3022af`; natural kill-streak activation and physical device tests remain `[unverified]`).
  - CSS HUD layering cleanup (`AUD-UI-01`) / `AUD-H01`.
  - Real Android WebView FPS, memory, battery, and touch feel profiling (unverified in headless SwiftShader).
  - External Google Drive uploads pending Drive connector availability (`ENG-RPT-20261222-MASTER-AUDIT-01.md`, `PROJECT-STATUS-BOARD.md`, and byte-identical pull of `1c4mvj0a_H2qWreUVfsWiWkrtXC7G1YyO`).

## Working Agreements
- Always work on `arena/40b6e92f-my-shooter-game` (do not create/switch branches).
- Keep commits small and single-purpose; run `npm run lint` and `node tools/check-agent-sync.mjs` before pushing.
- Never claim `PASS` or close a QA item without independent verification.
- Separate **code commits** from **`docs(agent-sync)`** commits and keep `CODE_REV` pointing at the latest code SHA.
