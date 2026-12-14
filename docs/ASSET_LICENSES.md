# Asset Licences & Provenance Registry

Summary registry of audited third-party and generated assets (complementing `CREDITS.md` and per-folder `NOTICE.md` files).

## 1. Hyper3D Rodin Zombie Characters (`public/assets/characters/{walker,screamer,mutant}/model.glb`)
- **Audit Status:** `PREAUDIT_DONE__LICENSE_CONFIRMED__CONVERTED_3OF3` (2026-12-13, Agent 2 & owner confirmation).
- **Generator / Terms:** Hyper3D Rodin (Deemos) Free plan — Terms §5(b) ("we will not limit your use of such Output"); §2 user-supplied input responsibility. Attribution recorded per owner request.
- **Models & Hashes:**
  | Character | Role(s) in Game | Rodin UUID | Source ZIP SHA-256 | Converted GLB SHA-256 |
  |---|---|---|---|---|
  | Walker | `walker` | `b0d71033-a94f-4f67-ab77-beae6818c00e` | `712db450de0dc128e7a7d8fddc845288b1fbc813d5835a530291eb1b19ada402` | `ef80809ec0822774e9fab2dde0c7c69798d005d70ab37c0011b1db6e3f64cad8` |
  | Screamer | `screamer`, `stalker`, `caller` | `f8c95a05-d5f5-4e21-819f-3143a1fdc106` | `ff66d72693f9df813af79c3b5ff95ae81359130fe202fe474a5a1bf908078a37` | `d377e89767a802b584c128bfc1a1e2c4c9865e52b7aa904209596df40c750885` |
  | Mutant | `mutant`, `breaker` | `0ba25d0e-ddca-471e-9bf5-76ccdd4b57af` | `d31de98b1a5ad65dd5f0ec86e16d2b3d0e7694903b3ea2bfb5bacf9353cba0e0` | `b1aaac504a0a4e613f59c8633d1890629fe4fb8f410804728662736788c1daa3` |
  | Spitter | `spitter` | `24f06ac9-0ff2-4cb1-aff4-2280a7568aa6` | `ScenePocket-24f06ac9.zip` (MD5 `213a8b5acc6727724b712715f095f4d7`) | `25a3a50b49dfab9beacf63708249ccc9828b41907139d24de372184019af87fc` |
  | Tank | `tank` | `d4b372a6-892c-49cd-ae8a-3fc6e41a996f` | `ScenePocket-d4b372a6.zip` | `0f5c42b12778d793dd0f9ad74e5005aaef489feb807a7d9713dd460901c255aa` |
  | Kaveh | `kaveh` (playable operator) | `188ecd95-6ed3-43ba-8baa-b8661929a438` | `ScenePocket-188ecd95.zip` | `473da9d485134514d92ce271ec6bf547007888e9bc0067931458b60c6d823cbb` |
  | Trooper | `trooper` (enemy bot) | — | Decimated via `tools/decimate-ownrig-glb.mjs` (19,892 tris) | `65769ffc33c6eebaa44739634cc637d69a2681313ae95899338bac7ce19469b9` |
  | Heavy | `heavy` (enemy bot) | — | Decimated via `tools/decimate-ownrig-glb.mjs` (19,871 tris) | `0ce949856fd1eefc12592f6debfe7372327a5e1291f003b8602dd0d2919c2edd` |
  | Sniper | `sniper` (enemy bot) | — | Decimated via `tools/decimate-ownrig-glb.mjs` (19,996 tris) | `07ad14d4019d43d0174affd7bb383440c123c45e7c1d38a117727ffb3b57bf4d` |
- **Rejected Assets:** `animations-public/human_000000.fbx`..`human_000092.fbx` (93 clips of unverified provenance) excluded; animations use existing `public/assets/characters/immortal/clips-core.glb` and CC0 `public/third-party/ual-characters/animations.glb`.

## 2. Core Third-Party & Licensed Packs
- **CC0 Packs:** Quaternius UAL 1 & 2 (`public/third-party/ual-characters/`), Poly Haven HDRIs/textures, OpenStrike, 3dmodelscc0, Kenney City Kit (`public/third-party/kenney-city-industrial/`), CC0 SFX (`public/third-party/cc0-sfx/`).
- **CC BY 4.0:** Sketchfab Lenj Dock props (`public/third-party/sketchfab/`) — see `CREDITS.md` for author attributions.
- **Owner-Purchased / Permitted:** Sample Shooter template SFX (`public/licensed/template-sfx/NOTICE.md`), Hazmob FPS SFX (`public/licensed/hazmob-sfx/NOTICE.md`).
- **Removed:** `public/third-party/city-zombie/` (`3.6 MiB`) removed in Phase 2 (`4a016b7`); `public/recovered/` (`6.0 MiB`, 15 legacy unverified APK assets) retired in Phase 2 convergence.
