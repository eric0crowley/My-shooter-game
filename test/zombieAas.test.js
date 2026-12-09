import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ZombieAas } from '../src/ai/ZombieAas.js';
import { DIRECTOR_STATES } from '../src/ai/ZombieDirector.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';

function makePlayer(x = 0, z = 0, yaw = 0) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, 1.7, z);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(0, yaw, 0);
  return {
    alive: true,
    health: 100,
    maxHealth: 100,
    camera,
    eyeNow: () => 1.7,
    damage() {},
  };
}

test('roadmap 0.12: AAS despawns far unalerted wanderers, transfers budget, and validates final jittered spawns', () => {
  const aas = new ZombieAas({ bounds: 120 });
  assert.ok(aas.zones.length >= 25, 'large map partitioned into AAS zones');

  const farWanderer = { alive: true, kind: 'zombie', alerted: false, group: { position: { x: -90, z: -90 } } };
  const farAlerted = { alive: true, kind: 'zombie', alerted: true, group: { position: { x: -90, z: -90 } } };

  const relaxStep = aas.step({
    playerPos: { x: 40, z: 40 },
    playerForward: { fx: 0, fz: -1 },
    zombies: [farWanderer, farAlerted],
    directorState: DIRECTOR_STATES.RELAX,
    aliveCount: 2,
    maxAlive: 10,
  });
  assert.deepEqual(relaxStep.despawn, [farWanderer]);
  assert.equal(relaxStep.spawns.length, 0, 'no ambient spawns during RELAX');
  assert.equal(aas.pendingTransfer, 1, 'alerted zombie stayed alive; wanderer banked into transfer');

  // Exact TESTER_SEQ: 18 boundary repro: jitter must never push final spot inside minSpawnDist or sight cone
  const seq = [0.01, 0.99, 0.01];
  let si = 0;
  const rng = () => seq[si++ % seq.length];
  const boundaryStep = aas.step({
    playerPos: { x: -15, z: -2 },
    playerForward: { fx: 0, fz: -1 },
    zombies: [],
    directorState: DIRECTOR_STATES.BUILD_UP,
    aliveCount: 0,
    maxAlive: 10,
    canPlayerSee: () => true,
    random: rng,
  });
  assert.equal(boundaryStep.spawns.length, 1);
  const s = boundaryStep.spawns[0];
  const dist = Math.hypot(s.x - -15, s.z - -2);
  const dot = ((s.x - -15) * 0 + (s.z - -2) * -1) / dist;
  assert.ok(dist >= aas.cfg.minSpawnDist, `final spot dist ${dist.toFixed(2)} >= ${aas.cfg.minSpawnDist}`);
  assert.ok(dot <= aas.cfg.sightDotMin, `final spot dot ${dot.toFixed(3)} <= ${aas.cfg.sightDotMin}`);
});

test('roadmap 0.12: AAS rejects spawns inside solid colliders in ZombieAas and EnemyManager', () => {
  const aas = new ZombieAas({ bounds: 120 });
  aas.pendingTransfer = 1;
  const obstacle = { minX: -29, maxX: -28, minZ: -8, maxZ: -7, minY: 0, maxY: 4 };
  const seq = [0.01, 0.99, 0.01];
  let si = 0;
  const step = aas.step({
    playerPos: { x: -15, z: -2 },
    playerForward: { fx: 0, fz: -1 },
    zombies: [],
    directorState: DIRECTOR_STATES.BUILD_UP,
    aliveCount: 0,
    maxAlive: 5,
    colliders: [obstacle],
    canPlayerSee: () => true,
    random: () => seq[si++ % seq.length],
  });
  assert.equal(step.spawns.length, 1);
  const sp = step.spawns[0];
  const inside = sp.x >= obstacle.minX - 0.5 && sp.x <= obstacle.maxX + 0.5
    && sp.z >= obstacle.minZ - 0.5 && sp.z <= obstacle.maxZ + 0.5;
  assert.equal(inside, false, 'spawn point never lands inside solid collider');
});

