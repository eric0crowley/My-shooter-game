import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatchLifecycle } from '../src/match/Lifecycle.js';

const noop = () => {};
function harness(mode) {
  const tasks = [], calls = []; const obj = { clear: noop, reset: noop };
  const state = {
    matchAudioEpoch: 0, currentMatchId: null, skinStage: 0, cameraShake: 0, stepDistance: 0,
    activeMode: mode, teamRespawn: 0, ggRespawn: 0, uavUntil: 0, strikeQueue: [],
    matchWeaponKills: {}, teamFlagsFx: { clear: noop }, pendingKills: [], gameOver: true,
    teamState: { reset: noop }, ffaRespawn: 0, ffaState: null,
  };
  const scheduleMatchEffect = (callback) => {
    const epoch = state.matchAudioEpoch;
    tasks.push(() => { if (epoch === state.matchAudioEpoch && !state.gameOver) callback(); });
    return tasks.length;
  };
  const { resetGame } = createMatchLifecycle({
    state,
    deps: {
      createMatchId: () => 1, showError: noop, opticReticle: null,
      document: { body: { classList: { remove: noop, toggle: noop } }, getElementById: () => ({ checked: false }) },
      clearInput: noop, resetMobileAim: noop, bootDiagnostics: { mark: noop },
      shotEffects: obj, killFx: obj, explosionFx: obj, shells: obj, grenades: obj, barrels: obj,
      resetStamina: noop, stamina: {}, cameraFeel: obj, performanceMeter: obj, perfReport: obj, zombieAudio: obj,
      enemyMgr: { setStylizedZombies: noop, setDetailedBots: noop, start: noop, enemies: [] },
      useDetailedBotModels: () => true, normalizeMode: x => x, isTeamMode: x => x === 'tdm',
      player: { reset: noop, maxHealth: 100 }, world: { playerSpawn: {}, playerSpawnYaw: 0, pickups: [] },
      weapon: { setLoadout: noop, reset: noop }, mainMenu: { loadout: {} }, resetPerks: noop,
      usesSkillCard: () => false, getLanRole: () => null,
      streakTracker: { setSelected: noop, reset: noop }, streakPrefs: { streaks: [] },
      resetPickups: noop, scoreKeeper: obj, matchStats: { reset: noop }, statsActor: x => x,
      combatFeed: obj, lowHealthEl: null, preferences: { botDifficulty: 'normal' },
      updateHud: noop, updateStreakButton: noop, overScreen: { style: {} }, postMatch: { close: noop },
      stopVote: noop, ensureTeamLayout: noop, getTeamLayout: () => ({ flags: [], hills: [] }),
      teamStartOptions: () => null, teamPlacePlayer: noop, teamAnnounce: () => calls.push('team'),
      snd: { reset: noop }, sndStartOptions: () => null, sndPlacePlayer: noop, sndAnnounceRound: () => calls.push('snd'),
      scheduleMatchEffect, scene: {},
    },
  });
  return { state, tasks, calls, reset: resetGame };
}
for (const mode of ['tdm', 'snd']) {
  test(`${mode} start announcement cannot leak into a replacement match`, () => {
    const h = harness(mode); h.reset(mode); h.reset(mode); assert.equal(h.tasks.length, 2);
    h.tasks.forEach(fn => fn());
    assert.deepEqual(h.calls, [mode === 'tdm' ? 'team' : 'snd']);
  });
}
test('start announcement from a finished match is ignored', () => {
  const h = harness('tdm'); h.reset('tdm'); h.state.matchAudioEpoch++; h.state.gameOver = true; h.tasks[0](); assert.deepEqual(h.calls, []);
});