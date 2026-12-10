# CC0 guns
Source: "Free CC0 Guns & Explosives Pack" by 3dmodelscc0 — https://3dmodelscc0.itch.io/free-cc0-guns-explosives-pack (CC0 1.0)
GLB conversion: https://github.com/BoQsc/cc0-guns-explosives-pack-glb (release 0).
Changes: merged parts, trigger at origin, muzzle down -Z, real-world length, textures resized to 1024/256 JPEG,
DirectX normal maps converted to OpenGL (script: work/guns/normalize.py).
Files: ak47, m4a1, makarov, shotgun, bot_rifle (low-texture AK-47 for NPCs), sniper (v0.6; Bolt and Magazine kept as
separate nodes for the bolt-cycle / reload animation — script: work/guns/normalize_parts.py).
Note: `frag.glb` (184,316 B, unreferenced in v1.9.45) was moved out of `public/` to `legacy/unused-r97/cc0-guns/frag.glb` during A4 cleanup.
Weapon skins are procedural shaders (src/WeaponSkins.js), original work.
