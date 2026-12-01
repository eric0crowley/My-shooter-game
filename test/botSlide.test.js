import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { BOT_SLIDE, slideSpeedCurve, shouldSlide, stepSlide, beginSlide } from '../src/ai/BotSlide.js';
import { Enemy } from '../src/ai/EnemyManager.js';
import { SndDirector } from '../src/ai/SndBots.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('a slide is fast at the start and bleeds off — it is not a permanent sprint', () => {
  assert.ok(Math.abs(slideSpeedCurve(0) - BOT_SLIDE.speedMul) < 1e-9);
  assert.equal(slideSpeedCurve(1), 1);
  const samples = [0, 0.25, 0.5, 0.75, 1].map(slideSpeedCurve);
  for (let i = 1; i < samples.length; i++) assert.ok(samples[i] < samples[i - 1], 'monotonically slower');
  assert.ok(slideSpeedCurve(0.5) > 1.1, 'still meaningfully faster halfway through');
});

test('a bot slides only when it is moving, hurt, in range, and off cooldown', () => {
  const ok = { alive: true, sliding: false, cooldown: 0, speed: 4, sinceDamage: 0.2, threatDistance: 14 };
  assert.equal(shouldSlide(ok), true);
  assert.equal(shouldSlide({ ...ok, speed: 0 }), false, 'a standing bot does not slide');
  assert.equal(shouldSlide({ ...ok, sinceDamage: 5 }), false, 'not long after the last hit');
  assert.equal(shouldSlide({ ...ok, cooldown: 3 }), false, 'cooldown');
  assert.equal(shouldSlide({ ...ok, threatDistance: 2 }), false, 'nobody slides away from someone on top of them');
  assert.equal(shouldSlide({ ...ok, threatDistance: 60 }), false, 'or from someone a map away');
  assert.equal(shouldSlide({ ...ok, sliding: true }), false, 'no double slide');
  assert.equal(shouldSlide({ ...ok, alive: false }), false);
});

test('the slide ends by itself and starts a cooldown', () => {
  const state = beginSlide(null);
  let pose = null;
  const dt = 1 / 60;
  let frames = 0;
  do {
    pose = stepSlide(state, dt);
    frames += 1;
  } while (pose.sliding && frames < 200);
  assert.equal(pose.sliding, false);
  assert.ok(Math.abs(frames * dt - BOT_SLIDE.duration) < 0.05, `lasted ${(frames * dt).toFixed(2)} s`);
  assert.ok(state.cooldown > BOT_SLIDE.cooldown - 0.1);
});

test('the body tips and drops during the slide, and is upright again at both ends', () => {
  const state = beginSlide(null);
  const first = stepSlide(state, 0.001);
  const middle = stepSlide(state, BOT_SLIDE.duration * 0.5);
  assert.ok(middle.lean > first.lean, 'tips forward');
  assert.ok(middle.drop > first.drop, 'drops');
  assert.ok(middle.lean <= BOT_SLIDE.lean + 1e-9);
  assert.ok(middle.drop <= BOT_SLIDE.drop + 1e-9);
  let pose = middle;
  while (pose.sliding) pose = stepSlide(state, 0.05);
  assert.equal(pose.lean, 0);
  assert.equal(pose.drop, 0);
});

test('beginSlide does not restart a slide that is already running', () => {
  const state = beginSlide(null);
  stepSlide(state, 0.3);
  const before = state.t;
  beginSlide(state);
  assert.equal(state.t, before);
});

test('the enemy really moves faster while sliding (same target, same frame time)', () => {
  const bot = Object.create(Enemy.prototype);
  bot.speed = 4;
  bot.radius = 0.5;
  bot.floorY = 0;
  bot.group = { position: { x: 0, y: 0, z: 0 } };
  bot.attackRange = 1.6;
  bot.slide = { t: 0, dur: BOT_SLIDE.duration, cooldown: 0, active: false };
  assert.equal(bot.speedScale, 1);

  const walkStart = bot.group.position.z;
  bot.moveToward({ x: 0, z: -10 }, 0.1, [], Infinity, 10);
  const walked = Math.abs(bot.group.position.z - walkStart);

  bot.group.position.z = 0;
  beginSlide(bot.slide);
  bot.moveToward({ x: 0, z: -10 }, 0.1, [], Infinity, 10);
  const slid = Math.abs(bot.group.position.z);

  assert.ok(slid > walked * 1.3, `slide ${slid.toFixed(2)} m vs walk ${walked.toFixed(2)} m`);
});

