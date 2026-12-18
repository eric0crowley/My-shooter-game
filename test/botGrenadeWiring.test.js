import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as THREE from 'three';
import { SndDirector } from '../src/ai/SndBots.js';
import { GrenadeSystem } from '../src/combat/Explosives.js';
import { planLob, BOT_GRENADE } from '../src/ai/BotGrenade.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ---- fixtures ------------------------------------------------------------------------------
function fakeBot({ x = 0, z = 0, team = 'enemy' } = {}) {
  return {
    kind: 'bot', alive: true, team, health: 100, maxHealth: 100,
    group: { position: { x, y: 0, z }, rotation: { y: 0 } },
    lastKnownPlayer: { x: 0, y: 0, z: -15, at: 0 },
    blindFor: 0,
  };
}

function fixture({ bots = [], elapsed = 0 } = {}) {
  const thrown = [], windups = [];
  const manager = {
    enemies: bots,
    elapsed,
    onBotGrenade: (bot, plan) => thrown.push({ bot, plan }),
    onBotGrenadeWindup: (bot) => windups.push(bot),
  };
  const state = {
    phase: 'live',
    teamOf: () => 'att',
    sideOf: () => 'att',
    playerSide: 'att',
    bomb: { state: 'carried', pos: { x: 0, z: 0 }, carrier: 'player' },
  };
  const layout = { sites: { A: { x: 0, z: 0 }, B: { x: 1, z: 1 } }, attackerSpawns: [{ x: 0, z: 20 }], defenderSpawns: [{ x: 0, z: -20 }] };
  const director = new SndDirector(manager, state, layout);
  return { director, manager, thrown, windups };
}

const WALL = { minX: -3, maxX: 3, minZ: -9, maxZ: -8, minY: 0, maxY: 2.6 };
const player = { alive: true, camera: { position: { x: 0, y: 1.6, z: -15 } } };

/** Run the grenade brain for `seconds`, ticking the director's clock like the game does. */
function run(director, bot, seconds, { dt = 0.1, colliders = [WALL] } = {}) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    director.m.elapsed += dt;
    director.updateGrenade(bot, dt, player, colliders);
  }
}

// ---- behaviour -----------------------------------------------------------------------------
test('a player who keeps hiding behind the same wall gets a grenade over it', () => {
  const bot = fakeBot();
  const { director, thrown, windups } = fixture({ bots: [bot] });

  run(director, bot, BOT_GRENADE.blindTime - 0.4);          // hiding, but not long enough yet
  assert.equal(windups.length, 0, 'no pin before the hiding threshold');
  run(director, bot, 0.45);

  run(director, bot, BOT_GRENADE.windup * 0.5);
  assert.equal(windups.length, 1, 'the bot telegraphs the throw');

  run(director, bot, BOT_GRENADE.windup);                    // finish the wind-up
  assert.equal(thrown.length, 1, 'and throws exactly one grenade');

  const { plan } = thrown[0];
  assert.ok(plan.landing.z < -15, 'it lands behind the player, further from the bot');
  assert.ok(plan.vel.y > 3, 'over the wall, not into it');
  assert.ok(plan.fuse > 1, 'a fuse long enough to run from');
});

test('a bot never throws twice in one life', () => {
  const bot = fakeBot();
  const { director, thrown } = fixture({ bots: [bot] });
  run(director, bot, 20);
  assert.equal(thrown.length, 1, 'one grenade per life, as the design note says');
  // the cooldown also gates a fresh life for a while, which is fine
});

test('a new life gets a new grenade', () => {
  const bot = fakeBot();
  const { director, thrown } = fixture({ bots: [bot] });
  run(director, bot, 8);
  assert.equal(thrown.length, 1);
  bot.grenade = null;                       // spawnAt() clears this on respawn
  bot.blindFor = 0;
  bot.lastKnownPlayer = { x: 0, y: 0, z: -15, at: director.m.elapsed };
  run(director, bot, BOT_GRENADE.blindTime + BOT_GRENADE.windup + 1);
  assert.equal(thrown.length, 2);
});

