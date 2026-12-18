import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  ISLAND_HALF,
  ISLAND_POIS,
  FLAG_SPOTS,
  islandLayout,
  islandColliders,
  islandZoneAt,
  islandSurfaceAt,
} from '../src/maps/IslandLayout.js';
import { buildMap, MAPS, MENU_MAPS, mapPreview, surfaceAt } from '../src/maps/index.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';
import { pickFlagSpots, pickHillSpots, teamSpawns } from '../src/modes/TeamModes.js';
import { planBrLootSpawns } from '../src/modes/battleRoyale/BrLoot.js';
import { validateBrLoot } from '../src/modes/battleRoyale/LootRules.js';
import { materialForGround, materialForBox } from '../src/combat/Materials.js';
import { ambientProfile } from '../src/audio/Ambience.js';
import { GRADES } from '../src/render/Grading.js';
import { spawnFloorAt } from '../src/core/collision.js';

function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const load = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; THREE.TextureLoader.prototype.load = load; }
}

function lcg(seed = 202) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

test('island layout: 280x280 open island, all open cells connected, 5 regions, no spawn sightline', () => {
  assert.equal(ISLAND_HALF, 140);
  const layout = islandLayout();
  const colliders = islandColliders(layout);
  const nav = new NavigationGrid(colliders, ISLAND_HALF);

  const start = nav.nearestOpen(nav.cell(layout.playerSpawn));
  const seen = new Set([start.z * nav.width + start.x]);
  const queue = [start];
  while (queue.length) {
    const c = queue.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c.x + dx, z = c.z + dz, id = z * nav.width + x;
      if (nav.isOpen(x, z) && !seen.has(id)) {
        seen.add(id);
        queue.push({ x, z });
      }
    }
  }
  let open = 0;
  nav.blocked.forEach((b) => { if (!b) open++; });
  assert.equal(seen.size, open, 'every open cell on the island is reachable');
  assert.ok(open > 12000, `280x280 island has roomy playable terrain (${open} open cells)`);

  for (const p of [...layout.attackerSpawns, ...layout.defenderSpawns, ...layout.enemySpawns, ...layout.pickups, ...FLAG_SPOTS]) {
    const c = nav.cell(p);
    assert.ok(nav.isOpen(c.x, c.z), `nav open at ${p.x},${p.z}`);
    assert.equal(spawnFloorAt(p.x, p.z, colliders), 0);
  }
  assert.ok(layout.pickups.every(p => p.type === 'ammo'));

  for (const a of layout.attackerSpawns) {
    for (const d of layout.defenderSpawns) {
      assert.equal(botLineOfSight({ x: d.x, y: 0, z: d.z }, { x: a.x, y: 1.6, z: a.z }, colliders), false,
        `spawn sightline blocked between (${a.x},${a.z}) and (${d.x},${d.z})`);
    }
  }

  // All 5 regions & 3 POI tiers present
  assert.equal(islandZoneAt(0, 0), 'قله و دکل مخابرات');
  assert.equal(islandZoneAt(0, -90), 'پایگاه رادار و آشیانه');
  assert.equal(islandZoneAt(0, 110), 'اسکلهٔ ماهیگیری');
  assert.equal(islandZoneAt(-90, -16), 'روستای نخلستان غرب');
  assert.equal(islandZoneAt(86, 2), 'ویرانه‌های صخره‌ای شرق');
  const tiers = new Set(ISLAND_POIS.map(p => p.tier));
  assert.deepEqual([...tiers].sort(), ['A', 'B', 'S']);
});

test('island: surfaces, materials, grading, ambience, and BR 3-tier POI loot clustering', () => {
  const colliders = islandColliders();
  assert.equal(surfaceAt('island', 0, 110), 'wood');
  assert.equal(islandSurfaceAt(0, 110), 'wood');
  assert.equal(islandSurfaceAt(-18, 0), 'stone');
  assert.equal(islandSurfaceAt(0, -90), 'concrete');
  assert.equal(islandSurfaceAt(0, 40), 'gravel');
  assert.equal(islandSurfaceAt(118, 80), 'sand');
  assert.equal(islandSurfaceAt(-70, 30), 'grass');
  assert.equal(materialForGround('island', 0, 110), 'wood');
  assert.equal(materialForGround('island', -18, 0), 'stone');
  assert.equal(materialForGround('island', 0, -90), 'concrete');
  assert.equal(materialForGround('island', 118, 80), 'dirt');
  assert.equal(materialForGround('island', -70, 30), 'dirt');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'pier'), 'island'), 'wood');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'sandbag'), 'island'), 'dirt');
  assert.ok(ambientProfile('island').waves > 0);
  assert.ok(ambientProfile('island').gulls > 0);
  assert.ok(GRADES.island);

  const layout = islandLayout();
  const nav = new NavigationGrid(colliders, ISLAND_HALF);
  const sp = teamSpawns(layout, nav);
  const flags = pickFlagSpots(nav, ISLAND_HALF, FLAG_SPOTS);
  const hills = pickHillSpots(nav, ISLAND_HALF, sp);
  assert.equal(flags.length, 3);
  assert.equal(hills.length, 4);

  const loot = planBrLootSpawns({
    spawns: [...sp.ally, ...sp.enemy],
    flags,
    pois: ISLAND_POIS,
    nav,
    bounds: ISLAND_HALF,
    random: lcg(99),
  });
  assert.ok(loot.length >= 28 && loot.length <= 48, `BR loot count ${loot.length}`);
  assert.ok(loot.every(e => validateBrLoot(e.item)));
  assert.ok(loot.some(e => e.poiTier === 'S' && e.item.tier >= 2), 'Tier-S POIs spawn high-tier loot');
  assert.ok(loot.some(e => e.poiTier === 'A'), 'Tier-A POIs spawn loot');
});