test('roadmap 0.12: EnemyManager AAS handles maxAlive=1, Relax hold, beginWave reset, and no-safe-spot recovery', () => {
  const small = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 10)], [], 35);
  assert.equal(small.zombieAas, null, 'small arena maps keep classic wave spawning');

  const big = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 20)], [], 120);
  assert.ok(big.zombieAas instanceof ZombieAas, 'large maps activate AAS');
  big.mode = 'zombie';
  big.wave = 1;
  big.waveQueue = 0;
  big.maxZombiesAlive = 1;

  // Stub enemy.update so position remains stable in deterministic test
  const far = big.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(-100, 0, -100), big, 'zombie', { wanderer: true }));
  far.update = () => {};
  const player = makePlayer(60, 60, 0);

  // Stub director in build_up with waveQueue=0, maxAlive=1: despawn + immediate respawn keeps aliveCount=1 and avoids early wave end
  big.stepZombieDirector = () => ({ state: DIRECTOR_STATES.BUILD_UP, allowSpawn: true, spawnInterval: 1, spawnKind: 'normal' });
  big.update(0.05, player);
  assert.equal(big.aliveCount, 1, 'maxAlive=1 still respawns recycled wanderer in same step');
  assert.equal(big.waveIntermission, 0, 'wave does not end prematurely');
  assert.ok(Math.hypot(far.group.position.x - 60, far.group.position.z - 60) <= big.zombieAas.cfg.activeRadius + 16);

  // Move player far away during RELAX: pendingTransfer holds wave open without premature completion
  far.group.position.set(-100, 0, -100);
  far.alerted = false;
  big.stepZombieDirector = () => ({ state: DIRECTOR_STATES.RELAX, allowSpawn: false, spawnInterval: 1, spawnKind: 'normal' });
  big.update(0.05, player);
  assert.equal(big.aliveCount, 0);
  assert.equal(big.zombieAas.pendingTransfer, 1);
  assert.equal(big.waveIntermission, 0, 'pendingTransfer prevents premature wave clear during RELAX');

  // beginWave resets pendingTransfer cleanly
  big.beginWave(2);
  assert.equal(big.zombieAas.pendingTransfer, 0, 'beginWave resets AAS state');

  // No safe spot fallback: if all spots are blocked with aliveCount=0 and waveQueue=0, wave recovers after stall window
  big.waveQueue = 0;
  big.zombieAas.pendingTransfer = 1;
  big.stepZombieDirector = () => ({ state: DIRECTOR_STATES.BUILD_UP, allowSpawn: true, spawnInterval: 1, spawnKind: 'normal' });
  const origStep = big.zombieAas.step.bind(big.zombieAas);
  big.zombieAas.step = (opts) => ({ ...origStep({ ...opts, isValidSpawn: () => false }), blockedByNoSpot: true, spawns: [] });
  big.update(2.1, player);
  assert.equal(big.zombieAas.pendingTransfer, 0, 'stall guard clears unspawnable transfer budget');
  assert.equal(big.waveIntermission, 4, 'wave finishes instead of deadlocking when no safe spot exists');
});

test('roadmap 0.12 (TESTER_SEQ 19): AAS rejects unreachable elevated platform and preserves special zombie roles', () => {
  // 1) Isolated elevated platform at y=6 with player on top: ground AAS spots must be rejected
  const platform = { minX: -5, maxX: 5, minZ: -5, maxZ: 5, minY: 0, maxY: 6, floor: true };
  const elevMgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 20)], [platform], 120);
  elevMgr.mode = 'zombie';
  elevMgr.wave = 1;
  elevMgr.zombieAas.pendingTransfer = 1;
  const highPlayer = makePlayer(0, 0, 0);
  highPlayer.camera.position.set(0, 7.7, 0);
  const elevStep = elevMgr.stepZombieAas(highPlayer, DIRECTOR_STATES.BUILD_UP, elevMgr.colliders, 0.05);
  assert.equal(elevStep.spawns.length, 0, 'unreachable y=6 platform cannot receive ground AAS spawns');
  highPlayer.floorY = 6;
  const elevStepWithFloor = elevMgr.stepZombieAas(highPlayer, DIRECTOR_STATES.BUILD_UP, elevMgr.colliders, 0.05);
  assert.equal(elevStepWithFloor.spawns.length, 0, 'unreachable y=6 platform rejected with explicit floorY too');

  // 2) Special role preservation across AAS despawn & transfer (even across RELAX -> BUILD_UP)
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(-100, 0, -100)], [], 120);
  mgr.mode = 'zombie';
  mgr.wave = 2;
  mgr.waveQueue = 2;
  mgr.maxZombiesAlive = 4;
  const caller = mgr.registerEnemy(new Enemy(
    new THREE.Scene(),
    new THREE.Vector3(-100, 0, -100),
    mgr,
    'zombie',
    { role: 'caller', health: 54, speed: 3.5112, damage: 0, wanderer: true }
  ));
  assert.equal(caller.role, 'caller');
  assert.equal(caller.alerted, false);

  const groundPlayer = makePlayer(60, 60, 0);
  const relaxStep = mgr.stepZombieAas(groundPlayer, DIRECTOR_STATES.RELAX, mgr.colliders, 0.05);
  assert.equal(relaxStep.despawn.length, 1);
  assert.equal(relaxStep.spawns.length, 0);
  const transferStep = mgr.stepZombieAas(groundPlayer, DIRECTOR_STATES.BUILD_UP, mgr.colliders, 0.05);
  assert.equal(transferStep.spawns.length, 1);
  assert.equal(caller.alive, true);
  assert.equal(caller.role, 'caller', 'special zombie role preserved across AAS RELAX -> BUILD_UP transfer');
  assert.equal(caller.maxHealth, 54, 'special zombie HP preserved');
  assert.ok(Math.abs(caller.speed - 3.5112) < 1e-6, 'special zombie speed preserved');
  assert.equal(caller.damage, 0, 'caller zero melee damage preserved');
  assert.equal(caller.alerted, false, 'recycled caller stays unalerted wanderer');

  // beginWave clears stale queued transfer roles
  mgr.beginWave(3);
  assert.equal(mgr.aasTransferQueue.length, 0, 'beginWave clears stale AAS transfer queue');
});
