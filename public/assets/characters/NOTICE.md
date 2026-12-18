# Character Assets Notice (`public/assets/characters/`)

## Hyper3D Rodin (Deemos) Zombie Pack — Walker, Screamer, Mutant
- **Provider / Generator:** Hyper3D Rodin (Deemos, https://hyper3d.ai)
- **Plan / Licence:** Hyper3D Rodin Free plan (§5(b) allows output use; attribution recorded per owner directive on 2026-12-13).
- **Pipeline:** Decimated from 500,000-triangle raw Draco meshes to ~20k triangles (`tools/convert-rodin-characters.mjs` / `tools/decimate-ownrig-glb.mjs`), skinned onto the project's 52-bone OwnRig skeleton from canonical `.rodinrig` data, embedded JPEG diffuse textures, `EXT_meshopt_compression`.
- **Included files & provenance:**
  1. **Walker (`walker/model.glb`, 20,000 tris)**
     - Rodin UUID: `b0d71033-a94f-4f67-ab77-beae6818c00e`
     - Source archive: `zombie.zip` (SHA-256 `712db450de0dc128e7a7d8fddc845288b1fbc813d5835a530291eb1b19ada402`)
     - Output GLB SHA-256: `01fe207fb9d37c92d36f98176d051891fc2a606ef2d11a446ec52e2697f29c3d`
  2. **Screamer (`screamer/model.glb`, 19,998 tris)**
     - Rodin UUID: `f8c95a05-d5f5-4e21-819f-3143a1fdc106`
     - Source archive: `zombie2.zip` (SHA-256 `ff66d72693f9df813af79c3b5ff95ae81359130fe202fe474a5a1bf908078a37`)
     - Output GLB SHA-256: `6e12f58010609a5b3a6efc42b6e007db859e54a7be3d2ffbeb59fcd5b2e7f388`
  3. **Mutant (`mutant/model.glb`, 20,000 tris)**
     - Rodin UUID: `0ba25d0e-ddca-471e-9bf5-76ccdd4b57af`
     - Source archive: `zombie3.zip` (SHA-256 `d31de98b1a5ad65dd5f0ec86e16d2b3d0e7694903b3ea2bfb5bacf9353cba0e0`)
     - Output GLB SHA-256: `72941ac6fcc61a1f21678e640686c556818d01711a0430237b955b725c905acd`
  4. **Spitter (`spitter/model.glb`, 19,998 tris)**
     - Rodin UUID: `24f06ac9-0ff2-4cb1-aff4-2280a7568aa6`
     - Source archive: `ScenePocket-24f06ac9.zip` (MD5 `213a8b5acc6727724b712715f095f4d7`)
     - Output GLB SHA-256: `ee6c5534f365201b0fe4b06d5681e00b6ebb436d4c51636a3f3c927961d8c2c4`
  5. **Tank (`tank/model.glb`, 20,000 tris)**
     - Rodin UUID: `d4b372a6-892c-49cd-ae8a-3fc6e41a996f`
     - Source archive: `ScenePocket-d4b372a6.zip`
     - Output GLB SHA-256: `a2f6332a25cbf26eb8bf9e9959881db0b34c8d69d8c5031f10f5230513171794`
  6. **Kaveh (`kaveh/model.glb`, 19,998 tris, playable `OperatorMenu` operator)**
     - Rodin UUID: `188ecd95-6ed3-43ba-8baa-b8661929a438`
     - Source archive: `ScenePocket-188ecd95.zip`
     - Output GLB SHA-256: `6ad5b4dfa13b679e4239a28da305d3e82bf29d0cb4832b817a3a785e11ea815f`
  7. **Trooper (`trooper/model.glb`, 20,000 tris, enemy operator bot)**
     - Rodin UUID: `cff4c71e-bbc7-4cc2-9b83-c47c0c2bee3f`
     - Source archive: `trooper.zip`
     - Output GLB SHA-256: `285e2679691fc548e04186f673128b005d9258ef391c44bf13d39f6bb3b9641b`
  8. **Heavy (`heavy/model.glb`, 19,998 tris, enemy operator bot)**
     - Rodin UUID: `0c97aad8-95ae-47e6-9769-596a1af28f11`
     - Source archive: `heavy.zip`
     - Output GLB SHA-256: `b1c7a859496143d173bbd6d8b438c046eb9b3efbe29ec47d1703f5524dcf9174`
  9. **Sniper (`sniper/model.glb`, 20,000 tris, enemy operator bot)**
     - Rodin UUID: `b08bd47d-a3e7-40d9-b5d8-54a2e360f19c`
     - Source archive: `sniper.zip`
     - Output GLB SHA-256: `eaa25b2c9413d4971351b32be0b8455d27d4e34643d1e940ea5f44e29d8517cd`
- **Rejected / Excluded:** The 93 `animations-public/human_*.fbx` clips bundled inside the archives have unverified third-party provenance and were NOT imported into this repository.
