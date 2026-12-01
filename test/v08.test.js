import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { harborLayout, harborColliders, HARBOR_HALF, LOW_COVER_H, CONTAINER } from '../src/maps/HarborLayout.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { botLineOfSight, BOT_EYE_HEIGHT } from '../src/ai/EnemyManager.js';
import { resolveMapId, saveMapId, mapPreview, MAPS, MAP_STORAGE_KEY, buildMap } from '../src/maps/index.js';
import { skylineLayout, SKYLINE_MODELS, CONTAINER_SCALE, CONTAINER_HEIGHT } from '../src/render/Skyline.js';
import { reloadUrlForMap } from '../src/ui/MapMenu.js';
import { BARREL } from '../src/combat/Explosives.js';

const PLAYER_EYE = 1.7, PLAYER_CROUCH_EYE = 1.12, PLAYER_RADIUS = .5; // src/Player.js
const inside = (p, b, r = 0) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;

test('harbor: spawns, pickups and barrels are clear of cover and all reachable', () => {
  const layout = harborLayout(), colliders = harborColliders(layout);
  const nav = new NavigationGrid(colliders, HARBOR_HALF);
  const start = nav.nearestOpen(nav.cell(layout.playerSpawn));
  const seen = new Set([start.z * nav.width + start.x]); const queue = [start];
  while (queue.length) {
    const c = queue.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c.x + dx, z = c.z + dz, id = z * nav.width + x;
      if (nav.isOpen(x, z) && !seen.has(id)) { seen.add(id); queue.push({ x, z }); }
    }
  }
  let open = 0; for (const b of nav.blocked) if (!b) open++;
  assert.equal(seen.size, open, 'the walkable area is one connected region');
  const points = [layout.playerSpawn, ...layout.enemySpawns, ...layout.pickups, ...layout.barrelSpots];
  for (const p of points) {
    for (const b of colliders) assert.ok(!inside(p, b, .45), `${JSON.stringify(p)} inside ${JSON.stringify(b)}`);
    const c = nav.cell(p); assert.ok(nav.isOpen(c.x, c.z), `nav cell open at ${p.x},${p.z}`);
  }
  for (const b of layout.barrelSpots) {
    for (const s of layout.enemySpawns) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) > 3);
    assert.ok(Math.hypot(layout.playerSpawn.x - b.x, layout.playerSpawn.z - b.z) > BARREL.radius + 1);
    for (const c of colliders) assert.ok(!inside(b, c, BARREL.bodyRadius + .05), 'barrel clear of cover');
  }
});

test('harbor: point-symmetric layout keeps both halves fair; spawns are shielded', () => {
  const colliders = harborColliders();
  const key = b => [b.minX, b.maxX, b.minZ, b.maxZ, b.maxY].map(v => Math.round(v * 100)).join(',');
  const set = new Set(colliders.slice(4).map(key));
  for (const b of colliders.slice(4)) {
    const m = { minX: -b.maxX, maxX: -b.minX, minZ: -b.maxZ, maxZ: -b.minZ, maxY: b.maxY };
    assert.ok(set.has(key(m)), `mirror of ${key(b)}`);
  }
  // no straight standing sightline from any enemy spawn to the player spawn
  const layout = harborLayout(); const ps = layout.playerSpawn;
  for (const s of layout.enemySpawns.slice(0, 4)) {
    assert.equal(botLineOfSight({ x: s.x, y: 0, z: s.z }, { x: ps.x, y: PLAYER_EYE, z: ps.z }, colliders), false, `spawn ${s.x},${s.z} sees player spawn`);
  }
});

test('harbor: low cover is head-glitch height and real 20 ft containers stack', () => {
  assert.ok(LOW_COVER_H > PLAYER_CROUCH_EYE && LOW_COVER_H < PLAYER_EYE - .3);
  const layout = harborLayout();
  assert.ok(layout.barriers.length >= 10);
  assert.ok(layout.containers.some(c => c.stack === 2));
  assert.ok(Math.abs(CONTAINER.l - 6.06) < .02 && Math.abs(CONTAINER.h - CONTAINER_HEIGHT) < .01);
  const heights = new Set(harborColliders().map(b => b.maxY < 1.5 ? 'low' : b.maxY < 3 ? 'mid' : 'tall'));
  assert.deepEqual([...heights].sort(), ['low', 'mid', 'tall']);
});

