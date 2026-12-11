import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatchLifecycle } from '../src/match/Lifecycle.js';

function harness(initial = false) {
  const state = {
    matchAudioEpoch: 0,
    gameOver: initial,
    running: true,
    activeMode: 'training',
    currentMatchId: 'match:guard',
    retryMatchReward: null,
    teamRespawn: 0,
    ffaRespawn: 0,
    ggRespawn: 0,
    sndHold: false,
  };
  let effects = 0;
  const { endGame } = createMatchLifecycle({
    state,
    deps: {
      flushPendingKills() {},
      scoreKeeper: { died() {}, score: 0 },
      loadBest: () => 0,
      preferenceStorage: null,
      enemyMgr: { kills: 0 },
      getLanRole: () => null,
      isTeamMode: () => false,
      settleMatch: () => ({ ok: true, value: {} }),
      publishMatchReward() {},
      rewardSavePanel: {},
      dailyJournal: { recover: () => ({ ok: true }) },
      opticReticle: { classList: { remove() { effects++; throw new Error('first UI effect'); } } },
    },
  });
  return {
    state,
    endGame,
    get effects() { return effects; },
  };
}

test('C20 partial safeguard: completed match returns before any side effect', () => {
  const h = harness(true); assert.doesNotThrow(() => h.endGame()); assert.equal(h.effects, 0);
});
test('C20 partial safeguard: claim completion before effects, including failures/reentry', () => {
  const h = harness(); assert.throws(() => h.endGame(), /first UI effect/);
  assert.equal(h.state.gameOver, true);
  assert.doesNotThrow(() => h.endGame()); assert.equal(h.effects, 1);
});
test('C20 partial safeguard: next match reset allows completion again', () => {
  const h = harness(); assert.throws(() => h.endGame());
  h.state.gameOver = false; assert.throws(() => h.endGame()); assert.equal(h.effects, 2);
});