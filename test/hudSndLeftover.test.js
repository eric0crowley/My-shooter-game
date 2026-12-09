// v1.8.1 — leftover S&D HUD in other modes.
// HUD.update() only called updateSnd() when the mode was NOT a team mode. Leaving S&D for a team
// match therefore kept the "bomb is yours" chip on, and the S&D panel could keep S&D-only state.
// These tests drive the real HUD class with a stub DOM (no jsdom in this repo).
import test from 'node:test';
import assert from 'node:assert/strict';

function stubEl(id) {
  const classes = new Set();
  const el = {
    id, style: {}, textContent: '', innerHTML: '', children: [], dataset: {},
    classList: {
      toggle(key, force) { const on = force === undefined ? !classes.has(key) : !!force; if (on) classes.add(key); else classes.delete(key); return on; },
      add(key) { classes.add(key); }, remove(key) { classes.delete(key); }, contains(key) { return classes.has(key); },
      get size() { return classes.size; },
    },
    _classes: classes,
    append() {}, remove() {},
  };
  const leaf = () => ({ style: {}, innerHTML: '', textContent: '', classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } });
  el.children = [leaf(), leaf()];
  return el;
}

function makeHud() {
  const els = new Map();
  globalThis.document = { getElementById: (id) => { if (!els.has(id)) els.set(id, stubEl(id)); return els.get(id); } };
  return import('../src/ui/HUD.js').then(({ HUD }) => ({ hud: new HUD(), el: (id) => els.get(id) || stubEl(id) }));
}

const player = { health: 100, maxHealth: 100 };
const weapon = { ammo: 30, maxAmmo: 30, reloading: false, name: 'M4A1' };

const sndStats = {
  mode: 'snd', kills: 0, online: false,
  snd: { round: 2, side: 'att', us: 1, them: 1, phase: 'planted', fuse: 32, site: 'A', timer: 0, carrier: true, allyAlive: 3, enemyAlive: 4, allyTotal: 4, enemyTotal: 4 },
};
const teamStats = {
  mode: 'tdm', kills: 4, online: false,
  team: { mode: 'tdm', us: 12, them: 9, timer: 240, phase: 'live', limit: 75, flags: [] },
};

test('leaving S&D for a team match clears the bomb-carrier chip', async () => {
  const { hud } = await makeHud();
  hud.update(player, weapon, sndStats);
  assert.ok(hud.sndChip.classList.contains('on'), 'chip is on while carrying the bomb');
  hud.update(player, weapon, teamStats);
  assert.equal(hud.sndChip.classList.contains('on'), false, 'the chip must not survive into TDM');
});

test('HUD toggles low-ammo, empty-ammo, and reloading state classes cleanly', async () => {
  const { hud, el } = await makeHud();
  const panel = el('bottom-right');
  const stats = { mode: 'training', kills: 0, online: false };

  hud.update(player, { ammo: 30, maxAmmo: 30, reloading: false, name: 'M4A1' }, stats);
  assert.equal(panel.classList.contains('low-ammo'), false);
  assert.equal(panel.classList.contains('empty-ammo'), false);
  assert.equal(panel.classList.contains('reloading'), false);

  hud.update(player, { ammo: 6, maxAmmo: 30, reloading: false, name: 'M4A1' }, stats);
  assert.equal(panel.classList.contains('low-ammo'), true);
  assert.equal(panel.classList.contains('empty-ammo'), false);

  hud.update(player, { ammo: 0, maxAmmo: 30, reloading: false, name: 'M4A1' }, stats);
  assert.equal(panel.classList.contains('low-ammo'), false);
  assert.equal(panel.classList.contains('empty-ammo'), true);

  hud.update(player, { ammo: 0, maxAmmo: 30, reloading: true, name: 'M4A1' }, stats);
  assert.equal(panel.classList.contains('reloading'), true);
  assert.equal(panel.classList.contains('empty-ammo'), false);
});

