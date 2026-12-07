import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SQUAD_COORD,
  shareSquadContact,
  activeSquadAssist,
  coordinateEngagement,
} from '../src/ai/BotCoordination.js';

const bot = (slot, x, z, extra = {}) => ({
  slot,
  alive: true,
  sndTarget: null,
  group: { position: { x, y: 0, z } },
  ...extra,
});

test('roadmap 2.5: squad contact callout alerts nearby idle teammates and expires after TTL', () => {
  const spotter = bot(0, 0, 0);
  const nearMate = bot(1, 10, 4);
  const busyMate = bot(2, 5, 2, { sndTarget: { pos: { x: 20, z: 20 } } });
  const farMate = bot(3, 30, 30);

  const alerted = shareSquadContact([spotter, nearMate, busyMate, farMate], spotter, { x: 0, y: 1.4, z: -15 }, 10);
  assert.equal(alerted, 1, 'only nearby idle mate receives squadAssist');
  assert.ok(activeSquadAssist(nearMate, 12), 'assist stays active inside TTL');
  assert.equal(busyMate.squadAssist, undefined, 'engaged mate keeps its own target');
  assert.equal(farMate.squadAssist, undefined, 'distant mate out of callout radius');
  assert.equal(activeSquadAssist(nearMate, 10 + SQUAD_COORD.calloutTtl + 0.5), null, 'assist expires cleanly');
});

test('roadmap 2.5: multi-bot engagement assigns cover/anchor to closer bot and flanks with secondary bot', () => {
  const target = { x: 0, y: 1.4, z: -12 };
  const coverBox = { minX: -2, maxX: 2, minZ: -5, maxZ: -3, minY: 0, maxY: 2.2 };
  const anchor = bot(0, 0, 0, { sndTarget: { pos: target } });
  const flanker = bot(1, 2, 4, { sndTarget: { pos: target } });

  const solo = coordinateEngagement({ bot: anchor, squadBots: [anchor], targetPos: target, colliders: [coverBox], bounds: 40 });
  assert.equal(solo.role, 'solo');

  const anchorPlan = coordinateEngagement({ bot: anchor, squadBots: [anchor, flanker], targetPos: target, colliders: [coverBox], bounds: 40 });
  assert.equal(anchorPlan.role, 'cover', 'closer anchor moves behind verified cover');
  assert.ok(anchorPlan.goal.z > -3, 'cover spot sits on the safe side of the box');

  const flankPlan = coordinateEngagement({ bot: flanker, squadBots: [anchor, flanker], targetPos: target, colliders: [coverBox], bounds: 40 });
  assert.equal(flankPlan.role, 'flank', 'secondary teammate swings out to flank angle');
  assert.ok(Math.abs(flankPlan.goal.x) > 4, `flank goal moves laterally off-axis (x=${flankPlan.goal.x.toFixed(2)})`);
});
