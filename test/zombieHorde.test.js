import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ZOMBIE_WANDER,
  ZOMBIE_MOB,
  chooseRearSpawn,
  hearingRangeFor,
  playerForwardXZ,
  stepWanderState,
} from '../src/ai/ZombieHorde.js';
import { DIRECTOR_STATES, ZombieDirector } from '../src/ai/ZombieDirector.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { NavigationGrid } from '../src/ai/Navigation.js';

function makePlayer(x = 0, z = 0, yaw = 0, health = 100) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, 1.7, z);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(0, yaw, 0);
  return {
    alive: true,
    health,
    maxHealth: 100,
    camera,
    eyeNow: () => 1.7,
    damage(n) { this.health = Math.max(0, this.health - n); },
  };
}

test('wanderers stay unalerted behind cover beyond proximity range and skip pathfinding', () => {
  const wall = { minX: -5, maxX: 5, minZ: -1, maxZ: 1, minY: 0, maxY: 3 };
  let pathCalls = 0;
  const nav = new NavigationGrid([wall], 25);
  const origFind = nav.findPath.bind(nav);
  nav.findPath = (...args) => { pathCalls++; return origFind(...args); };

  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, -10)], [wall], 25);
  mgr.navigation = nav;
  mgr.mode = 'zombie';
  const z = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, -10), mgr, 'zombie', { wanderer: true }));
  const player = makePlayer(0, 6);

  for (let i = 0; i < 40; i++) z.update(0.1, player, [wall], 25);
  assert.equal(z.alerted, false);
  assert.equal(pathCalls, 0, 'unalerted wanderers do not run A* pathfinding');
});

test('wanderers wake on sight within 18m or proximity within 7.5m even behind cover', () => {
  const wall = { minX: -5, maxX: 5, minZ: -1, maxZ: 1, minY: 0, maxY: 3 };
  const mgr1 = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, -12)], [], 25);
  const sightZombie = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, -12), mgr1, 'zombie', { wanderer: true });
  sightZombie.update(0.05, makePlayer(0, 2), [], 25);
  assert.equal(sightZombie.alerted, true, 'wakes on clear LOS inside 18 m');

  const mgr2 = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, -3)], [wall], 25);
  const proxZombie = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, -3), mgr2, 'zombie', { wanderer: true });
  proxZombie.update(0.05, makePlayer(0, 3), [wall], 25);
  assert.equal(proxZombie.alerted, true, 'wakes inside 7.5 m proximity even behind cover');
});

test('gunfire, suppressors, explosions, damage, and neighbor ripples alert wanderers accurately', () => {
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 0)], [], 60);
  mgr.mode = 'zombie';

  const nearSuppressed = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(8, 0, 0), mgr, 'zombie', { wanderer: true }));
  const midUnsuppressed = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(20, 0, 0), mgr, 'zombie', { wanderer: true }));
  const farExplosion = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(38, 0, 0), mgr, 'zombie', { wanderer: true }));
  const neighborA = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(-45, 0, 0), mgr, 'zombie', { wanderer: true }));
  const neighborB = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(-48.5, 0, 0), mgr, 'zombie', { wanderer: true }));

  assert.equal(hearingRangeFor('shot', { suppressed: true }), ZOMBIE_WANDER.suppressedAlertRange);
  assert.equal(hearingRangeFor('shot', { suppressed: false }), ZOMBIE_WANDER.shotAlertRange);
  assert.equal(hearingRangeFor('explosion'), ZOMBIE_WANDER.explosionAlertRange);

  const wokenSuppressed = mgr.hearAt({ x: 0, z: 0 }, 'shot', { suppressed: true });
  assert.equal(wokenSuppressed, 1);
  assert.equal(nearSuppressed.alerted, true);
  assert.equal(midUnsuppressed.alerted, false);

  const wokenLoud = mgr.hearAt({ x: 0, z: 0 }, 'shot', { suppressed: false });
  assert.equal(wokenLoud, 1);
  assert.equal(midUnsuppressed.alerted, true);
  assert.equal(farExplosion.alerted, false);

  const wokenBoom = mgr.hearAt({ x: 0, z: 0 }, 'explosion');
  assert.equal(wokenBoom, 1);
  assert.equal(farExplosion.alerted, true);

  neighborA.takeDamage(10);
  assert.equal(neighborA.alerted, true);
  assert.equal(neighborB.alerted, true, 'waking a wanderer ripples to neighbor within 5 m');
});

