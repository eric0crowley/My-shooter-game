# A4 Reference-Scan & Cleanup Manifest (`r96` → `r97`)

- **Authoritative Baseline:** `v1.9.45` (`androidVersionCode: 96`, branch `arena/6768da06-my-shooter-game`, commit `05b9b578aee1d3a1970d0d935986c6520a25015f`)
- **Rule:** Fresh reference scan on the authoritative `r96` tree (`src/`, `public/`, `server/`, `android/`, `test/`, `tools/`, `dev/`, `docs/`, `index.html`, `review.html`, `dist/`). Zero replay of `r90` `source-cleanup.patch`.

## 1. Moved Files (Zero references in `src/`, `index.html`, `test/`, `tools/`, `dev/`, `review.html`)

| Original Path | Archived Path | Bytes | SHA-256 | Reason |
|---|---|---:|---|---|
| `public/third-party/cc0-guns/frag.glb` | `legacy/unused-r97/cc0-guns/frag.glb` | 184,316 | `392ac721ab1f8cd64d1ed8d19a8958b71c3b03b36886673e057d50e61faa7ba7` | Unreferenced in `src/`, `index.html`, `test/`, `tools/`, `dev/`, `review.html` (historical grenade mesh not spawned at runtime). |
| `public/third-party/sketchfab/desert/fence-wheel.glb` | `legacy/unused-r97/sketchfab/desert/fence-wheel.glb` | 63,680 | `8bbed274255ee3e76bc5b69986b1ea9b1fe0a352d8d52a68b7ae57e1d676543d` | Excluded from `FENCES` (`fence-base`, `fence-half`, `fence-wood`, `fence-empty`) in `src/maps/Outpost.js` and unreferenced everywhere else. |

- Total removed from `public/` (and `dist/`): **2 files / 247,996 bytes (~0.24 MB)**.
- `public/third-party/cc0-guns/NOTICE.md` updated to record the archival move of `frag.glb`.

## 2. Actively Verified & Preserved (Why `r90` cleanup was NOT replayed)

- **Audio (`SoundEffects.js`):** `shot_awp.ogg`, `vo_enemy_down.ogg`, `land_default.ogg`, `mp5_reload.ogg`, `hazmob-sfx/step_metal_0..4.ogg`, and `template-sfx/step_*_1..5.ogg` are all registered/preloaded in `src/audio/SoundEffects.js` (`LICENSED_SFX` / `TEMPLATE_SFX`).
- **KTX2 Transcoder (`public/basis/`):** Referenced by `src/render/PBR.js` (`setTranscoderPath(this.assetUrl('basis/'))`).
- **Zombie FBX + PNGs (`public/third-party/city-zombie/`):** Referenced by `src/ai/EnemyManager.js` (`InfectedCityMan_City_Infected_Man_Body1`, `InfectedCityMan_City_Man_Infected_Outfit1`, `model.fbx`).
- **Poly Haven props & OpenStrike textures:** Referenced by `src/world/MapProps.js`, `src/world/World.js`, `src/main.js`.
- **Menu & integrity files:** `public/menu/logo-fa.webp` (asserted by `test/v15-menu.test.js`), `public/textures/manifest.json` (`test/v10-pbr.test.js`), `NOTICE.md`, `SHA256SUMS`, `CREDITS.md`, `LICENSE.txt`, `FREESOUND-CREDITS.txt`, `README.md`.
- **`src/` modules (196 JS files + CSS):** 194 JS files reachable from `index.html`; `src/dev/OperatorReview.js` reachable from `review.html`; `src/net/RelayTransport.js` unit-tested by `test/relay.test.js` and reserved for Milestone 2 (`C4`). Zero orphan `.js` files in `src/`.
