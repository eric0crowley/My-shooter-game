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
- **Rejected / Excluded:** The 93 `animations-public/human_*.fbx` clips bundled inside the archives have unverified third-party provenance and were NOT imported into this repository.
