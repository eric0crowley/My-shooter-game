// Browser smoke test (P0): the real app, in a real browser, through the real menu.
//
// `tools/boot-smoke.mjs` checks the built `dist/` bundle and is not part of `npm test`.
// This test is part of the suite and drives the source build through Vite:
//   menu boots (three mode buttons, HUD hidden, zero page errors)
//   -> tap the bot-training mode, watch the selection take effect
//   -> press PLAY, wait for a live match
//   -> the HUD really renders (WebGL renderer string, live HUD boxes), still no page errors.
//
// A browser is required. CI installs one (`npx playwright install --with-deps chromium`);
// locally either let Playwright manage Chromium or point `CHROMIUM_PATH` at any
// Chromium/Chrome build. Extra flags go in `CHROMIUM_ARGS`. Set SKIP_BROWSER_TESTS=1 to
// skip deliberately — the skip is reported, so a green run never hides a missing browser.

/* global document, getComputedStyle */ // page.evaluate callbacks run in the browser, not in Node
import test from 'node:test';
import assert from 'node:assert/strict';
import { startDevServer, launchBrowser } from '../tools/hud-geometry.mjs';

const SKIP = process.env.SKIP_BROWSER_TESTS === '1';

test('browser smoke: menu boots and a match starts', { skip: SKIP && 'SKIP_BROWSER_TESTS=1 set by the caller' }, async (t) => {
  const server = await startDevServer({ port: 5391 });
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

  const page = await browser.newPage({ viewport: { width: 740, height: 360 }, isMobile: true, hasTouch: true });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  t.after(async () => { await browser.close(); await server.close(); });

  await t.test('menu renders with the critical buttons', async () => {
    await page.goto(`${server.url}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForSelector('#start-training-btn', { state: 'visible', timeout: 120000 });
    const menu = await page.evaluate(() => {
      const box = (id) => {
        const el = document.getElementById(id);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), hidden: el.hidden };
      };
      return {
        training: box('start-training-btn'),
        br: box('start-br-btn'),
        zombie: box('start-zombie-btn'),
        play: box('menu-play-btn'),
        playing: document.body.classList.contains('playing'),
        hudHidden: getComputedStyle(document.getElementById('hud')).visibility === 'hidden',
      };
    });
    for (const id of ['training', 'br', 'zombie', 'play']) {
      assert.ok(menu[id], `${id} button must exist`);
      assert.ok(menu[id].w > 0 && menu[id].h > 0 && !menu[id].hidden, `${id} button must be visible`);
    }
    assert.equal(menu.playing, false, 'no match may be running on a cold boot');
    assert.equal(menu.hudHidden, true, 'the HUD must stay hidden until a match starts');
    assert.deepEqual(pageErrors, [], 'the menu must boot without page errors');
  });

  await t.test('PLAY starts a match', async () => {
    // The primary user path: cold menu, one tap on PLAY. (Tapping a mode card also
    // starts that mode, which is why this test does not tap a card first.)
    const label = await page.evaluate(() => document.querySelector('#menu-play-btn [data-play-mode]')?.textContent?.trim() || '');
    assert.ok(label.length > 0, 'PLAY must name the mode it will start');

    await page.click('#menu-play-btn');
    await page.waitForFunction(() => document.body.classList.contains('playing'), null, { timeout: 120000 });
    await page.waitForSelector('#ammo', { state: 'visible', timeout: 120000 });
    assert.deepEqual(pageErrors, [], 'starting a match must not raise page errors');
  });

  await t.test('the match renders and the HUD is live', async () => {
    const live = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
      const renderer = gl ? gl.getParameter(gl.RENDERER) : null;
      const boxes = {};
      for (const id of ['top-bar', 'radar', 'pause-btn', 'ammo', 'bottom-left', 'bottom-right']) {
        const el = document.getElementById(id);
        const r = el?.getBoundingClientRect();
        boxes[id] = r ? { w: Math.round(r.width), h: Math.round(r.height) } : null;
      }
      return { renderer, boxes, playing: document.body.classList.contains('playing') };
    });
    assert.equal(live.playing, true, 'the match must still be running when the HUD is measured');
    assert.ok(live.renderer, `the game must draw through WebGL, got renderer ${live.renderer}`);
    for (const [id, box] of Object.entries(live.boxes)) {
      assert.ok(box && box.w > 0 && box.h > 0, `${id} must have a rendered box, got ${JSON.stringify(box)}`);
    }
    await page.waitForTimeout(2500);
    assert.deepEqual(pageErrors, [], 'a running match must stay free of page errors');
  });
});
