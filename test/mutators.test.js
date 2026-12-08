import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  MUTATOR_PHYSICS,
  normalizeMutators,
  applyMatchMutators,
  stepInfiniteAmmo,
} from '../src/modes/Mutators.js';
import { normalizeSettings } from '../src/core/Settings.js';
import { Player } from '../src/player/Player.js';
import { Weapon } from '../src/player/Weapon.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';

test('roadmap 2.4: settings normalize and persist mutators safely', () => {
  const def = normalizeSettings({});
  assert.deepEqual(def.mutators, {
    lowGravity: false,
    oneShot: false,
    headshotOnly: false,
    infiniteAmmo: false,
  });

  const saved = normalizeSettings({
    mutators: { lowGravity: true, headshotOnly: true, unknown: true },
  });
  assert.deepEqual(saved.mutators, {
    lowGravity: true,
    oneShot: false,
    headshotOnly: true,
    infiniteAmmo: false,
  });
  assert.deepEqual(normalizeMutators(null), def.mutators);
});

test('roadmap 2.4: lowGravity and infiniteAmmo mutators work with real Weapon + BR ammoSupply', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const player = new Player(camera, [], new THREE.Vector3(0, 0, 0));
  const manager = new EnemyManager(scene, [new THREE.Vector3(0, 0, 10)], [], 40);
  const weapon = new Weapon(scene, camera);

  applyMatchMutators({ player, enemyMgr: manager, mutators: { lowGravity: true, infiniteAmmo: true } });
  assert.equal(player.gravity, MUTATOR_PHYSICS.lowGravity);
  assert.equal(player.jumpSpeed, MUTATOR_PHYSICS.lowGravityJumpSpeed);

  // Real Weapon uses .mag (not .magSize) and .ammoSupply (BR reserve)
  weapon.current.ammo = 2;
  weapon.current.reloading = true;
  weapon.ammoSupply = { [weapon.current.id]: 0 };
  const grenades = { count: 0 };

  assert.equal(stepInfiniteAmmo(weapon, grenades, { infiniteAmmo: false }), false);
  assert.equal(weapon.ammo, 2, 'disabled mutator leaves ammo untouched');

  assert.equal(stepInfiniteAmmo(weapon, grenades, manager.mutators), true);
  assert.equal(weapon.ammo, weapon.maxAmmo, 'real Weapon.ammo refilled to .mag');
  assert.equal(weapon.current.ammo, weapon.current.mag);
  assert.equal(weapon.current.reloading, false);
  assert.ok(weapon.reserve >= weapon.maxAmmo * 4, 'BR ammoSupply reserve topped up');
  assert.equal(grenades.count, 4);

  // LAN / null disables mutators cleanly
  applyMatchMutators({ player, enemyMgr: manager, mutators: null });
  assert.equal(player.gravity, MUTATOR_PHYSICS.normalGravity);
  assert.equal(player.jumpSpeed, MUTATOR_PHYSICS.normalJumpSpeed);
  assert.deepEqual(manager.mutators, normalizeMutators(null));
});

test('roadmap 2.4: headshotOnly and oneShot affect Enemy and Player damage accurately', () => {
  const player = new Player(new THREE.PerspectiveCamera(), [], new THREE.Vector3(0, 0, 0));
  const manager = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 10)], [], 40);
  const bot = manager.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 10), manager, 'bot'));

  // Headshots Only blocks body hits, allows headshots & explosions
  applyMatchMutators({ player, enemyMgr: manager, mutators: { headshotOnly: true } });
  const startHp = bot.health;
  bot.takeDamage(35, { part: 'body' });
  assert.equal(bot.health, startHp, 'body bullet does 0 damage under headshotOnly');
  bot.takeDamage(35, { part: 'head' });
  assert.equal(bot.health, startHp - 35, 'headshot deals full damage');

  // One-Shot kills enemy and player on any valid hit
  applyMatchMutators({ player, enemyMgr: manager, mutators: { oneShot: true } });
  bot.takeDamage(1, { part: 'body' });
  assert.equal(bot.alive, false, 'oneShot eliminates enemy on 1 damage');
  player.damage(1, { x: 0, z: 10 });
  assert.equal(player.alive, false, 'oneShot eliminates player on 1 damage');
});
