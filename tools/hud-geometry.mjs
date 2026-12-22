// HUD geometry harness — shared by the PW-01 probe tool and the layout regression test.
//
// It starts the real Vite dev server (no build step), opens a real match through the
// documented development flags, and measures the on-screen boxes of the HUD controls
// plus `elementFromPoint` routing. Everything it returns is a real browser measurement;
// nothing is inferred from CSS text.
//
// Browser resolution (in order):
//   1. `CHROMIUM_PATH` — an explicit Chromium/Chrome binary.
//   2. The portable build installed by `npm run browser:install` (tools/install-chromium.mjs),
//      which is what this sandbox uses because Playwright's download is blocked here.
//   3. Playwright's own Chromium (`npx playwright install chromium`), used by CI.
// Optional: `CHROMIUM_ARGS` / `CHROMIUM_LD_LIBRARY_PATH` — extra flags and loader path.

import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

/** IDs measured by default: the touch cluster plus the informational blocks it must not cover. */
export const HUD_IDS = [
  'top-bar',
  'emote-btn',
  'view-toggle',
  'pause-btn',
  'streak-btn',
  'radar',
  'kill-feed',
  'objective-hud',
  'snd-panel',
  'bottom-left',
  'bottom-right',
];

/** Pairs that must never overlap while a match is running. */
export const FORBIDDEN_OVERLAPS = [
  ['emote-btn', 'top-bar'],
  ['view-toggle', 'top-bar'],
  ['pause-btn', 'emote-btn'],
  ['pause-btn', 'view-toggle'],
  ['emote-btn', 'view-toggle'],
  ['emote-btn', 'radar'],
  ['view-toggle', 'radar'],
  ['pause-btn', 'radar'],
  ['emote-btn', 'streak-btn'],
  ['view-toggle', 'streak-btn'],
  ['top-bar', 'streak-btn'],
  ['emote-btn', 'snd-panel'],
  ['view-toggle', 'snd-panel'],
  ['pause-btn', 'snd-panel'],
  ['top-bar', 'snd-panel'],
];

/** @returns {Promise<{url: string, close: () => Promise<void>}>} */
export async function startDevServer({ port = 5391, root = new URL('..', import.meta.url).pathname } = {}) {
  const { createServer } = await import('vite');
  const server = await createServer({
    root,
    logLevel: 'error',
    server: { port, strictPort: false, host: '127.0.0.1', middlewareMode: false },
  });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0] || `http://127.0.0.1:${port}/`;
  return {
    url: url.replace(/\/$/, ''),
    close: async () => { await server.close(); },
  };
}

/** What `npm run browser:install` recorded, when it has been run on this machine. */
export function installedChromium() {
  const dir = process.env.CHROMIUM_DIR || path.join(tmpdir(), 'rof-chromium');
  try {
    const info = JSON.parse(readFileSync(path.join(dir, 'install.json'), 'utf8'));
    if (info.chromium && existsSync(info.chromium)) return info;
  } catch { /* not installed — Playwright's own browser is the fallback */ }
  return null;
}

