# Asset and reference notes

## Included third-party assets

Poly Haven publishes its assets under CC0: https://polyhaven.com/license . Included models are `old_military_crate`, `barrel_03`, `portable_generator`, `worn_metal_rack`, `modular_wooden_pier` and `modular_chainlink_fence`. Some meshes were simplified; generator and rack textures were resized for this build. The chain-link appearance is regenerated as a transparent canvas texture because the source preview material's opacity did not survive JPEG packing.

Included textures originate from Poly Haven: `white_bricks`, `factory_brick`, `peeling_painted_wall`, `concrete_wall_008`, `gravel_concrete_03`, `rock_boulder_dry`, `leafy_grass`, `aerial_beach_01`, `clay_roof_tiles_02`, `old_wood_floor`, `rusty_metal_05` and `aerial_grass_rock`. Some color adjustments, the terrain composite, procedural foliage, sky, water and signage were authored or generated for this study. Three.js is MIT-licensed and its notice is embedded in the HTML.

## Visual reference, not embedded game geometry

- Activision's COD Mobile overview: https://www.callofduty.com/blog/2020/10/Alcatraz-in-Call-of-Duty-Mobile
- Activision's Black Ops 4 destination overview: https://www.callofduty.com/blog/2019-04/take-a-tour-of-alcatraz.html
- Island scan inspected as a reference only: https://sketchfab.com/3d-models/alcatraz-island-86a8cac8621e4403882cf1dd6ab0f321

The generated map uses an independently authored approximation; neither the COD game mesh nor the referenced island scan is embedded as the final map. The supplied game package was inspected read-only to compare visual style; its source files and restricted Sourcebank assets were not copied into this map.

## Inspiration-only review after the standalone build

- Existing Kheshm Nabard r96 snapshot maps were rendered read-only with test lighting; Harbor, Lenj, Outpost, Shahrak, Persepolis, Range and the other prior reviewed maps informed the placement of industrial detail, cover, coastal scenery, road infrastructure and material contrast. These screenshots do not establish the appearance or content of a newer game version.
- The Sourcebank's A3 inventory/reuse queue, the FPS-source index, procedural-sample index and Lone Oak clean-room documentation were inspected as references. The Sourcebank is larger than the selected reports and was not exhaustively inspected asset by asset. No game/Sourcebank asset or code was imported; the game-specific source files and protected sync area were not modified. The dated A3 inventory marks Sourcebank reuse as not yet approved; no release approval is implied by this study.
- The current map's freight, workboat, quay stains, tent fabric and ground-cover meshes are independently authored for this map. The Sourcebank inspired broad ideas such as avoiding vegetation on paths and spatially culling patches, not copied implementation.
