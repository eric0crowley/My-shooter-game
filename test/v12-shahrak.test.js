import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { shahrakLayout, shahrakColliders, shahrakSurfaceAt, SHAHRAK_HALF, FENCE_H, CAR, BUS, HOUSE } from '../src/maps/ShahrakLayout.js';
import { buildMap, MAPS, mapPreview, surfaceAt } from '../src/maps/index.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';
import { BARREL } from '../src/combat/Explosives.js';
import { segmentIntersectsBox3D } from '../src/core/collision.js';
import { traceAimRay } from '../src/player/AimSolution.js';

const PLAYER_EYE = 1.7, PLAYER_CROUCH_EYE = 1.12;
const inside = (p, b, r = 0) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;
function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; }
}

test('shahrak: every open cell (houses included) is reachable; spawns, pickups and barrels are clear', () => {
  const layout = shahrakLayout(), colliders = shahrakColliders(layout);
  const nav = new NavigationGrid(colliders, SHAHRAK_HALF);
  const start = nav.nearestOpen(nav.cell(layout.playerSpawn));
  const seen = new Set([start.z * nav.width + start.x]); const queue = [start];
  while (queue.length) {
    const c = queue.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c.x + dx, z = c.z + dz, id = z * nav.width + x;
      if (nav.isOpen(x, z) && !seen.has(id)) { seen.add(id); queue.push({ x, z }); }
    }
  }
  let open = 0; const lost = [];
  nav.blocked.forEach((b, i) => { if (!b) { open++; if (!seen.has(i)) lost.push(nav.position(i % nav.width, Math.floor(i / nav.width))); } });
  assert.equal(seen.size, open, 'unreachable cells: ' + JSON.stringify(lost.slice(0, 6)));
  // both house interiors are open and reachable
  for (const s of [1, -1]) {
    const c = nav.cell({ x: s * -7.4, z: s * 13.4 }); assert.ok(nav.isOpen(c.x, c.z) && seen.has(c.z * nav.width + c.x), 'house interior reachable');
  }
  const points = [layout.playerSpawn, ...layout.enemySpawns, ...layout.pickups, ...layout.barrelSpots];
  for (const p of points) {
    for (const b of colliders) assert.ok(!inside(p, b, .45), `${JSON.stringify(p)} inside ${JSON.stringify(b)}`);
    const c = nav.cell(p); assert.ok(nav.isOpen(c.x, c.z), `nav cell open at ${p.x},${p.z}`);
  }
  for (const b of layout.barrelSpots) {
    assert.ok(Math.hypot(layout.playerSpawn.x - b.x, layout.playerSpawn.z - b.z) > BARREL.radius + 1);
    for (const c of colliders) assert.ok(!inside(b, c, BARREL.bodyRadius + .05), 'barrel clear of cover');
  }
});

test('shahrak: point-symmetric, the bus blocks the spawn-to-spawn line, no enemy spawn sees the player spawn', () => {
  const layout = shahrakLayout(), colliders = shahrakColliders(layout);
  const key = b => [b.minX, b.maxX, b.minZ, b.maxZ, b.maxY, b.minY || 0].map(v => Math.round(v * 100)).join(',');
  const set = new Set(colliders.map(key));
  for (const b of colliders) assert.ok(set.has(key({ minX: -b.maxX, maxX: -b.minX, minZ: -b.maxZ, maxZ: -b.minZ, maxY: b.maxY, minY: b.minY })), `mirror of ${key(b)}`);
  const ps = layout.playerSpawn;
  for (const s of layout.enemySpawns) {
    assert.equal(botLineOfSight({ x: s.x, y: 0, z: s.z }, { x: ps.x, y: PLAYER_EYE, z: ps.z }, colliders), false, `spawn ${s.x},${s.z} sees the player spawn`);
  }
  // a spawn is never closer than 25 m to the player spawn on a 44 m map
  for (const s of layout.enemySpawns) assert.ok(Math.hypot(s.x - ps.x, s.z - ps.z) > 25);
  assert.ok(layout.bus.maxY > PLAYER_EYE + 1 && Math.abs(layout.bus.minX + layout.bus.maxX) < .01);
});

