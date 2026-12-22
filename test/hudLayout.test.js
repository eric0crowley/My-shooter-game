// Portrait HUD layout regression test (PW-01).
//
// PW-01 was "the emote button covers the score bar in portrait" (42.89 x 34 px at
// 390x844). Measuring the boxes showed the same top strip had two more collisions —
// the FPP/TPP toggle clipped the bar at 360x800 and the bar's left end sat on the
// radar and on the pause button inside it — so this test pins the whole strip, not one
// button. It runs a real match in a real browser at the phone viewports the audit used
// (plus a small 320x568 and two landscape sizes) and asserts, from real
// `getBoundingClientRect`/`elementFromPoint` values:
//   * no forbidden pair of HUD boxes overlaps,
//   * every touch control is still hit-testable at its centre and near its edges,
//   * every touch control keeps a 44x44 CSS px target,
//   * nothing sits outside the viewport,
//   * the kill-streak button (hidden until a streak is ready) has a clear slot too.
//
// A browser is required, exactly as for the smoke test: CI installs Chromium, locally
// use Playwright's browser or CHROMIUM_PATH (+ CHROMIUM_ARGS). SKIP_BROWSER_TESTS=1
// skips on purpose and says so.

/* global document, getComputedStyle */ // page.evaluate callbacks run in the browser, not in Node
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FORBIDDEN_OVERLAPS, HUD_IDS, startDevServer, launchBrowser, openMatch, measureHud, analyse,
} from '../tools/hud-geometry.mjs';

const SKIP = process.env.SKIP_BROWSER_TESTS === '1';
const PORTRAIT = ['320x568', '360x800', '390x844', '412x915'];
const LANDSCAPE = ['640x360', '740x360', '844x390'];
const CONTROLS = ['view-toggle', 'emote-btn', 'pause-btn'];

test('portrait HUD: no collisions, every control stays tappable', { skip: SKIP && 'SKIP_BROWSER_TESTS=1 set by the caller' }, async (t) => {
  const server = await startDevServer({ port: 5392 });
  let browser;
  try {
    browser = await launchBrowser();
  } catch (error) {
    await server.close();
    assert.fail(`no usable browser: ${error.message}\n`
      + 'Install one with `npm run browser:install` (portable Chromium from the npm registry, no root needed), '
      + 'or `npx playwright install --with-deps chromium`, or point CHROMIUM_PATH at an existing Chromium build '
      + '(plus CHROMIUM_ARGS / CHROMIUM_LD_LIBRARY_PATH), or set SKIP_BROWSER_TESTS=1 to skip on purpose.');
  }
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  t.after(async () => { await browser.close(); await server.close(); });

  for (const spec of [...PORTRAIT, ...LANDSCAPE]) {
    const [width, height] = spec.split('x').map(Number);
    await t.test(`${spec}`, async () => {
      await page.setViewportSize({ width, height });
      await openMatch(page, server.url, { settleMs: 800 });
      const measured = await measureHud(page, HUD_IDS);
      const found = analyse(measured);

      assert.deepEqual(found.overlaps, [], `${spec}: HUD boxes must not overlap (${JSON.stringify(found.overlaps)})`);
      assert.deepEqual(found.hitMisses, [], `${spec}: every control must receive its own taps`);
      assert.deepEqual(found.tooSmall, [], `${spec}: touch targets must stay >= 44x44 CSS px`);

      for (const id of CONTROLS) {
        const box = measured.boxes[id];
        assert.ok(box, `${spec}: ${id} must be on screen`);
        assert.ok(box.x >= 0 && box.y >= 0 && box.right <= width && box.bottom <= height,
          `${spec}: ${id} must stay inside the viewport, got ${JSON.stringify(box)}`);
      }

      // The kill-streak button only appears when a streak is ready; reveal it here so its
      // slot is covered without touching gameplay.
      await page.evaluate(() => { const el = document.getElementById('streak-btn'); if (el) el.hidden = false; });
      await page.waitForTimeout(120);
      const withStreak = await measureHud(page, HUD_IDS);
      const streakBox = withStreak.boxes['streak-btn'];
      assert.ok(streakBox, `${spec}: streak-btn must be visible when revealed`);
      assert.ok(streakBox.w >= 44 && streakBox.h >= 44,
        `${spec}: streak-btn touch target must stay >= 44x44 CSS px, got ${streakBox.w}x${streakBox.h}`);
      assert.ok(streakBox.x >= 0 && streakBox.y >= 0 && streakBox.right <= width && streakBox.bottom <= height,
        `${spec}: streak-btn must stay inside the viewport, got ${JSON.stringify(streakBox)}`);
      await page.evaluate(() => { const el = document.getElementById('streak-btn'); if (el) el.hidden = true; });
      const streakIssues = analyse(withStreak).overlaps.filter((o) => o.a === 'streak-btn' || o.b === 'streak-btn');
      assert.deepEqual(streakIssues, [], `${spec}: the kill-streak button must not collide with the top strip (${JSON.stringify(streakIssues)})`);

      assert.deepEqual(pageErrors, [], `${spec}: the match must stay free of page errors`);
    });
  }

  await t.test('the pair PW-01 reported is covered explicitly', () => {
    assert.ok(FORBIDDEN_OVERLAPS.some(([a, b]) => (a === 'emote-btn' && b === 'top-bar') || (a === 'top-bar' && b === 'emote-btn')),
      'emote-button vs score-bar must stay in the forbidden list');
    assert.ok(FORBIDDEN_OVERLAPS.some(([a, b]) => (a === 'top-bar' && b === 'streak-btn') || (a === 'streak-btn' && b === 'top-bar')),
      'top-bar vs streak-btn (PW-01b) must stay in the forbidden list');
  });
});
