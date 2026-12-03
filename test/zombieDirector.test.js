import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DIRECTOR_STATES, ZOMBIE_DIRECTOR, ZombieDirector } from '../src/ai/ZombieDirector.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';

test('startWave opens in build_up with an opening surge and caps carryover stress', () => {
  const d = new ZombieDirector({ random: () => 0.5 });
  d.intensity = 1.4;
  d.state = DIRECTOR_STATES.RELAX;
  d.startWave(2, { count: 9, maxAlive: 7 });

  assert.equal(d.state, DIRECTOR_STATES.BUILD_UP);
  assert.ok(d.intensity < ZOMBIE_DIRECTOR.peakThreshold, 'new wave starts below peak threshold');
  assert.equal(d.burstRemaining, 4);
  const policy = d.spawnPolicy(9);
  assert.equal(policy.allowSpawn, true);
  assert.equal(policy.spawnInterval, ZOMBIE_DIRECTOR.burstInterval);
});

test('recordDamage scales with damage and clamps to maxIntensity', () => {
  const d = new ZombieDirector();
  const first = d.recordDamage(20, 80, 100);
  assert.ok(Math.abs(first - 20 * ZOMBIE_DIRECTOR.damageWeight) < 1e-9);
  d.recordDamage(500, 10, 100);
  assert.equal(d.intensity, ZOMBIE_DIRECTOR.maxIntensity);
});

test('dropping below 25% HP adds a one-time spike and rearms only after healing above 32%', () => {
  const d = new ZombieDirector();
  const normal = d.recordDamage(10, 50, 100);
  d.intensity = 0;
  const lowHit = d.recordDamage(10, 20, 100);
  assert.ok(lowHit > normal * ZOMBIE_DIRECTOR.lowHealthDamageMultiplier + ZOMBIE_DIRECTOR.lowHealthSpike - 1e-6);

  // Second hit while still below 25% does not re-trigger the one-time spike.
  const secondLow = d.recordDamage(10, 10, 100);
  assert.ok(Math.abs(secondLow - 10 * ZOMBIE_DIRECTOR.damageWeight * ZOMBIE_DIRECTOR.lowHealthDamageMultiplier) < 1e-9);

  // Healing to 28% does not rearm; healing to 35% rearms.
  d.step({ dt: 0.1, playerHealth: 28, playerMaxHealth: 100 });
  assert.equal(d.lowHealthTriggered, true);
  d.step({ dt: 0.1, playerHealth: 35, playerMaxHealth: 100 });
  assert.equal(d.lowHealthTriggered, false);
});

test('close-range kills add inverse-distance intensity while distant kills add none', () => {
  const d = new ZombieDirector();
  const pointBlank = d.recordKill(0);
  const mid = d.recordKill(3);
  const edge = d.recordKill(6);
  const far = d.recordKill(6.5);

  assert.ok(pointBlank > mid && mid > edge && edge > 0);
  assert.equal(far, 0);
});

test('intensity decays only when no zombies are in close contact', () => {
  const d = new ZombieDirector();
  d.intensity = 0.8;

  d.step({ dt: 2, engagedCount: 2, aliveCount: 2, waveQueue: 4 });
  assert.equal(d.intensity, 0.8, 'decay pauses during active engagement');

  d.step({ dt: 2, engagedCount: 0, aliveCount: 1, waveQueue: 4 });
  assert.ok(Math.abs(d.intensity - (0.8 - 2 * ZOMBIE_DIRECTOR.decayPerSecond)) < 1e-9);
});

test('sustain_peak duration stays inside L4D 3-5 s window across random extremes', () => {
  for (const [r, expected] of [[0, ZOMBIE_DIRECTOR.sustainMin], [1, ZOMBIE_DIRECTOR.sustainMax]]) {
    const d = new ZombieDirector({ random: () => r });
    d.intensity = ZOMBIE_DIRECTOR.peakThreshold;
    d.step({ dt: 0.016, engagedCount: 1, aliveCount: 3, waveQueue: 5 });
    assert.equal(d.state, DIRECTOR_STATES.SUSTAIN_PEAK);
    assert.equal(d.stateTimer, expected);
  }
});

