import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveBackAction, installBackHandler } from '../src/ui/BackHandler.js';
import { EN } from '../src/core/I18n.js';

const root = fileURLToPath(new URL('..', import.meta.url));

test('Android back handler resolves modals, pause, menu tabs, and root exit in priority order', () => {
  assert.equal(resolveBackAction({ playerCardOpen: true, running: true }), 'close-player-card');
  assert.equal(resolveBackAction({ bigMapOpen: true, running: true }), 'close-big-map');
  assert.equal(resolveBackAction({ hudEditorOpen: true }), 'close-hud-editor');
  assert.equal(resolveBackAction({ emotePanelOpen: true, running: true }), 'close-emote-panel');
  assert.equal(resolveBackAction({ crateOddsOpen: true }), 'close-crate-odds');
  assert.equal(resolveBackAction({ lanOpen: true }), 'leave-lan');
  assert.equal(resolveBackAction({ running: true, gameOver: false }), 'pause');
  assert.equal(resolveBackAction({ pauseOpen: true }), 'resume');
  assert.equal(resolveBackAction({ gameOverOpen: true }), 'return-menu');
  assert.equal(resolveBackAction({ menuOpen: true, menuTab: 'settings' }), 'menu-play-tab');
  assert.equal(resolveBackAction({ menuOpen: true, menuTab: 'play' }), 'exit');

  let called = null;
  const handle = installBackHandler({
    getState: () => ({ running: true, gameOver: false }),
    handlers: { pause: () => { called = 'pause'; } },
  });
  assert.equal(handle(), true);
  assert.equal(called, 'pause');

  const exitHandle = installBackHandler({ getState: () => ({ menuOpen: true, menuTab: 'play' }), handlers: {} });
  assert.equal(exitHandle(), false);
});

test('v1.9.31 I18n EN includes Battle Royale, FFA, Hardpoint, match options, and pause restart', () => {
  const selectors = new Set(EN.map(([sel]) => sel));
  for (const required of [
    '#start-br-btn strong',
    '#start-ffa-btn strong',
    '#start-hp-btn strong',
    '#br-squad + span strong',
    '#stylized-zombies + span strong',
    '#lightweight-bots + span strong',
    '#pause-restart-btn',
  ]) {
    assert.ok(selectors.has(required), `EN missing ${required}`);
  }
  const html = readFileSync(root + 'index.html', 'utf8');
  assert.match(html, /id="pause-restart-btn"/);
  const java = readFileSync(root + 'android/app/src/main/java/com/rageoffight/game/MainActivity.java', 'utf8');
  assert.match(java, /OnBackPressedCallback/);
  assert.match(java, /__rofHandleBack/);
});