export async function launchBrowser({ headless = true } = {}) {
  const base = ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'];
  const extra = (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean);
  const portable = process.env.CHROMIUM_PATH ? null : installedChromium();
  const args = [...base, ...(portable?.args || []), ...extra];
  const options = { headless, args: [...new Set(args)] };
  if (process.env.CHROMIUM_PATH) {
    options.executablePath = process.env.CHROMIUM_PATH;
    if (process.env.CHROMIUM_LD_LIBRARY_PATH) {
      options.env = { ...process.env, LD_LIBRARY_PATH: process.env.CHROMIUM_LD_LIBRARY_PATH };
    }
  } else if (portable) {
    // A portable build brings its own shared libraries; point the loader at them.
    options.executablePath = portable.chromium;
    options.env = {
      ...process.env,
      LD_LIBRARY_PATH: [portable.ldLibraryPath, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'),
    };
  }
  return chromium.launch(options);
}

/**
 * Opens a TDM match on the range map through the development flags the QA sessions use,
 * and waits until the HUD is live (`body.playing`) and has settled.
 */
export async function openMatch(page, baseUrl, {
  timeoutMs = 120000,
  settleMs = 1500,
  query = '?map=range&autostart=tdm&touch&fastload&nohdri',
} = {}) {
  await page.goto(`${baseUrl}/${query}`, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
  await page.waitForFunction(() => document.body.classList.contains('playing'), null, { timeout: timeoutMs });
  await page.waitForSelector('#ammo', { state: 'visible', timeout: timeoutMs });
  // Intro animations and opacity transitions make a box appear/disappear between two
  // samples (a software rasteriser can stall a transition for seconds). Freezing them
  // to their final state does not move anything — transitions animate opacity/transform
  // only — and makes every measurement reproducible.
  await page.addStyleTag({ content: '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:0s!important;transition-delay:0s!important}' });
  await page.waitForTimeout(settleMs);
}

/** Boxes + hit routing for the current page state. */
export async function measureHud(page, ids = HUD_IDS) {
  return page.evaluate((idList) => {
    const round = (n) => Math.round(n * 100) / 100;
    const visible = (el) => {
      if (!el) return false;
      if (el.hidden) return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const box = (el) => {
      const r = el.getBoundingClientRect();
      // opacity does not remove an element from hit-testing, so it is recorded, not used as a filter
      return { x: round(r.x), y: round(r.y), w: round(r.width), h: round(r.height), right: round(r.right), bottom: round(r.bottom), opacity: round(Number(getComputedStyle(el).opacity)) };
    };
    const boxes = {};
    for (const id of idList) {
      const el = document.getElementById(id);
      boxes[id] = visible(el) ? box(el) : null;
    }
    const hits = {};
    for (const id of ['emote-btn', 'view-toggle', 'pause-btn']) {
      const el = document.getElementById(id);
      if (!visible(el)) { hits[id] = null; continue; }
      const b = box(el);
      const at = (x, y) => {
        const node = document.elementFromPoint(x, y);
        if (!node) return 'none';
        const owner = node.closest('[id]');
        return owner ? owner.id : node.tagName.toLowerCase();
      };
      const inset = 0.04;
      hits[id] = {
        centre: at(b.x + b.w / 2, b.y + b.h / 2),
        top: at(b.x + b.w / 2, b.y + b.h * inset),
        bottom: at(b.x + b.w / 2, b.bottom - b.h * inset),
        left: at(b.x + b.w * inset, b.y + b.h / 2),
        right: at(b.right - b.w * inset, b.y + b.h / 2),
      };
    }
    const vp = { w: window.innerWidth, h: window.innerHeight };
    const dpr = window.devicePixelRatio;
    return { viewport: vp, dpr, boxes, hits, playing: document.body.classList.contains('playing'), bodyClasses: document.body.className };
  }, ids);
}

/** Intersection area of two boxes (0 when they only touch or do not meet). */
export function overlapArea(a, b) {
  if (!a || !b) return 0;
  const w = Math.min(a.right, b.right) - Math.max(a.x, b.x);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? Math.round(w * 100) / 100 * Math.round(h * 100) / 100 : 0;
}

/** Conflicts found in one measurement: forbidden overlaps + missed hit routing. */
export function analyse({ boxes, hits }, pairs = FORBIDDEN_OVERLAPS) {
  const overlaps = [];
  for (const [a, b] of pairs) {
    const area = overlapArea(boxes[a], boxes[b]);
    if (area > 0) overlaps.push({ a, b, area });
  }
  const hitMisses = [];
  for (const [id, samples] of Object.entries(hits || {})) {
    if (!samples) continue;
    for (const [where, found] of Object.entries(samples)) {
      if (found !== id) hitMisses.push({ id, where, found });
    }
  }
  const tooSmall = [];
  for (const id of ['emote-btn', 'view-toggle', 'pause-btn']) {
    const b = boxes[id];
    if (b && (b.w < 44 || b.h < 44)) tooSmall.push({ id, w: b.w, h: b.h });
  }
  return { overlaps, hitMisses, tooSmall };
}