test('full four-state cycle: build_up -> sustain_peak -> peak_fade -> relax -> build_up', () => {
  const d = new ZombieDirector({ random: () => 0 }); // sustain=3, relax=12
  d.startWave(1, { count: 10, maxAlive: 6 });

  // 1) Spike intensity into Sustain Peak.
  d.recordDamage(75, 25, 100);
  let res = d.step({ dt: 0.1, engagedCount: 1, aliveCount: 4, waveQueue: 6, playerX: 0, playerZ: 0 });
  assert.equal(res.state, DIRECTOR_STATES.SUSTAIN_PEAK);
  assert.equal(res.allowSpawn, true);

  // 2) Sustain Peak holds for 3 s, then enters Peak Fade (spawning stops).
  for (let i = 0; i < 30; i++) {
    res = d.step({ dt: 0.1, engagedCount: 1, aliveCount: 4, waveQueue: 6, playerX: 0, playerZ: 0 });
  }
  assert.equal(res.state, DIRECTOR_STATES.PEAK_FADE);
  assert.equal(res.allowSpawn, false);

  // 3) While engaged, Peak Fade waits; once disengaged and cooled, enters Relax.
  res = d.step({ dt: 1, engagedCount: 1, aliveCount: 2, waveQueue: 6, playerX: 0, playerZ: 0 });
  assert.equal(res.state, DIRECTOR_STATES.PEAK_FADE);

  for (let i = 0; i < 20; i++) {
    res = d.step({ dt: 1, engagedCount: 0, aliveCount: 1, waveQueue: 6, playerX: 0, playerZ: 0 });
    if (res.state === DIRECTOR_STATES.RELAX) break;
  }
  assert.equal(res.state, DIRECTOR_STATES.RELAX);
  assert.equal(res.allowSpawn, false);

  // 4) Relax expires after 12 s and returns to Build Up with a post-relax mini-surge.
  for (let i = 0; i < 12; i++) {
    res = d.step({ dt: 1, engagedCount: 0, aliveCount: 1, waveQueue: 6, playerX: 0, playerZ: 0 });
  }
  assert.equal(res.state, DIRECTOR_STATES.BUILD_UP);
  assert.equal(res.allowSpawn, true);
  assert.equal(res.spawnInterval, ZOMBIE_DIRECTOR.burstInterval);
});

test('peak_fade safety cap prevents stalling when a zombie remains engaged indefinitely', () => {
  const d = new ZombieDirector({ random: () => 0 });
  d.state = DIRECTOR_STATES.PEAK_FADE;
  d.intensity = 1.2;

  for (let i = 0; i < 9; i++) {
    d.step({ dt: 1, engagedCount: 1, aliveCount: 1, waveQueue: 3 });
  }
  assert.equal(d.state, DIRECTOR_STATES.PEAK_FADE);
  d.step({ dt: 1, engagedCount: 1, aliveCount: 1, waveQueue: 3 });
  assert.equal(d.state, DIRECTOR_STATES.RELAX);
});

test('peak_fade exits early into relax if the arena is emptied while waveQueue remains', () => {
  const d = new ZombieDirector({ random: () => 0 });
  d.state = DIRECTOR_STATES.PEAK_FADE;
  d.intensity = 1.2;

  d.step({ dt: 1, engagedCount: 0, aliveCount: 0, waveQueue: 4 });
  assert.equal(d.state, DIRECTOR_STATES.PEAK_FADE);
  d.step({ dt: 0.6, engagedCount: 0, aliveCount: 0, waveQueue: 4 });
  assert.equal(d.state, DIRECTOR_STATES.RELAX);
});

test('relax breaks early when the player moves far from the relax anchor', () => {
  const d = new ZombieDirector({ random: () => 1 }); // relax=18 s
  d.state = DIRECTOR_STATES.PEAK_FADE;
  d.intensity = 0;
  d.step({ dt: 0.1, engagedCount: 0, aliveCount: 1, waveQueue: 5, playerX: 0, playerZ: 0 });
  assert.equal(d.state, DIRECTOR_STATES.RELAX);

  // Small step stays in Relax; moving 15 m breaks back to Build Up.
  d.step({ dt: 1, engagedCount: 0, aliveCount: 1, waveQueue: 5, playerX: 5, playerZ: 0 });
  assert.equal(d.state, DIRECTOR_STATES.RELAX);

  const res = d.step({ dt: 0.1, engagedCount: 0, aliveCount: 1, waveQueue: 5, playerX: 15, playerZ: 0 });
  assert.equal(res.state, DIRECTOR_STATES.BUILD_UP);
  assert.equal(res.allowSpawn, true);
});

test('relax caps remaining wait when the arena is empty so waves do not stall', () => {
  const d = new ZombieDirector({ random: () => 1 }); // 18 s relax
  d.state = DIRECTOR_STATES.RELAX;
  d.stateTimer = 18;
  d.step({ dt: 1, engagedCount: 0, aliveCount: 0, waveQueue: 4 });
  assert.ok(d.stateTimer <= ZOMBIE_DIRECTOR.emptyArenaMaxRelax);
  for (let i = 0; i < 5; i++) d.step({ dt: 1, engagedCount: 0, aliveCount: 0, waveQueue: 4 });
  assert.equal(d.state, DIRECTOR_STATES.BUILD_UP);
});

test('wave rhythm speeds up across waves and slows slightly right before peak', () => {
  const d = new ZombieDirector();
  d.startWave(1, { count: 10, maxAlive: 6 });
  d.burstRemaining = 0;
  const w1 = d.spawnPolicy(10).spawnInterval;

  d.intensity = 0.8;
  const w1High = d.spawnPolicy(10).spawnInterval;
  assert.ok(w1High > w1);

  d.startWave(6, { count: 20, maxAlive: 9 });
  d.burstRemaining = 0;
  d.intensity = 0;
  const w6 = d.spawnPolicy(20).spawnInterval;
  assert.ok(w6 < w1 && w6 >= ZOMBIE_DIRECTOR.minInterval);
});

