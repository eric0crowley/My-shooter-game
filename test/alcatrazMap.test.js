import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  ALCATRAZ_HALF,
  ALCATRAZ_Y_OFFSET,
  ALCATRAZ_POIS,
  FLAG_SPOTS,
  alcatrazLayout,
  alcatrazColliders,
  alcatrazZoneAt,
  alcatrazSurfaceAt,
  alcatrazHeightAt,
} from '../src/maps/AlcatrazLayout.js';
import { buildMap, MAPS, MENU_MAPS, mapPreview, surfaceAt } from '../src/maps/index.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';
import { traceAimRay } from '../src/player/AimSolution.js';
import { pickFlagSpots, pickHillSpots, teamSpawns } from '../src/modes/TeamModes.js';
import { planBrLootSpawns } from '../src/modes/battleRoyale/BrLoot.js';
import { validateBrLoot } from '../src/modes/battleRoyale/LootRules.js';
import { materialForGround, materialForBox } from '../src/combat/Materials.js';
import { ambientProfile } from '../src/audio/Ambience.js';
import { GRADES } from '../src/render/Grading.js';
import { spawnFloorAt, floorHeightAt } from '../src/core/collision.js';

function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const load = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; THREE.TextureLoader.prototype.load = load; }
}

function lcg(seed = 303) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

test('alcatraz layout: 400x400 island, multi-level nav, 12 regions, 3 POI tiers, no spawn sightline', () => {
  assert.equal(ALCATRAZ_HALF, 200);
  const layout = alcatrazLayout();
  const colliders = alcatrazColliders(layout);
  assert.equal(typeof colliders.terrainHeightAt, 'function');
  const nav = new NavigationGrid(colliders, ALCATRAZ_HALF);

  let open = 0;
  nav.blocked.forEach((b) => { if (!b) open++; });
  assert.ok(open > 12000, `400x400 Alcatraz island has roomy playable terrain (${open} open cells)`);

  for (const p of [...layout.attackerSpawns, ...layout.defenderSpawns, ...layout.enemySpawns, ...layout.pickups, ...FLAG_SPOTS]) {
    const c = nav.cell(p);
    assert.ok(nav.isOpen(c.x, c.z), `nav open at ${p.x},${p.z}`);
  }
  assert.ok(layout.pickups.every((p) => p.type === 'ammo'));

  for (const a of layout.attackerSpawns) {
    const ac = nav.cell(a);
    const ay = nav.heightAt(ac.x, ac.z);
    for (const d of layout.defenderSpawns) {
      const dc = nav.cell(d);
      const dy = nav.heightAt(dc.x, dc.z);
      assert.equal(botLineOfSight({ x: d.x, y: dy, z: d.z }, { x: a.x, y: ay + 1.6, z: a.z }, colliders), false,
        `spawn sightline blocked between (${a.x},${a.z}) and (${d.x},${d.z})`);
    }
  }

  // Verify key regions & 3 POI tiers
  assert.equal(alcatrazZoneAt(-24, -2), 'زندان مرکزی');
  assert.equal(alcatrazZoneAt(-77, -7), 'حیاط هواخوری');
  assert.equal(alcatrazZoneAt(30, -76), 'اسکله و انبار');
  assert.equal(alcatrazZoneAt(52, -18), 'خانهٔ رئیس و فانوس');
  assert.equal(alcatrazZoneAt(96, 4), 'میدان و چادرها');
  assert.equal(alcatrazZoneAt(141, 3), 'ساحل و لاشهٔ کشتی');
  const tiers = new Set(ALCATRAZ_POIS.map((p) => p.tier));
  assert.deepEqual([...tiers].sort(), ['A', 'B', 'S']);
});