test('bot line of sight is 3D: crouching behind low cover hides, standing does not', () => {
  const barrier = { minX: -1, maxX: 1, minZ: -.3, maxZ: .3, minY: 0, maxY: LOW_COVER_H };
  const bot = { x: 0, y: 0, z: -15 };
  assert.equal(botLineOfSight(bot, { x: 0, y: PLAYER_EYE, z: .8 }, [barrier]), true, 'standing visible');
  assert.equal(botLineOfSight(bot, { x: 0, y: PLAYER_CROUCH_EYE, z: .8 }, [barrier]), false, 'crouched hidden');
  const container = { minX: -1.4, maxX: 1.4, minZ: -3, maxZ: 3, minY: 0, maxY: CONTAINER.h };
  assert.equal(botLineOfSight({ x: 0, y: 0, z: -10 }, { x: 0, y: PLAYER_EYE, z: 10 }, [container]), false);
  // legacy boxes without heights still block like infinite walls
  assert.equal(botLineOfSight(bot, { x: 0, y: PLAYER_EYE, z: 5 }, [{ minX: -1, maxX: 1, minZ: -1, maxZ: 1 }]), false);
  assert.ok(BOT_EYE_HEIGHT > LOW_COVER_H);
});

test('map registry: URL beats saved choice, unknown ids fall back, storage errors are safe', () => {
  const store = new Map(); const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(resolveMapId('', storage), 'range', 'v1.5: default menu map (the yard belongs to Bot training)');
  assert.equal(saveMapId('harbor', storage), true); assert.equal(store.get(MAP_STORAGE_KEY), 'harbor');
  assert.equal(resolveMapId('', storage), 'harbor');
  assert.equal(resolveMapId('?map=yard', storage), 'yard');
  assert.equal(resolveMapId('?map=nope', storage), 'harbor');
  assert.equal(saveMapId('nope', storage), false);
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(resolveMapId('', broken), 'range'); assert.equal(saveMapId('harbor', broken), false);
  for (const m of MAPS) { const p = mapPreview(m.id); assert.equal(p.half, Math.max(...m.size.match(/\d+/g).map(Number)) / 2, m.id); assert.ok(p.boxes.length >= 15); }
  assert.equal(reloadUrlForMap('http://x/?map=harbor&allskins'), 'http://x/?allskins=');
});

test('skyline: containers use the real 20 ft scale and the harbor water side stays open', () => {
  const [w, d] = SKYLINE_MODELS['shipping-container-a'];
  assert.ok(Math.abs(d * CONTAINER_SCALE - 6.06) < .03 && Math.abs(w * CONTAINER_SCALE - 2.75) < .03);
  const harbor = skylineLayout({ half: 30, skip: [1], seed: 19, minZ: -36 });
  for (const [id, x, z, rot, s] of harbor) {
    const [mw, md] = SKYLINE_MODELS[id]; const q = Math.abs(Math.sin(rot)) > .7;
    const hz = (q ? mw : md) * s / 2;
    assert.ok(z - hz >= -36.01, `${id} at ${x},${z} stands in the water`);
  }
});

function withCanvasMock(fn) {
  const originalLoad = THREE.TextureLoader.prototype.load, originalDocument = globalThis.document;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { THREE.TextureLoader.prototype.load = originalLoad; globalThis.document = originalDocument; }
}

test('buildMap("harbor") returns a complete world with batched visuals', async () => {
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('harbor', scene));
  await world.ready;
  assert.equal(world.id, 'harbor'); assert.equal(world.bounds, 30); assert.equal(world.mapProps, false);
  assert.deepEqual(world.colliders, harborColliders());
  assert.ok(world.playerSpawn.isVector3 && world.enemySpawns.every(s => s.isVector3 && s.y === 0));
  assert.equal(world.pickups.length, 4);
  world.update(.5);
  let instanced = 0, meshes = 0;
  scene.traverse(o => { if (o.isInstancedMesh) instanced++; else if (o.isMesh) meshes++; });
  assert.ok(instanced >= 15 && instanced <= 40, `instanced draw groups: ${instanced}`);
  assert.ok(meshes < 60, `plain meshes: ${meshes}`);
  const yard = withCanvasMock(() => buildMap('yard', new THREE.Scene()));
  assert.equal(yard.id, 'yard'); assert.equal(yard.colliders.length, 15); assert.equal(yard.mapProps, true);
});
