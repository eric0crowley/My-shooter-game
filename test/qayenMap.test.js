import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  QAYEN_HALF,
  QAYEN_ROADS, roadSections,
  QAYEN_POIS,
  FLAG_SPOTS,
  qayenLayout,
  qayenColliders,
  qayenZoneAt,
  qayenSurfaceAt,
} from '../src/maps/QayenLayout.js';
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

function lcg(seed = 141) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

test('qayen layout: 240x240 city, all open cells connected, 5 neighborhoods, no spawn sightline', () => {
  assert.equal(QAYEN_HALF, 120);
  const layout = qayenLayout();
  const colliders = qayenColliders(layout);
  const nav = new NavigationGrid(colliders, QAYEN_HALF);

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
  assert.equal(seen.size, open, 'every open cell in Qaen is reachable');
  assert.ok(open > 8000, `240x240 city has roomy playable streets (${open} open cells)`);

  for (const p of [...layout.attackerSpawns, ...layout.defenderSpawns, ...layout.enemySpawns, ...layout.pickups, ...FLAG_SPOTS]) {
    const c = nav.cell(p);
    assert.ok(nav.isOpen(c.x, c.z), `nav open at ${p.x},${p.z}`);
    assert.equal(spawnFloorAt(p.x, p.z, colliders), 0);
  }
  assert.ok(layout.pickups.every(p => p.type === 'ammo'));

  for (const a of layout.attackerSpawns) {
    for (const d of layout.defenderSpawns) {
      assert.equal(botLineOfSight({ x: d.x, y: 0, z: d.z }, { x: a.x, y: 1.6, z: a.z }, colliders), false);
    }
  }

  // All 5 neighborhoods & 3 POI tiers present
  assert.equal(qayenZoneAt(0, 0), 'مسجد جامع قاین');
  assert.equal(qayenZoneAt(0, -79), 'ارگ و قلعهٔ قاین');
  assert.equal(qayenZoneAt(-90, -25), 'محلهٔ خشتی');
  assert.equal(qayenZoneAt(90, 26), 'بازار و جادهٔ سنتو');
  assert.equal(qayenZoneAt(-40, 72), 'بستر قنات قاین');
  const tiers = new Set(QAYEN_POIS.map(p => p.tier));
  assert.deepEqual([...tiers].sort(), ['A', 'B', 'S']);
});

test('qayen: surfaces, materials, grading, ambience, and BR 3-tier POI loot clustering', () => {
  const colliders = qayenColliders();
  assert.equal(surfaceAt('qayen', 0, 40), 'concrete');
  assert.equal(qayenSurfaceAt(0, 0), 'concrete');
  assert.equal(qayenSurfaceAt(14, 14), 'stone');
  assert.equal(qayenSurfaceAt(-40, 72), 'stone');
  assert.equal(qayenSurfaceAt(-88, -60), 'gravel');
  assert.equal(materialForGround('qayen', 0, 40), 'concrete');
  assert.equal(materialForGround('qayen', 14, 14), 'stone');
  assert.equal(materialForGround('qayen', -88, -60), 'dirt');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'well'), 'qayen'), 'stone');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'mud'), 'qayen'), 'brick');
  assert.ok(ambientProfile('qayen').wind > 0);
  assert.ok(GRADES.qayen);

  const layout = qayenLayout();
  const nav = new NavigationGrid(colliders, QAYEN_HALF);
  const sp = teamSpawns(layout, nav);
  const flags = pickFlagSpots(nav, QAYEN_HALF, FLAG_SPOTS);
  const hills = pickHillSpots(nav, QAYEN_HALF, sp);
  assert.equal(flags.length, 3);
  assert.equal(hills.length, 4);

  const loot = planBrLootSpawns({
    spawns: [...sp.ally, ...sp.enemy],
    flags,
    pois: QAYEN_POIS,
    nav,
    bounds: QAYEN_HALF,
    random: lcg(99),
  });
  assert.ok(loot.length >= 28 && loot.length <= 48, `BR loot count ${loot.length}`);
  assert.ok(loot.every(e => validateBrLoot(e.item)));
  assert.ok(loot.some(e => e.poiTier === 'S' && e.item.tier >= 2), 'Tier-S POIs spawn high-tier loot');
  assert.ok(loot.some(e => e.poiTier === 'A'), 'Tier-A POIs spawn loot');
});

