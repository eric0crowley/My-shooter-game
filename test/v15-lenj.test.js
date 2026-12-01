import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lenjLayout, lenjColliders, lenjZoneAt, lenjSurfaceAt, levelAt, onDeck, LENJ_HALF, SITES, DECK_Y, STAIRS, stepRange, STEP, HULL } from '../src/maps/LenjLayout.js';
import { buildMap, MAPS, MENU_MAPS, mapPreview, surfaceAt } from '../src/maps/index.js';
import { modesFor } from '../src/ui/MapVote.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';
import { teamSpawns, pickFlagSpots, pickHillSpots } from '../src/modes/TeamModes.js';
import { materialForGround, materialForBox } from '../src/combat/Materials.js';
import { ambientProfile } from '../src/audio/Ambience.js';
import { GRADES } from '../src/render/Grading.js';
import { spawnFloorAt, floorHeightAt, boxBlocks, BOT_STEP_UP, STEP_UP } from '../src/core/collision.js';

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

test('lenj: yard + lenj deck joined by scaffold stairs; every open cell reachable; points open', () => {
  const layout = lenjLayout(), colliders = lenjColliders(layout);
  const nav = new NavigationGrid(colliders, LENJ_HALF);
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
  let open = 0, deck = 0;
  nav.blocked.forEach((b, i) => { if (b) return; open++; if (nav.height[i] >= DECK_Y - .01) deck++; });
  assert.equal(seen.size, open, 'every open cell is reachable');
  assert.ok(open > 450, `roomy yard (${open} open cells)`);
  assert.ok(deck >= 8, `the deck is walkable for bots (${deck} cells)`);
  // stairs climb in 0.25 m steps from the yard to the deck
  for (const s of STAIRS) {
    const x = (s.minX + s.maxX) / 2;
    let prev = 0;
    for (let k = STEP.n - 1; k >= 0; k--) { const [z0, z1] = stepRange(s, k), h = levelAt(x, (z0 + z1) / 2); assert.ok(h - prev <= .26 && h > prev, `step ${k}`); prev = h; }
    const top = s.dir > 0 ? HULL.main.maxZ - .3 : HULL.main.minZ + .3;
    assert.equal(levelAt(x, top), DECK_Y); assert.ok(DECK_Y - prev <= .26);
    assert.equal(floorHeightAt(x, top, prev, colliders), DECK_Y, 'walk off the top step onto the deck');
  }
  const points = [...layout.attackerSpawns, ...layout.defenderSpawns, ...layout.pickups, ...layout.barrelSpots, ...SITES.A.plants, ...SITES.B.plants];
  for (const p of points) {
    const fy = levelAt(p.x, p.z);
    for (const b of colliders) if (inside(p, b, .45)) assert.ok(b.floor && b.maxY <= fy + .05 || (b.minY || 0) >= fy + 2.3, `${p.x},${p.z} inside ${b.tag}`);
    const c = nav.cell(p); assert.ok(nav.isOpen(c.x, c.z), `nav cell open at ${p.x},${p.z}`);
  }
  for (const s of [SITES.A, SITES.B]) for (const p of s.plants) assert.ok(Math.hypot(p.x - s.x, p.z - s.z) < s.r - .8);
  for (const p of [...layout.posts, ...layout.palms]) { assert.equal(Math.abs(p.x % 2), 1); assert.equal(Math.abs(p.z % 2), 1); }
  for (const s of [...layout.attackerSpawns, ...layout.defenderSpawns]) assert.equal(spawnFloorAt(s.x, s.z, colliders), 0);
  assert.ok(layout.pickups.some(p => p.y === DECK_Y) && layout.pickups.some(p => p.y === 0), 'pickups on both levels');
});

test('lenj: hull blocks the yard but not the deck walkers; rails keep them on board; no spawn sightline; S&D balance', () => {
  const layout = lenjLayout(), colliders = lenjColliders(layout);
  const nav = new NavigationGrid(colliders, LENJ_HALF);
  const hull = colliders.find(b => b.tag === 'hull');
  assert.equal(boxBlocks(hull, 0, BOT_STEP_UP), true, 'bots cannot climb the 2.5 m hull');
  assert.equal(boxBlocks(hull, 0, STEP_UP), true);
  assert.equal(boxBlocks(hull, DECK_Y), false, 'walk on the deck');
  const rail = colliders.find(b => b.tag === 'rail');
  assert.equal(boxBlocks(rail, DECK_Y), true, 'rail stops deck walkers'); assert.equal(boxBlocks(rail, 0), false, 'rail is overhead from the yard');
  const roof = colliders.find(b => b.tag === 'roof'); assert.equal(boxBlocks(roof, 0), false, 'market roof is overhead');
  assert.ok(onDeck(0, 0) && !onDeck(0, 3));
  for (const a of layout.attackerSpawns) for (const d of layout.defenderSpawns) {
    assert.equal(botLineOfSight({ x: d.x, y: 0, z: d.z }, { x: a.x, y: 1.6, z: a.z }, colliders), false, `spawn LOS ${a.x},${a.z} ↔ ${d.x},${d.z}`);
  }
  for (const site of [SITES.A, SITES.B]) {
    const att = pathLength(nav, layout.attackerSpawns[0], site.plants[0]), def = pathLength(nav, layout.defenderSpawns[0], site.plants[0]);
    assert.ok(def < att, `defenders first to ${site.name} (${def.toFixed(1)} < ${att.toFixed(1)})`); assert.ok(att < 75, `attack path ${att}`);
  }
  // the deck is a real vantage point: a player on deck sees over the timber stacks
  assert.equal(botLineOfSight({ x: 0, y: DECK_Y, z: 1.5 }, { x: 2, y: 1.0, z: 11 }, colliders), true);
});

