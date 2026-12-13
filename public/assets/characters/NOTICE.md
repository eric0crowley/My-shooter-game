# Character Assets Notice (`public/assets/characters/`)

## Hyper3D Rodin (Deemos) Zombie Pack — Walker, Screamer, Mutant
- **Provider / Generator:** Hyper3D Rodin (Deemos, https://hyper3d.ai)
- **Plan / Licence:** Hyper3D Rodin Free plan (§5(b) allows output use; attribution recorded per owner directive on 2026-12-13).
- **Pipeline:** Decimated from 500,000-triangle raw Draco meshes to ~74k triangles (`tools/convert-rodin-characters.mjs`), skinned onto the project's 52-bone OwnRig skeleton from canonical `.rodinrig` data, embedded JPEG diffuse textures, `EXT_meshopt_compression`.
- **Included files & provenance:**
  1. **Walker (`walker/model.glb`)**
     - Rodin UUID: `b0d71033-a94f-4f67-ab77-beae6818c00e`
     - Source archive: `zombie.zip` (SHA-256 `712db450de0dc128e7a7d8fddc845288b1fbc813d5835a530291eb1b19ada402`)
     - Output GLB SHA-256: `ba37836aa07e31567c0128bc211485a11e25efa9e6528c6709843fb319ce2eb2`
  2. **Screamer (`screamer/model.glb`)**
     - Rodin UUID: `f8c95a05-d5f5-4e21-819f-3143a1fdc106`
     - Source archive: `zombie2.zip` (SHA-256 `ff66d72693f9df813af79c3b5ff95ae81359130fe202fe474a5a1bf908078a37`)
     - Output GLB SHA-256: `beb781a2f00ce8975c269fa71f06502db268b6017b1ee17a274e8738f2428fe2`
  3. **Mutant (`mutant/model.glb`)**
     - Rodin UUID: `0ba25d0e-ddca-471e-9bf5-76ccdd4b57af`
     - Source archive: `zombie3.zip` (SHA-256 `d31de98b1a5ad65dd5f0ec86e16d2b3d0e7694903b3ea2bfb5bacf9353cba0e0`)
     - Output GLB SHA-256: `b3b364bbb0800edafa7cf94eb886646d4a72e7e06f088cbe4cb5a8035b054387`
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
- **Rejected / Excluded:** The 93 `animations-public/human_*.fbx` clips bundled inside the archives have unverified third-party provenance and were NOT imported into this repository.