test('taking a hit is remembered — whoever fired it', () => {
  const bot = Object.create(Enemy.prototype);
  bot.alive = true;
  bot.health = 100;
  bot.maxHealth = 100;
  bot.kind = 'bot';
  bot.role = 'soldier';
  bot.attackCooldown = 0;
  bot.lastDamagedAt = -9;
  bot.manager = { elapsed: 12.5, botDifficulty: undefined };
  bot.takeDamage(15, { part: 'body' });
  assert.equal(bot.lastDamagedAt, 12.5);
  assert.equal(bot.health, 85);
});

// ---- the director decides ------------------------------------------------------------------
function fakeBot({ x = 0, z = 0 } = {}) {
  return {
    kind: 'bot', alive: true, team: 'enemy', speed: 4, health: 100, maxHealth: 100,
    group: { position: { x, y: 0, z }, rotation: { y: 0 } },
    botMoving: true, actualMoveSpeed: 3.5, lastDamagedAt: -9,
    sndTarget: { isPlayer: true, player: { camera: { position: { x: 0, y: 1.6, z: -12 } } } },
  };
}

function fixture(bots) {
  const slides = [];
  const manager = { enemies: bots, elapsed: 0, onBotSlide: (bot) => slides.push(bot) };
  const state = {
    phase: 'live', teamOf: () => 'att', sideOf: () => 'att', playerSide: 'att',
    bomb: { state: 'carried', pos: { x: 0, z: 0 }, carrier: 'player' },
  };
  const layout = { sites: { A: { x: 0, z: 0 } }, attackerSpawns: [{ x: 0, z: 20 }], defenderSpawns: [{ x: 0, z: -20 }] };
  return { director: new SndDirector(manager, state, layout), manager, slides };
}

test('being shot while moving starts exactly one slide, and not again for a while', () => {
  const bot = fakeBot();
  const { director, slides, manager } = fixture([bot]);

  director.updateSlide(bot, 0.1);
  assert.equal(slides.length, 0, 'not while simply walking around');

  bot.lastDamagedAt = 0;                       // the player just hit this bot
  director.updateSlide(bot, 0.1);
  assert.equal(slides.length, 1, 'getting shot while exposed is the trigger');
  assert.equal(bot.slide.active, true);

  // the game advances the slide clock inside EnemyManager.animate (poseSlide), so tick both here
  for (let i = 0; i < 60; i++) {
    manager.elapsed += 0.1;
    director.updateSlide(bot, 0.1);
    stepSlide(bot.slide, 0.1);
  }
  assert.equal(bot.slide.active, false, 'the slide is over');
  assert.equal(slides.length, 1, 'and it does not chain into another');
});

test('the slide has a cooldown and a standing bot never slides', () => {
  const bot = fakeBot();
  const { director, slides } = fixture([bot]);
  bot.lastDamagedAt = 0;
  director.updateSlide(bot, 0.1);
  assert.equal(slides.length, 1);

  bot.lastDamagedAt = 1;
  director.updateSlide(bot, 0.1);
  assert.equal(slides.length, 1, 'still on cooldown');

  const still = fakeBot();
  still.botMoving = false; still.actualMoveSpeed = 0; still.lastDamagedAt = 0;
  const other = fixture([still]);
  other.director.updateSlide(still, 0.1);
  assert.equal(other.slides.length, 0);
});

// ---- wiring --------------------------------------------------------------------------------
test('slide, slide sound and the three hit confirmations are wired into the game', () => {
  const snd = read('src/ai/SndBots.js');
  assert.match(snd, /this\.updateSlide\(bot, dt\);/);
  assert.match(snd, /this\.m\.onBotSlide\?\.\(bot\);/);

  const enemy = read('src/ai/EnemyManager.js');
  assert.match(enemy, /const speed = this\.speed \* this\.speedScale;/);
  assert.match(enemy, /if \(this\.kind === 'bot'\) this\.poseSlide\(dt\);/);
  assert.match(enemy, /const pose = stepSlide\(this\.slide, dt\);/);

  const sfx = read('src/audio/SoundEffects.js');
  for (const name of ['playerSlide(', 'climb()', 'botSlide(', 'killConfirm()']) {
    assert.ok(sfx.includes(name), `SoundEffects is missing ${name}`);
  }

  const main = read('src/main.js');
  assert.match(main, /enemyMgr\.onBotSlide = \(bot\) => \{[\s\S]{0,140}soundEffects\.botSlide\(bot\.group\.position/);
  assert.match(main, /player\.onSlide = \(\) => \{ soundEffects\.playerSlide\(groundSurface\(\)\);/);
  assert.match(main, /player\.onMantle = \(\) => \{ soundEffects\.climb\(\);/);
  assert.match(main, /soundEffects\.hit\(info\.headshot, info\.killed\);/);
});
