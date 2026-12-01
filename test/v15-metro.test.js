import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { metroLayout, metroColliders, metroZoneAt, metroSurfaceAt, levelAt, METRO_HALF, SITES, CONC_Y, PLAT_Y, HALL_Z, STAIRS_X } from '../src/maps/MetroLayout.js';
import { buildMap, MAPS, mapPreview, surfaceAt } from '../src/maps/index.js';
import { modesFor } from '../src/ui/MapVote.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';
import { teamSpawns, pickFlagSpots, pickHillSpots } from '../src/modes/TeamModes.js';
import { materialForGround, materialForBox } from '../src/combat/Materials.js';
import { ambientProfile } from '../src/audio/Ambience.js';
import { GRADES } from '../src/render/Grading.js';
import { spawnFloorAt, floorHeightAt, boxBlocks, BOT_STEP_UP } from '../src/core/collision.js';

const inside = (p, b, r = 0) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;
function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const load = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; THREE.TextureLoader.prototype.load = load; }
}
const pathLength = (nav, a, b) => { const p = nav.findPath(a, b); assert.ok(p.length, 'path exists'); let d = 0, prev = a; for (const w of p) { d += Math.hypot(w.x - prev.x, w.z - prev.z); prev = w; } return d; };

test('metro: two levels joined by stairs; every open cell reachable by climbable steps; points open', () => {
  const layout = metroLayout(), colliders = metroColliders(layout);
  const nav = new NavigationGrid(colliders, METRO_HALF);
  assert.ok(nav.multiLevel);
  const start = nav.nearestOpen(nav.cell(layout.playerSpawn));
  const seen = new Set([start.z * nav.width + start.x]); const queue = [start];
  while (queue.length) {
    const c = queue.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c.x + dx, z = c.z + dz, id = z * nav.width + x;
      if (nav.isOpen(x, z) && nav.canStep(c.x, c.z, x, z) && !seen.has(id)) { seen.add(id); queue.push({ x, z }); }
    }
  }
  let open = 0, upper = 0, lower = 0;
  nav.blocked.forEach((b, i) => { if (b) return; open++; const h = nav.height[i]; if (h >= CONC_Y - .01) upper++; else if (h <= PLAT_Y + .01) lower++; });
  assert.equal(seen.size, open, 'every open cell is reachable');
  assert.ok(upper > 100 && lower > 200, `both levels roomy (upper ${upper}, lower ${lower})`);
  // the stairs climb in 0.25 m steps; the levels only meet at the stairs
  for (const [a, b] of STAIRS_X) for (let z = HALL_Z - 4.4; z < HALL_Z; z += .5) {
    const x = (a + b) / 2, h0 = levelAt(x, z), h1 = levelAt(x, z + .5);
    assert.ok(h1 - h0 <= .26, `step at ${x},${z}`);
  }
  const points = [...layout.attackerSpawns, ...layout.defenderSpawns, ...layout.pickups, ...layout.barrelSpots, ...SITES.A.plants, ...SITES.B.plants];
  for (const p of points) {
    const fy = levelAt(p.x, p.z);
    for (const b of colliders) if (inside(p, b, .45)) assert.ok(b.floor && b.maxY <= fy + .05 || (b.minY || 0) >= fy + 2.3, `${p.x},${p.z} inside ${b.tag}`);
    const c = nav.cell(p); assert.ok(nav.isOpen(c.x, c.z), `nav cell open at ${p.x},${p.z}`);
  }
  for (const s of [SITES.A, SITES.B]) for (const p of s.plants) assert.ok(Math.hypot(p.x - s.x, p.z - s.z) < s.r - .8);
  for (const p of layout.pillars) { assert.equal(Math.abs(p.x % 2), 1); assert.equal(Math.abs(p.z % 2), 1); }
  // spawns stand in the ticket halls; bots and the player land on the hall floor, not the track bed
  for (const s of [...layout.attackerSpawns, ...layout.defenderSpawns]) assert.equal(spawnFloorAt(s.x, s.z, colliders), CONC_Y);
  assert.equal(layout.playerSpawn.y, CONC_Y + 1.7);
  // pickups float above their own floor
  assert.ok(layout.pickups.some(p => p.y === CONC_Y) && layout.pickups.some(p => p.y === PLAT_Y) && layout.pickups.some(p => p.y === 0));
});

