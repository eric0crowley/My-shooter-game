import test from 'node:test';
import assert from 'node:assert/strict';
import {
  laneFor, laneGoal, hearingRadius, hears, HEARING,
  personaFor, PERSONAS, pickCover, shouldRetreat,
} from '../src/ai/BotTactics.js';

test('the squad fans out instead of lining up', () => {
  const lanes = [0, 1, 2, 3, 4].map(laneFor);
  assert.deepEqual(lanes.slice(0, 3), [0, -1, 1], 'mid, left, right');
  assert.equal(new Set(lanes).size, 5, 'five distinct lanes for five bots');
  assert.ok(Math.max(...lanes) <= 1 && Math.min(...lanes) >= -1);
});

test('lane goals spread sideways across the advance, never along it', () => {
  const goal = { x: 10, z: -20, hold: true };
  const left = laneGoal(goal, -1, 5, { x: 0, z: -1 });   // advancing toward -Z
  const right = laneGoal(goal, 1, 5, { x: 0, z: -1 });
  assert.equal(left.x, 5); assert.equal(right.x, 15);
  assert.equal(left.z, -20); assert.equal(right.z, -20);
  assert.equal(left.hold, true, 'the goal keeps its other properties');
  const mid = laneGoal(goal, 0, 5);
  assert.deepEqual([mid.x, mid.z], [10, -20]);
});

test('suppressed shots are much quieter than open ones', () => {
  assert.ok(hearingRadius('suppressed') < hearingRadius('shot') / 2);
  assert.equal(hearingRadius('shot', { suppressed: true }), hearingRadius('suppressed'));
  assert.ok(hearingRadius('explosion') > hearingRadius('shot'));
  assert.ok(hearingRadius('step') < 10, 'footsteps are local');
});

test('hearing uses the distance to where the sound happened', () => {
  const listener = { x: 0, z: 0 };
  assert.equal(hears(listener, { x: 20, z: 0, type: 'shot' }), true);
  assert.equal(hears(listener, { x: HEARING.shot + 1, z: 0, type: 'shot' }), false);
  assert.equal(hears(listener, { x: 20, z: 0, type: 'shot', suppressed: true }), false);
  assert.equal(hears(listener, { x: 30, z: 0, type: 'explosion' }), true);
  assert.equal(hears(null, { x: 0, z: 0, type: 'shot' }), false);
  assert.equal(hears(listener, { x: NaN, z: 0, type: 'shot' }), false);
});

test('personalities differ and every slot gets one', () => {
  assert.equal(new Set([0, 1, 2].map(s => personaFor(s).id)).size, 3);
  assert.ok(PERSONAS.cautious.retreatBelow > PERSONAS.aggressive.retreatBelow, 'the cautious one breaks off earlier');
  assert.equal(personaFor(0), personaFor(3), 'the rotation repeats predictably');
});

test('cover must actually block the threat - a spot in the open is rejected', () => {
  const threat = { x: 0, y: 0, z: -20 };          // enemy far to the north
  const from = { x: 0, y: 0, z: 0 };
  const wall = { minX: -3, maxX: 3, minZ: 1, maxZ: 1.6, minY: 0, maxY: 1.4 }; // between them
  const cover = pickCover({ from, threat, colliders: [wall] });
  assert.ok(cover, 'the wall is between the bot and the threat');
  assert.ok(cover.z > wall.maxZ, 'the spot sits behind the wall');
  assert.ok(cover.distance <= 16);
  // same collider, threat on the OTHER side: the spot flips to the far side of the same wall
  const flipped = pickCover({ from, threat: { x: 0, y: 0, z: 12 }, colliders: [wall] });
  assert.ok(flipped, 'cover exists on both sides of a wall');
  assert.ok(flipped.z < wall.minZ, 'the spot stays behind the wall from that threat too');
  // a collider off to the side does not block anything, so it is rejected instead of sampled
  const overhead = { minX: -3, maxX: 3, minZ: 1, maxZ: 2, minY: 3, maxY: 4 }; // a sign above head height
  assert.equal(pickCover({ from, threat, colliders: [overhead] }), null, 'nothing chest-high blocks that spot');
});

test('cover picks the closest usable box and obeys maxDist', () => {
  const threat = { x: 0, y: 0, z: -30 };
  const from = { x: 0, y: 0, z: 0 };
  const near = { minX: -2, maxX: 2, minZ: 1, maxZ: 2, minY: 0, maxY: 1.4 };
  const far = { minX: -2, maxX: 2, minZ: -6, maxZ: -5, minY: 0, maxY: 1.4 };
  const both = pickCover({ from, threat, colliders: [far, near] });
  assert.ok(both && both.x === near.minX + 2, `expected a spot behind the near box, got ${JSON.stringify(both)}`);
  assert.ok(both.z > near.maxZ && both.z < near.maxZ + 1.5, 'one step behind the near box');
  assert.equal(pickCover({ from, threat, colliders: [far], maxDist: 2 }), null, 'out of range: no cover');
  assert.equal(pickCover({ from, threat, colliders: [] }), null);
});

test('retreat only while losing a fight that is worth backing out of', () => {
  const persona = PERSONAS.cautious;
  assert.equal(shouldRetreat(40, 100, persona, { sinceDamaged: 1, distance: 12 }), true);
  assert.equal(shouldRetreat(40, 100, persona, { sinceDamaged: 9, distance: 12 }), false, 'not shot for a while: hold');
  assert.equal(shouldRetreat(40, 100, persona, { sinceDamaged: 1, distance: 2 }), false, 'point blank');
  assert.equal(shouldRetreat(90, 100, persona, { sinceDamaged: 1, distance: 12 }), false, 'still healthy');
  assert.equal(shouldRetreat(95, 100, PERSONAS.aggressive, { sinceDamaged: 1, distance: 12 }), false);
  assert.equal(shouldRetreat(10, 100, PERSONAS.aggressive, { sinceDamaged: 1, distance: 12 }), true);
  assert.equal(shouldRetreat(0, 100, persona, { sinceDamaged: 1, distance: 12 }), false, 'dead');
});