test('SoundEffects.lowAmmoTick triggers rising metallic clicks for last 3 rounds only', async () => {
  const { SoundEffects } = await import('../src/audio/SoundEffects.js');
  const sfx = new SoundEffects();
  const calls = [];
  sfx.tone = (freq, dur, type, vol, end) => calls.push({ freq, dur, type, vol, end });
  sfx.lowAmmoTick(4);
  sfx.lowAmmoTick(0);
  assert.equal(calls.length, 0);
  sfx.lowAmmoTick(3);
  sfx.lowAmmoTick(2);
  sfx.lowAmmoTick(1);
  assert.equal(calls.length, 3);
  assert.ok(calls[0].freq < calls[1].freq && calls[1].freq < calls[2].freq);
});

test('CombatFeedView.teammateDown renders mate-down alert row capped at 5 rows', async () => {
  const { CombatFeedView } = await import('../src/ui/CombatFeed.js');
  const feedRows = [];
  const makeNode = (tag) => {
    const node = {
      tagName: tag, className: '', textContent: '', children: [],
      classList: { add() {} },
      append(...args) { this.children.push(...args); },
      prepend(n) { feedRows.unshift(n); },
      get lastChild() { return feedRows[feedRows.length - 1]; },
      remove() { const i = feedRows.indexOf(this); if (i >= 0) feedRows.splice(i, 1); },
      replaceChildren() {},
    };
    return node;
  };
  const feedEl = makeNode('div');
  Object.defineProperty(feedEl, 'children', { get: () => feedRows });
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: (t) => makeNode(t), body: { querySelector: () => null } };
  try {
    const view = new CombatFeedView({ querySelector: (sel) => (sel === '#kill-feed' ? feedEl : null) });
    for (let i = 0; i < 6; i++) view.teammateDown(`P${i}`);
    assert.equal(feedRows.length, 5);
    assert.equal(feedRows[0].className, 'feed-row mate-down');
    assert.equal(feedRows[0].children[0].textContent, 'P5');
    assert.equal(feedRows[0].children[2].textContent, 'زمین خورد');
    view.clear();
  } finally {
    globalThis.document = prevDoc;
  }
});

test('leaving S&D for a team match keeps the shared score panel but drops S&D urgency', async () => {
  const { hud } = await makeHud();
  hud.update(player, weapon, sndStats);
  assert.ok(hud.sndPanel.classList.contains('planted'));
  hud.update(player, weapon, { ...sndStats, snd: { ...sndStats.snd, phase: 'live', timer: 8, carrier: false } });
  assert.ok(hud.sndPanel.classList.contains('urgent'), 'last S&D seconds are urgent');
  hud.update(player, weapon, teamStats);
  assert.equal(hud.sndPanel.style.display, 'flex', 'team modes reuse the score panel');
  assert.equal(hud.sndPanel.classList.contains('urgent'), false, 'S&D urgency must not leak into TDM');
  assert.equal(hud.sndPanel.classList.contains('planted'), false);
});

test('leaving S&D for practice or zombie hides the S&D panel and alive pips', async () => {
  const { hud } = await makeHud();
  hud.update(player, weapon, sndStats);
  hud.update(player, weapon, { mode: 'zombie', kills: 0, online: false, wave: 3, waveIntermission: 0, remainingCount: 7 });
  assert.equal(hud.sndPanel.style.display, 'none');
  assert.equal(hud.sndAlive.style.display, 'none');
  assert.equal(hud.sndChip.classList.contains('on'), false);
});

test('the bomb chip still turns off for a dead carrier inside S&D', async () => {
  const { hud } = await makeHud();
  hud.update(player, weapon, sndStats);
  assert.ok(hud.sndChip.classList.contains('on'));
  hud.update(player, weapon, { ...sndStats, snd: { ...sndStats.snd, carrier: false, phase: 'live', site: null } });
  assert.equal(hud.sndChip.classList.contains('on'), false);
});
