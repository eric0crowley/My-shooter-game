// C4 / L1 — Mode x Map compatibility matrix, TDM/S&D/BR match flows,
// LAN host/client validation, rematch state reset, paused-end sync,
// disconnect cleanup, and match reward idempotency.

import test from 'node:test';
import assert from 'node:assert/strict';

import { MENU_MAPS } from '../src/maps/index.js';
import { compatibleMapsForMode, mapSupportsMode } from '../src/maps/MapCompatibility.js';
import { updateMapCompatibility } from '../src/ui/MapMenu.js';
import { MODE_CARDS } from '../src/ui/MenuV2.js';
import { TeamMatchState, TDM } from '../src/modes/TeamModes.js';
import { SearchDestroyState, SND } from '../src/modes/SearchDestroy.js';
import { BrMatchState } from '../src/modes/battleRoyale/BrMatch.js';
import { processHostLanMessage, processClientLanMessage, createLanGlue } from '../src/lan/Glue.js';
import { createMatchLifecycle } from '../src/match/Lifecycle.js';
import { ProgressStore } from '../src/progression/ProgressStore.js';
import { settleMatch } from '../src/progression/MatchRewards.js';
import { DailyJournal } from '../src/progression/DailyRewards.js';
import { Wallet } from '../src/progression/Crates.js';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test('L1-1: full mode x map compatibility matrix disables incomplete SND and BR choices', () => {
  const sndMaps = compatibleMapsForMode('snd', MENU_MAPS).map((m) => m.id);
  const brMaps = compatibleMapsForMode('br', MENU_MAPS).map((m) => m.id);
  assert.deepEqual(sndMaps, ['bazaar', 'persepolis', 'metro', 'lenj', 'outpost']);
  assert.deepEqual(brMaps, ['qayen', 'island', 'alcatraz']);

  for (const mode of MODE_CARDS.map((c) => c.id)) {
    for (const map of MENU_MAPS) {
      const ok = mapSupportsMode(mode, map);
      if (mode === 'snd') assert.equal(ok, map.snd === true, `${mode}/${map.id}`);
      else if (mode === 'br') assert.equal(ok, map.br === true, `${mode}/${map.id}`);
      else assert.equal(ok, true, `${mode}/${map.id}`);
    }
  }

  const cards = MENU_MAPS.map((m) => {
    const attrs = new Map([['aria-pressed', String(m.id === 'range')]]);
    const classes = new Set();
    const state = { textContent: '' };
    return {
      dataset: { map: m.id },
      disabled: false,
      attrs,
      classes,
      state,
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      querySelector: (s) => (s === '.map-state' ? state : null),
      classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    };
  });
  const container = { querySelectorAll: () => cards };

  updateMapCompatibility(container, MENU_MAPS, 'br', 'en');
  assert.equal(cards.find((c) => c.dataset.map === 'range').disabled, true);
  assert.equal(cards.find((c) => c.dataset.map === 'range').hidden, true);
  assert.equal(cards.find((c) => c.dataset.map === 'range').attrs.get('aria-disabled'), 'true');
  assert.equal(cards.find((c) => c.dataset.map === 'island').disabled, false);
  assert.equal(cards.find((c) => c.dataset.map === 'island').hidden, false);
  assert.equal(cards.find((c) => c.dataset.map === 'qayen').disabled, false);
  assert.equal(cards.find((c) => c.dataset.map === 'qayen').hidden, false);
  assert.equal(cards.find((c) => c.dataset.map === 'alcatraz').disabled, false);
  assert.equal(cards.find((c) => c.dataset.map === 'alcatraz').hidden, false);

  updateMapCompatibility(container, MENU_MAPS, 'snd', 'en');
  assert.equal(cards.find((c) => c.dataset.map === 'range').disabled, true);
  assert.equal(cards.find((c) => c.dataset.map === 'bazaar').disabled, false);
  assert.equal(cards.find((c) => c.dataset.map === 'alcatraz').hidden, true);

  updateMapCompatibility(container, MENU_MAPS, 'tdm', 'en');
  assert.equal(cards.every((c) => c.disabled === false), true);
  assert.equal(cards.find((c) => c.dataset.map === 'alcatraz').hidden, true);
  assert.equal(cards.find((c) => c.dataset.map === 'range').hidden, false);
});

