import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BOOT_SENTINEL_KEY,
  BOOT_QUARANTINE_KEY,
  SAFE_MAP_ID,
  armBootSentinel,
  advanceBootSentinel,
  clearBootSentinel,
  readBootSentinel,
  readBootQuarantine,
  evaluateBootRecovery,
  shouldClearBootSentinel,
  bootRecoveryMessage,
  bootstrapSafeBoot,
  recoverLoadingToSafeMenu,
  showSafeBootButton,
} from '../src/core/SafeBoot.js';
import { LoadingReadiness } from '../src/core/LoadingReadiness.js';

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

test('P0 4.1 SafeBoot: mid-load failure leaves sentinel armed and recovers once to range without loop', () => {
  const storage = makeStorage({ 'rof-map-v1': 'qayen' });
  const session = makeStorage({ 'rof-autostart': 'br', 'rof-session-map': 'qayen' });

  // Simulate previous boot dying during BR on Qayen (sentinel was never cleared).
  armBootSentinel(storage, { mapId: 'qayen', mode: 'br', phase: 'boot-start', now: 1000 });
  advanceBootSentinel(storage, 'world-built');
  assert.equal(readBootSentinel(storage)?.phase, 'world-built');

  const rec = evaluateBootRecovery({
    storage,
    sessionStore: session,
    href: 'https://game.local/?map=qayen&autostart=br&rof-start-once=br&touch=1',
  });

  assert.equal(rec.recovered, true);
  assert.equal(rec.mapId, SAFE_MAP_ID);
  assert.equal(rec.failedMapId, 'qayen');
  assert.equal(rec.failedMode, 'br');
  assert.equal(rec.failedPhase, 'world-built');
  assert.equal(storage.getItem('rof-map-v1'), 'range');
  assert.equal(session.getItem('rof-autostart'), null);
  assert.equal(session.getItem('rof-session-map'), null);
  assert.equal(readBootSentinel(storage), null, 'sentinel cleared one-shot');
  assert.equal(readBootQuarantine(storage)?.mapId, 'qayen');
  assert.ok(rec.cleanUrl && !rec.cleanUrl.includes('autostart=') && !rec.cleanUrl.includes('map=qayen') && rec.cleanUrl.includes('touch=1'));
  assert.match(bootRecoveryMessage(rec, 'fa'), /میدان تیر/);
  assert.match(bootRecoveryMessage(rec, 'en'), /Training Range/);

  // Subsequent normal boot does not loop back into recovery.
  const next = evaluateBootRecovery({ storage, sessionStore: session, href: rec.cleanUrl });
  assert.equal(next.recovered, false);
});

test('P0 4.1 SafeBoot: failure-injection cases never clear sentinel prematurely', () => {
  const readiness = new LoadingReadiness(['runtime', 'world', 'menu']);

  // 1) world.ready hangs (not ready)
  readiness.complete('runtime');
  readiness.complete('menu');
  assert.equal(readiness.ready, false);
  assert.equal(shouldClearBootSentinel({ readinessReady: readiness.ready, loadingDone: false, menuFrameRendered: true }), false);

  // Ready achieved for remaining checks
  readiness.complete('world');
  assert.equal(readiness.ready, true);

  // 2) matchPrepared === false (e.g. startGame aborted/blocked at 96%)
  assert.equal(shouldClearBootSentinel({
    readinessReady: true, loadingDone: true, loadingMatch: true, loadingMatchPrepared: false, firstWorldFramePending: true,
  }), false);

  // 3) Mid-load reload before firstWorldFramePending clears
  assert.equal(shouldClearBootSentinel({
    readinessReady: true, loadingDone: true, loadingMatch: true, loadingMatchPrepared: true, firstWorldFramePending: true,
  }), false);

  // 4) Runtime unhandled exception / buildMap throw
  assert.equal(shouldClearBootSentinel({
    readinessReady: true, loadingDone: true, loadingMatch: false, menuFrameRendered: true, fatalFailure: true,
  }), false);

  // 5) WebGL context loss during boot
  assert.equal(shouldClearBootSentinel({
    readinessReady: true, loadingDone: true, loadingMatch: false, menuFrameRendered: true, contextLost: true,
  }), false);

  // 6) Rejected match start
  assert.equal(shouldClearBootSentinel({
    readinessReady: true, loadingDone: true, loadingMatch: true, loadingMatchPrepared: false, loadingMatchRejected: true,
  }), false);

  // Healthy match checkpoint: readiness + loadingDone + matchPrepared + first world frame rendered
  assert.equal(shouldClearBootSentinel({
    readinessReady: true, loadingDone: true, loadingMatch: true, loadingMatchPrepared: true, firstWorldFramePending: false,
  }), true);

  // Healthy menu checkpoint: readiness + loadingDone + menu frame rendered
  assert.equal(shouldClearBootSentinel({
    readinessReady: true, loadingDone: true, loadingMatch: false, menuFrameRendered: true,
  }), true);
});

