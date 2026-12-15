import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWorld } from '../src/world/World.js';
import { MAPS, buildMap } from '../src/maps/index.js';
import { BARREL, BarrelSystem } from '../src/combat/Explosives.js';

const makeDocMock = () => {
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  return { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
};

test('barrel spots are inside the arena, clear of cover, pickups and spawns', () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  const originalDocument = globalThis.document;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  globalThis.document = makeDocMock();
  let world;
  try { world = buildWorld(new THREE.Scene()); }
  finally { THREE.TextureLoader.prototype.load = originalLoad; globalThis.document = originalDocument; }
  assert.ok(world.barrelSpots.length >= 4);
  const r = BARREL.bodyRadius + 0.05;
  for (const b of world.barrelSpots) {
    assert.ok(Math.abs(b.x) < world.bounds - 1 && Math.abs(b.z) < world.bounds - 1, `inside ${b.x},${b.z}`);
    for (const c of world.colliders) {
      if ((c.maxY ?? 99) < 0.2) continue;
      const overlap = b.x + r > c.minX && b.x - r < c.maxX && b.z + r > c.minZ && b.z - r < c.maxZ;
      assert.equal(overlap, false, `barrel ${b.x},${b.z} overlaps collider ${JSON.stringify(c)}`);
    }
    for (const p of world.pickups) assert.ok(Math.hypot(p.mesh.position.x - b.x, p.mesh.position.z - b.z) > 2.5, 'pickup clearance');
    for (const s of world.enemySpawns) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) > 3, 'spawn clearance');
    assert.ok(Math.hypot(world.playerSpawn.x - b.x, world.playerSpawn.z - b.z) > BARREL.radius + 1, 'player spawn outside blast radius');
  }
});

test('all MAPS including qayen and island expose valid barrelSpots and instantiate BarrelSystem cleanly', () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  const originalDocument = globalThis.document;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  globalThis.document = makeDocMock();
  try {
    const r = BARREL.bodyRadius + 0.05;
    for (const m of MAPS) {
      const scene = new THREE.Scene();
      const world = buildMap(m.id, scene, { tier: 'low' });
      assert.ok(Array.isArray(world.barrelSpots), `${m.id} must return barrelSpots array`);
      const barrels = new BarrelSystem(scene, world.barrelSpots ?? [], world.colliders, () => {});
      assert.equal(barrels.barrels.length, world.barrelSpots.length, `${m.id} spawns all barrels`);
      if (m.id === 'qayen' || m.id === 'island' || m.id === 'alcatraz') {
        assert.ok(world.barrelSpots.length >= 4, `${m.id} has >=4 tactical barrelSpots`);
        for (const b of world.barrelSpots) {
          assert.ok(Math.abs(b.x) < world.bounds - 1 && Math.abs(b.z) < world.bounds - 1, `${m.id} inside ${b.x},${b.z}`);
          for (const c of world.colliders) {
            if ((c.maxY ?? 99) < 0.2 || c.floor || c.barrel) continue;
            const overlap = b.x + r > c.minX && b.x - r < c.maxX && b.z + r > c.minZ && b.z - r < c.maxZ;
            assert.equal(overlap, false, `${m.id} barrel ${b.x},${b.z} overlaps collider ${JSON.stringify(c)}`);
          }
          for (const p of world.pickups) assert.ok(Math.hypot(p.mesh.position.x - b.x, p.mesh.position.z - b.z) > 2.5, `${m.id} pickup clearance`);
          for (const s of world.enemySpawns) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) > 3, `${m.id} spawn clearance`);
          assert.ok(Math.hypot(world.playerSpawn.x - b.x, world.playerSpawn.z - b.z) > BARREL.radius + 1, `${m.id} player spawn outside blast radius`);
        }
      }
      world.grassField?.dispose?.();
    }
  } finally {
    THREE.TextureLoader.prototype.load = originalLoad;
    globalThis.document = originalDocument;
  }
});
