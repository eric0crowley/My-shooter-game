import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Player } from '../src/player/Player.js';
import {
  SPAWN_SHIELD, absorbSpawnHit, armSpawnShield, breakSpawnShield,
  createSpawnShield, shieldActive, shieldFraction, stepSpawnShield,
} from '../src/player/SpawnShield.js';

const step = (shield, seconds, dt = 1 / 60, position = null) => {
  let out;
  for (let t = 0; t < seconds; t += dt) out = stepSpawnShield(shield, dt, position);
  return out;
};

// ── the rule itself ──────────────────────────────────────────────────────────────────────────────

test('v1.9.4 spawn protection: a fresh spawn absorbs hits for 1.6 s', () => {
  const shield = createSpawnShield();
  assert.equal(shieldActive(shield), false, 'nothing protects until it is armed');
  armSpawnShield(shield, { x: 3, z: -4 });
  assert.equal(shieldActive(shield), true);
  assert.equal(absorbSpawnHit(shield, 40), true, 'the hit is absorbed');
  assert.equal(shield.absorbed, 40);
  assert.equal(shieldFraction(shield), 1);
  step(shield, 0.8);
  assert.equal(shieldActive(shield), true, 'still up after 0.8 s');
  assert.ok(Math.abs(shieldFraction(shield) - 0.5) < 0.02, 'the ring drains instead of blinking');
  let ended = false;
  for (let i = 0; i < 60; i++) ended ||= stepSpawnShield(shield, 1 / 60).ended;
  assert.equal(shieldActive(shield), false, 'gone after 1.6 s');
  assert.equal(ended, true, 'the step that ends it says so, so the HUD can clear');
  assert.equal(absorbSpawnHit(shield, 40), false, 'and hits land again');
  assert.equal(shieldFraction(shield), 0);
});

test('v1.9.4 spawn protection: walking away or firing ends it early', () => {
  const walker = createSpawnShield();
  armSpawnShield(walker, { x: 0, z: 0 });
  stepSpawnShield(walker, 1 / 60, { x: SPAWN_SHIELD.breakDistance - 0.05, z: 0 });
  assert.equal(shieldActive(walker), true, 'a step inside the spawn radius is allowed');
  stepSpawnShield(walker, 1 / 60, { x: SPAWN_SHIELD.breakDistance + 0.05, z: 0 });
  assert.equal(shieldActive(walker), false, 'leaving the spawn point forfeits the protection');

  const shooter = createSpawnShield();
  armSpawnShield(shooter, { x: 0, z: 0 });
  assert.equal(breakSpawnShield(shooter), true);
  assert.equal(shooter.broken, true);
  assert.equal(shieldActive(shooter), false);
  assert.equal(breakSpawnShield(shooter), false, 'breaking an already expired shield is a no-op');
});

test('v1.9.4 spawn protection: rubbish input cannot arm an infinite shield', () => {
  const shield = createSpawnShield();
  armSpawnShield(shield, { x: NaN, z: 'a' }, NaN);
  assert.equal(shield.remaining, SPAWN_SHIELD.duration, 'a bad duration falls back to the default');
  assert.equal(shield.anchor, null, 'a bad position leaves no anchor, so walking cannot break it');
  stepSpawnShield(shield, 5, { x: 99, z: 99 });
  assert.equal(shieldActive(shield), false);
  armSpawnShield(shield, null, -10);
  assert.equal(shieldActive(shield), false, 'a negative duration never protects');
  assert.equal(absorbSpawnHit(shield, NaN), false);
  assert.equal(absorbSpawnHit(null, 10), false, 'a missing shield absorbs nothing');
  assert.equal(stepSpawnShield(null, 1 / 60).active, false);
  assert.equal(shieldFraction(null), 0);
});

// ── the player ───────────────────────────────────────────────────────────────────────────────────

function makePlayer() {
  const camera = new THREE.PerspectiveCamera();
  const world = { bounds: 30, colliders: [] };
  const player = new Player(camera, world.colliders, new THREE.Vector3(0, 0, 0));
  return { player, camera };
}

test('v1.9.4 spawn protection: the player is not a free kill after a respawn', () => {
  const { player, camera } = makePlayer();
  const input = { forward: false, back: false, left: false, right: false, jump: false, crouch: false, sprint: false };
  assert.equal(player.shielded, false, 'a plain reset does not arm anything by itself');
  player.damage(50);
  assert.equal(player.health, 50, 'without a shield, damage lands');

  player.health = player.maxHealth;
  armSpawnShield(player.shield, camera.position);
  player.damage(60);
  assert.equal(player.health, player.maxHealth, 'a shot in the spawn window does nothing');
  assert.equal(player.shield.absorbed, 60, 'but it is counted, so the HUD can show it');

  player.update(1 / 60, input, 30);
  assert.equal(player.shielded, true, 'still protected on the spawn point');

  // firing forfeits it
  player.breakShield();
  player.damage(20);
  assert.equal(player.health, player.maxHealth - 20, 'once it is broken, hits land');
});

test('v1.9.4 spawn protection: sprinting out of the spawn drops it within a step', () => {
  const { player, camera } = makePlayer();
  armSpawnShield(player.shield, camera.position);
  const input = { forward: true, back: false, left: false, right: false, jump: false, crouch: false, sprint: true };
  for (let i = 0; i < 30; i++) player.update(1 / 60, input, 30);
  assert.equal(player.shielded, false, 'a player who ran off is on their own');
  assert.ok(player.shieldEnded === false || player.shieldEnded === true, 'the flag stays a boolean');
});

test('v1.9.4 spawn protection: the window runs out on its own while standing still', () => {
  const { player, camera } = makePlayer();
  armSpawnShield(player.shield, camera.position);
  const input = { forward: false, back: false, left: false, right: false, jump: false, crouch: false, sprint: false };
  let ended = false;
  for (let i = 0; i < 120; i++) { player.update(1 / 60, input, 30); ended ||= player.shieldEnded; }
  assert.equal(player.shielded, false, 'the shield is a window, not a mode');
  assert.equal(ended, true, 'and the frame it expired is reported once');
  player.damage(10);
  assert.equal(player.health, player.maxHealth - 10);
});

// ── wiring in the shipped game ───────────────────────────────────────────────────────────────────

test('v1.9.4 spawn protection: every respawn path arms it, and firing breaks it', async () => {
  const fs = await import('node:fs/promises');
  const main = await fs.readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  for (const fn of ['teamPlacePlayer', 'ffaPlacePlayer', 'sndPlacePlayer']) {
    const start = main.indexOf(`function ${fn}(`);
    assert.notEqual(start, -1, `${fn} exists`);
    const body = main.slice(start, start + 900);
    assert.ok(body.includes('armPlayerShield()'), `${fn} must arm spawn protection`);
  }
  assert.ok(/weapon\.onShot = \(id\) => \{\s*\n\s*player\.breakShield\(\)/.test(main),
    'shooting has to forfeit the protection');
  assert.ok(main.includes("id=\"spawn-shield\"") === false, 'the overlay lives in index.html, not here');
  const html = await fs.readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="spawn-shield"'), 'the HUD overlay element exists');
});
