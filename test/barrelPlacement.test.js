import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWorld } from '../src/world/World.js';
import { BARREL } from '../src/combat/Explosives.js';

test('barrel spots are inside the arena, clear of cover, pickups and spawns', () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  const originalDocument = globalThis.document;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, fillText() {} }) }) };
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