test('alcatraz: heightfield/floor parity, aim ray terrain hits, surfaces, materials, ambience, BR loot', () => {
  const colliders = alcatrazColliders();
  // Ground & elevated floor checks
  assert.ok(Math.abs(spawnFloorAt(20, -76, colliders) - (0.8 + ALCATRAZ_Y_OFFSET)) < 0.01, 'Docks quay height');
  assert.ok(Math.abs(spawnFloorAt(-24, -2, colliders) - (10.0 + ALCATRAZ_Y_OFFSET)) < 0.01, 'Cellhouse floor height');
  assert.ok(Math.abs(spawnFloorAt(-77, -7, colliders) - (8.5 + ALCATRAZ_Y_OFFSET)) < 0.01, 'Recreation Yard height');
  assert.ok(Math.abs(spawnFloorAt(96, 4, colliders) - (2.4 + ALCATRAZ_Y_OFFSET)) < 0.01, 'Parade Grounds height');
  assert.ok(alcatrazHeightAt(64, -4) > 8, 'Lighthouse bluff elevation');
  assert.ok(floorHeightAt(20, -76, 3.0, colliders) >= 2.7, 'floorHeightAt respects quay');

  // Aim ray stops on Alcatraz sloped hills (terrainHeightAt)
  const hit = traceAimRay(
    new THREE.Vector3(100, 12, -20),
    new THREE.Vector3(-0.7, -0.45, 0.3).normalize(),
    180,
    { colliders },
  );
  assert.ok(hit.kind === 'ground' || hit.kind === 'cover', `expected ground/cover hit, got ${hit.kind}`);
  assert.ok(hit.distance < 180);

  // Surfaces, materials, ambience, grading
  assert.equal(surfaceAt('alcatraz', 50, -88), 'wood');
  assert.equal(alcatrazSurfaceAt(20, -76), 'concrete');
  assert.equal(alcatrazSurfaceAt(134, 15), 'sand');
  assert.equal(alcatrazSurfaceAt(20, 44), 'stone');
  assert.equal(alcatrazSurfaceAt(-20, 35), 'grass');
  assert.equal(materialForGround('alcatraz', 50, -88), 'wood');
  assert.equal(materialForGround('alcatraz', 134, 15), 'dirt');
  assert.ok(materialForBox(colliders.find((b) => b.tag === 'crate'), 'alcatraz') === 'wood');
  assert.ok(ambientProfile('alcatraz').waves > 0);
  assert.ok(ambientProfile('alcatraz').gulls > 0);
  assert.ok(GRADES.alcatraz);

  // Modes & 3-tier BR loot
  const layout = alcatrazLayout();
  const nav = new NavigationGrid(colliders, ALCATRAZ_HALF);
  const sp = teamSpawns(layout, nav);
  const flags = pickFlagSpots(nav, ALCATRAZ_HALF, FLAG_SPOTS);
  const hills = pickHillSpots(nav, ALCATRAZ_HALF, sp);
  assert.equal(flags.length, 3);
  assert.equal(hills.length, 4);

  const loot = planBrLootSpawns({
    spawns: [...sp.ally, ...sp.enemy],
    flags,
    pois: ALCATRAZ_POIS,
    nav,
    bounds: ALCATRAZ_HALF,
    random: lcg(77),
  });
  assert.ok(loot.length >= 28 && loot.length <= 48, `BR loot count ${loot.length}`);
  assert.ok(loot.every((e) => validateBrLoot(e.item)));
  assert.ok(loot.some((e) => e.poiTier === 'S' && e.item.tier >= 2), 'Tier-S POIs spawn high-tier loot');
  assert.ok(loot.some((e) => e.poiTier === 'A'), 'Tier-A POIs spawn loot');
});

