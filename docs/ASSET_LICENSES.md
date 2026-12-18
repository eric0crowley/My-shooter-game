# Asset Licences & Provenance Registry

Summary registry of audited third-party and generated assets (complementing `CREDITS.md` and per-folder `NOTICE.md` files).

## 1. Hyper3D Rodin Zombie Characters (`public/assets/characters/{walker,screamer,mutant}/model.glb`)
- **Audit Status:** `PREAUDIT_DONE__LICENSE_CONFIRMED__CONVERTED_3OF3` (2026-12-13, Agent 2 & owner confirmation).
- **Generator / Terms:** Hyper3D Rodin (Deemos) Free plan — Terms §5(b) ("we will not limit your use of such Output"); §2 user-supplied input responsibility. Attribution recorded per owner request.
- **Models & Hashes:**
  | Character | Role(s) in Game | Rodin UUID | Source ZIP SHA-256 | Converted GLB SHA-256 |
  |---|---|---|---|---|
  | Walker | `walker` | `b0d71033-a94f-4f67-ab77-beae6818c00e` | `712db450de0dc128e7a7d8fddc845288b1fbc813d5835a530291eb1b19ada402` | `01fe207fb9d37c92d36f98176d051891fc2a606ef2d11a446ec52e2697f29c3d` |
  | Screamer | `screamer`, `stalker`, `caller` | `f8c95a05-d5f5-4e21-819f-3143a1fdc106` | `ff66d72693f9df813af79c3b5ff95ae81359130fe202fe474a5a1bf908078a37` | `6e12f58010609a5b3a6efc42b6e007db859e54a7be3d2ffbeb59fcd5b2e7f388` |
  | Mutant | `mutant`, `breaker` | `0ba25d0e-ddca-471e-9bf5-76ccdd4b57af` | `d31de98b1a5ad65dd5f0ec86e16d2b3d0e7694903b3ea2bfb5bacf9353cba0e0` | `72941ac6fcc61a1f21678e640686c556818d01711a0430237b955b725c905acd` |
  | Spitter | `spitter` | `24f06ac9-0ff2-4cb1-aff4-2280a7568aa6` | `ScenePocket-24f06ac9.zip` (MD5 `213a8b5acc6727724b712715f095f4d7`) | `ee6c5534f365201b0fe4b06d5681e00b6ebb436d4c51636a3f3c927961d8c2c4` |
  | Tank | `tank` | `d4b372a6-892c-49cd-ae8a-3fc6e41a996f` | `ScenePocket-d4b372a6.zip` | `a2f6332a25cbf26eb8bf9e9959881db0b34c8d69d8c5031f10f5230513171794` |
  | Kaveh | `kaveh` (playable operator) | `188ecd95-6ed3-43ba-8baa-b8661929a438` | `ScenePocket-188ecd95.zip` | `6ad5b4dfa13b679e4239a28da305d3e82bf29d0cb4832b817a3a785e11ea815f` |
  | Trooper | `trooper` (enemy bot) | `cff4c71e-bbc7-4cc2-9b83-c47c0c2bee3f` | `trooper.zip` (20,000 tris) | `285e2679691fc548e04186f673128b005d9258ef391c44bf13d39f6bb3b9641b` |
  | Heavy | `heavy` (enemy bot) | `0c97aad8-95ae-47e6-9769-596a1af28f11` | `heavy.zip` (19,998 tris) | `b1c7a859496143d173bbd6d8b438c046eb9b3efbe29ec47d1703f5524dcf9174` |
  | Sniper | `sniper` (enemy bot) | `b08bd47d-a3e7-40d9-b5d8-54a2e360f19c` | `sniper.zip` (20,000 tris) | `eaa25b2c9413d4971351b32be0b8455d27d4e34643d1e940ea5f44e29d8517cd` |
- **Rejected Assets:** `animations-public/human_000000.fbx`..`human_000092.fbx` (93 clips of unverified provenance) excluded; animations use existing `public/assets/characters/immortal/clips-core.glb` and CC0 `public/third-party/ual-characters/animations.glb`.

## 2. Core Third-Party & Licensed Packs
- **CC0 Packs:** Quaternius UAL 1 & 2 (`public/third-party/ual-characters/`), Poly Haven HDRIs/textures, OpenStrike, 3dmodelscc0, Kenney City Kit (`public/third-party/kenney-city-industrial/`), CC0 SFX (`public/third-party/cc0-sfx/`).
- **CC BY 4.0:** Sketchfab Lenj Dock props (`public/third-party/sketchfab/`) — see `CREDITS.md` for author attributions.
- **Owner-Purchased / Permitted:** Sample Shooter template SFX (`public/licensed/template-sfx/NOTICE.md`), Hazmob FPS SFX (`public/licensed/hazmob-sfx/NOTICE.md`).
- **Removed:** `public/third-party/city-zombie/` (`3.6 MiB`) removed in Phase 2 (`4a016b7`); `public/recovered/` (`6.0 MiB`, 15 legacy unverified APK assets) retired in Phase 2 convergence.
