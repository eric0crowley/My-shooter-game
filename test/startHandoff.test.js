import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatchLifecycle } from '../src/match/Lifecycle.js';

function fixture(touch = false) {
  let requests = 0, entered = 0;
  const state = {
    loadingMatchPrepared: false, loadingMatchRejected: false, wasCrouched: false,
    activeMode: 'training', ambiencePaused: false, matchAudioEpoch: 0, running: false, gameOver: false,
    retryMatchReward: null, currentMatchId: null, skinStage: 0, cameraShake: 0, stepDistance: 0,
    teamRespawn: 0, ffaRespawn: 0, ggRespawn: 0, uavUntil: 0, strikeQueue: [],
    matchWeaponKills: {}, teamFlagsFx: null, pendingKills: [],
  };
  const noop = () => {};
  const obj = { clear: noop, reset: noop };
  const startScreen = { style: { display: 'flex' } };
  const pauseScreen = { style: { display: 'none' } };
  const overScreen = { style: { display: 'none' } };
  const lifecycle = createMatchLifecycle({
    state,
    deps: {
      getContextRecovery: () => ({ canRender: true }),
      recoverDailyProgress: () => true,
      bootDiagnostics: { mark() {}, failure() {} },
      debugFlags: new URLSearchParams(),
      soundEffects: { unlock: () => Promise.resolve(), matchStart() {}, music() {} },
      ambience: { start() {}, setPaused() {} },
      normalizeMode: x => x,
      isTouchDevice: touch,
      requestGamePointerLock: () => requests++,
      refreshEmoteButton: noop,
      startScreen, pauseScreen, overScreen, pauseCopy: { textContent: '' },
      currentMapId: 'yard',
      document: { body: { classList: { add() {}, remove() {}, toggle() {} } }, getElementById: () => ({ checked: false }) },
      createMatchId: () => 1, showError: noop, opticReticle: null, clearInput: noop, resetMobileAim: noop,
      shotEffects: obj, killFx: obj, explosionFx: obj, shells: obj, grenades: obj, barrels: obj,
      resetStamina: noop, stamina: {}, cameraFeel: obj, performanceMeter: obj, perfReport: obj, zombieAudio: obj,
      enemyMgr: { setStylizedZombies: noop, setDetailedBots: noop, start: noop, enemies: [] },
      useDetailedBotModels: () => true, isTeamMode: () => false,
      player: { reset: noop, maxHealth: 100 }, world: { playerSpawn: {}, playerSpawnYaw: 0, pickups: [] },
      weapon: { setLoadout: noop, reset: noop }, mainMenu: { loadout: {} }, resetPerks: noop,
      usesSkillCard: () => false, getLanRole: () => null, streakTracker: { setSelected: noop, reset: noop },
      streakPrefs: { streaks: [] }, armPlayerShield: noop, resetPickups: noop, scoreKeeper: obj,
      matchStats: { reset: noop }, statsActor: x => x, combatFeed: obj, lowHealthEl: null,
      preferences: { botDifficulty: 'normal' }, updateHud: noop, updateStreakButton: noop,
      postMatch: { close: noop }, stopVote: noop,
    },
  });
  return {
    startGame: lifecycle.startGame,
    state: () => ({ requests, entered: state.running ? 1 : entered, prepared: state.loadingMatchPrepared, start: startScreen.style.display, pause: pauseScreen.style.display }),
  };
}
test('actual desktop autostart prepares the match and exposes Resume without a gesture-less lock request', () => {
  const f = fixture(); f.startGame('training', { requestPointer: false });
  assert.deepEqual(f.state(), { requests: 0, entered: 0, prepared: true, start: 'none', pause: 'flex' });
});
test('actual direct desktop Start still requests lock but does not start simulation itself', () => {
  const f = fixture(); f.startGame('training'); assert.equal(f.state().requests, 1); assert.equal(f.state().entered, 0);
});
test('touch autostart still enters directly and never requests pointer lock', () => {
  const f = fixture(true); f.startGame('training', { requestPointer: false });
  assert.equal(f.state().requests, 0); assert.equal(f.state().entered, 1); assert.equal(f.state().prepared, true);
});