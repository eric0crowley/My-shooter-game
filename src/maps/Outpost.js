import { openYaw } from '../modes/GunGame.js';
import * as THREE from 'three';
import { createPickups } from '../world/World.js';
import { FLAT_PBR } from '../render/PBR.js';
import { BoxBatch, tint } from './BoxBatch.js';
import { loadModelProps } from './ModelProps.js';
import { OUTPOST_HALF, FENCE_H, MODELS, SITES, SHOP, FLAG_SPOTS, outpostLayout, outpostColliders, outpostZoneAt } from './OutpostLayout.js';

// v1.6.1 "Desert Outpost" (پاسگاه کویر) — the first map built from real
// Sketchfab models instead of procedural boxes: the general store, shanty
// houses, hangars, cabins, concrete barriers, fences and cliffs are artist-made
// meshes with their own textures (CC BY — NOTICE.md). Each model is ONE
// InstancedMesh per source mesh (ModelProps.js), so the whole compound costs a
// few dozen draw calls. Without a loader (tests / offline) every model falls back
// to a box of its exact footprint.

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

// Out-of-bounds sandstone: [file, x, z, rotY, scale] — west/east walls (inner face at |x| ≈ 29.5),
// then hills behind the north and south fences. Point-mirrored like the compound.
const CLIFFS_HALF = [
  ['cliff-a', -40.2, -17, Math.PI / 2, 1], ['cliff-c', -37.6, 2.5, 0, 1], ['cliff-b', -35.8, 17.5, Math.PI / 2, 1],
  ['cliff-a', -44, 36, 0, 1.1], ['rock-m', -33.5, -31.5, .4, 1], ['rock-m', -34.8, 28.6, 2.1, .9],
  ['cliff-b', -12, -46, .3, 1.3], ['cliff-c', 12, -50, 2.6, 1.2], ['rock-m', 0, -40, 1.2, 1.1], ['rock-m', 24, -41, 3.4, .8],
];
const CLIFFS = [...CLIFFS_HALF, ...CLIFFS_HALF.map(([f, x, z, r, s]) => [f, -x, -z, r + Math.PI, s])];
const FENCES = ['fence-base', 'fence-half', 'fence-wood', 'fence-empty'];

