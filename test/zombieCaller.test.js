import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ZOMBIE_ROLES, chooseZombieRole, applyRole } from '../src/characters/RiggedCharacters.js';
import { DIRECTOR_STATES, ZombieDirector } from '../src/ai/ZombieDirector.js';
import { Enemy, EnemyManager, zombieWavePlan } from '../src/ai/EnemyManager.js';

function makePlayer(x = 0, z = 0, health = 100) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, 1.7, z);
  camera.rotation.order = 'YXZ';
  return {
    alive: true,
    health,
    maxHealth: 100,
    camera,
    eyeNow: () => 1.7,
    damage(amount) { this.health = Math.max(0, this.health - amount); },
  };
}

test('roadmap 0.11: caller role selection, stats, and cap at 1 alive', () => {
  assert.equal(chooseZombieRole(1, { stalker: 0, breaker: 0, caller: 0 }, () => 0.5), 'walker');
  assert.equal(chooseZombieRole(2, { stalker: 0, breaker: 0, caller: 0 }, () => 0.5), 'caller');
  assert.equal(chooseZombieRole(2, { stalker: 0, breaker: 0, caller: 1 }, () => 0.5), 'walker');

  const base = zombieWavePlan(2);
  const caller = applyRole(base, 'caller');
  assert.equal(caller.role, 'caller');
  assert.equal(caller.damage, 0);
  assert.ok(caller.speed > base.speed);
  assert.ok(caller.health < base.health);
  assert.equal(caller.attackRange, ZOMBIE_ROLES.caller.reach);
});

test('roadmap 0.11: caller deals zero melee damage, wakes wanderers, summons an immediate mob, and flees', () => {
  const dir = new ZombieDirector({ random: () => 0.5 });
  dir.startWave(2, { count: 12, maxAlive: 8 });
  dir.state = DIRECTOR_STATES.RELAX;
  const triggered = dir.triggerImmediateMob(8, 3);
  assert.equal(triggered, 3);
  assert.equal(dir.state, DIRECTOR_STATES.BUILD_UP, 'caller scream breaks relax back into build_up');
  assert.equal(dir.spawnPolicy(8).spawnKind, 'rear_mob');

  const spawns = [new THREE.Vector3(0, 0, 20), new THREE.Vector3(0, 0, -20)];
  const mgr = new EnemyManager(new THREE.Scene(), spawns, [], 35);
  mgr.mode = 'zombie';
  mgr.wave = 2;
  mgr.waveQueue = 8;
  mgr.zombieDirector.startWave(2, { count: 8, maxAlive: 8 });

  const player = makePlayer(0, 0, 100);
  const wandererNear = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(10, 0, 0), mgr, 'zombie', { wanderer: true }));
  const wandererFar = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(26, 0, 0), mgr, 'zombie', { wanderer: true }));
  const caller = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 2.5), mgr, 'zombie', applyRole(zombieWavePlan(2), 'caller')));
  caller.attackCooldown = 0;

  let callbackHits = 0;
  mgr.onCallerTriggered = () => { callbackHits++; };

  // Advance until the caller finishes its scream telegraph and triggers the horde
  for (let i = 0; i < 40; i++) mgr.update(0.05, player);

  assert.equal(player.health, 100, 'caller never deals direct melee damage');
  assert.equal(callbackHits, 1, 'caller triggered horde exactly once');
  assert.equal(wandererNear.alerted, true, 'nearby wanderer within 18m woke up');
  assert.equal(wandererFar.alerted, false, 'distant wanderer stayed asleep');
  assert.ok(caller.callerFlee > 0, 'caller entered flee state');

  const distAfterCall = Math.hypot(caller.group.position.x, caller.group.position.z);
  for (let i = 0; i < 20; i++) caller.update(0.05, player, [], 35);
  const distAfterFlee = Math.hypot(caller.group.position.x, caller.group.position.z);
  assert.ok(distAfterFlee > distAfterCall + 1.0, `caller fled farther from player (${distAfterCall.toFixed(2)} -> ${distAfterFlee.toFixed(2)})`);
});

test('roadmap 0.11: killing the caller during its telegraph cancels the horde call', () => {
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 20)], [], 30);
  mgr.mode = 'zombie';
  mgr.wave = 2;
  mgr.waveQueue = 6;
  const player = makePlayer(0, 0, 100);
  const caller = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 2.5), mgr, 'zombie', applyRole(zombieWavePlan(2), 'caller')));
  caller.attackCooldown = 0;

  let called = 0;
  mgr.onCallerTriggered = () => { called++; };
  caller.update(0.05, player, [], 30);
  assert.ok(caller.windup > 0, 'caller started scream windup');
  caller.takeDamage(caller.maxHealth + 10);
  for (let i = 0; i < 20; i++) mgr.update(0.05, player);
  assert.equal(called, 0, 'killed caller never summons a horde');
});
