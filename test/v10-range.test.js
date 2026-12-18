import test from 'node:test';
import assert from 'node:assert/strict';
import { rangeLayout, rangeColliders, RANGE_HALF, LOW_H, TOWER } from '../src/maps/RangeLayout.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';
import { BARREL } from '../src/combat/Explosives.js';

const PLAYER_EYE = 1.7, PLAYER_CROUCH_EYE = 1.12;
const inside = (p, b, r = 0) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;

test('range: spawns, pickups and barrels are clear of cover and the whole map is one connected region', () => {
  const layout = rangeLayout(), colliders = rangeColliders(layout);
  const nav = new NavigationGrid(colliders, RANGE_HALF);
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

test('range: point-symmetric (fair) and no enemy spawn sees the player spawn', () => {
  const colliders = rangeColliders();
  const key = b => [b.minX, b.maxX, b.minZ, b.maxZ, b.maxY].map(v => Math.round(v * 100)).join(',');
  const set = new Set(colliders.map(key));
  for (const b of colliders) assert.ok(set.has(key({ minX: -b.maxX, maxX: -b.minX, minZ: -b.maxZ, maxZ: -b.minZ, maxY: b.maxY })), `mirror of ${key(b)}`);
  const layout = rangeLayout(), ps = layout.playerSpawn;
  for (const s of layout.enemySpawns.slice(0, 4)) {
    assert.equal(botLineOfSight({ x: s.x, y: 0, z: s.z }, { x: ps.x, y: PLAYER_EYE, z: ps.z }, colliders), false, `spawn ${s.x},${s.z} sees the player spawn`);
  }
});

test('range: three cover heights, head-glitch low cover, central tower landmark', () => {
  assert.ok(LOW_H > PLAYER_CROUCH_EYE && LOW_H < PLAYER_EYE - .3);
  const layout = rangeLayout(), colliders = rangeColliders(layout);
  assert.ok(layout.tyres.length + layout.sandbags.length >= 14, 'plenty of low cover');
  const heights = new Set(colliders.map(b => b.maxY < 1.5 ? 'low' : b.maxY < 3 ? 'mid' : 'tall'));
  assert.deepEqual([...heights].sort(), ['low', 'mid', 'tall']);
  assert.ok(colliders.some(b => b.maxY >= TOWER.top && Math.abs(b.minX + b.maxX) < .01 && Math.abs(b.minZ + b.maxZ) < .01));
  assert.ok(layout.containers.some(c => c.kind === 'tank') && layout.containers.some(c => c.kind === 'platform'));
});

test('range: opening sightline clears the shield for at least twelve metres', async () => {
  const { openYaw } = await import('../src/modes/GunGame.js');
  const layout = rangeLayout(), walls = rangeColliders(layout), spawn = layout.playerSpawn;
  const yaw = openYaw(spawn, walls);
  for (let d=.1; d<=12; d+=.1) {
    const p = {x:spawn.x-Math.sin(yaw)*d,z:spawn.z-Math.cos(yaw)*d};
    assert.ok(!walls.some(w => inside(p,w) && w.maxY>PLAYER_EYE && (w.minY||0)<PLAYER_EYE));
  }
});