test('chooseRearSpawn picks spawns behind the player facing direction outside safety radius', () => {
  const spawns = [
    new THREE.Vector3(0, 0, -20), // directly ahead when yaw=0
    new THREE.Vector3(20, 0, 0),  // right flank
    new THREE.Vector3(0, 0, 18),  // behind when yaw=0
    new THREE.Vector3(0, 0, 4),   // behind but too close (< 10 m)
  ];

  const facingNorth = makePlayer(0, 0, 0); // forward (0, -1) -> rear is +Z
  assert.deepEqual(playerForwardXZ(facingNorth), { fx: -0, fz: -1 });
  const rear1 = chooseRearSpawn(spawns, facingNorth, () => 0);
  assert.equal(rear1, spawns[2]);

  const facingSouth = makePlayer(0, 0, Math.PI); // forward (0, +1) -> rear is -Z
  const rear2 = chooseRearSpawn(spawns, facingSouth, () => 0);
  assert.equal(rear2, spawns[0]);
});

test('ZombieDirector triggers rear_mob bursts in build_up and clears them on sustain_peak', () => {
  const d = new ZombieDirector({ random: () => 0 }); // firstWaveMinInterval = 14
  d.startWave(1, { count: 10, maxAlive: 6 });

  // Clear opening burst (3 zombies)
  for (let i = 0; i < 3; i++) d.notifySpawn(10 - i - 1, 'normal');
  assert.equal(d.burstRemaining, 0);

  // Advance 14 s of calm build-up -> triggers rear mob
  let decision;
  for (let i = 0; i < 14; i++) {
    decision = d.step({ dt: 1, engagedCount: 0, aliveCount: 3, waveQueue: 7, playerX: 0, playerZ: 0 });
  }
  assert.equal(decision.state, DIRECTOR_STATES.BUILD_UP);
  assert.equal(decision.spawnKind, 'rear_mob');
  assert.equal(decision.spawnInterval, ZOMBIE_MOB.mobInterval);
  assert.equal(d.mobsTriggered, 1);
  assert.equal(d.consumeMobStarted(), true);
  assert.equal(d.consumeMobStarted(), false, 'banner flag consumes once');

  // High stress pushes to sustain_peak and cancels remaining rear-mob spawns.
  d.recordDamage(80, 20, 100);
  const peak = d.step({ dt: 0.1, engagedCount: 1, aliveCount: 3, waveQueue: 5, playerX: 0, playerZ: 0 });
  assert.equal(peak.state, DIRECTOR_STATES.SUSTAIN_PEAK);
  assert.equal(d.mobRemaining, 0);
});

test('EnemyManager fires onZombieMob, spawns boosted rear-mob chasers behind player, and prevents straggler stalls', () => {
  const spawns = [
    new THREE.Vector3(0, 0, -22), // front
    new THREE.Vector3(0, 0, 20),  // rear
  ];
  const mgr = new EnemyManager(new THREE.Scene(), spawns, [], 30);
  mgr.loadRigged = () => null;
  let mobCalls = 0;
  mgr.onZombieMob = () => { mobCalls++; };
  mgr.start('zombie');

  const player = makePlayer(0, 0, 0); // looking toward -Z; rear is +Z
  mgr.zombieDirector.burstRemaining = 0;
  mgr.zombieDirector.mobCooldown = 0.05;
  mgr.spawnCooldown = 0;

  mgr.update(0.1, player);
  assert.equal(mobCalls, 1);
  const spawned = mgr.enemies.find((e) => e.isRearMob);
  assert.ok(spawned, 'spawned a rear-mob zombie');
  assert.equal(spawned.alerted, true);
  assert.ok(spawned.group.position.z > 10, 'rear mob spawned behind player');

  // Straggler anti-stall: if queue is 0 and only unalerted wanderers remain, they auto-alert after 8 s.
  mgr.enemies = [];
  mgr.waveQueue = 0;
  const straggler = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, -25), mgr, 'zombie', { wanderer: true }));
  straggler.detectRange = 44;
  // Place player behind wall outside 18 m sight range so straggler stays unalerted until anti-stall fires.
  mgr.colliders.push({ minX: -10, maxX: 10, minZ: -12, maxZ: -10, minY: 0, maxY: 3 });
  for (let i = 0; i < 9; i++) mgr.update(1, player);
  assert.equal(straggler.alerted, true, 'straggler auto-alerted after idle timeout');
});

test('stepWanderState alternates between idle and amble cleanly', () => {
  const w = { moving: false, timer: 0.2, angle: 0 };
  const s1 = stepWanderState(w, 0.3, () => 0.5);
  assert.equal(s1.moving, true);
  const s2 = stepWanderState(w, 5, () => 0.5);
  assert.equal(s2.moving, false);
});
