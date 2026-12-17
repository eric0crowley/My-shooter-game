import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { DroppedWeaponPool } from '../src/combat/DroppedWeapons.js';
import { RiggedLibrary, RiggedActor } from '../src/characters/RiggedCharacters.js';
import { Enemy } from '../src/ai/EnemyManager.js';

function makeDummyGun() {
  const gun = new THREE.Group();
  gun.userData.length = 0.56;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.1, 0.56),
    new THREE.MeshStandardMaterial({ color: 0x222628 }),
  );
  body.userData.sharedOperatorAsset = true;
  const flash = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 6, 4),
    new THREE.MeshBasicMaterial({ color: 0xffc369 }),
  );
  flash.visible = true;
  gun.add(body, flash);
  return { gun, flash };
}

test('DroppedWeaponPool spawns, tosses away from shooter, bounces on floor/platforms, and settles to sleep', () => {
  const scene = new THREE.Scene();
  const bounces = [];
  const pool = new DroppedWeaponPool(scene, {
    capacity: 6,
    ttl: 9.0,
    onBounce: (pos) => bounces.push(pos.clone()),
  });
  const { gun } = makeDummyGun();
  const colliders = [{ minX: -4, maxX: 4, minZ: -4, maxZ: 4, minY: 0, maxY: 1.5, floor: true }];

  const item = pool.spawn({
    object: gun,
    position: new THREE.Vector3(0, 2.5, 0),
    quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.5, 0.2)),
    length: 0.56,
    shooterPos: new THREE.Vector3(0, 2.5, -5),
    rand: () => 0.5,
  });

  assert.ok(item);
  assert.equal(scene.children.length, 1);
  assert.ok(item.vel.z > 0, 'Dropped weapon should be tossed away from shooter (+Z)');
  assert.ok(item.vel.y > 1.5, 'Dropped weapon should pop upward out of dead grip');
  // Cloned muzzle flash sphere must stay hidden.
  const clonedFlash = item.mesh.children.find((c) => c.geometry?.type === 'SphereGeometry');
  assert.equal(clonedFlash.visible, false);

  for (let i = 0; i < 180; i++) pool.update(1 / 60, colliders);
  assert.equal(item.sleeping, true, 'Dropped weapon should settle to sleep without micro-bouncing');
  assert.ok(item.pos.y >= 1.5 && item.pos.y <= 1.75, `Expected settle on elevated platform (1.5m), got y=${item.pos.y}`);
  assert.ok(bounces.length >= 1, 'Expected at least one floor clatter bounce event');

  pool.clear();
  assert.equal(scene.children.length, 0);
});

test('DroppedWeaponPool deflects off walls, enforces ring-buffer capacity, and fades out cleanly', () => {
  const scene = new THREE.Scene();
  const pool = new DroppedWeaponPool(scene, { capacity: 3, ttl: 2.0 });
  const { gun } = makeDummyGun();
  const wall = [{ minX: 1.0, maxX: 2.0, minZ: -5, maxZ: 5, minY: 0, maxY: 3.0 }];

  const first = pool.spawn({
    object: gun,
    position: new THREE.Vector3(0.85, 1.0, 0),
    shooterPos: new THREE.Vector3(-2, 1.0, 0),
    rand: () => 0.5,
  });
  pool.update(1 / 60, wall);
  assert.ok(first.pos.x <= 0.80, `Expected wall deflection back to x <= 0.80, got ${first.pos.x}`);

  for (let i = 0; i < 5; i++) {
    pool.spawn({ object: gun, position: new THREE.Vector3(i, 1.0, 0), rand: () => 0.5 });
  }
  assert.equal(scene.children.length, 3, 'Ring buffer capacity must cap active dropped weapon meshes');

  // Step through last second fade and expiry.
  for (let i = 0; i < 90; i++) pool.update(1 / 60, []);
  const active = pool.items.filter(Boolean);
  assert.ok(active.length > 0 && active[0].mesh.scale.x < 1, 'Expected scale fade in final second of TTL');
  for (let i = 0; i < 60; i++) pool.update(1 / 60, []);
  assert.equal(scene.children.length, 0, 'Expired dropped weapons must be removed from scene');
});

test('RiggedActor and Enemy hide held gun + fire onBotDropWeapon on bot death, and restore on respawn', async () => {
  const ual = await loadWithoutImages('public/third-party/ual-characters/soldier.glb');
  const anims = await loadWithoutImages('public/third-party/ual-characters/animations.glb');
  const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
  const { gun } = makeDummyGun();

  const actor = new RiggedActor(lib, 'bot', 'soldier', gun);
  assert.ok(actor.gun && actor.gun.visible);
  const pose = actor.getHeldGunPose();
  assert.ok(pose && pose.object === actor.gun && pose.position.isVector3 && pose.quaternion.isQuaternion);

  actor.setGunVisible(false);
  assert.equal(actor.gun.visible, false);
  assert.equal(actor.getHeldGunPose(), null);
  actor.reset();
  assert.equal(actor.gun.visible, true);

  const scene = new THREE.Scene();
  const dropped = [];
  const manager = {
    scene,
    bounds: 40,
    colliders: [],
    onKill() {},
    onBotDropWeapon(enemy, dropPose) { dropped.push({ enemy, dropPose }); },
  };
  const enemy = new Enemy(scene, new THREE.Vector3(2, 0, 3), manager, 'bot');
  enemy.animatedZombie = actor;
  enemy.group.add(actor.group);
  enemy.fallbackVisual.visible = false;
  enemy.alive = true;
  enemy.lastHit = { from: new THREE.Vector3(2, 0, -4) };

  enemy.die({ heavy: false });
  assert.equal(actor.gun.visible, false, 'Bot gun must hide on death when dropped into world');
  assert.equal(dropped.length, 1, 'onBotDropWeapon should fire once when bot dies');
  assert.equal(dropped[0].dropPose.object, actor.gun);

  enemy.spawnAt(new THREE.Vector3(4, 0, 5));
  assert.equal(actor.gun.visible, true, 'Bot gun must reappear when bot respawns');
  actor.dispose();
});

test('EnemyManager passes explicit moving=false for spitter attack and wires onBotDropWeapon in main.js', () => {
  const emSrc = fs.readFileSync(new URL('../src/ai/EnemyManager.js', import.meta.url), 'utf8');
  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(emSrc, /this\.animatedZombie\?\.attack\(false\);/);
  assert.match(emSrc, /this\.onBotDropWeapon\s*=\s*null;/);
  assert.match(mainSrc, /new DroppedWeaponPool\(/);
  assert.match(mainSrc, /enemyMgr\.onBotDropWeapon\s*=/);
});
