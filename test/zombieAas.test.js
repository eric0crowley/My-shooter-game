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

test('roadmap 0.12: AAS despawns far unalerted wanderers, transfers budget, and hides spawns from sight/relax', () => {
  const aas = new ZombieAas({ bounds: 120 }); // Qayen 240x240 scale
  assert.ok(aas.zones.length >= 25, 'large map partitioned into AAS zones');

  const farWanderer = { alive: true, kind: 'zombie', alerted: false, group: { position: { x: -90, z: -90 } } };
  const farAlerted = { alive: true, kind: 'zombie', alerted: true, group: { position: { x: -90, z: -90 } } };

  // During RELAX: far wanderer despawns and banks transfer, but zero new ambient spawns occur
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

  // During BUILD_UP: banked population spawns in active zones OUTSIDE player sight cone
  const buildStep = aas.step({
    playerPos: { x: 40, z: 40 },
    playerForward: { fx: 0, fz: -1 }, // facing -Z
    zombies: [],
    directorState: DIRECTOR_STATES.BUILD_UP,
    aliveCount: 0,
    maxAlive: 10,
    canPlayerSee: () => true,
    random: () => 0.25,
  });
  assert.equal(buildStep.spawns.length, 1);
  assert.equal(aas.pendingTransfer, 0);
  const s = buildStep.spawns[0];
  const dist = Math.hypot(s.x - 40, s.z - 40);
  const dot = ((s.x - 40) * 0 + (s.z - 40) * -1) / dist;
  assert.ok(dist >= 10 && dist <= aas.cfg.activeRadius + aas.cfg.cellSize);
  assert.ok(dot <= aas.cfg.sightDotMin + 0.2, `spawned behind/beside player view cone (dot=${dot.toFixed(2)})`);
});

test('roadmap 0.12: EnemyManager enables AAS on large maps (>= 80m) and keeps small arenas untouched', () => {
  const small = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 10)], [], 35);
  assert.equal(small.zombieAas, null, 'small arena maps keep classic wave spawning');

  const big = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 20)], [], 120);
  assert.ok(big.zombieAas instanceof ZombieAas, 'large maps activate AAS');
  big.mode = 'zombie';
  big.wave = 1;
  big.waveQueue = 4;
  big.maxZombiesAlive = 8;

  const far = big.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(-100, 0, -100), big, 'zombie', { wanderer: true }));
  const player = makePlayer(60, 60, 0);
  const step = big.stepZombieAas(player, DIRECTOR_STATES.BUILD_UP, []);
  assert.deepEqual(step.despawn, [far], 'far unalerted wanderer despawned by AAS');
  assert.equal(step.spawns.length, 1, 'population moved into an active zone near the player');
  assert.ok(Math.hypot(far.group.position.x - 60, far.group.position.z - 60) <= big.zombieAas.cfg.activeRadius + 16, 'pooled zombie relocated into active zone');
});