test('EnemyManager zombie melee + close kills feed ZombieDirector without double-counting', () => {
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(15, 0, 0)], [], 30);
  mgr.loadRigged = () => {};
  mgr.start('zombie');
  mgr.spawnZombie({ alive: true, camera: { position: new THREE.Vector3(0, 1.7, 0) } });

  const z = mgr.enemies[0];
  z.group.position.set(0, 0, 1);
  z.floorY = 0;
  z.windup = 0.01;
  const player = {
    alive: true,
    health: 100,
    maxHealth: 100,
    camera: { position: new THREE.Vector3(0, 1.7, 0) },
    eyeNow: () => 1.7,
    damage(amt) { this.health -= amt; },
  };
  // Establish initial health baseline, then let the zombie land its swing.
  mgr.stepZombieDirector(0.01, player);
  const before = mgr.zombieDirector.intensity;
  mgr.update(0.02, player);
  const expectedAfterHit = before + z.damage * ZOMBIE_DIRECTOR.damageWeight;
  assert.ok(Math.abs(mgr.zombieDirector.intensity - expectedAfterHit) < 1e-6, 'melee hit counted once');

  // Close-range kill at 2 m adds inverse-distance kill intensity.
  z.takeDamage(999, { part: 'body', from: new THREE.Vector3(0, 1.7, 3) });
  assert.ok(mgr.zombieDirector.intensity > expectedAfterHit);
});

test('EnemyManager pauses zombie spawning during peak_fade/relax and still clears wave when queue empties', () => {
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(20, 0, 0)], [], 30);
  mgr.loadRigged = () => {};
  let clearedWave = 0;
  const transitions = [];
  mgr.onWaveCleared = (w) => { clearedWave = w; };
  mgr.onDirectorStateChange = (next, prev) => transitions.push([prev, next]);

  mgr.start('zombie');
  const player = {
    alive: true,
    health: 100,
    maxHealth: 100,
    camera: { position: new THREE.Vector3(0, 1.7, 0) },
    eyeNow: () => 1.7,
    damage(amt) { this.health -= amt; },
  };
  mgr.zombieDirector.state = DIRECTOR_STATES.RELAX;
  mgr.zombieDirector.stateTimer = 10;
  mgr.waveQueue = 3;
  mgr.spawnCooldown = 0;

  mgr.update(0.1, player);
  assert.equal(mgr.aliveCount, 0, 'relax suppresses new spawns');
  assert.equal(mgr.waveQueue, 3);

  // Moving >14 m breaks relax and resumes spawning.
  player.camera.position.set(20, 1.7, 0);
  mgr.zombieDirector.relaxAnchorX = 0;
  mgr.zombieDirector.relaxAnchorZ = 0;
  mgr.update(0.2, player);
  assert.equal(mgr.zombieDirector.state, DIRECTOR_STATES.BUILD_UP);
  assert.ok(transitions.some(([a, b]) => a === DIRECTOR_STATES.RELAX && b === DIRECTOR_STATES.BUILD_UP));
  assert.equal(mgr.aliveCount, 1);

  // Clearing the remaining queue still ends the wave cleanly even in Relax.
  mgr.zombieDirector.state = DIRECTOR_STATES.RELAX;
  mgr.waveQueue = 0;
  mgr.enemies[0].alive = false;
  mgr.update(0.1, player);
  assert.equal(clearedWave, 1);
  assert.equal(mgr.waveIntermission, 4);
});

test('external health drops feed intensity while healing and healthless stubs stay safe', () => {
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(10, 0, 0)], [], 30);
  mgr.loadRigged = () => {};
  mgr.start('zombie');
  const player = {
    alive: true,
    health: 100,
    maxHealth: 100,
    camera: { position: new THREE.Vector3(0, 1.7, 0) },
    damage() {},
  };
  mgr.stepZombieDirector(0.1, player);
  player.health = 70; // e.g., barrel explosion
  mgr.stepZombieDirector(0.1, player);
  const expected = 30 * ZOMBIE_DIRECTOR.damageWeight - 0.1 * ZOMBIE_DIRECTOR.decayPerSecond;
  assert.ok(Math.abs(mgr.zombieDirector.intensity - expected) < 1e-6);

  const afterDrop = mgr.zombieDirector.intensity;
  player.health = 95; // medkit heal
  mgr.stepZombieDirector(0.1, player);
  assert.ok(mgr.zombieDirector.intensity <= afterDrop);

  // Stub player without .health must never produce NaN.
  mgr.stepZombieDirector(0.1, { alive: true, camera: { position: new THREE.Vector3() } });
  assert.ok(Number.isFinite(mgr.zombieDirector.intensity));
});
