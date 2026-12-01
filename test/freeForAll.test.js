import test from 'node:test';
import assert from 'node:assert/strict';
import { FfaState, FFA, ffaRanking, pickFfaSpawn } from '../src/modes/FreeForAll.js';

const actors = () => [
  { id: 'player', name: 'تو' },
  { id: 'bot1', name: 'عقاب' },
  { id: 'bot2', name: 'پلنگ' },
];

test('a kill scores for the killer only, and the board sorts by kills', () => {
  const s = new FfaState(actors());
  s.addKill('bot1', 'player');
  s.addKill('bot1', 'bot2');
  s.addKill('player', 'bot2');
  const board = s.leaderboard().map(r => `${r.name}:${r.kills}`);
  assert.deepEqual(board, ['عقاب:2', 'تو:1', 'پلنگ:0']);
  assert.equal(s.leader().id, 'bot1');
  assert.equal(s.placeOf('player'), 2);
});

test('suicide and unknown killers never score', () => {
  const s = new FfaState(actors());
  assert.equal(s.addKill('bot1', 'bot1'), null);
  assert.equal(s.addKill('ghost', 'bot1'), null);
  assert.equal(s.addKill(null, 'bot1'), null);
  assert.equal(s.leaderboard().every(r => r.kills === 0), true);
});

test('the match ends the moment someone reaches the limit', () => {
  const s = new FfaState(actors());
  s.phase = 'live';
  let last = null;
  for (let i = 0; i < FFA.scoreLimit; i++) last = s.addKill('player', 'bot1');
  assert.equal(last.kills, FFA.scoreLimit);
  assert.equal(s.over, 'limit');
  assert.equal(s.winner, 'player');
  assert.equal(s.phase, 'over');
  assert.equal(last.finished.type, 'over');
  assert.equal(s.addKill('bot1', 'player'), null, 'no scoring after the whistle');
});

test('the clock runs out and the leader takes it', () => {
  const s = new FfaState(actors());
  const live = s.update(FFA.prep);          // prep is over
  assert.equal(live[0].type, 'live');
  assert.equal(s.phase, 'live');
  s.addKill('bot2', 'player');
  const events = s.update(FFA.timeLimit + 1);
  assert.equal(s.over, 'time');
  assert.equal(s.winner, 'bot2');
  assert.equal(events.at(-1).reason, 'time');
  assert.equal(s.clock, 0, 'the clock never goes negative');
});

test('respawning picks the spot farthest from every living fighter', () => {
  const spawns = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: -20, z: 0 }];
  const threats = [{ x: 1, z: 0 }, { x: 2, z: 0 }];
  const spot = pickFfaSpawn(spawns, threats);
  assert.equal(spot.x, -20, 'the corner on the far side of the fighters');
  assert.equal(spot.clearance, 21);
  const alone = pickFfaSpawn(spawns, []);
  assert.equal(alone.x, 0, 'no fighters: the first spawn is fine');
  assert.equal(alone.clearance, null);
  assert.deepEqual(pickFfaSpawn([], threats), { x: 0, z: 0 }, 'no spawn list falls back to the origin');
});

test('the HUD view gives the player score, the leader and the clock', () => {
  const s = new FfaState(actors());
  s.phase = 'live';
  s.addKill('player', 'bot1');
  s.addKill('player', 'bot2');
  s.addKill('bot1', 'player');
  const view = s.stats('player');
  assert.equal(view.us, 2);
  assert.equal(view.them, 2, 'the leader is tied on two');
  assert.equal(view.limit, FFA.scoreLimit);
  assert.equal(view.place, 1, 'ties keep table order, and the player is first in the table');
  assert.equal(view.top.length, 3);
});

test('the result screen lists the top three with places', () => {
  const s = new FfaState(actors());
  s.phase = 'live';
  s.addKill('bot2', 'player'); s.addKill('bot2', 'bot1'); s.addKill('bot2', 'player');
  s.addKill('player', 'bot1');
  const top = ffaRanking(s.leaderboard());
  assert.deepEqual(top.map(r => `${r.place}.${r.name}`), ['1.پلنگ', '2.تو', '3.عقاب']);
  assert.equal(ffaRanking(s.leaderboard(), 1).length, 1);
});