test('L1-2: startGame launch guard rejects BR on non-BR maps before resetGame', () => {
  let resets = 0;
  let error = '';
  const state = { loadingMatchRejected: false, activeMode: 'training', wasCrouched: false, retryMatchReward: null };
  const { startGame } = createMatchLifecycle({
    state,
    deps: {
      getContextRecovery: () => ({ canRender: true }),
      world: { sites: null },
      currentMapId: 'range',
      MAPS: MENU_MAPS,
      mapSupportsMode,
      showError: (msg) => { error = msg; },
      preferences: { lang: 'en' },
      bootDiagnostics: { mark() {} },
      recoverDailyProgress: () => true,
      soundEffects: { music() {} },
      normalizeMode: (m) => m,
      document: { body: { classList: { toggle() {}, remove() {} } }, getElementById: () => ({ checked: false }) },
      clearInput() {},
      resetMobileAim() {},
      shotEffects: { clear() {} },
      killFx: { clear() {} },
      explosionFx: { clear() {} },
      shells: { clear() {} },
      grenades: { reset() {} },
      barrels: { reset() {} },
      resetStamina() {},
      cameraFeel: { reset() {} },
      performanceMeter: { reset() {} },
      perfReport: { reset() {} },
      zombieAudio: { reset() {} },
      enemyMgr: { setStylizedZombies() {}, setDetailedBots() {}, start: () => { resets++; } },
      useDetailedBotModels: () => true,
      player: { reset: () => { resets++; }, maxHealth: 100 },
      weapon: { setLoadout() {}, reset() {} },
      mainMenu: { loadout: {} },
      resetPerks() {},
      getLanRole: () => null,
      usesSkillCard: () => false,
      streakTracker: { setSelected() {}, reset() {} },
      streakPrefs: { streaks: [] },
      createMatchId: () => { resets++; return 1; },
    },
  });

  startGame('br', { requestPointer: false });
  assert.equal(resets, 0, 'incompatible BR map does not reach resetGame');
  assert.equal(state.loadingMatchRejected, true);
  assert.match(error, /Qayen, Island, or Alcatraz/);
});

test('L1-3: TDM, S&D, and BR match states progress cleanly from spawn/score to completion', () => {
  const tdm = new TeamMatchState('tdm');
  tdm.reset('tdm');
  tdm.phase = 'live';
  for (let i = 0; i < TDM.scoreLimit; i++) tdm.addKill('ally');
  assert.equal(tdm.over, 'ally');
  assert.equal(tdm.phase, 'over');
  assert.equal(tdm.score.ally, TDM.scoreLimit);

  const snd = new SearchDestroyState();
  snd.reset();
  for (let i = 0; i < SND.toWin; i++) {
    snd.endRound(snd.playerSide, 'elim');
    if (snd.over) break;
    snd.startRound();
  }
  const ev = snd.update(SND.roundEnd + 0.1, { att: 1, def: 1 });
  assert.equal(snd.over, 'ally');
  assert.equal(snd.phase, 'over');
  assert.equal(ev.includes('match'), true);

  const br = new BrMatchState();
  br.reset([
    { id: 'player', name: 'You', team: 'alpha' },
    { id: 'b1', name: 'B1', team: 'bravo' },
  ], { squad: false });
  br.eliminate('b1', 'player');
  assert.equal(br.over, true);
  assert.equal(br.wonBy('player'), true);
  assert.equal(br.actors.get('player').place, 1);
});