test('a player who can be seen is shot, not grenaded', () => {
  const bot = fakeBot();
  const { director, thrown } = fixture({ bots: [bot] });
  run(director, bot, 20, { colliders: [] }); // nothing in the way: the bot can see the player
  assert.equal(thrown.length, 0);
});

test('a teammate standing on the landing spot cancels the throw', () => {
  const bot = fakeBot();
  const mate = fakeBot({ x: 0, z: -16, team: 'enemy' });
  const { director, thrown } = fixture({ bots: [bot, mate] });
  run(director, bot, 20);
  assert.equal(thrown.length, 0, 'never takes out a squadmate');
});

test('a fresh memory is required — no memory, no grenade', () => {
  const bot = fakeBot();
  bot.lastKnownPlayer = null;
  const { director, thrown } = fixture({ bots: [bot] });
  run(director, bot, 20);
  assert.equal(thrown.length, 0);
  bot.lastKnownPlayer = { x: 0, y: 0, z: -15, at: -30 };   // stale: half a minute old
  run(director, bot, 20);
  assert.equal(thrown.length, 0);
});

test('while the pin is out the bot stands still instead of shooting', () => {
  const bot = fakeBot();
  const { director } = fixture({ bots: [bot] });
  run(director, bot, BOT_GRENADE.blindTime + 0.1);
  director.m.elapsed += 0.1;
  const busy = director.updateGrenade(bot, 0.1, player, [WALL]);
  assert.equal(busy, true, 'stepBot must treat this frame as occupied');
  assert.equal(bot.botMoving, false);
});

// ---- the grenade that actually flies --------------------------------------------------------
test('the thrown grenade really comes down over the cover and explodes there', () => {
  const scene = new THREE.Scene();
  const explosions = [];
  const system = new GrenadeSystem(scene, [], Infinity, (pos, options) => explosions.push({ pos, options }));
  const plan = planLob({ x: 0, y: 1.35, z: 0 }, { x: 0, y: 0.9, z: -15 });
  system.throwAt(plan.from, plan.vel, { fuse: plan.fuse });
  assert.equal(system.live.length, 1);
  assert.equal(system.count, 2, "a bot's grenade does not spend the player's ammo");

  for (let i = 0; i < 400 && explosions.length === 0; i++) system.update(1 / 60);
  assert.equal(explosions.length, 1, 'it went off');
  const { pos } = explosions[0];
  const miss = Math.hypot(pos.x - plan.landing.x, pos.z - plan.landing.z);
  assert.ok(miss < 1.5, `exploded ${miss.toFixed(2)} m from the aimed spot`);
  assert.equal(explosions[0].options.source, 'grenade');
});

// ---- the wiring itself ----------------------------------------------------------------------
test('the bot brain is called every frame, and main.js turns it into a real grenade', () => {
  const snd = readFileSync(join(root, 'src/ai/SndBots.js'), 'utf8');
  assert.match(snd, /if \(this\.updateGrenade\(bot, dt, player, colliders\)\) return;/);
  assert.match(snd, /bot\.lastKnownPlayer = \{ x: tp\.x, y: tp\.y \?\? 0, z: tp\.z, at:/);
  assert.match(snd, /this\.m\.onBotGrenade\(bot, plan\);/);

  const main = readFileSync(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /enemyMgr\.onBotGrenadeWindup = \(bot\) => \{/);
  assert.match(main, /enemyMgr\.onBotGrenade = \(bot, plan\) => \{[\s\S]{0,200}grenades\.throwAt\(plan\.from, plan\.vel, \{ fuse: plan\.fuse, owner: bot \}\);/);
  assert.match(main, /soundEffects\.botGrenade\(bot\.group\.position, camera\.position, camera/);
  assert.match(main, /نارنجک دشمن!/, 'the player gets an on-screen warning');

  const manager = readFileSync(join(root, 'src/ai/EnemyManager.js'), 'utf8');
  assert.match(manager, /this\.grenade = null; this\.grenadeTarget = null; this\.lastKnownPlayer = null; this\.blindFor = 0;/);
});
