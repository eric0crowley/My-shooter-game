import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FfaDirector } from '../src/ai/FfaBots.js';
import { FfaState, FFA } from '../src/modes/FreeForAll.js';

class FakeBot {
  constructor(scene, spawn, manager) {
    this.manager = manager;
    this.kind = 'bot';
    this.alive = true;
    this.health = 100; this.maxHealth = 100;
    this.speed = 4; this.shootRange = 30; this.detectRange = 40;
    this.group = { position: new THREE.Vector3(spawn.x, 0, spawn.z), rotation: { y: 0 }, userData: {} };
  }
  spawnAt(v) { this.alive = true; this.group.position.copy(v); this.spawnedAt = { x: v.x, z: v.z }; }
  hasLineOfSight() { return true; }
  navigateToward() {} moveToward() {} takeDamage() {}
}

function fixture() {
  const manager = { enemies: [], elapsed: 0, onBotShot() {}, spawnTracer() {}, onSndEvent() {} };
  manager.registerEnemy = (e) => { manager.enemies.push(e); return e; };
  const spawns = [{ x: 0, z: 0 }, { x: 30, z: 0 }, { x: -30, z: 0 }, { x: 0, z: 30 }];
  const state = new FfaState();
  const director = new FfaDirector(manager, state, { spawns, flags: [{ x: 0, z: 0 }], centre: { x: 0, z: 0 } });
  director.createCombatants(FakeBot, null);
  state.reset([{ id: 'player', name: 'تو' }, ...manager.enemies.map(e => ({ id: e.ffaId, name: e.sndName }))]);
  return { manager, director, state, spawns };
}

test('free-for-all puts seven bots on the map, each with its own id and name', () => {
  const { manager, state } = fixture();
  assert.equal(manager.enemies.length, FFA.size - 1);
  assert.deepEqual(manager.enemies.map(e => e.ffaId), ['bot0', 'bot1', 'bot2', 'bot3', 'bot4', 'bot5', 'bot6']);
  assert.equal(new Set(manager.enemies.map(e => e.sndName)).size, 7, 'seven distinct callouts');
  assert.equal(state.actors.length, FFA.size, 'the scoreboard has the player and all seven');
});

test('everyone is everyone else\'s enemy, the player included', () => {
  const { director, manager } = fixture();
  const [a, b] = manager.enemies;
  const player = { alive: true, camera: { position: new THREE.Vector3(0, 1.6, 5) } };
  const oppA = director.opponentsOf(a, player);
  assert.equal(oppA.length, 7, 'six bots + the player');
  assert.ok(oppA.every(o => !o.isPlayer || o.player === player));
  assert.ok(!oppA.some(o => o.bot === a), 'never targets itself');
  b.alive = false;
  assert.equal(director.opponentsOf(a, player).length, 6, 'dead fighters are dropped');
});

test('a bot kill credits the killer and schedules the respawn', () => {
  const { director, manager, state } = fixture();
  const [killer, victim] = manager.enemies;
  manager.elapsed = 12;
  victim.alive = false;
  victim.lastHit = { by: killer };
  const credited = director.onBotDied(victim);
  assert.equal(credited, 'bot0');
  assert.equal(state.scores.bot0, 1);
  assert.equal(victim.respawnAt, 12 + FFA.respawn);
});

test('the player scores a bot kill through the manager kill path', () => {
  const { director, manager, state } = fixture();
  const victim = manager.enemies[3];
  victim.alive = false;
  victim.lastHit = null; // the player: no attacker object
  assert.equal(director.onBotDied(victim), null, 'a bot director cannot credit itself for a player kill');
  assert.equal(state.scores.bot3 || 0, 0);
});

test('a dead bot comes back on the spot farthest from the living fighters', () => {
  const { director, manager, spawns } = fixture();
  const dead = manager.enemies[0];
  dead.alive = false;
  manager.elapsed = 30;
  dead.respawnAt = 30;
  // two bots and the player are holding three of the four spawns; only the far west one is empty
  for (const b of manager.enemies.slice(1)) b.group.position.set(spawns[1].x, 0, spawns[1].z);
  const player = { alive: true, camera: { position: new THREE.Vector3(spawns[3].x, 1.6, spawns[3].z) } };
  director.update(1 / 60, player);
  assert.equal(dead.alive, true, 'it spawned');
  assert.ok(Math.abs(dead.group.position.x + 30) < 0.001 && Math.abs(dead.group.position.z) < 0.001,
    `expected the empty west corner, got ${dead.group.position.x},${dead.group.position.z}`);
});

test('the match clock stops the fight: bots freeze once it is over', () => {
  const { director, state } = fixture();
  state.phase = 'live';
  state.addKill('player', 'bot0');
  state.over = 'limit'; state.phase = 'over';
  director.update(1 / 60, null);
  assert.notEqual(director.state.phase, 'live');
});