export function buildOutpost(scene, { assetUrl, pbr = FLAT_PBR } = {}) {
  const H = OUTPOST_HALF;
  const layout = outpostLayout();
  const colliders = outpostColliders(layout);
  const root = new THREE.Group(); root.name = 'outpost'; root.userData.batchable = true; scene.add(root);
  const r = rng(2611);

  const flat = (color, roughness = .85, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const matteBase = flat(0xffffff, .9);
  const metalBase = flat(0xffffff, .65, .35);
  const M = {
    conc: pbr.material('concrete', { color: 0xc9bca6, metres: 3 }),
    wood: tint(matteBase, 0x6e5236),
    wire: tint(metalBase, 0x3a3530),
    paint: tint(matteBase, 0xffd34a),
    stone: tint(matteBase, 0xc9a27e),
    rust: tint(metalBase, 0x7a4e33),
    beacon: new THREE.MeshStandardMaterial({ color: 0xff6b35, emissive: 0xff4518, emissiveIntensity: 1.35, roughness: .4 }),
  };
  const batch = new BoxBatch();
  const far = new BoxBatch();
  const fb = new BoxBatch(); // stand-ins when a model can't load

  // ---------- ground: compound sand, a packed-dirt track through the middle, outer desert ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), pbr.material('sand', { color: 0xe3c79c }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; root.add(ground);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), pbr.material('sand', { color: 0xd9bb8e, macro: .3 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -.03; root.add(outer);
  batch.add(M.conc, 0, .01, 0, 5, .02, 2 * H + 30, 0, 0xb59a74); // vehicle track (spawn to spawn, under the store)
  for (const sx of [-2.35, 2.35]) batch.add(M.stone, sx, .022, 0, .28, .025, 2 * H + 26, 0, 0xa88f6a); // compacted wheel ruts/curbs
  for (const p of layout.pieces.filter(q => q.model === 'shed' || q.model === 'shop')) // concrete pads under buildings
    batch.add(M.conc, (p.minX + p.maxX) / 2, .03, (p.minZ + p.maxZ) / 2, p.maxX - p.minX + 1.6, .06, p.maxZ - p.minZ + 1.6, 0, 0xbdb3a2);
  // Store overhead corrugated porch awning (above player height, zero collider impact)
  batch.add(M.rust, SHOP.x - .9, 3.45, SHOP.z + 4.9, 6.4, .09, 2.1);
  batch.addCorniceBand(M.wood, SHOP.x - .9, 3.52, SHOP.z + 4.9, 6.4, 2.1, .14, .08);
  for (const px of [SHOP.x - 3.9, SHOP.x + 2.1]) batch.addPillarTrim(M.wood, px, SHOP.z + 5.75, 0, 3.5, .14, { trimMat: M.conc });
  batch.addConduitRun(M.wire, -18, 3.7, -34.5, 18, -34.5, { thickness: .04, hangerStep: 9 });
  // Tactical S&D site boundary markers + center crosses (all merged in M.paint)
  for (const s of [SITES.A, SITES.B]) {
    batch.add(M.paint, s.x, .07, s.z, 2.6, .012, .16);
    batch.add(M.paint, s.x, .07, s.z, .16, .012, 2.6);
    const arm = 3.2;
    batch.add(M.paint, s.x, .07, s.z - arm, arm * 2, .012, .12);
    batch.add(M.paint, s.x, .07, s.z + arm, arm * 2, .012, .12);
    batch.add(M.paint, s.x - arm, .07, s.z, .12, .012, arm * 2);
    batch.add(M.paint, s.x + arm, .07, s.z, .12, .012, arm * 2);
  }

  // ---------- out of bounds: power line along the north / south roads, distant watchtowers & ruins ----------
  for (const zs of [-1, 1]) for (let x = -36; x <= 36; x += 12) {
    const z = zs * 34.5;
    far.add(M.wood, x, 3.6, z, .26, 7.2, .26);
    far.add(M.wood, x, 6.7, z, .14, .14, 2.2);
    if (x < 36) for (const dz of [-1, 0, 1]) far.beam(M.wire, [x, 6.75, z + dz * .9], [x + 12, 6.75, z + dz * .9], .03);
  }
  for (const [wx, wz] of [[-35, -33], [35, 33]]) {
    for (const dx of [-1.1, 1.1]) for (const dz of [-1.1, 1.1]) far.add(M.wood, wx + dx, 3.8, wz + dz, .22, 7.6, .22);
    far.add(M.wood, wx, 7.7, wz, 3.0, .2, 3.0);
    far.add(M.rust, wx, 9.8, wz, 2.7, .14, 2.7);
    far.add(M.wire, wx, 11.4, wz, .12, 3.2, .12);
    far.add(M.beacon, wx, 13.05, wz, .28, .28, .28);
  }
  for (let k = 0; k < 8; k++) { // mud-brick ruins far beyond the fences
    const zs = k % 2 ? 1 : -1, x = -32 + k * 9 + r() * 4, z = zs * (40 + r() * 10), w = 3 + r() * 4, hh = 1.4 + r() * 2.4;
    far.add(M.stone, x, hh / 2, z, w, hh, 2.5 + r() * 3, r() * .8, 0xc8a47c);
  }

  // ---------- Sketchfab models ----------
  const byModel = {};
  for (const p of layout.pieces) (byModel[p.model] ||= []).push({ x: p.x, y: 0, z: p.z, rotY: p.rotY });
  const standIn = (key, color) => () => {
    for (const p of layout.pieces.filter(q => q.model === key)) fb.add(M.conc, (p.minX + p.maxX) / 2, p.h / 2, (p.minZ + p.maxZ) / 2, p.maxX - p.minX, p.h, p.maxZ - p.minZ, 0, color);
  };
  const STAND_IN = { shop: 0x9c7b58, shanty: 0x8a6a4a, hangar: 0x7a4e33, shed: 0x8a8460, rockS: 0xc9a27e, rockT: 0xc9a27e, tires: 0x222222, crates: 0x8a6a4a, cargo: 0x2f5f9a };
  const NO_SHADOW_PROPS = new Set(['tires', 'crates', 'cargo', 'rockS', 'rockT', 'shed', 'jersey', 'block', 'block2', 'lowwall']);
  const ATLAS_MODELS = new Set(['shop', 'shanty', 'cargo']);
  const BLOCK_ATLAS = new Set(['block', 'block2', 'jersey', 'lowwall']);
  const ROCK_ATLAS = new Set(['rockS', 'rockT']);
  const specs = {};
  for (const [key, list] of Object.entries(byModel)) {
    const m = MODELS[key];
    const atlasGroup = BLOCK_ATLAS.has(key) ? 'outpost-blocks' : (ROCK_ATLAS.has(key) ? 'outpost-cliffs' : undefined);
    specs[key] = {
      file: m.file,
      fit: m.fit || 1,
      placements: list,
      castShadow: !NO_SHADOW_PROPS.has(key),
      atlas: ATLAS_MODELS.has(key),
      atlasGroup,
      fallback: standIn(key, STAND_IN[key] ?? 0xbdb3a2),
      tint: key.startsWith('rock') ? 0xe8d2bc : null,
    };
  }
  // fences: 3 m segments along the north and south edges (variants mixed, door-gap free)
  const fences = Object.fromEntries(FENCES.map(f => [f, []]));
  for (const zs of [-1, 1]) for (let i = 0; i < 20; i++) {
    const x = -H + 1.5 + i * 3, f = FENCES[(i * 7 + (zs > 0 ? 3 : 0)) % FENCES.length];
    fences[f].push({ x, y: 0, z: zs * (H - .05), rotY: zs > 0 ? Math.PI : 0 });
  }
  for (const [f, list] of Object.entries(fences)) specs[f] = { file: `desert/${f}.glb`, fit: 1, placements: list, castShadow: false, atlasGroup: 'outpost-fences', fallback: () => { for (const p of list) fb.add(M.conc, p.x, FENCE_H / 2, p.z, 3, FENCE_H, .45, 0, 0xb8ad98); } };
  // cliffs (no shadows: they are outside the compound)
  const cliffs = {};
  for (const [f, x, z, rotY, scale] of CLIFFS) (cliffs[f] ||= []).push({ x, y: -.4, z, rotY, scale });
  for (const [f, list] of Object.entries(cliffs)) specs[f] = { file: `desert/${f}.glb`, fit: 1, placements: list, castShadow: false, receiveShadow: false, atlasGroup: 'outpost-cliffs', tint: 0xe8d2bc, fallback: () => { for (const p of list) far.add(M.stone, p.x, 5 * p.scale, p.z, 14 * p.scale, 10 * p.scale, 14 * p.scale, p.rotY); } };

  const ready = loadModelProps(root, assetUrl, specs).then((loaded) => {
    if (fb.count) fb.build(root, { castShadow: true });
    if (far.count) far.build(root, { castShadow: false, receiveShadow: false });
    return loaded;
  });

  const meshes = batch.build(root, { castShadow: false });

  // ---------- light: hard desert sun, high and slightly west ----------
  const pickups = createPickups(scene, layout.pickups);
  scene.add(new THREE.HemisphereLight(0xfff2dc, 0xb8946a, 1.3));
  const sun = new THREE.DirectionalLight(0xffe2b8, 2.6);
  sun.position.set(-22, 38, 14); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 120 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .02; scene.add(sun);

  return {
    id: 'outpost',
    colliders,
    bounds: H,
    pickups,
    barrelSpots: layout.barrelSpots,
    playerSpawnYaw: openYaw(layout.playerSpawn, colliders),
    playerSpawn: new THREE.Vector3(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z),
    enemySpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    attackerSpawns: layout.attackerSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    defenderSpawns: layout.defenderSpawns.map(s => new THREE.Vector3(s.x, 0, s.z)),
    sites: SITES,
    flagSpots: FLAG_SPOTS,
    zoneAt: outpostZoneAt,
    atmosphere: { background: 0xe6d2b0, fog: [0xe6d2b0, 60, 200] },
    sky: { horizon: 0xf0dcb8, zenith: 0x5f9ad0, sun: [-22, 38, 14] },
    grading: 'outpost',
    decalExtras: [],
    skyline: false,
    mapProps: false,
    ready: Promise.all([pbr.ready, ready]).then(() => root),
    stats: { boxes: batch.count + far.count, meshes: meshes.length },
    update() {},
  };
}