test('P0 4.1 SafeBoot: bootstrapSafeBoot safely handles blocked storage and replaces dirty URL', () => {
  const storage = makeStorage({
    [BOOT_SENTINEL_KEY]: JSON.stringify({ mapId: 'island', mode: 'br', phase: 'boot-start' }),
    'rof-map-v1': 'island',
  });
  const sessionStorage = makeStorage({ 'rof-autostart': 'br' });
  let replaced = null;
  const out = bootstrapSafeBoot({
    win: { localStorage: storage, sessionStorage },
    hist: { state: { a: 1 }, replaceState(_s, _t, u) { replaced = u; } },
    loc: { href: 'http://localhost:4173/?map=island&autostart=br' },
  });
  assert.equal(out.recovery.recovered, true);
  assert.equal(replaced, 'http://localhost:4173/');

  // Storage throwing must not crash boot.
  const throwingWin = {
    get localStorage() { throw new Error('blocked'); },
    get sessionStorage() { throw new Error('blocked'); },
  };
  const safeOut = bootstrapSafeBoot({ win: throwingWin, hist: null, loc: { href: 'http://localhost/' } });
  assert.equal(safeOut.recovery.recovered, false);
  assert.equal(clearBootSentinel(null), false);
});

test('P0 4.1 SafeBoot: hung world.ready and matchPrepared=false recover visibly to safe menu without manual reload', () => {
  const storage = makeStorage({ 'rof-map-v1': 'qayen' });
  const session = makeStorage({ 'rof-autostart': 'br', 'rof-session-map': 'qayen' });
  const readiness = new LoadingReadiness(['runtime', 'world', 'menu']);
  readiness.complete('runtime');
  readiness.complete('menu');
  // world.ready hangs -> still pending
  assert.equal(readiness.ready, false);

  let clicked = null;
  const btn = { hidden: true, textContent: '', dataset: {}, addEventListener(ev, fn) { if (ev === 'click') clicked = fn; } };
  const doc = { getElementById: (id) => (id === 'loading-safe-boot' ? btn : null) };
  let menuShown = false;
  let shownMsg = '';
  let replaced = null;

  const shown = showSafeBootButton(doc, 'fa', () => {
    recoverLoadingToSafeMenu({
      loadingReadiness: readiness,
      storage,
      sessionStore: session,
      hist: { state: null, replaceState(_s, _t, u) { replaced = u; } },
      loc: { href: 'https://game.local/?map=qayen&autostart=br' },
      mapId: 'qayen',
      mode: 'br',
      reason: 'loading-stalled',
      lang: 'fa',
      onRecovered: ({ message }) => { menuShown = true; shownMsg = message; },
    });
  });
  assert.equal(shown, true);
  assert.equal(btn.hidden, false);
  assert.equal(typeof clicked, 'function');

  // Re-binding does not duplicate listener
  showSafeBootButton(doc, 'en', () => {});
  assert.equal(btn.textContent, 'Return to Safe Menu');

  // Clicking Safe Menu recovers without manual reload
  clicked();
  assert.equal(readiness.ready, true, 'pending world key failed cleanly into fallbackReady');
  assert.equal(menuShown, true);
  assert.match(shownMsg, /میدان تیر/);
  assert.equal(storage.getItem('rof-map-v1'), 'range');
  assert.equal(session.getItem('rof-autostart'), null);
  assert.equal(replaced, 'https://game.local/');
  assert.equal(readBootSentinel(storage), null);

  // Subsequent boot does not trigger a recovery loop
  assert.equal(evaluateBootRecovery({ storage, sessionStore: session, href: replaced }).recovered, false);
});

test('P0 4.1 wiring in main.js keeps LoadingReadiness authentic and recovers stalled/rejected autostart to menu', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="loading-safe-boot"/);
  assert.match(main, /bootstrapSafeBoot\(/);
  assert.match(main, /armBootSentinel\(/);
  assert.match(frameLoop, /shouldClearBootSentinel\(/);
  assert.match(main, /recoverLoadingToSafeMenu\(/);
  assert.match(main, /showSafeBootButton\(/);
  assert.match(main, /if \(!loadingMatchRejected && !loadingMatchPrepared\) recoverToSafeMenu\('match-not-prepared'\);/);
  assert.match(main, /catch \(err\) \{ recoverToSafeMenu\('match-start-error', err\); \}/);
  assert.doesNotMatch(main, /setTimeout\(hideLoadingScreen/);
});
