import test from 'node:test';
import assert from 'node:assert/strict';
import { isTestHookEnabled, buildGameState, installTestHook } from '../src/dev/TestHook.js';

test('isTestHookEnabled only activates for ?test=1', () => {
  assert.equal(isTestHookEnabled(''), false);
  assert.equal(isTestHookEnabled('?map=range&autostart=tdm'), false);
  assert.equal(isTestHookEnabled('?test=0'), false);
  assert.equal(isTestHookEnabled('?test=true'), false);
  assert.equal(isTestHookEnabled('?test=1'), true);
  assert.equal(isTestHookEnabled('?map=range&test=1&seed=7'), true);
});

test('installTestHook does nothing without ?test=1', () => {
  const fakeWin = { location: { search: '?map=range' } };
  const installed = installTestHook({ getSnapshot: () => ({}), targetWindow: fakeWin });
  assert.equal(installed, false);
  assert.equal('gameState' in fakeWin, false);
});

test('installTestHook exposes read-only gameState() with renderer telemetry when ?test=1', () => {
  const fakeWin = { location: { search: '?test=1' } };
  const installed = installTestHook({
    targetWindow: fakeWin,
    getSnapshot: () => ({
      playing: true,
      running: true,
      gameOver: false,
      map: 'range',
      mode: 'tdm',
      hp: 87.6,
      alive: true,
      ammo: 24,
      kills: 3,
      streakReady: true,
      renderer: {
        info: {
          render: { calls: 42, triangles: 18400 },
          memory: { geometries: 19, textures: 12 },
        },
      },
    }),
  });
  assert.equal(installed, true);
  assert.equal(typeof fakeWin.gameState, 'function');
  assert.deepEqual(fakeWin.gameState(), {
    playing: true,
    running: true,
    gameOver: false,
    map: 'range',
    mode: 'tdm',
    hp: 88,
    alive: true,
    ammo: 24,
    kills: 3,
    streakReady: true,
    renderer: { calls: 42, triangles: 18400, geometries: 19, textures: 12 },
  });
});

test('buildGameState handles missing optional fields safely', () => {
  assert.deepEqual(buildGameState(() => ({})), {
    playing: false,
    running: false,
    gameOver: false,
    map: null,
    mode: null,
    hp: null,
    alive: true,
    ammo: null,
    kills: null,
    streakReady: false,
    renderer: null,
  });
});
