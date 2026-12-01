import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { outpostLayout, outpostColliders, outpostZoneAt, outpostSurfaceAt, OUTPOST_HALF, SITES, FLAG_SPOTS, MODELS, SHOP } from '../src/maps/OutpostLayout.js';
import { buildMap, MAPS, MENU_MAPS, mapPreview, surfaceAt } from '../src/maps/index.js';
import { modesFor } from '../src/ui/MapVote.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight } from '../src/ai/EnemyManager.js';
import { teamSpawns, pickFlagSpots, pickHillSpots } from '../src/modes/TeamModes.js';
import { materialForGround, materialForBox } from '../src/combat/Materials.js';
import { ambientProfile } from '../src/audio/Ambience.js';
import { GRADES } from '../src/render/Grading.js';
import { spawnFloorAt } from '../src/core/collision.js';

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

test('outpost: every open cell reachable; spawns, pickups, barrels and plant spots are open', () => {
  const layout = outpostLayout(), colliders = outpostColliders(layout);
  const nav = new NavigationGrid(colliders, OUTPOST_HALF);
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
  assert.ok(open > 420, `roomy compound (${open} open cells)`);
  const points = [...layout.attackerSpawns, ...layout.defenderSpawns, ...layout.pickups, ...layout.barrelSpots, ...SITES.A.plants, ...SITES.B.plants, ...FLAG_SPOTS];
  for (const p of points) {
    for (const b of colliders) assert.ok(!inside(p, b, .45), `${p.x},${p.z} inside ${b.tag}`);
    const c = nav.cell(p); assert.ok(nav.isOpen(c.x, c.z), `nav cell open at ${p.x},${p.z}`);
  }
  for (const s of [SITES.A, SITES.B]) for (const p of s.plants) assert.ok(Math.hypot(p.x - s.x, p.z - s.z) < s.r - .8);
  for (const s of [...layout.attackerSpawns, ...layout.defenderSpawns]) assert.equal(spawnFloorAt(s.x, s.z, colliders), 0);
  // point symmetry: every piece has its twin through the centre (the store is the centrepiece)
  const key = p => `${p.model}:${Math.round(p.x * 10)}:${Math.round(p.z * 10)}`;
  const keys = new Set(layout.pieces.map(key));
  for (const p of layout.pieces) if (p.model !== 'shop') assert.ok(keys.has(key({ model: p.model, x: -p.x, z: -p.z })), `twin of ${key(p)}`);
  assert.ok(layout.pieces.some(p => p.model === 'shop' && p.x === SHOP.x));
});

test('outpost: no spawn sightline; fair S&D and domination; four hardpoints', () => {
  const layout = outpostLayout(), colliders = outpostColliders(layout);
  const nav = new NavigationGrid(colliders, OUTPOST_HALF);
  for (const a of layout.attackerSpawns) for (const d of layout.defenderSpawns) {
    assert.equal(botLineOfSight({ x: d.x, y: 0, z: d.z }, { x: a.x, y: 1.6, z: a.z }, colliders), false, `spawn LOS ${a.x},${a.z} ↔ ${d.x},${d.z}`);
  }
  for (const site of [SITES.A, SITES.B]) {
    const att = pathLength(nav, layout.attackerSpawns[0], site.plants[0]), def = pathLength(nav, layout.defenderSpawns[0], site.plants[0]);
    assert.ok(def < att, `defenders first to ${site.name} (${def.toFixed(1)} < ${att.toFixed(1)})`); assert.ok(att < 75, `attack path ${att}`);
  }
  const t = teamSpawns({ attackerSpawns: layout.attackerSpawns, defenderSpawns: layout.defenderSpawns }, nav);
  assert.equal(t.ally.length, 5); assert.equal(t.enemy.length, 5);
  const flags = pickFlagSpots(nav, OUTPOST_HALF, FLAG_SPOTS); assert.equal(flags.length, 3);
  flags.forEach((f, i) => { assert.equal(f.x, FLAG_SPOTS[i].x); assert.equal(f.z, FLAG_SPOTS[i].z); });
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(Math.hypot(flags[i].x - flags[j].x, flags[i].z - flags[j].z) > 12, 'flags spread out');
  const ba = pathLength(nav, layout.attackerSpawns[0], flags[1]), bd = pathLength(nav, layout.defenderSpawns[0], flags[1]);
  assert.ok(Math.abs(ba - bd) / Math.min(ba, bd) < .1, `B is neutral (${ba.toFixed(1)} vs ${bd.toFixed(1)})`);
  const hills = pickHillSpots(nav, OUTPOST_HALF, t); assert.equal(hills.length, 4);
});

