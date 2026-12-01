import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SndDirector } from '../src/ai/SndBots.js';
import { TeamDirector } from '../src/ai/TeamBots.js';
import { Enemy } from '../src/ai/EnemyManager.js';

const wall = () => ({ minX: -2, maxX: 2, minZ: 2, maxZ: 3, minY: 0, maxY: 8 });
function fixture(Director, isPlayer = true) {
  const counts = { shots: 0, damage: 0 };
  const player = { alive: true, camera: { position: new THREE.Vector3(0, 1.7, 5) }, damage(n) { counts.damage += n; } };
  const target = { alive: true, team: 'ally', group: new THREE.Group(), takeDamage(n) { counts.damage += n; } };
  target.group.position.set(0, 0, 5);
  const bot = {
    alive: true, group: new THREE.Group(), team: 'enemy', slot: 4,
    sndRetarget: 1, inContact: true, contactTime: 3, reactionLeft: 0,
    attackCooldown: 0, strafeT: 1, strafeDir: 0, speed: 3,
    shootRange: 22, detectRange: 30, damage: 10,
    navigateToward() {}, moveToward() {},
  };
  bot.sndTarget = isPlayer ? { pos: player.camera.position, isPlayer: true, player }
    : { pos: { x: 0, y: 1.35, z: 5 }, bot: target };
  const director = Object.create(Director.prototype);
  Object.assign(director, {
    m: { elapsed: 10, botDifficulty: 'normal', spawnTracer() { counts.shots++; } },
    state: { phase: 'live', cancelPlant() {}, cancelDefuse() {} },
    goalFor: () => ({ x: 0, z: 0, hold: true }), watchPoint: () => ({ x: 0, z: 10 }),
  });
  const step = (colliders = []) => {
    const saved = Math.random; Math.random = () => 0; // hit is guaranteed IF a valid shot occurs
    try { director.stepBot(bot, .05, player, colliders, 30); } finally { Math.random = saved; }
  };
  return { counts, player, target, bot, director, step };
}

for (const Director of [SndDirector, TeamDirector]) for (const isPlayer of [true, false]) {
  const label = `${Director.name} → ${isPlayer ? 'player' : 'bot'}`;
  test(`C02 ${label}: cached target behind wall cannot be shot`, () => {
    const f = fixture(Director, isPlayer); f.step([wall()]);
    assert.equal(f.counts.shots, 0); assert.equal(f.counts.damage, 0);
  });
  test(`C02 ${label}: clear target still receives a shot`, () => {
    const f = fixture(Director, isPlayer); f.step();
    assert.equal(f.counts.shots, 1); assert.equal(f.counts.damage, 10);
  });
  test(`C02 ${label}: cached target moving beyond range cannot be shot`, () => {
    const f = fixture(Director, isPlayer);
    (isPlayer ? f.player.camera.position : f.target.group.position).z = 40;
    f.step(); assert.equal(f.counts.shots, 0); assert.equal(f.counts.damage, 0);
  });
  test(`C02 ${label}: dead target is not damaged`, () => {
    const f = fixture(Director, isPlayer); (isPlayer ? f.player : f.target).alive = false;
    f.step(); assert.equal(f.counts.shots, 0); assert.equal(f.counts.damage, 0);
  });
  test(`C02 ${label}: LOS is rechecked after shooter strafes`, () => {
    const f = fixture(Director, isPlayer), colliders = [];
    f.bot.strafeDir = 1; f.bot.moveToward = () => colliders.push(wall());
    f.step(colliders); assert.equal(f.counts.shots, 0); assert.equal(f.counts.damage, 0);
  });
}

test('C02 elevated bot target uses its current world-space chest, not stale ground height', () => {
  const f = fixture(SndDirector, false);
  f.bot.group.position.y = 5; f.target.group.position.y = 5;
  f.step([{ ...wall(), maxY: 4 }]);
  assert.equal(f.counts.shots, 1); assert.equal(f.counts.damage, 10);
});

test('C02 practice bot retains its immediate LOS check', () => {
  const f = fixture(SndDirector);
  const enemy = Object.create(Enemy.prototype);
  Object.assign(enemy, f.bot, { kind: 'bot', manager: f.director.m, animate() {}, hasLineOfSight: Enemy.prototype.hasLineOfSight });
  Enemy.prototype.update.call(enemy, .05, f.player, [wall()], 30);
  assert.equal(f.counts.shots, 0); assert.equal(f.counts.damage, 0);
});