test('buildMap("qayen"): registered, LOD chunks toggle, within mobile draw/triangle budgets', async () => {
  const entry = MAPS.find(m => m.id === 'qayen');
  assert.ok(entry && entry.size === '240×240 m' && entry.br === true && entry.art === 'menu/map-qayen.webp');
  assert.ok(fs.existsSync('public/' + entry.art));
  assert.ok(MENU_MAPS.includes(entry));

  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('qayen', scene));
  await world.ready;
  assert.equal(world.id, 'qayen');
  assert.equal(world.bounds, 120);
  assert.ok(world.cameraFar >= 500);
  assert.equal(world.brPois.length, QAYEN_POIS.length);

  world.update(0.016, { x: 0, z: 0 });
  let visibleDraws = 0, hiddenLod = 0, visibleTris = 0;
  scene.getObjectByName('qayen').traverse((o) => {
    if (!o.isMesh) return;
    if (!o.visible) { hiddenLod++; return; }
    visibleDraws++;
    const g = o.geometry;
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    visibleTris += n * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(hiddenLod >= 4, `far chunks switched to lo LOD (${hiddenLod} hidden meshes)`);
  assert.ok(visibleDraws <= 32, `qayen visible draws ${visibleDraws}`);
  assert.ok(visibleTris < 45000, `qayen visible triangles ${visibleTris}`);

  // Moving to NE corner flips chunk LOD visibility cleanly
  world.update(0.016, { x: 90, z: -80 });
  const prev = mapPreview('qayen');
  assert.equal(prev.half, 120);
  assert.equal(prev.boxes.length, world.colliders.length);
  console.log('# qayen', JSON.stringify({ visibleDraws, hiddenLod, visibleTris, stats: world.stats }));
});

test('Qayen: drop lands above the mosque dome and portal, never inside them', async () => {
  const {landingSurfaceAt} = await import('../src/core/collision.js');
  const walls = qayenColliders();
  assert.equal(landingSurfaceAt(-17,0,50,walls),11.3);
  assert.equal(landingSurfaceAt(-14.5,0,50,walls),9.1);
  assert.equal(landingSurfaceAt(14.5,0,50,walls),8.5);
  assert.equal(landingSurfaceAt(-17,6,50,walls),6.8);
  assert.equal(landingSurfaceAt(0,0,50,walls),0);
});

test('parked vehicles are solid cover outside building footprints', () => {
  const walls = qayenColliders();
  const cars = walls.filter(w => w.tag === 'car');
  assert.equal(cars.length, 6);
  for (const car of cars) {
    assert.equal(materialForBox(car, 'qayen'), 'metal');
    assert.ok(!walls.some(w => w !== car && w.minX < car.maxX && w.maxX > car.minX && w.minZ < car.maxZ && w.maxZ > car.minZ));
  }
});

test('road paint stops at all nine junctions and road footprints agree with surface audio', () => {
  const sections = roadSections([...QAYEN_ROADS].reverse());
  assert.equal(sections.filter(s => !s.paint).length, 9);
  for (let x = -119.5; x < 120; x++) {
    for (let z = -119.5; z < 120; z++) {
      const contains = s => Math.abs(x-s.x) < s.w/2 && Math.abs(z-s.z) < s.d/2;
      const expected = QAYEN_ROADS.filter(contains).length;
      const actual = sections.filter(contains);
      assert.equal(actual.length, Number(expected > 0));
      if (expected) assert.equal(actual[0].paint, expected === 1);
      assert.equal(qayenSurfaceAt(x,z) === 'concrete', expected > 0);
    }
  }
});
