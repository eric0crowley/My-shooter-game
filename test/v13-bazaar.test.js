import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bazaarLayout, bazaarColliders, bazaarZoneAt, bazaarSurfaceAt, BAZAAR_HALF, SITES, AREAS, LOW_H } from '../src/maps/BazaarLayout.js';
import { buildMap, MAPS, mapPreview, surfaceAt } from '../src/maps/index.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';

const inside = (p, b, r = 0) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;
function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; }
}
const pathLength = (nav, a, b) => { const p = nav.findPath(a, b); assert.ok(p.length, 'path exists'); let d = 0, prev = a; for (const w of p) { d += Math.hypot(w.x - prev.x, w.z - prev.z); prev = w; } return d; };

test('bazaar: one connected walkable network; spawns, sites, pickups and barrels are open', () => {
  const layout = bazaarLayout(), colliders = bazaarColliders(layout);
  const nav = new NavigationGrid(colliders, BAZAAR_HALF);
  const start = nav.nearestOpen(nav.cell(layout.playerSpawn));
  const seen = new Set([start.z * nav.width + start.x]); const queue = [start];
  while (queue.length) {
    const c = queue.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c.x + dx, z = c.z + dz, id = z * nav.width + x;
      if (nav.isOpen(x, z) && !seen.has(id)) { seen.add(id); queue.push({ x, z }); }
    }
  }
  let open = 0; nav.blocked.forEach((b) => { if (!b) open++; });
  assert.equal(seen.size, open, 'every open cell is reachable');
  const points = [layout.playerSpawn, ...layout.attackerSpawns, ...layout.defenderSpawns, ...layout.pickups, ...layout.barrelSpots, ...SITES.A.plants, ...SITES.B.plants];
  for (const s of [SITES.A, SITES.B]) for (const p of s.plants) assert.ok(Math.hypot(p.x - s.x, p.z - s.z) < s.r - .8, 'plant spot inside the site');
  for (const p of points) {
    for (const b of colliders) assert.ok(!inside(p, b, .45), `${p.x},${p.z} inside a collider`);
    const c = nav.cell(p); assert.ok(nav.isOpen(c.x, c.z), `nav cell open at ${p.x},${p.z}`);
  }
  assert.equal(layout.attackerSpawns.length, 5); assert.equal(layout.defenderSpawns.length, 5);
});

test('bazaar: S&D balance — defenders rotate faster, attackers reach both sites, no spawn-to-spawn sightline', () => {
  const layout = bazaarLayout(), colliders = bazaarColliders(layout);
  const nav = new NavigationGrid(colliders, BAZAAR_HALF);
  for (const site of [SITES.A, SITES.B]) {
    const att = pathLength(nav, layout.attackerSpawns[0], site.plants[0]), def = pathLength(nav, layout.defenderSpawns[0], site.plants[0]);
    assert.ok(def < att, `defenders first to ${site.name}`); assert.ok(att < 75, `attack path ${att}`);
  }
  for (const a of layout.attackerSpawns) for (const d of layout.defenderSpawns) {
    assert.equal(botLineOfSight({ x: d.x, y: 0, z: d.z }, { x: a.x, y: 1.7, z: a.z }, colliders), false);
  }
  // the saqqakhaneh breaks the long mid sightline
  assert.equal(botLineOfSight({ x: 0, y: 0, z: 20 }, { x: 0, y: 1.7, z: -20 }, colliders), false);
  // mixed cover heights
  const low = colliders.filter(b => b.maxY <= LOW_H + .05).length, tall = colliders.filter(b => b.maxY > 2.5).length;
  assert.ok(low >= 6 && tall >= 20, `low ${low} tall ${tall}`);
});

test('bazaar: zone names and footstep surfaces', () => {
  assert.equal(bazaarZoneAt(SITES.A.x, SITES.A.z), 'سایت A');
  assert.equal(bazaarZoneAt(SITES.B.x, SITES.B.z), 'سایت B');
  assert.equal(bazaarZoneAt(0, 10), 'کوچهٔ وسط');
  assert.equal(bazaarZoneAt(18, 10), 'بازار سرپوشیده');
  for (const a of AREAS) assert.equal(typeof a[4], 'string');
  for (const [x, z] of [[18, 10], [-22, 10], [0, 26], [-20, -16]]) assert.ok(['stone', 'concrete', 'gravel'].includes(bazaarSurfaceAt(x, z)));
  assert.equal(surfaceAt('bazaar', 0, 26), 'gravel');
});

test('buildMap("bazaar"): registered, batched, within mobile budgets', async () => {
  const entry = MAPS.find(m => m.id === 'bazaar');
  assert.ok(entry && entry.snd && entry.name === 'بازار تهران');
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('bazaar', scene));
  await world.ready;
  assert.equal(world.id, 'bazaar'); assert.equal(world.bounds, BAZAAR_HALF);
  assert.deepEqual(world.colliders, bazaarColliders());
  assert.equal(world.enemySpawns.length, 5); assert.equal(world.attackerSpawns.length, 5);
  assert.equal(world.zoneAt(18, 10), 'بازار سرپوشیده');
  let draws = 0, tris = 0;
  scene.updateMatrixWorld(true);
  scene.getObjectByName('bazaar').traverse((o) => {
    if (!o.isMesh) return; draws++;
    const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += t * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(draws <= 48, `bazaar draw calls ${draws}`);
  assert.ok(tris < 60000, `bazaar triangles ${tris}`);
  const preview = mapPreview('bazaar'); assert.equal(preview.boxes.length, world.colliders.length); assert.ok(preview.sites.A);
  console.log('# bazaar', JSON.stringify({ draws, tris, stats: world.stats }));
});
