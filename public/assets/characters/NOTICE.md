# Character Assets Notice (`public/assets/characters/`)

## Hyper3D Rodin (Deemos) Zombie Pack — Walker, Screamer, Mutant
- **Provider / Generator:** Hyper3D Rodin (Deemos, https://hyper3d.ai)
- **Plan / Licence:** Hyper3D Rodin Free plan (§5(b) allows output use; attribution recorded per owner directive on 2026-12-13).
- **Pipeline:** Decimated from 500,000-triangle raw Draco meshes to ~20k triangles (`tools/convert-rodin-characters.mjs` / `tools/decimate-ownrig-glb.mjs`), skinned onto the project's 52-bone OwnRig skeleton from canonical `.rodinrig` data, embedded JPEG diffuse textures, `EXT_meshopt_compression`.
- **Included files & provenance:**
  1. **Walker (`walker/model.glb`, 19,997 tris)**
     - Rodin UUID: `b0d71033-a94f-4f67-ab77-beae6818c00e`
     - Source archive: `zombie.zip` (SHA-256 `712db450de0dc128e7a7d8fddc845288b1fbc813d5835a530291eb1b19ada402`)
     - Output GLB SHA-256: `ef80809ec0822774e9fab2dde0c7c69798d005d70ab37c0011b1db6e3f64cad8`
  2. **Screamer (`screamer/model.glb`, 19,993 tris)**
     - Rodin UUID: `f8c95a05-d5f5-4e21-819f-3143a1fdc106`
     - Source archive: `zombie2.zip` (SHA-256 `ff66d72693f9df813af79c3b5ff95ae81359130fe202fe474a5a1bf908078a37`)
     - Output GLB SHA-256: `d377e89767a802b584c128bfc1a1e2c4c9865e52b7aa904209596df40c750885`
  3. **Mutant (`mutant/model.glb`, 19,621 tris)**
     - Rodin UUID: `0ba25d0e-ddca-471e-9bf5-76ccdd4b57af`
     - Source archive: `zombie3.zip` (SHA-256 `d31de98b1a5ad65dd5f0ec86e16d2b3d0e7694903b3ea2bfb5bacf9353cba0e0`)
     - Output GLB SHA-256: `b1aaac504a0a4e613f59c8633d1890629fe4fb8f410804728662736788c1daa3`
  4. **Spitter (`spitter/model.glb`, 19,687 tris)**
     - Rodin UUID: `24f06ac9-0ff2-4cb1-aff4-2280a7568aa6`
     - Source archive: `ScenePocket-24f06ac9.zip` (MD5 `213a8b5acc6727724b712715f095f4d7`)
     - Output GLB SHA-256: `25a3a50b49dfab9beacf63708249ccc9828b41907139d24de372184019af87fc`
  5. **Tank (`tank/model.glb`, 19,572 tris)**
     - Rodin UUID: `d4b372a6-892c-49cd-ae8a-3fc6e41a996f`
     - Source archive: `ScenePocket-d4b372a6.zip`
     - Output GLB SHA-256: `0f5c42b12778d793dd0f9ad74e5005aaef489feb807a7d9713dd460901c255aa`
  6. **Kaveh (`kaveh/model.glb`, 19,544 tris, playable `OperatorMenu` operator)**
     - Rodin UUID: `188ecd95-6ed3-43ba-8baa-b8661929a438`
     - Source archive: `ScenePocket-188ecd95.zip`
     - Output GLB SHA-256: `473da9d485134514d92ce271ec6bf547007888e9bc0067931458b60c6d823cbb`
  7. **Trooper (`trooper/model.glb`, 19,892 tris, enemy operator bot)**
     - Pipeline: Decimated to ~20k triangles via `tools/decimate-ownrig-glb.mjs`, `EXT_meshopt_compression`
     - Output GLB SHA-256: `65769ffc33c6eebaa44739634cc637d69a2681313ae95899338bac7ce19469b9`
  8. **Heavy (`heavy/model.glb`, 19,871 tris, enemy operator bot)**
     - Pipeline: Decimated to ~20k triangles via `tools/decimate-ownrig-glb.mjs`, `EXT_meshopt_compression`
     - Output GLB SHA-256: `0ce949856fd1eefc12592f6debfe7372327a5e1291f003b8602dd0d2919c2edd`
  9. **Sniper (`sniper/model.glb`, 19,996 tris, enemy operator bot)**
     - Pipeline: Decimated to ~20k triangles via `tools/decimate-ownrig-glb.mjs`, `EXT_meshopt_compression`
     - Output GLB SHA-256: `07ad14d4019d43d0174affd7bb383440c123c45e7c1d38a117727ffb3b57bf4d`
- **Rejected / Excluded:** The 93 `animations-public/human_*.fbx` clips bundled inside the archives have unverified third-party provenance and were NOT imported into this repository.