test('L1-4: LAN host rejects guest-authorized healing and rematch resets dead peer health/alive', async () => {
  const peer = { id: 'p1', joined: true, name: 'guest', playerId: 'g1', spawnSlot: 1, lastHealAt: -9 };
  const remoteState = { id: 'g1', name: 'guest', x: 0, y: 1.7, z: 0, yaw: 0, pitch: 0, health: 40, alive: true };
  const hCtx = {
    lanPeers: new Map([['p1', peer]]),
    remotePlayerStates: new Map([['p1', remoteState]]),
    lanMatchStarted: true,
    enemyMgr: { elapsed: 5, enemies: [] },
    player: { maxHealth: 100 },
    remoteDamage: false,
    renderLanPlayers() {},
  };

  await processHostLanMessage('p1', { type: 'heal', amount: 25 }, hCtx);
  assert.equal(remoteState.health, 40, 'guest cannot grant health');
  hCtx.enemyMgr.elapsed = 5.4;
  await processHostLanMessage('p1', { type: 'heal', amount: 25 }, hCtx);
  assert.equal(remoteState.health, 40, 'rapid heal within 1.5s rejected');
  hCtx.enemyMgr.elapsed = 7.0;
  await processHostLanMessage('p1', { type: 'heal', amount: 25 }, hCtx);
  assert.equal(remoteState.health, 40, 'waiting cannot authorize a heal');

  // Rematch via startLanMatch restores dead peers and clears pause screen.
  remoteState.alive = false;
  remoteState.health = 0;
  const pauseScreen = { style: { display: 'flex' } };
  const lanScreen = { style: { display: 'flex' } };
  const state = {
    lanRole: 'host', activeMode: 'zombie', lanMatchStarted: false, localShotCount: 19,
    loadingMatchPrepared: false, retryMatchReward: null, localLanId: 'host', localPlayerName: 'host',
    localSpawnSlot: 0, selectedLanMode: 'zombie', remoteDamage: false, currentMapId: 'yard',
    running: false, gameOver: false,
  };
  const noopEl = { textContent: '', hidden: false, disabled: false, style: { display: 'none' }, classList: { toggle() {}, remove() {} }, replaceChildren() {}, append() {}, focus() {} };
  const glue = createLanGlue({
    THREE: { MathUtils: { clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)) }, Vector3: class {} },
    document: { body: noopEl, createElement: () => ({ ...noopEl }), getElementById: () => noopEl },
    location: { href: 'https://game.test/', replace() {} },
    window: { setTimeout },
    sessionStore: null,
    preferenceStorage: null,
    MAPS: [{ id: 'yard', name: 'Yard' }],
    DEFAULT_PORT: 24180,
    world: { bounds: 30, colliders: [], playerSpawn: { clone: () => ({ x: 0, y: 1.7, z: 0 }) } },
    worldMaxY: 24,
    player: { maxHealth: 100, reset() {} },
    weapon: { current: { id: 'rifle' } },
    input: {},
    enemyMgr: { networkClient: false, enemies: [] },
    networkPlayers: { clear() {} },
    lanTransport: { available: false, listen: () => Promise.resolve() },
    soundEffects: { unlock: () => Promise.resolve() },
    canRender: () => true,
    recoverDailyProgress: () => true,
    resolveCircleBoxes: (x, z) => [x, z],
    resetGame() {}, enterGame() {}, requestGamePointerLock() {}, updateHud() {},
    clearInput() {}, showMainMenu() {}, showError() {}, endGame() {},
    getPostMatch: () => null, isTouchDevice: true,
    lanPeers: hCtx.lanPeers, remotePlayerStates: hCtx.remotePlayerStates, state,
    dom: {
      startScreen: noopEl, lanScreen, lanStatus: noopEl, lanHostSetup: noopEl, lanJoinSetup: noopEl,
      lanAddressValue: noopEl, lanHostInput: noopEl, lanPlayerList: noopEl, lanStartMatchButton: noopEl,
      pauseScreen, overScreen: noopEl, errorEl: noopEl,
    },
    helpers: {
      parseLanQrPayload: () => null, takePendingLanRejoin: () => null, lanLobbyReloadUrl: (u) => u,
      createLanUiController: () => ({ updateHostQr() {}, refreshPreflight: () => Promise.resolve(), stopScanner() {} }),
      runRelayLobbyAction: () => Promise.resolve(), oneShotLanRejoin: null,
    },
  });
  glue.startLanMatch('zombie');
  assert.equal(hCtx.remotePlayerStates.size, 0, 'stale actors cannot be targeted before a new pose');
  hCtx.makePlayerState = () => ({ ...remoteState });
  await processHostLanMessage('p1', {type:'player', state:remoteState}, hCtx);
  const revived = hCtx.remotePlayerStates.get('p1');
  assert.equal(revived.alive, true, 'rematch revives dead remote player');
  assert.equal(revived.health, 100, 'rematch restores full remote health');
  assert.equal(state.localShotCount, 0);
  assert.equal(pauseScreen.style.display, 'none');
});

test('L1-5: paused LAN client cleanly accepts host end-match and reward settlement is idempotent', () => {
  let ended = 0;
  const pauseScreen = { style: { display: 'flex' } };
  const cCtx = {
    lanMatchStarted: true,
    running: false,
    gameOver: false,
    pauseScreen,
    overScreen: { style: { display: 'none' } },
    postMatch: { close() {} },
    endGame: () => { ended++; cCtx.gameOver = true; },
  };
  processClientLanMessage({ type: 'end' }, cCtx);
  assert.equal(ended, 1, 'paused client processes host end message');
  assert.equal(pauseScreen.style.display, 'none');
  processClientLanMessage({ type: 'end' }, cCtx);
  assert.equal(ended, 1, 'duplicate end message does not re-trigger endGame');

  // Reward idempotency across duplicate settlement / rematch retries.
  const store = new ProgressStore(memoryStorage());
  const baseCoins = new Wallet(store).coins;
  const journal = new DailyJournal(store);
  const summary = { mode: 'tdm', kills: 12, points: 900, wave: 0, bestStreak: 4, headshots: 3, result: 'win', teamBonus: 120, lanRole: null };
  const first = settleMatch(store, 'match-l1-idemp-1', summary, journal);
  const second = settleMatch(store, 'match-l1-idemp-1', summary, journal);
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  const wallet = new Wallet(store);
  assert.equal(wallet.coins, baseCoins + first.value.coins, 'duplicate matchId never double-pays coins');
});
