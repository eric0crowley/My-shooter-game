import test from 'node:test';
import assert from 'node:assert/strict';

import { installDevConsoleLoggers, computePerfBreakdown } from '../src/core/PerfBreakdown.js';
import { buildPerfContext, createPerfTelemetry } from '../src/core/PerfTelemetry.js';
import { createPreferencesController } from '../src/ui/PreferencesBinder.js';
import { createEmoteController } from '../src/player/EmoteController.js';
import { createMapVoteController } from '../src/ui/MapVoteController.js';
import { createZombiePerkController } from '../src/modes/ZombiePerks.js';

function fakeElement(id = '') {
  const listeners = new Map();
  return {
    id,
    hidden: false,
    disabled: false,
    checked: false,
    value: '',
    textContent: '',
    dataset: {},
    style: {},
    classList: {
      set: new Set(),
      toggle(cls, force) {
        if (force === undefined) {
          if (this.set.has(cls)) this.set.delete(cls);
          else this.set.add(cls);
        } else if (force) this.set.add(cls);
        else this.set.delete(cls);
      },
      contains(cls) { return this.set.has(cls); },
    },
    children: [],
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    closest() { return { style: {} }; },
    querySelector(sel) {
      if (sel === '.perk-cards') return this._cards || (this._cards = fakeElement('cards'));
      if (sel === '.perk-timer') return this._timer || (this._timer = fakeElement('timer'));
      if (sel === '.vote-count') return this._count || (this._count = fakeElement('count'));
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async dispatch(type, ev = {}) {
      for (const fn of listeners.get(type) || []) await fn({ preventDefault() {}, stopPropagation() {}, ...ev });
    },
  };
}

test('F1 PerfBreakdown captures perfdebug errors and summarizes visible meshes', () => {
  const listeners = {};
  const consoleObj = { error: () => {}, warn: () => {} };
  const debugErrors = installDevConsoleLoggers({
    search: '?perfdebug',
    addEventListener: (ev, fn) => { listeners[ev] = fn; },
    consoleObj,
  });
  consoleObj.warn('test-warning');
  listeners.error?.({ message: 'boom' });
  assert.equal(debugErrors.length, 2);

  const mesh = {
    isMesh: true,
    isInstancedMesh: true,
    count: 10,
    name: 'grass',
    geometry: { index: { count: 18 }, groups: [] },
    material: {},
    parent: null,
  };
  const scene = {
    traverseVisible(fn) { fn(mesh); },
  };
  mesh.parent = scene;
  const out = computePerfBreakdown({
    scene,
    camera: { position: { x: 0, y: 0, z: 0 } },
    enemyMgr: { enemies: [{ alive: true, group: { visible: true, position: { distanceTo: () => 5 } } }] },
    debugErrors,
  });
  assert.match(out, /errors 2: W test-warning \| boom/);
  assert.match(out, /bots 5m:none/);
  assert.match(out, /grass: 0k\/1/);
});

test('F1 PerfTelemetry handles clipboard success and hold fallback cleanly', async () => {
  const perfStats = fakeElement('perf-stats');
  let now = 1000;
  const telemetry = createPerfTelemetry({
    perfStats,
    perfReport: { text: (ctx) => `${ctx.mode}:${ctx.tier}:${ctx.calls}` },
    getContext: () => buildPerfContext({
      modeName: 'تمرین',
      aliveBots: 4,
      tier: 'medium',
      renderer: { info: { render: { calls: 22, triangles: 9000 } }, getPixelRatio: () => 1.5 },
      gpu: { renderer: 'TestGPU' },
      win: { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 2, navigator: { hardwareConcurrency: 8 } },
    }),
    nowFn: () => now,
  });

  const copied = await telemetry.onCopyClick(async () => {});
  assert.equal(copied, true);
  assert.equal(perfStats.dataset.copied, '1');
  assert.equal(telemetry.isHeld(now), false);

  const failed = await telemetry.onCopyClick(async () => { throw new Error('denied'); });
  assert.equal(failed, false);
  assert.equal(perfStats.dataset.copied, '0');
  assert.equal(perfStats.textContent, 'تمرین:medium:22');
  assert.equal(telemetry.isHeld(now + 5000), true);
  assert.equal(telemetry.isHeld(now + 13000), false);
});

test('F1 PreferencesBinder syncs FOV, palette, and touch scale preferences', async () => {
  const ids = new Map();
  for (const id of [
    'look-sensitivity', 'sensitivity-value', 'reduce-motion', 'show-stats', 'show-radar',
    'graphics-quality', 'fps-cap', 'dynamic-resolution', 'touch-scale', 'touch-scale-value',
    'ads-sensitivity', 'ads-sensitivity-value', 'fov-setting', 'fov-value', 'colorblind-mode',
    'lang-select', 'aim-assist', 'fire-mode', 'gyro-mode', 'gyro-sensitivity', 'gyro-sensitivity-value',
    'graphics-detected',
  ]) ids.set(id, fakeElement(id));
  const doc = {
    body: { dataset: {}, classList: fakeElement('body').classList },
    documentElement: { style: { vars: {}, setProperty(k, v) { this.vars[k] = v; } } },
    getElementById: (id) => ids.get(id) || null,
  };
  const prefs = {
    adsSensitivity: 0.7, fov: 85, colorblind: 'off', lang: 'fa', aimAssist: true, fireMode: 'manual',
    gyro: 'off', gyroSensitivity: 1, lookSensitivity: 1, reduceMotion: false, showStats: false,
    showRadar: true, graphics: 'auto', fpsCap: 60, dynamicResolution: true, touchScale: 1,
  };
  let saved = 0, hudApplied = 0;
  const weapon = { baseFov: 60, aimBlend: 0 };
  const camera = { aspect: 1.6, fov: 60, updateProjectionMatrix() {} };
  const radar = { enemyColor: '', allyColor: '' };
  const ctl = createPreferencesController({
    document: doc,
    preferences: prefs,
    storage: {},
    saveSettings: () => { saved++; },
    PALETTES: { off: { enemy: '#f00', ally: '#0f0', kill: '#ff0' }, deutan: { enemy: '#111', ally: '#222', kill: '#333' } },
    applyAccessibility: () => {},
    bindAccessibilityControls: () => () => {},
    bindMutatorControls: () => () => {},
    numberFa: { format: (n) => String(n) },
    weapon,
    camera,
    worldVerticalFov: (a, fov) => fov * 0.8,
    getRadar: () => radar,
    syncGyroListener: () => {},
    getGraphicsTier: () => 'high',
    applyHudLayout: () => { hudApplied++; },
  });

  ctl.applyFov();
  assert.equal(camera.fov, 68);
  ctl.applyPalette();
  assert.equal(radar.enemyColor, '#f00');

  ids.get('fov-setting').value = '90';
  await ids.get('fov-setting').dispatch('input');
  assert.equal(prefs.fov, 90);
  assert.equal(camera.fov, 72);

  ctl.onTouchScaleInput('125');
  assert.equal(prefs.touchScale, 1.25);
  assert.equal(hudApplied, 1);
  assert.ok(saved >= 2);
});

test('F1 EmoteController toggles panel, switches FPP->TPP for emote, and returns to FPP', async () => {
  const btn = fakeElement('emote-btn');
  const panel = fakeElement('emote-panel');
  panel.style.display = 'none';
  const doc = {
    getElementById: (id) => (id === 'emote-btn' ? btn : id === 'emote-panel' ? panel : null),
    createElement: (tag) => fakeElement(tag),
    pointerLockElement: null,
  };
  let viewMode = 'fpp';
  const emoted = [];
  const ctl = {
    emoting: false,
    actor: { puppet: { has: () => true, locked: false }, puppetReady: Promise.resolve({ has: () => true }) },
    emote(clip, opts) { emoted.push({ clip, opts }); this.emoting = true; },
  };
  const emote = createEmoteController({
    document: doc,
    getOperatorSkin: () => ({ item: { rig: 'own', emotes: [{ id: 'salute', name: 'سلام', clip: 'salute', kind: 'emote' }] } }),
    getSkinId: () => 'immortal',
    loadOwnRigPack: async () => ({}),
    assetUrl: (u) => u,
    isRunning: () => true,
    isPlayerAlive: () => true,
    getViewMode: () => viewMode,
    setViewMode: (m) => { viewMode = m; },
    ensurePlayerBody: () => {},
    getPlayerBodyCtl: () => ctl,
  });

  emote.refreshEmoteButton();
  assert.equal(btn.hidden, false);
  emote.toggleEmotePanel();
  assert.equal(emote.isPanelOpen(), true);
  await emote.playMatchEmote({ id: 'salute', clip: 'salute', kind: 'emote' });
  assert.equal(viewMode, 'tpp');
  assert.equal(emote.isPanelOpen(), false);
  assert.equal(emoted.length, 1);

  ctl.emoting = false;
  emote.syncReturnToFpp();
  assert.equal(viewMode, 'fpp');
});

test('F1 MapVoteController builds vote cards, resolves winner, and cleans up on stopVote', () => {
  const mapVoteEl = fakeElement('map-vote');
  const voteOptionsEl = fakeElement('vote-options');
  const voteTimerEl = fakeElement('vote-timer');
  const restartBtn = fakeElement('restart-btn');
  const doc = {
    getElementById: (id) => ({ 'map-vote': mapVoteEl, 'vote-options': voteOptionsEl, 'vote-timer': voteTimerEl, 'restart-btn': restartBtn })[id] || null,
    createElement: (tag) => fakeElement(tag),
  };
  let tick = null;
  const mv = createMapVoteController({
    document: doc,
    MAPS: [{ id: 'island', name: 'جزیره', en: 'Island' }, { id: 'qayen', name: 'قاین', en: 'Qayen' }],
    VOTE_SECONDS: 2,
    VOTE_MODES: { tdm: 'تیمی', br: 'بتل رویال' },
    VOTE_MODES_EN: { tdm: 'TDM', br: 'BR' },
    mapPreview: () => ({}),
    drawMapPreview: () => {},
    getVoteOptions: () => [{ map: 'island', mode: 'br' }, { map: 'qayen', mode: 'tdm' }],
    tallyVotes: (_opts, choice) => ({ winner: choice >= 0 ? choice : 0, counts: [4, 2] }),
    isTeamMode: (m) => m === 'tdm',
    numberFa: { format: (n) => String(n) },
    soundEffects: { tone() {} },
    getLang: () => 'en',
    getLanRole: () => null,
    getActiveMode: () => 'br',
    setIntervalFn: (fn) => { tick = fn; return 42; },
    clearIntervalFn: () => { tick = null; },
  });

  const started = mv.startVote();
  assert.equal(started.cards.length, 2);
  assert.equal(restartBtn.textContent, "Play vote winner");
  assert.equal(mapVoteEl.hidden, false);
  started.cards[1].dispatch('click');
  tick();
  tick();
  assert.equal(mv.resolveVote().winner, 1);
  assert.match(restartBtn.textContent, /Next match: Qayen — TDM/);
  assert.equal(mv.stopVote(), null);
  assert.equal(mapVoteEl.hidden, true);
  assert.equal(restartBtn.textContent, 'Play again');
});

test('C29 practice results skip the map vote and keep a plain replay CTA', () => {
  const mapVoteEl = fakeElement('map-vote');
  const restartBtn = fakeElement('restart-btn');
  const doc = {
    getElementById: (id) => ({ 'map-vote': mapVoteEl, 'restart-btn': restartBtn })[id] || null,
    createElement: (tag) => fakeElement(tag),
  };
  const mv = createMapVoteController({
    document: doc,
    MAPS: [{ id: 'yard', name: 'میدان تیر', en: 'Training Yard' }],
    VOTE_SECONDS: 12,
    VOTE_MODES: { training: 'تمرین' },
    VOTE_MODES_EN: { training: 'Bot training' },
    mapPreview: () => ({}), drawMapPreview: () => {},
    getVoteOptions: () => [{ map: 'yard', mode: 'training' }],
    tallyVotes: () => ({ winner: 0, counts: [1] }),
    isTeamMode: () => false,
    numberFa: { format: (n) => String(n) },
    soundEffects: { tone() {} },
    getLang: () => 'fa',
    getLanRole: () => null,
    getActiveMode: () => 'training',
  });
  assert.equal(mv.startVote(), null, 'no vote panel for practice');
  assert.equal(mapVoteEl.hidden, true);
  assert.equal(restartBtn.textContent, 'شروع دوباره');
});

test('F1 ZombiePerks manages skill cards, perk rolls, timer auto-pick, and reset', () => {
  const perkPicker = fakeElement('perk-picker');
  perkPicker.hidden = true;
  const player = { maxHealth: 100, health: 80 };
  const weapon = { reloadSpeed: 1, damageMul: 1 };
  const banners = [];
  const zp = createZombiePerkController({
    perkPicker,
    REGEN: { zombie: { delay: 6, rate: 8 }, training: { delay: 4, rate: 10 } },
    perkModifiers: (owned) => ({
      maxHealthBonus: (owned.hp || 0) * 25,
      speedMul: owned.spd ? 1.2 : 1,
      reloadSpeed: 1,
      damageMul: owned.dmg ? 1.15 : 1,
      regenDelayCut: owned.regen ? 2 : 0,
      killHeal: owned.vamp ? 10 : 0,
    }),
    rollPerks: () => [{ id: 'hp', name: 'جان بیشتر', text: '+۲۵' }],
    renderPerkChoices: () => {},
    getActiveMode: () => 'zombie',
    player,
    weapon,
    combatFeed: { showBanner: (n, t) => banners.push([n, t]) },
    soundEffects: { tone() {} },
    numberFa: { format: (n) => String(n) },
    updateHud: () => {},
  });

  zp.grantSkillPerks({ vamp: 1, regen: 1 });
  assert.equal(zp.getKillHeal(), 10);
  assert.equal(zp.regenConfig().delay, 4);

  zp.offerPerks();
  assert.equal(zp.isOpen(), true);
  zp.updatePerkPicker(13);
  assert.equal(zp.isOpen(), false);
  assert.equal(player.maxHealth, 125);
  assert.equal(banners.length, 1);

  zp.resetPerks();
  assert.equal(player.maxHealth, 100);
  assert.equal(zp.getKillHeal(), 0);
});
