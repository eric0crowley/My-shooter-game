import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOADING_MIN_MS } from '../src/ui/LoadingTips.js';
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('C16 neither boot nor match has a mandatory tip-reading duration', () => {
  assert.equal(LOADING_MIN_MS.boot, 0); assert.equal(LOADING_MIN_MS.match, 0);
});
test('C16 pending/autostart matches do not depend on cosmetic loading duration', () => {
  assert.doesNotMatch(main, /Math\.max\(2500, loadingMinMs/);
  assert.doesNotMatch(main, /autodelay'\) \|\| 4000/);
});
test('C16 a timeout never unconditionally hides an unready loading screen', () => {
  assert.doesNotMatch(main, /setTimeout\(hideLoadingScreen/);
  assert.doesNotMatch(main, /Math\.max\(1600, loadingMinMs\)/);
});

import { LoadingReadiness } from '../src/core/LoadingReadiness.js';
import { skipLoadingTips } from '../src/ui/LoadingTips.js';
test('C16 resources must complete in any order; running alone cannot dismiss', () => {
  const g = new LoadingReadiness(['runtime', 'world', 'menu']);
  assert.equal(g.canDismiss({ running: true }), false);
  g.complete('world'); g.complete('runtime'); assert.equal(g.ready, false);
  g.complete('menu'); assert.equal(g.ready, true);
  assert.equal(g.canDismiss({ matchExpected: true }), false);
  assert.equal(g.canDismiss({ matchExpected: true, running: true }), true);
  assert.equal(g.canDismiss(), true); g.complete('menu'); assert.equal(g.ready, true);
});
test('C16 essential failure remains pending; explicit optional fallback may complete', () => {
  const g = new LoadingReadiness(['world']);
  g.fail('world', new Error('offline')); assert.equal(g.ready, false);
  assert.equal(g.failures.size, 1);
  g.fail('world', new Error('optional texture'), { fallbackReady: true });
  assert.equal(g.ready, true);
});
test('C16 skip tips only hides cards; it cannot remove screen or complete readiness', () => {
  const cards = {}, button = {}, g = new LoadingReadiness();
  const root = { querySelector: s => s === '.loading-cards' ? cards : button };
  assert.equal(skipLoadingTips({ getElementById: () => root }), true);
  assert.equal(cards.hidden, true); assert.equal(button.hidden, true);
  assert.equal(g.ready, false); assert.equal(skipLoadingTips(null), false);
});
test('C16 prepared desktop match exposes Resume even before pointer lock is granted', () => {
  const g = new LoadingReadiness(['world']);
  assert.equal(g.canDismiss({ matchExpected: true, matchPrepared: true }), false);
  g.complete('world');
  assert.equal(g.canDismiss({ matchExpected: true, matchPrepared: true }), true);
  const lifecycle = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');
  const startFlow = lifecycle.slice(lifecycle.indexOf('function startGame('), lifecycle.indexOf('function returnToMenu('));
  assert.match(startFlow, /resetGame\(state\.activeMode\);\s+state\.loadingMatchPrepared = true/);
  assert.match(startFlow, /pauseScreen\.style\.display = 'flex';\s+if \(requestPointer\) requestGamePointerLock\(\)/);
  assert.match(main, /startGame\(mode, \{ requestPointer: false \}\)/); // startGame must validate the requested mode before normalization
});
