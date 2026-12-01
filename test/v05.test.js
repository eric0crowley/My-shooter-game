import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { REGEN, regenStep, lowHealthLevel } from '../src/player/Vitals.js';
import { botHitChance, reactionTime, BOT_DIFFICULTY } from '../src/ai/BotDifficulty.js';
import { Enemy } from '../src/ai/EnemyManager.js';
import { CC0_SFX, shotVoice } from '../src/audio/SoundEffects.js';
import { normalizeSettings } from '../src/core/Settings.js';

test('health regenerates only after the delay, ramps in, and never revives', () => {
  const cfg = REGEN.training;
  assert.equal(regenStep(40, 100, cfg.delay - .1, .1, cfg), 40, 'no regen while under fire');
  const early = regenStep(40, 100, cfg.delay + .05, .1, cfg) - 40;
  const late = regenStep(40, 100, cfg.delay + 2, .1, cfg) - 40;
  assert.ok(early > 0 && late > early, 'ramped refill');
  assert.equal(regenStep(99.5, 100, 20, 1, cfg), 100);
  assert.equal(regenStep(0, 100, 20, 1, cfg), 0);
  let h = 10; for (let t = 0; t < 4; t += .1) h = regenStep(h, 100, cfg.delay + t, .1, cfg);
  assert.equal(h, 100, 'full within ~4 s of regen');
  assert.ok(REGEN.zombie.rate < REGEN.training.rate && REGEN.zombie.delay > REGEN.training.delay);
});

test('low-health level rises below 40 % health', () => {
  assert.equal(lowHealthLevel(80, 100), 0);
  assert.equal(lowHealthLevel(40, 100), 0);
  assert.ok(lowHealthLevel(25, 100) > 0 && lowHealthLevel(25, 100) < 1);
  assert.equal(lowHealthLevel(5, 100), 1);
  assert.equal(lowHealthLevel(0, 100), 0);
});

test('bot accuracy falls with range, target movement and fresh contact; difficulty orders it', () => {
  const base = { distance: 6, shootRange: 22, targetSpeed: 0, sinceContact: 5 };
  const near = botHitChance(base), far = botHitChance({ ...base, distance: 22 });
  assert.ok(far < near);
  assert.ok(botHitChance({ ...base, targetSpeed: 4 }) < near);
  assert.ok(botHitChance({ ...base, targetSpeed: 7 }) < botHitChance({ ...base, targetSpeed: 4 }));
  assert.ok(botHitChance({ ...base, sinceContact: .5 }) < near);
  assert.ok(botHitChance({ ...base, difficulty: 'easy' }) < near && near < botHitChance({ ...base, difficulty: 'hard' }));
  const [a, b] = BOT_DIFFICULTY.easy.reaction;
  assert.equal(reactionTime('easy', () => 0), a); assert.equal(reactionTime('easy', () => 1), b);
});

test('a bot waits for its reaction time before the first shot, and flinches when hit', () => {
  const shots = [];
  const manager = { onKill() {}, spawnTracer: (...a) => shots.push(a), botDifficulty: 'normal' };
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), manager, 'bot');
  const player = { camera: { position: new THREE.Vector3(0, 1.7, 8) }, health: 100, damage(n) { this.health -= n; } };
  bot.attackCooldown = 0;
  bot.update(.016, player, [], 30);
  assert.equal(shots.length, 0, 'no instant shot on first sight');
  for (let i = 0; i < 60; i++) bot.update(.016, player, [], 30);
  assert.equal(shots.length, 1, 'fires once the reaction time has passed');
  bot.attackCooldown = 0;
  bot.takeDamage(10);
  assert.ok(bot.attackCooldown >= BOT_DIFFICULTY.normal.flinch - 1e-9);
});

test('CC0 sound pack is complete and every gun has a voice', () => {
  for (const name of CC0_SFX) assert.ok(fs.existsSync(`public/third-party/cc0-sfx/${name}.ogg`), name);
  assert.ok(fs.existsSync('public/third-party/cc0-sfx/NOTICE.md'));
  for (const [slot, model] of [['rifle', 'carbine'], ['rifle', 'ak47'], ['rifle', 'm4a1'], ['pistol', 'deagle'], ['pistol', 'makarov'], ['shotgun', 'pump'], ['shotgun', 'classic']]) {
    const v = shotVoice(slot, model); assert.ok(CC0_SFX.includes(v.id) && v.rate > 0, `${slot}:${model}`);
  }
  assert.notEqual(shotVoice('rifle', 'ak47').rate, shotVoice('rifle', 'm4a1').rate);
});

test('bot difficulty setting is validated', () => {
  assert.equal(normalizeSettings({ botDifficulty: 'hard' }).botDifficulty, 'hard');
  assert.equal(normalizeSettings({ botDifficulty: 'insane' }).botDifficulty, 'normal');
});

import { PERKS, rollPerks, perkModifiers } from '../src/combat/Perks.js';
test('perks: three distinct offers, maxed perks drop out, modifiers stack', () => {
  const offer = rollPerks({}, () => 0);
  assert.equal(offer.length, 3); assert.equal(new Set(offer.map(p => p.id)).size, 3);
  const maxed = Object.fromEntries(PERKS.map(p => [p.id, p.max]));
  assert.equal(rollPerks(maxed).length, 0);
  delete maxed.leech; assert.deepEqual(rollPerks(maxed).map(p => p.id), ['leech']);
  const m = perkModifiers({ tough: 2, hands: 1, heavy: 3, legs: 1, recover: 1, leech: 2 });
  assert.equal(m.maxHealthBonus, 50); assert.equal(m.reloadSpeed, 1.25); assert.ok(Math.abs(m.damageMul - 1.45) < 1e-9);
  assert.equal(m.speedMul, 1.08); assert.equal(m.regenDelayCut, 1.5); assert.equal(m.killHeal, 16);
  assert.deepEqual(perkModifiers({}), { maxHealthBonus: 0, reloadSpeed: 1, damageMul: 1, speedMul: 1, regenDelayCut: 0, killHeal: 0 });
});
