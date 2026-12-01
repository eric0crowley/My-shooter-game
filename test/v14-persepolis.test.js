import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { persepolisLayout, persepolisColliders, persepolisZoneAt, persepolisSurfaceAt, PERSEPOLIS_HALF, SITES, AREAS, LOW_H, PARAPET_H } from '../src/maps/PersepolisLayout.js';
import { buildMap, MAPS, mapPreview, surfaceAt } from '../src/maps/index.js';
import { modesFor } from '../src/ui/MapVote.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';
import { teamSpawns, pickFlagSpots } from '../src/modes/TeamModes.js';
import { materialForGround, materialForBox } from '../src/combat/Materials.js';
import { ambientProfile, indoorLevel } from '../src/audio/Ambience.js';

const inside = (p, b, r = 0) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;
function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; }
}
const pathLength = (nav, a, b) => { const p = nav.findPath(a, b); assert.ok(p.length, 'path exists'); let d = 0, prev = a; for (const w of p) { d += Math.hypot(w.x - prev.x, w.z - prev.z); prev = w; } return d; };

test('persepolis: one connected walkable network; spawns, sites, pickups and barrels are open', () => {
  const layout = persepolisLayout(), colliders = persepolisColliders(layout);
  const nav = new NavigationGrid(colliders, PERSEPOLIS_HALF);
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
  assert.ok(open > 500, `roomy map (${open} open cells)`);
  const points = [layout.playerSpawn, ...layout.attackerSpawns, ...layout.defenderSpawns, ...layout.pickups, ...layout.barrelSpots, ...SITES.A.plants, ...SITES.B.plants];
  for (const s of [SITES.A, SITES.B]) for (const p of s.plants) assert.ok(Math.hypot(p.x - s.x, p.z - s.z) < s.r - .8, 'plant spot inside the site');
  for (const p of points) {
    for (const b of colliders) assert.ok(!inside(p, b, .45), `${p.x},${p.z} inside a collider`);
    const c = nav.cell(p); assert.ok(nav.isOpen(c.x, c.z), `nav cell open at ${p.x},${p.z}`);
  }
  // columns sit on nav-cell centres so bots walk between them
  for (const c of layout.columns) { assert.equal(Math.abs(c.x % 2), 1); assert.equal(Math.abs(c.z % 2), 1); }
  assert.ok(layout.columns.length >= 40, 'Apadana + Hundred Columns + Gate');
  // the parapet cannot be jumped over, even from the tallest cover nearby
  assert.ok(PARAPET_H >= 3);
});

test('persepolis: S&D balance — defenders rotate faster, attackers reach both sites, no spawn-to-spawn sightline', () => {
  const layout = persepolisLayout(), colliders = persepolisColliders(layout);
  const nav = new NavigationGrid(colliders, PERSEPOLIS_HALF);
  for (const site of [SITES.A, SITES.B]) {
    const att = pathLength(nav, layout.attackerSpawns[0], site.plants[0]), def = pathLength(nav, layout.defenderSpawns[0], site.plants[0]);
    assert.ok(def < att, `defenders first to ${site.name}`); assert.ok(att < 75, `attack path ${att}`);
  }
  for (const a of layout.attackerSpawns) for (const d of layout.defenderSpawns) {
    assert.equal(botLineOfSight({ x: d.x, y: 0, z: d.z }, { x: a.x, y: 1.7, z: a.z }, colliders), false);
  }
  // the fallen platform in the court breaks the long mid sightline through the gate
  assert.equal(botLineOfSight({ x: 0, y: 0, z: 20 }, { x: 0, y: 1.7, z: -20 }, colliders), false);
  const low = colliders.filter(b => b.maxY <= LOW_H + .05).length, tall = colliders.filter(b => b.maxY > 2.5).length;
  assert.ok(low >= 8 && tall >= 20, `low ${low} tall ${tall}`);
});

test('persepolis: team modes get spawns and three roomy flags; zones, surfaces, impacts, ambience', () => {
  const layout = persepolisLayout(), colliders = persepolisColliders(layout);
  const nav = new NavigationGrid(colliders, PERSEPOLIS_HALF);
  const t = teamSpawns({ attackerSpawns: layout.attackerSpawns, defenderSpawns: layout.defenderSpawns }, nav);
  assert.equal(t.ally.length, 5); assert.ok(t.enemy.every(p => p.z < -20));
  const flags = pickFlagSpots(nav, PERSEPOLIS_HALF); assert.equal(flags.length, 3);
  for (const f of flags) { const c = nav.cell(f); assert.ok(nav.isOpen(c.x, c.z), 'flag on an open cell'); }
  assert.equal(persepolisZoneAt(SITES.A.x, SITES.A.z), 'سایت A');
  assert.equal(persepolisZoneAt(SITES.B.x, SITES.B.z), 'سایت B');
  assert.equal(persepolisZoneAt(0, 14), 'دروازهٔ ملل');
  assert.equal(persepolisZoneAt(-26, 10), 'تراس غربی');
  assert.equal(persepolisZoneAt(0, 27), 'پلکان بزرگ');
  for (const a of AREAS) assert.equal(typeof a[4], 'string');
  assert.equal(surfaceAt('persepolis', 0, 14), 'stone');
  assert.equal(persepolisSurfaceAt(-26, 10), 'gravel');
  assert.equal(materialForGround('persepolis', -26, 10), 'dirt');
  assert.equal(materialForGround('persepolis', 0, 0), 'stone');
  const gate = colliders.find(b => b.tag === 'gate');
  assert.equal(materialForBox(gate, 'persepolis'), 'stone');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'mud'), 'persepolis'), 'brick');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'column'), 'persepolis'), 'stone');
  assert.equal(ambientProfile('persepolis'), ambientProfile('persepolis')); assert.ok(ambientProfile('persepolis').wind > .5);
  assert.equal(indoorLevel(persepolisZoneAt(0, 27)), 0, 'open air on the stairway');
});

test('buildMap("persepolis"): registered for S&D + team modes, batched, within mobile budgets', async () => {
  const entry = MAPS.find(m => m.id === 'persepolis');
  assert.ok(entry && entry.snd && entry.name === 'تخت‌جمشید' && entry.en === 'PERSEPOLIS');
  assert.ok(modesFor(entry).includes('snd') && modesFor(entry).includes('dom'));
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('persepolis', scene));
  await world.ready;
  assert.equal(world.id, 'persepolis'); assert.equal(world.bounds, PERSEPOLIS_HALF);
  assert.deepEqual(world.colliders, persepolisColliders());
  assert.equal(world.enemySpawns.length, 5); assert.equal(world.attackerSpawns.length, 5); assert.equal(world.defenderSpawns.length, 5);
  assert.equal(world.zoneAt(0, 14), 'دروازهٔ ملل');
  assert.ok(world.sites.A && world.sites.B);
  let draws = 0, tris = 0;
  scene.updateMatrixWorld(true);
  scene.getObjectByName('persepolis').traverse((o) => {
    if (!o.isMesh) return; draws++;
    const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += t * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(draws <= 40, `persepolis draw calls ${draws}`);
  assert.ok(tris < 80000, `persepolis triangles ${tris}`);
  const preview = mapPreview('persepolis'); assert.equal(preview.boxes.length, world.colliders.length); assert.ok(preview.sites.B);
  console.log('# persepolis', JSON.stringify({ draws, tris, stats: world.stats }));
});