test('lenj: team modes, zones, surfaces, impacts, ambience, grade', () => {
  const layout = lenjLayout(), colliders = lenjColliders(layout);
  const nav = new NavigationGrid(colliders, LENJ_HALF);
  const t = teamSpawns({ attackerSpawns: layout.attackerSpawns, defenderSpawns: layout.defenderSpawns }, nav);
  assert.equal(t.ally.length, 5); assert.ok(t.enemy.every(p => p.z < -20));
  const flags = pickFlagSpots(nav, LENJ_HALF); assert.equal(flags.length, 3);
  for (const f of flags) { const c = nav.cell(f); assert.ok(nav.isOpen(c.x, c.z)); assert.equal(f.y, nav.heightAt(c.x, c.z)); }
  const hills = pickHillSpots(nav, LENJ_HALF, t); assert.equal(hills.length, 4);
  assert.equal(lenjZoneAt(0, 0), 'عرشهٔ لنج');
  assert.equal(lenjZoneAt(-5, 4), 'داربست لنج');
  assert.equal(lenjZoneAt(0, 6), 'کارگاه لنج‌سازی');
  assert.equal(lenjZoneAt(SITES.A.x, SITES.A.z), 'سایت A'); assert.equal(lenjZoneAt(SITES.B.x, SITES.B.z), 'سایت B');
  assert.equal(lenjZoneAt(15.2, -7), 'بازار ماهی');
  assert.equal(lenjZoneAt(-27, 8), 'روستای ساحلی');
  assert.equal(surfaceAt('lenj', 0, 0), 'wood'); assert.equal(lenjSurfaceAt(0, 6), 'gravel'); assert.equal(lenjSurfaceAt(20, 0), 'stone');
  assert.equal(materialForGround('lenj', 0, 6), 'dirt'); assert.equal(materialForGround('lenj', 20, 0), 'concrete'); assert.equal(materialForGround('lenj', 0, 0), 'wood');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'hull'), 'lenj'), 'wood');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'coral'), 'lenj'), 'stone');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'badgir'), 'lenj'), 'stone');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'scaffold'), 'lenj'), 'wood');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'cargo'), 'lenj'), 'cloth');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'coldstore'), 'lenj'), 'concrete');
  const amb = ambientProfile('lenj'); assert.ok(amb.waves > 0 && amb.gulls > 0 && amb.wind > 0);
  assert.ok(GRADES.lenj && GRADES.lenj.gain[0] > GRADES.lenj.gain[2], 'warm Gulf grade');
});

test('buildMap("lenj"): registered for S&D + team modes, outdoor, batched, within mobile budgets', async () => {
  const entry = MAPS.find(m => m.id === 'lenj');
  assert.ok(entry && entry.snd && entry.name === 'اسکلهٔ لنج' && entry.en === 'LENJ DOCK' && entry.art === 'menu/map-lenj.webp');
  assert.ok(MENU_MAPS.includes(entry));
  assert.ok(modesFor(entry).includes('snd') && modesFor(entry).includes('hp'));
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('lenj', scene));
  await world.ready;
  assert.equal(world.id, 'lenj'); assert.equal(world.bounds, LENJ_HALF); assert.equal(world.grading, 'lenj');
  assert.deepEqual(world.colliders, lenjColliders());
  assert.equal(world.attackerSpawns.length, 5); assert.equal(world.defenderSpawns.length, 5); assert.equal(world.enemySpawns.length, 5);
  assert.ok(!world.indoor, 'outdoor');
  assert.equal(world.zoneAt(0, 0), 'عرشهٔ لنج');
  assert.ok(world.sites.A && world.sites.B);
  assert.ok(world.pickups.some(p => p.baseY > DECK_Y), 'deck pickups float above the deck');
  world.update(.5);
  let draws = 0, tris = 0;
  scene.updateMatrixWorld(true);
  scene.getObjectByName('lenj').traverse((o) => {
    if (!o.isMesh) return; draws++;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += n * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(draws <= 40, `lenj draw calls ${draws}`);
  assert.ok(tris < 80000, `lenj triangles ${tris}`);
  const preview = mapPreview('lenj'); assert.equal(preview.boxes.length, world.colliders.length); assert.ok(preview.sites.A && preview.water);
  console.log('# lenj', JSON.stringify({ draws, tris, stats: world.stats }));
});