test('buildMap("island"): registered, fast build (<1.5s), LOD chunks toggle, within mobile draw/triangle budgets', async () => {
  const entry = MAPS.find(m => m.id === 'island');
  assert.ok(entry && entry.size === '280×280 m' && entry.br === true && entry.art === 'menu/map-island.webp');
  assert.ok(fs.existsSync('public/' + entry.art));
  assert.ok(MENU_MAPS.includes(entry));

  const t0 = performance.now();
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('island', scene));
  await world.ready;
  const buildMs = performance.now() - t0;
  assert.ok(buildMs < 1500, `island build took ${buildMs.toFixed(1)} ms (budget <1500 ms)`);
  assert.equal(world.id, 'island');
  assert.equal(world.bounds, 140);
  assert.ok(world.cameraFar >= 600);
  assert.equal(world.brPois.length, ISLAND_POIS.length);

  world.update(0.016, { x: 0, z: 0 });
  let visibleDraws = 0, hiddenLod = 0, visibleTris = 0;
  scene.getObjectByName('island').traverse((o) => {
    if (!o.isMesh) return;
    if (!o.visible) { hiddenLod++; return; }
    visibleDraws++;
    const g = o.geometry;
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    visibleTris += n * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(hiddenLod >= 4, `far chunks switched to lo LOD (${hiddenLod} hidden meshes)`);
  assert.ok(visibleDraws <= 32, `island visible draws ${visibleDraws}`);
  assert.ok(visibleTris < 45000, `island visible triangles ${visibleTris}`);

  // Moving to NE corner flips chunk LOD visibility cleanly
  world.update(0.016, { x: 100, z: -90 });
  const prev = mapPreview('island');
  assert.equal(prev.half, 140);
  assert.equal(prev.boxes.length, world.colliders.length);

  // Real raycast across playable shoreline & cove perimeter matches spawnFloorAt (y = 0)
  const islandGroup = scene.getObjectByName('island');
  islandGroup.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  for (const [rx, rz] of [[7, 110], [-7, 110], [0, 100], [-20, 114], [0, 30], [120, 120], [130, 130]]) {
    ray.set(new THREE.Vector3(rx, 20, rz), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObject(islandGroup, true);
    assert.ok(hits.length > 0, `ray hit at (${rx},${rz})`);
    const topY = hits[0].point.y;
    const expected = spawnFloorAt(rx, rz, world.colliders);
    assert.ok(Math.abs(topY - expected) <= 0.002, `mesh height ${topY} matches floor ${expected} at (${rx},${rz})`);
  }
  console.log('# island', JSON.stringify({ buildMs: +buildMs.toFixed(1), visibleDraws, hiddenLod, visibleTris, stats: world.stats }));
});

test('island cover rests on decks with full height for collision and rendering',()=>{
  const layout=islandLayout(), boxes=islandColliders(layout);
  const raised=layout.covers.filter(c=>c.baseY>0);
  assert.equal(raised.length,4);
  for(const c of raised){
    const base=c.kind==='crate'?.55:.8;
    assert.equal(c.baseY,base);
    assert.ok(boxes.some(b=>Math.abs(b.minX-c.x+c.w/2)<1e-6 && Math.abs(b.minZ-c.z+c.d/2)<1e-6 && b.minY===base && Math.abs(b.maxY-base-c.h)<1e-6));
  }
});

test('island service lanes and freight apron sound distinct from grass and timber',()=>{
  for(const [x,z] of [[14,101],[34,84],[-38,-84]]) assert.equal(islandSurfaceAt(x,z),'gravel');
  assert.equal(islandSurfaceAt(35,94),'grass');
  assert.equal(islandSurfaceAt(3,101),'wood');
});
