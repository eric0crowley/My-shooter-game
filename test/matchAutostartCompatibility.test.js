import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LoadingReadiness } from '../src/core/LoadingReadiness.js';
import { createMatchLifecycle } from '../src/match/Lifecycle.js';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('actual match entry rejects S&D on a world without bomb sites before reset', () => {
  let resets = 0, error = '';
  const state = { activeMode: 'training', wasCrouched: false, loadingMatchRejected: false, retryMatchReward: null };
  const { startGame } = createMatchLifecycle({
    state,
    deps: {
      getContextRecovery: () => ({ canRender: true }),
      world: { sites: null },
      currentMapId: 'range',
      MAPS: [{ id: 'range' }],
      mapSupportsMode: (mode, map) => mode !== 'snd' || !!map?.snd,
      showError: message => { error = message; },
      preferences: { lang: 'fa' },
      bootDiagnostics: { mark() {} },
      recoverDailyProgress: () => true,
      soundEffects: { music() {} },
      normalizeMode: () => 'training',
      createMatchId: () => { resets++; throw Error('reached reset'); },
    },
  });
  assert.doesNotThrow(() => startGame('snd', { requestPointer: false }));
  assert.equal(resets, 0); assert.equal(state.activeMode, 'training'); assert.match(error, /نقشه|سایت/);
  assert.equal(state.loadingMatchRejected, true);
});

test('rejected handoff can dismiss loading once resources are ready without claiming a match is prepared', () => {
  const r = new LoadingReadiness(['world']); assert.equal(r.canDismiss({ matchExpected: false, matchPrepared: false }), false);
  r.complete('world'); assert.equal(r.canDismiss({ matchExpected: false, matchPrepared: false }), true);
  assert.match(main, /matchExpected: !!loadingMatch && !loadingMatchRejected/);
  assert.match(main, /startGame\(mode, \{ requestPointer: false \}\)/);
});