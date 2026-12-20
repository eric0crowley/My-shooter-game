import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOT_EYE_HEIGHT,
  loseBotContact,
  botLineOfSight,
  canBotShoot,
} from '../src/ai/BotCombat.js';

test('loseBotContact keeps contact within 1.2s grace window and clears after', () => {
  const idle = { inContact: false, lostContact: 0 };
  loseBotContact(idle, 5.0);
  assert.equal(idle.inContact, false);
  assert.equal(idle.lostContact, 0);

  const bot = { inContact: true, lostContact: 0 };
  loseBotContact(bot, 0.7);
  assert.equal(bot.inContact, true);
  assert.ok(Math.abs(bot.lostContact - 0.7) < 1e-9);

  loseBotContact(bot, 0.45);
  assert.equal(bot.inContact, true);

  loseBotContact(bot, 0.1);
  assert.equal(bot.inContact, false);
  assert.equal(bot.lostContact, 0);
});

test('botLineOfSight checks colliders from shooter eyeHeight to target aim point', () => {
  const from = { x: 0, y: 0, z: 0 };
  const target = { x: 0, y: 1.4, z: 12 };
  const lowWall = [{ minX: -2, maxX: 2, minZ: 5, maxZ: 6, minY: 0, maxY: 1.0 }];
  const tallWall = [{ minX: -2, maxX: 2, minZ: 5, maxZ: 6, minY: 0, maxY: 2.2 }];

  assert.equal(BOT_EYE_HEIGHT, 1.55);
  assert.equal(botLineOfSight(from, target, lowWall), true);
  assert.equal(botLineOfSight(from, target, tallWall), false);
  assert.equal(botLineOfSight(from, { x: 0, z: 12 }, tallWall), false);
  assert.equal(botLineOfSight({ x: 0, y: 2.5, z: 0 }, { x: 0, y: 3.5, z: 12 }, tallWall), true);
});

test('canBotShoot gates dead actors, non-finite inputs, range, and line of sight', () => {
  const colliders = [{ minX: -2, maxX: 2, minZ: 5, maxZ: 6, minY: 0, maxY: 2.2 }];
  const makeBot = (overrides = {}) => ({
    alive: true,
    shootRange: 25,
    eyeHeight: 1.55,
    group: { position: { x: 0, y: 0, z: 0 } },
    ...overrides,
  });
  const actor = { alive: true };

  assert.equal(canBotShoot(makeBot(), actor, { x: 8, y: 1.4, z: 12 }, colliders), true);
  assert.equal(canBotShoot(makeBot(), actor, { x: 0, y: 1.4, z: 12 }, colliders), false);
  assert.equal(canBotShoot(makeBot({ shootRange: 10 }), actor, { x: 8, y: 1.4, z: 12 }, []), false);
  assert.equal(canBotShoot(makeBot({ alive: false }), actor, { x: 4, y: 1.4, z: 0 }, []), false);
  assert.equal(canBotShoot(makeBot(), { alive: false }, { x: 4, y: 1.4, z: 0 }, []), false);
  assert.equal(canBotShoot(makeBot(), null, { x: 4, y: 1.4, z: 0 }, []), false);
  assert.equal(canBotShoot(makeBot(), actor, null, []), false);
  assert.equal(canBotShoot(makeBot({ shootRange: Number.NaN }), actor, { x: 4, y: 1.4, z: 0 }, []), false);
});

test('training ceasefire blocks bot fire even with a clear line of sight', () => {
  const bot = { alive: true, group: { position: { x: 0, y: 0, z: 0 } }, shootRange: 40, manager: {} };
  const player = { alive: true };
  const target = { x: 0, y: 1.4, z: 12 };
  assert.equal(canBotShoot(bot, player, target, []), true);
  bot.manager.practiceCeasefire = true;
  assert.equal(canBotShoot(bot, player, target, []), false);
  bot.manager.practiceCeasefire = false;
  assert.equal(canBotShoot(bot, player, target, []), true);
});