test('metro: S&D balance, no spawn-to-spawn sightline, the sign beam cuts the long hall line', () => {
  const layout = metroLayout(), colliders = metroColliders(layout);
  const nav = new NavigationGrid(colliders, METRO_HALF);
  for (const site of [SITES.A, SITES.B]) {
    const att = pathLength(nav, layout.attackerSpawns[0], site.plants[0]), def = pathLength(nav, layout.defenderSpawns[0], site.plants[0]);
    assert.ok(def < att, `defenders first to ${site.name}`); assert.ok(att < 75, `attack path ${att}`);
  }
  assert.equal(levelAt(SITES.A.x, SITES.A.z), PLAT_Y, 'A below'); assert.equal(levelAt(SITES.B.x, SITES.B.z), CONC_Y, 'B above');
  for (const a of layout.attackerSpawns) for (const d of layout.defenderSpawns) {
    assert.equal(botLineOfSight({ x: d.x, y: CONC_Y, z: d.z }, { x: a.x, y: CONC_Y + 1.6, z: a.z }, colliders), false);
  }
  assert.equal(botLineOfSight({ x: 0, y: CONC_Y, z: 22 }, { x: 0, y: CONC_Y + 1.6, z: -22 }, colliders), false);
  // the ticket-hall walls stop actors on the platform (feet 1.0) but not those upstairs
  const front = colliders.find(b => b.tag === 'front');
  assert.equal(boxBlocks(front, PLAT_Y), false); assert.equal(boxBlocks(front, CONC_Y), true);
  const hall = colliders.find(b => b.tag === 'concourse');
  assert.equal(boxBlocks(hall, PLAT_Y, BOT_STEP_UP), true, 'no climbing 2.5 m onto the hall');
  assert.equal(floorHeightAt(0, 25, CONC_Y, colliders), CONC_Y);
  assert.equal(boxBlocks({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, CONC_Y), true, 'colliders without a height block every level');
});

test('metro: team modes — spawns, flags and four fair hardpoint zones; zones, surfaces, impacts, ambience, grade', () => {
  const layout = metroLayout(), colliders = metroColliders(layout);
  const nav = new NavigationGrid(colliders, METRO_HALF);
  const t = teamSpawns({ attackerSpawns: layout.attackerSpawns, defenderSpawns: layout.defenderSpawns }, nav);
  assert.equal(t.ally.length, 5); assert.ok(t.enemy.every(p => p.z < -HALL_Z));
  const flags = pickFlagSpots(nav, METRO_HALF); assert.equal(flags.length, 3);
  for (const f of flags) { const c = nav.cell(f); assert.ok(nav.isOpen(c.x, c.z)); assert.equal(f.y, nav.heightAt(c.x, c.z), 'flag ring on its floor'); }
  const hills = pickHillSpots(nav, METRO_HALF, t); assert.equal(hills.length, 4);
  for (const h of hills) { const c = nav.cell(h); assert.equal(h.y, nav.heightAt(c.x, c.z)); }
  assert.equal(metroZoneAt(-17, 2), 'سکوی غربی');
  assert.equal(metroZoneAt(0, 2), 'سکوی میانی');
  assert.equal(metroZoneAt(-8, 2), 'ریل غربی');
  assert.equal(metroZoneAt(0, 28), 'سالن ورودی جنوبی');
  assert.equal(metroZoneAt(SITES.A.x, SITES.A.z), 'سایت A'); assert.equal(metroZoneAt(SITES.B.x, SITES.B.z), 'سایت B');
  assert.equal(metroZoneAt(0, 16), 'پله‌ها');
  assert.equal(surfaceAt('metro', -8, 0), 'gravel'); assert.equal(metroSurfaceAt(0, 25), 'stone');
  assert.equal(materialForGround('metro', -8, 0), 'stone'); assert.equal(materialForGround('metro', 0, 25), 'tile');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'train'), 'metro'), 'metal');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'pillar'), 'metro'), 'tile');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'mcart'), 'metro'), 'metal');
  assert.ok(ambientProfile('metro').hum > 0 && ambientProfile('metro').trains > 0 && !ambientProfile('metro').birds);
  assert.ok(GRADES.metro);
});

test('buildMap("metro"): registered with art for S&D + team modes, indoor, batched, within mobile budgets', async () => {
  const entry = MAPS.find(m => m.id === 'metro');
  assert.ok(entry && entry.snd && entry.name === 'مترو تهران' && entry.en === 'TEHRAN METRO' && entry.art === 'menu/map-metro.webp');
  assert.ok(modesFor(entry).includes('snd') && modesFor(entry).includes('hp'));
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('metro', scene));
  await world.ready;
  assert.equal(world.id, 'metro'); assert.equal(world.bounds, METRO_HALF); assert.equal(world.grading, 'metro');
  assert.deepEqual(world.colliders, metroColliders());
  assert.equal(world.enemySpawns.length, 5); assert.equal(world.attackerSpawns.length, 5); assert.equal(world.defenderSpawns.length, 5);
  assert.ok(world.indoor > .6, 'station reverb');
  assert.equal(world.zoneAt(0, 2), 'سکوی میانی');
  assert.ok(world.sites.A && world.sites.B);
  assert.ok(world.pickups.some(p => p.baseY > CONC_Y), 'hall pickups float above the hall floor');
  let draws = 0, tris = 0;
  scene.updateMatrixWorld(true);
  scene.getObjectByName('metro').traverse((o) => {
    if (!o.isMesh) return; draws++;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += n * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(draws <= 40, `metro draw calls ${draws}`);
  assert.ok(tris < 80000, `metro triangles ${tris}`);
  const preview = mapPreview('metro'); assert.equal(preview.boxes.length, world.colliders.length); assert.ok(preview.sites.B);
  console.log('# metro', JSON.stringify({ draws, tris, stats: world.stats }));
});