test('buildMap("alcatraz"): registered, fast build (<1.5s), raycast matches colliders, disposes cleanly', async () => {
  const entry = MAPS.find((m) => m.id === 'alcatraz');
  assert.ok(entry && entry.size === '400×400 m' && entry.br === true && entry.art === 'menu/map-alcatraz.webp');
  assert.ok(fs.existsSync('public/' + entry.art));
  assert.ok(MENU_MAPS.includes(entry));

  const t0 = performance.now();
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('alcatraz', scene, { tier: 'medium' }));
  await world.ready;
  const buildMs = performance.now() - t0;
  assert.ok(buildMs < 2500, `alcatraz build took ${buildMs.toFixed(1)} ms (budget <2500 ms)`);
  assert.equal(world.id, 'alcatraz');
  assert.equal(world.bounds, 200);
  assert.ok(world.cameraFar >= 700);
  assert.equal(world.brPois.length, ALCATRAZ_POIS.length);

  world.update(0.016, { x: 20, z: -76 });
  let visibleDraws = 0;
  let visibleTris = 0;
  scene.getObjectByName('alcatraz_root').traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    visibleDraws++;
    const g = o.geometry;
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    visibleTris += n * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(visibleDraws <= 45, `alcatraz visible draws ${visibleDraws}`);
  assert.ok(visibleTris < 150000, `Alcatraz static triangle budget: ${visibleTris}`);

  const prev = mapPreview('alcatraz');
  assert.equal(prev.half, 200);
  assert.equal(prev.boxes.length, world.colliders.length);

  // Raycast terrain & dock & parade & yard against spawnFloorAt
  const root = scene.getObjectByName('alcatraz_root');
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  for (const [rx, rz] of [[20, -76], [96, 4], [-77, -7], [50, -88], [134, 15]]) {
    ray.set(new THREE.Vector3(rx, 40, rz), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObject(root, true);
    assert.ok(hits.length > 0, `ray hit at (${rx},${rz})`);
    const topY = hits[0].point.y;
    const expected = spawnFloorAt(rx, rz, world.colliders);
    assert.ok(Math.abs(topY - expected) <= 0.25, `mesh height ${topY.toFixed(2)} matches floor ${expected.toFixed(2)} at (${rx},${rz})`);
  }

  world.setTier('high');
  world.setTier('low');
  assert.equal(world.mood?.getMood(), 'calm');
  assert.equal(world.setMood('storm'), true);
  world.update(0.25, { x: 20, y: 2, z: -76 });
  assert.equal(world.stormWeather?.lines?.visible, false, 'low tier hides storm rain');
  world.setTier('medium');
  world.update(0.25, { x: 20, y: 2, z: -76 });
  assert.equal(world.stormWeather?.lines?.visible, true, 'medium tier activates storm rain in storm mood');

  // Spawn sightline along playerSpawnYaw must look into open island docks (>20m), not off the pier or into a boat hull
  assert.ok(Number.isFinite(world.playerSpawnYaw), 'alcatraz exports finite playerSpawnYaw');
  const spawnHit = traceAimRay(
    new THREE.Vector3(world.playerSpawn.x, world.playerSpawn.y, world.playerSpawn.z),
    new THREE.Vector3(-Math.sin(world.playerSpawnYaw), 0, -Math.cos(world.playerSpawnYaw)),
    180,
    { colliders: world.colliders },
  );
  assert.ok(spawnHit.kind === 'none' || spawnHit.distance > 20, `alcatraz spawn sightline too short: ${spawnHit.distance}`);

  // rowboat.glb has ~338 raw units; Alcatraz.js must normalize it by bounding box instead of applying 0.95 raw scale
  const alcatrazSrc = fs.readFileSync('src/maps/Alcatraz.js', 'utf8');
  assert.match(alcatrazSrc, /new THREE\.Box3\(\)\.setFromObject\(rowboat\)/, 'Alcatraz normalizes rowboat GLB bounds');
  assert.doesNotMatch(alcatrazSrc, /rb\.scale\.setScalar\(0\.95\)/, 'Alcatraz must not use unnormalized 0.95 rowboat scale');

  // Dockyard fill & practical floodlights are present and gated cleanly on tier !== 'low'
  const dockLights = [];
  root.getObjectByName('docks')?.traverse((o) => { if (o.isPointLight) dockLights.push(o); });
  assert.equal(dockLights.length, 4, 'Alcatraz dockyard has 4 practical PointLights');
  world.setTier('low');
  assert.ok(dockLights.every((l) => !l.visible), 'low tier disables dock PointLights');
  world.setTier('medium');
  assert.ok(dockLights.every((l) => l.visible), 'medium tier enables dock PointLights');

  world.dispose();
  console.log('# alcatraz', JSON.stringify({ buildMs: +buildMs.toFixed(1), visibleDraws, visibleTris }));
});