test('outpost: zones, surfaces, impacts, ambience, grade', () => {
  const colliders = outpostColliders();
  assert.equal(outpostZoneAt(SITES.A.x, SITES.A.z), 'سایت A'); assert.equal(outpostZoneAt(SITES.B.x, SITES.B.z), 'سایت B');
  assert.equal(outpostZoneAt(0, 27), 'ورودی جنوبی'); assert.equal(outpostZoneAt(0, -27), 'ورودی شمالی');
  assert.equal(outpostZoneAt(-19, -14), 'کلبهٔ دوطبقه'); assert.equal(outpostZoneAt(19, -13), 'آشیانه');
  assert.equal(outpostSurfaceAt(0, 20), 'gravel'); assert.equal(surfaceAt('outpost', 0, 20), 'gravel');
  assert.equal(surfaceAt('outpost', SHOP.x, SHOP.z + 4.5), 'wood', 'store porch boards');
  assert.equal(materialForGround('outpost', 0, 20), 'dirt');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'hangar'), 'outpost'), 'metal');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'shanty'), 'outpost'), 'wood');
  assert.equal(materialForBox(colliders.find(b => b.tag === 'cfence'), 'outpost'), 'concrete');
  const amb = ambientProfile('outpost'); assert.ok(amb.wind > 0);
  assert.ok(GRADES.outpost && GRADES.outpost.gain[0] > GRADES.outpost.gain[2], 'warm desert grade');
});

test('outpost: Sketchfab pieces exist and stay inside the mobile asset budget', () => {
  const dir = 'public/third-party/sketchfab/';
  let total = 0;
  for (const m of Object.values(MODELS)) {
    const f = dir + m.file; assert.ok(fs.existsSync(f), f);
    const b = fs.readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString());
    total += b.length;
    if (m.file.startsWith('desert/')) for (const mat of j.materials || []) assert.ok(mat.alphaMode !== 'BLEND', `${m.file}: no blended materials (mobile + software GL)`);
    for (const mesh of j.meshes || []) for (const p of mesh.primitives) if (m.file.includes('shop')) assert.ok(!('TANGENT' in p.attributes), 'store: CLEAN extract (tangents broke the software-GL shader link)');
  }
  const files = fs.readdirSync(dir + 'desert');
  const size = files.reduce((s, f) => s + fs.statSync(dir + 'desert/' + f).size, 0);
  assert.ok(size < 6e6, `desert pieces ${(size / 1e6).toFixed(2)} MB`);
});

test('buildMap("outpost"): registered for S&D + team modes, outdoor, batched, within mobile budgets', async () => {
  const entry = MAPS.find(m => m.id === 'outpost');
  assert.ok(entry && entry.snd && entry.name === 'پاسگاه کویر' && entry.en === 'DESERT OUTPOST' && entry.art === 'menu/map-outpost.webp');
  assert.ok(fs.existsSync('public/' + entry.art));
  assert.ok(MENU_MAPS.includes(entry));
  assert.ok(modesFor(entry).includes('snd') && modesFor(entry).includes('hp') && modesFor(entry).includes('dom'));
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('outpost', scene));
  await world.ready;
  assert.equal(world.id, 'outpost'); assert.equal(world.bounds, OUTPOST_HALF); assert.equal(world.grading, 'outpost');
  assert.deepEqual(world.colliders, outpostColliders());
  assert.deepEqual(world.flagSpots, FLAG_SPOTS);
  assert.equal(world.attackerSpawns.length, 5); assert.equal(world.defenderSpawns.length, 5); assert.equal(world.enemySpawns.length, 5);
  assert.ok(!world.indoor, 'outdoor');
  assert.ok(world.sites.A && world.sites.B);
  world.update(.5);
  let draws = 0, tris = 0;
  scene.updateMatrixWorld(true);
  scene.getObjectByName('outpost').traverse((o) => {
    if (!o.isMesh) return; draws++;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += n * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(draws <= 40, `outpost draw calls ${draws}`);
  assert.ok(tris < 80000, `outpost triangles ${tris}`);
  const preview = mapPreview('outpost'); assert.equal(preview.boxes.length, world.colliders.length); assert.ok(preview.sites.A);
  console.log('# outpost', JSON.stringify({ draws, tris, stats: world.stats }));
});
