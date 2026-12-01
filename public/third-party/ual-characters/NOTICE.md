# UAL characters (CC0)
- Animations: Universal Animation Library 1 & 2 (Standard) by Quaternius — CC0 1.0.
  https://opengameart.org/content/universal-animation-library · https://opengameart.org/content/universal-animation-library-2
- Skeleton/mannequin weights: UAL2 mannequin (Quaternius, CC0).
- soldier.glb body: OpenStrike operator "ranger" parts (CC0, see public/openstrike), re-posed and re-skinned to the UAL2 skeleton.
- zombie.glb body: "Infected City Man" (CC0, see ../city-zombie/NOTICE.md), re-skinned to the UAL2 skeleton.
- UAL1 clips were retargeted to the UAL2 skeleton in Blender 4.2 (scripts: work/rig/build_characters.py).
- v0.4: zombie.glb decimated to ~12k triangles with 512px textures; its colour maps are replaced at runtime by a procedural per-role shader (src/ZombieLook.js). No third-party texture was added.
