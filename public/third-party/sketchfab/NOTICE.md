# Sketchfab models (v1.5 Lenj Dock map)

Downloaded through the Sketchfab Download API. Every model is licensed **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/).
Changes: converted to metal/roughness, textures resized to 512 px and re-encoded as WebP, meshes joined (gltf-transform). In-game the models are re-scaled and tinted.

| File | Model | Author | Licence |
|---|---|---|---|
| dhow.glb | [Low Poly Ancient Dhow Ship](https://sketchfab.com/3d-models/low-poly-ancient-dhow-ship-f25b4552dce24d379833160dd217db84) | [Nisa Nurul Azizah](https://sketchfab.com/nisanurulazizah) | CC BY 4.0 |
| fishing-boat.glb | [Fishing Boat](https://sketchfab.com/3d-models/fishing-boat-649c006b72e748bf84e7cda011faaff2) | [masterjack20](https://sketchfab.com/masterjack20) | CC BY 4.0 |
| rowboat.glb | [Wooden Boat](https://sketchfab.com/3d-models/wooden-boat-55118b23a5494e4b81eed831b9f8c871) | [o0ozexo0o](https://sketchfab.com/dadndan0091) | CC BY 4.0 |
| wooden-boxes.glb | [Wooden Boxes](https://sketchfab.com/3d-models/wooden-boxes-ddecbe4586594bddb4822a90c0cba222) | [MaX3Dd](https://sketchfab.com/MaX3Dd) | CC BY 4.0 |
| crates-tarp.glb | [Crates And Barrels](https://sketchfab.com/3d-models/crates-and-barrels-5ae3c72285474862a89d69c2f2ad2246) | [SpatialNeglect](https://sketchfab.com/jeandiz) | CC BY 4.0 |
| palm.glb | [Coconut Tree Low poly](https://sketchfab.com/3d-models/coconut-tree-low-poly-8c5d6b661b2f4c37834d87cd187eb907) | [Nodeaxis Interactive](https://sketchfab.com/ar.jethin) | CC BY 4.0 |
| tires.glb | [Old Tires - Dirt (Low Poly)](https://sketchfab.com/3d-models/old-tires-dirt-low-poly-1929673829054c2b8085d743e652acab) | [Berk Gedik](https://sketchfab.com/berkgedik) | CC BY 4.0 |

## Operator bodies (v1.6.1, retargeted to the UAL skeleton with tools/sketchfab-retarget.mjs; CC BY 4.0)
- operators/ksk.glb — "German KSK operator - rigged" by 42manako — https://sketchfab.com/3d-models/german-ksk-operator-rigged-110daf3d1884412989e41dc95866c579
- operators/jungle.glb — "German Bundeswehr soldier - rigged" by 42manako — https://sketchfab.com/3d-models/german-bundeswehr-soldier-rigged-3d7944fea17b494abf220cc11ddabfd1

## Desert Outpost pieces (v1.6.1; CC BY 4.0)
Split into separate pieces and baked to metres with tools/sketchfab-extract.mjs, spec/gloss packs converted to metal/roughness, textures resized to 256–512 px WebP, occlusion and most metal/roughness maps dropped, the store's glass/tiles made alpha-tested.
- desert/shop.glb — "Abandoned / Building / Shop / Old / House" by YadroGames — https://sketchfab.com/3d-models/0ed14367314946b298d9a58db66da040
- desert/shanty.glb — "Shanty / Mansion / Wooden" by YadroGames — https://sketchfab.com/3d-models/cf93dfd6da1640f08ebe051ba280426d
- desert/cabin.glb — "Building / Container / Metal" by YadroGames — https://sketchfab.com/3d-models/36380c606bae46848237e9bbe073fa3b
- desert/fence-*.glb — "Fences / Concretes / Metal / Desert / Old / Pack" by YadroGames — https://sketchfab.com/3d-models/0cbf546419cf499cbabfee3af0916215
- desert/jersey / block / block2 / blockstack / twall / lowwall.glb — "Low / Concretes / Fences / Pack" by YadroGames — https://sketchfab.com/3d-models/d51ae3c04800472fbe1e4a7fdeea4eb4
- desert/cliff-a/b/c, rock-m/s/t.glb — "Desert / Rock / (FIXED) Pack" by YadroGames — https://sketchfab.com/3d-models/00c4468f1bca48509d7d2bd66b564cbc
- desert/hangar.glb — "Abandoned Industrial Hangars - Game Ready" by Fevzi_Beydili — https://sketchfab.com/3d-models/33955ebb463e4efc975b121338d36e56

## Rifle animations for the Immortal (v1.8; CC BY 4.0)
- `assets/characters/immortal/clips-core.glb` → clips `rifleIdle` and `rifleRun` (upper body only) — the
  `Rifle_stand` and `Rifle_run` animations of "Futuristic soldier (lowpoly)" by slagperch3d —
  https://sketchfab.com/3d-models/futuristic-soldier-lowpoly-5ebade1ccbff4adb91ddd3a4d1fcd541 (CC BY 4.0;
  the author animated it with Mixamo). Changes: retargeted onto the Immortal's skeleton with
  tools/retarget-clip.mjs (bone-direction aligned, 30 fps, spine/neck/head/shoulders/arms only). The
  model's mesh and textures are not used.
