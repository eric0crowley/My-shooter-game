import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ProgressStore } from '../src/progression/ProgressStore.js';
import { settleMatch } from '../src/progression/MatchRewards.js';
import { Wallet, WALLET_KEY } from '../src/progression/Crates.js';
import { loadProfile } from '../src/progression/PlayerCard.js';
import { loadBest } from '../src/ui/CombatFeed.js';
import { createMatchLifecycle } from '../src/match/Lifecycle.js';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const lifecycleSrc = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');

function harness() {
  const data = new Map();
  const raw = {
    fail: false,
    getItem: k => data.get(k) ?? null,
    setItem(k, v) { if (this.fail) throw new Error('quota'); data.set(k, v); },
  };
  const store = new ProgressStore(raw);
  new Wallet(store);
  const elements = new Map();
  const el = () => ({ textContent: '', dataset: {}, style: {}, hidden: false, classList: { add() {}, remove() {}, toggle() {} } });
  const get = id => { if (!elements.has(id)) elements.set(id, el()); return elements.get(id); };
  const you = { name: 'You' };
  const state = {
    matchAudioEpoch: 0, gameOver: false, running: true, teamRespawn: 0, sndHold: false, ggRespawn: 0,
    activeMode: 'training', currentMatchId: 'match:vm', retryMatchReward: null, ffaRespawn: 0,
  };
  const published = [];
  const opticReticle = el();
  const rewardSavePanel = el();
  const { endGame } = createMatchLifecycle({
    state,
    deps: {
      opticReticle,
      document: { body: el(), getElementById: get },
      soundEffects: { death() {}, music() {} },
      getLanRole: () => null,
      getLanMatchStarted: () => false,
      clearInput() {},
      finalScore: el(), finalLabel: el(), finalWaveRow: el(), finalWave: el(),
      numberFa: { format: String },
      enemyMgr: { kills: 3, wave: 0 },
      flushPendingKills() {},
      scoreKeeper: { score: 300, headshots: 1, bestStreak: 2, died() {} },
      preferenceStorage: store,
      loadBest,
      settleMatch,
      teamMatchBonus: () => 0,
      isTeamMode: () => false,
      matchStats: { you, mvpRow: () => you, accuracy: () => 50, headshotRate: () => 10 },
      dailyJournal: { recover: () => ({ ok: true }) },
      rewardSavePanel,
      publishMatchReward(r) { published.push(r); },
      weaponXpSummary: () => '',
      preferences: { lang: 'en' },
      overScreen: el(),
      drawDaily() {},
      controls: { isLocked: false },
      startVote() {},
      postMatch: { available: false },
    },
  });
  return { state, endGame, opticReticle, rewardSavePanel, published, store, raw, get };
}

test('C20 real endGame commits once and publishes only committed rewards', () => {
  const { state, endGame, published, store } = harness();
  endGame(); endGame();
  assert.equal(published.length, 1); assert.equal(loadProfile(store).stats.matches, 1);
  assert.equal(state.gameOver, true); assert.equal(state.running, false);
});

test('C20 real endGame quota failure exposes retry, publishes no reward, and retry settles once', () => {
  const { state, endGame, rewardSavePanel, published, store, raw, get } = harness();
  const before = store.getItem(WALLET_KEY);
  raw.fail = true; endGame();
  assert.equal(published.length, 0); assert.equal(rewardSavePanel.hidden, false);
  assert.equal(store.getItem(WALLET_KEY), before); assert.match(get('final-coins').textContent, /Not saved/);
  assert.match(get('final-best').textContent, /Not saved/);
  raw.fail = false; state.retryMatchReward();
  assert.equal(published.length, 1); assert.equal(state.retryMatchReward, null);
  assert.equal(rewardSavePanel.hidden, true); assert.equal(loadProfile(store).stats.matches, 1);
});

test('C20 game wiring wraps storage and provides explicit retry/discard and unload warning', () => {
  assert.match(main, /preferenceStorage = new ProgressStore\(preferenceStorage\)/);
  assert.match(lifecycleSrc, /currentMatchId = createMatchId\(\)/);
  const fn = lifecycleSrc.slice(lifecycleSrc.indexOf('function endGame('));
  assert.doesNotMatch(fn, /wallet\.earn\(|playerCard\.record\(|wallet\.rewardMatch\(|updateWinStreak\(/);
  assert.match(main, /beforeunload/); assert.match(main, /reward-save-abandon/);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['reward-save-error', 'reward-save-retry', 'reward-save-abandon']) assert.ok(html.includes(`id="${id}"`));
});

test('C20 committed reward survives failure of the first result-screen UI effect', () => {
  const { endGame, opticReticle, store } = harness();
  opticReticle.classList.remove = () => { throw new Error('broken result UI'); };
  assert.throws(() => endGame(), /broken result UI/);
  assert.equal(loadProfile(store).stats.matches, 1);
  assert.equal(settleMatch(store, 'match:vm', {}).duplicate, true);
});