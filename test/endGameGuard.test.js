import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const start = source.indexOf('function endGame(');
const end = source.indexOf('// Stop held inputs', start);
const fn = source.slice(start, end);
function harness(initial = false) {
  const context = vm.createContext({ matchAudioEpoch: 0, gameOver: initial, effects: 0, running: true, flushPendingKills() {},
    scoreKeeper: { died() {}, score: 0 }, loadBest: () => 0, preferenceStorage: null, activeMode: 'training',
    enemyMgr: { kills: 0 }, dailyXp: 0, lanRole: null, isTeamMode: () => false,
    currentMatchId: 'match:guard', settleMatch: () => ({ ok: true, value: {} }), publishMatchReward() {},
    rewardSavePanel: {}, retryMatchReward: null, dailyJournal: { recover: () => ({ ok: true }) }, Date,

    opticReticle: { classList: { remove() { context.effects++; throw new Error('first UI effect'); } } } });
  vm.runInContext(fn, context);
  return context;
}
test('C20 partial safeguard: completed match returns before any side effect', () => {
  const h = harness(true); assert.doesNotThrow(() => h.endGame()); assert.equal(h.effects, 0);
});
test('C20 partial safeguard: claim completion before effects, including failures/reentry', () => {
  const h = harness(); assert.throws(() => h.endGame(), /first UI effect/);
  assert.equal(h.gameOver, true);
  assert.doesNotThrow(() => h.endGame()); assert.equal(h.effects, 1);
});
test('C20 partial safeguard: next match reset allows completion again', () => {
  const h = harness(); assert.throws(() => h.endGame());
  h.gameOver = false; assert.throws(() => h.endGame()); assert.equal(h.effects, 2);
});
