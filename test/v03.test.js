import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWorld } from '../src/world/World.js';
import { defaultLoadout, normalizeLoadout, loadLoadout, saveLoadout, getModelSpec, getSkin, WEAPON_MODELS, WEAPON_SKINS, LOADOUT_KEY } from '../src/progression/Loadout.js';
import { PROP_LAYOUT, PROP_SIZES, propCollider } from '../src/world/MapProps.js';
import { chooseZombieRole, applyRole, ZOMBIE_ROLES, SOLDIER_CLIPS } from '../src/characters/RiggedCharacters.js';

test('loadout defaults, validation and persistence', () => {
  const d = defaultLoadout();
  assert.deepEqual(Object.keys(d), ['rifle', 'pistol', 'shotgun', 'sniper']);
  assert.equal(d.rifle.model, 'carbine'); assert.equal(d.rifle.skin, 'factory');
  const n = normalizeLoadout({ rifle: { model: 'ak47', skin: 'tiger' }, pistol: { model: 'nope', skin: 'gold??' }, shotgun: 7 });
  // v0.6 entries also carry wear grade + pattern seed (defaults 'mw' / 0)
  const e = (model, skin) => ({ model, skin, wear: 'mw', seed: 0 });
  assert.deepEqual(n, { rifle: e('ak47', 'tiger'), pistol: e('deagle', 'factory'), shotgun: e('pump', 'factory'), sniper: e('r700', 'factory') });
  const store = new Map(); const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.ok(saveLoadout(storage, n));
  assert.deepEqual(loadLoadout(storage), n);
  store.set(LOADOUT_KEY, '{broken'); assert.deepEqual(loadLoadout(storage), defaultLoadout());
  assert.equal(getModelSpec('rifle', 'missing').id, 'carbine');
  assert.equal(getSkin('missing').id, 'factory');
  assert.equal(new Set(WEAPON_SKINS.map(s => s.id)).size, WEAPON_SKINS.length);
  for (const list of Object.values(WEAPON_MODELS)) for (const m of list) if (m.source === 'cc0-guns') assert.match(m.file, /^third-party\/cc0-guns\/.+\.glb$/);
});

test('map props stay inside the arena and clear of spawns, pickups and barrels', () => {
  const originalLoad = THREE.TextureLoader.prototype.load, originalDocument = globalThis.document;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, fillText() {} }) }) };
  try {
    const world = buildWorld(new THREE.Scene());
    const cover = world.colliders.slice(4);
    const points = [world.playerSpawn, ...world.enemySpawns, ...world.pickups.map(p => p.mesh.position), ...world.barrelSpots];
    for (const def of PROP_LAYOUT) {
      assert.ok(PROP_SIZES[def[0]], def[0]);
      assert.ok(Math.abs(def[1]) < world.bounds && Math.abs(def[2]) < world.bounds, `${def[0]} outside`);
      const box = propCollider(def);
      if (!box) continue;
      for (const p of points) {
        const dx = Math.max(box.minX - p.x, 0, p.x - box.maxX), dz = Math.max(box.minZ - p.z, 0, p.z - box.maxZ);
        assert.ok(Math.hypot(dx, dz) > 1.6, `${def[0]} at ${def[1]},${def[2]} too close to ${p.x},${p.z}`);
      }
      for (const c of cover) {
        const overlap = box.minX < c.maxX && box.maxX > c.minX && box.minZ < c.maxZ && box.maxZ > c.minZ;
        assert.ok(!overlap, `${def[0]} overlaps cover`);
      }
    }
  } finally { THREE.TextureLoader.prototype.load = originalLoad; globalThis.document = originalDocument; }
});

test('quarter-turn props swap their collider footprint', () => {
  const box = propCollider(['concrete_road_barrier', 0, 0, Math.PI / 2, true]);
  assert.ok(Math.abs((box.maxX - box.minX) - .64) < 1e-9 && Math.abs((box.maxZ - box.minZ) - 1.54) < 1e-9);
  assert.equal(propCollider(['trashbag', 0, 0, 0, false]), null);
});

test('zombie roles unlock by wave and respect alive caps', () => {
  assert.equal(chooseZombieRole(1, {}, () => .99), 'walker');
  assert.equal(chooseZombieRole(1, {}, () => 0), 'walker');
  assert.equal(chooseZombieRole(2, {}, () => .99), 'stalker');
  assert.equal(chooseZombieRole(2, { stalker: 3 }, () => .99), 'walker');
  assert.equal(chooseZombieRole(3, {}, () => 0), 'breaker');
  assert.equal(chooseZombieRole(5, { breaker: 1 }, () => 0), 'walker');
  const plan = { health: 100, speed: 2, damage: 10, attackRate: 1 };
  const breaker = applyRole(plan, 'breaker');
  assert.equal(breaker.health, 260); assert.equal(breaker.damage, 21); assert.equal(breaker.windup, ZOMBIE_ROLES.breaker.windup);
  assert.ok(applyRole(plan, 'stalker').speed > plan.speed);
  assert.equal(applyRole(plan, 'unknown').role, 'unknown');
  for (const role of Object.values(ZOMBIE_ROLES)) assert.ok(role.windup > 0 && role.reach > 1);
  assert.ok(SOLDIER_CLIPS.shoot && SOLDIER_CLIPS.death);
});