test('shahrak: cover heights, shoot-through grilled windows, vehicles and lanes', () => {
  assert.ok(FENCE_H > PLAYER_CROUCH_EYE && FENCE_H < PLAYER_EYE - .3, 'fence: hide crouched, shoot standing');
  assert.ok(CAR.h > PLAYER_CROUCH_EYE && CAR.h < PLAYER_EYE, 'car: crouch cover');
  const layout = shahrakLayout(), colliders = shahrakColliders(layout);
  const heights = new Set(colliders.map(b => b.maxY < 1.3 ? 'low' : b.maxY < 2.5 ? 'mid' : 'tall'));
  assert.deepEqual([...heights].sort(), ['low', 'mid', 'tall']);
  assert.equal(layout.cars.length, 2); assert.ok(BUS.l > 9);
  // a shot through the front window (at chest height) passes, one at knee height hits the sill
  const wx = (HOUSE.frontWindow[0] + HOUSE.frontWindow[1]) / 2;
  const through = colliders.filter(b => segmentIntersectsBox3D({ x: wx, y: 1.6, z: HOUSE.minZ - 2 }, { x: wx, y: 1.6, z: HOUSE.minZ + 1.5 }, b));
  assert.equal(through.length, 0, 'window is open at chest height');
  const knee = colliders.filter(b => segmentIntersectsBox3D({ x: wx, y: .6, z: HOUSE.minZ - 2 }, { x: wx, y: .6, z: HOUSE.minZ + 1.5 }, b));
  assert.ok(knee.length >= 1, 'sill blocks low shots');
  // the street (|z| < 7) is crossed by three lanes: west, mid (bus) and east
  const nav = new NavigationGrid(colliders, SHAHRAK_HALF);
  for (const x of [-17, -5, 5, 17]) for (const z of [-3, 3]) { const c = nav.cell({ x, z }); assert.ok(nav.isOpen(c.x, c.z), `lane open at ${x},${z}`); }
  assert.ok(inside({ x: 0, z: 0 }, layout.bus), 'the bus sits in the middle of the street');
  assert.equal(shahrakSurfaceAt(-6, 14), 'wood'); assert.equal(shahrakSurfaceAt(6, -14), 'wood');
  assert.equal(shahrakSurfaceAt(0, 3), 'concrete');
  assert.equal(surfaceAt('shahrak', -6, 14), 'wood'); assert.equal(surfaceAt('harbor', 0, 0), null);
});

test('buildMap("shahrak"): registered small map, batched, within mobile budgets', async () => {
  const entry = MAPS.find(m => m.id === 'shahrak');
  assert.ok(entry && entry.small && entry.name === 'شهرک سازمانی');
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('shahrak', scene));
  await world.ready;
  assert.equal(world.id, 'shahrak'); assert.equal(world.bounds, SHAHRAK_HALF); assert.equal(world.mapProps, false);
  assert.deepEqual(world.colliders, shahrakColliders());
  assert.equal(world.pickups.length, 3); assert.equal(world.barrelSpots.length, 2);
  assert.equal(world.enemySpawns.length, 6);
  let draws = 0, tris = 0, plain = 0;
  scene.updateMatrixWorld(true);
  scene.getObjectByName('shahrak').traverse((o) => {
    if (!o.isMesh) return; draws++; if (!o.isInstancedMesh) plain++;
    const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += t * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(draws <= 36, `shahrak draw calls ${draws}`);
  assert.ok(plain <= 8, `plain meshes ${plain}`);
  assert.ok(tris < 50000, `shahrak triangles ${tris}`);
  assert.equal(mapPreview('shahrak').boxes.length, world.colliders.length);

  // Shahrak spawns behind the south house; playerSpawnYaw (-PI/2) faces East down the yard (>20m clear),
  // and main.js teamPlacePlayer / ffaPlacePlayer must honor world.playerSpawnYaw rather than forcing yaw 0.
  assert.ok(Math.abs(world.playerSpawnYaw - (-Math.PI / 2)) < 1e-6);
  const hitYaw = traceAimRay(
    new THREE.Vector3(world.playerSpawn.x, world.playerSpawn.y, world.playerSpawn.z),
    new THREE.Vector3(-Math.sin(world.playerSpawnYaw), 0, -Math.cos(world.playerSpawnYaw)),
    50,
    { colliders: world.colliders },
  );
  assert.ok(hitYaw.kind === 'none' || hitYaw.distance > 20, `shahrak spawn sightline clear (${hitYaw.distance})`);
  const mainSrc = fs.readFileSync('src/main.js', 'utf8');
  assert.match(mainSrc, /function teamPlacePlayer[\s\S]*?world\.playerSpawnYaw/);
  assert.match(mainSrc, /function ffaPlacePlayer[\s\S]*?world\.playerSpawnYaw/);

  console.log('# shahrak', JSON.stringify({ draws, tris, plain, stats: world.stats }));
});
