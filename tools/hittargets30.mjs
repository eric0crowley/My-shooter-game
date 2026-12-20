// Live HUD touch-target geometry probe (TASK-ENG-01).
//
// Boots the app on a real Vite dev server in headless Chromium at phone-landscape
// viewports, enters a live match, and measures the *actual* interactive box of every
// touch control after CSS layout (getBoundingClientRect, CSS pixels).
//
// It reports three things per viewport:
//   1. raw geometry: rendered box, computed size and caption size per control;
//   2. the project's own gate: src/ui/HudSafety.js auditHudBoxes(collectHudBoxes(), minTarget 44)
//      evaluated in the page, so the app's real target list and overlap rules decide;
//   3. pairwise overlaps between the discrete controls, independent of the gate.
//
// Usage: node tools/hittargets30.mjs before|after      (needs LD_LIBRARY_PATH to the Chromium libs)
// Writes docs/evidence/team30/<tag>.json plus a screenshot per viewport.
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium as pw } from 'playwright-core';

const tag = process.argv[2] || 'before';
// Pass extra viewports as 640x360,844x390 ; the two phone-landscape baselines come first.
const VIEWPORTS = [...new Set((process.argv[3] || '640x360,740x360').split(','))]
  .map((s) => s.split('x').map(Number)).filter(([w, h]) => w > 0 && h > 0);
const MIN_TARGET = 44;
// Discrete controls: the stick surface is a drag area, so it is reported, not paired.
const IDS = ['move-pad', 'touch-sprint', 'touch-fire', 'touch-aim', 'touch-reload', 'touch-switch',
  'touch-jump', 'touch-crouch', 'touch-altfire', 'touch-grenade', 'touch-tactical', 'touch-melee',
  'touch-ping', 'view-toggle'];
const PANELS = ['radar', 'kill-feed', 'top-bar', 'bottom-left', 'bottom-right', 'pause-btn'];

const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
// CHROMIUM_PATH lets CI reuse a browser it already has; otherwise fall back to the
// self-contained bundle (optional dependency, so it is imported only when needed).
let executablePath = process.env.CHROMIUM_PATH || null;
let args = ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'];
if (!executablePath) {
  const { default: sparticuz } = await import('@sparticuz/chromium');
  executablePath = await sparticuz.executablePath(); // also unpacks its shared libraries
  args = [...sparticuz.args, ...args];
}
const browser = await pw.launch({ executablePath, args });
mkdirSync('docs/evidence/team30', { recursive: true });
const results = [];

for (const [w, h] of VIEWPORTS) {
  const context = await browser.newContext({
    viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 180000 });
  await page.tap('#start-tdm-btn');
  await page.waitForTimeout(500);
  await page.tap('#start-tdm-btn');
  await page.waitForSelector('body.playing', { timeout: 180000 });
  await page.waitForTimeout(4000);

  const data = await page.evaluate(async ({ ids, panels, min }) => {
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) }; };
    const describe = (id) => {
      const el = document.getElementById(id);
      if (!el) return { id, missing: true };
      const cs = getComputedStyle(el);
      const small = el.querySelector && el.querySelector('small');
      return {
        id, ...rect(el), cssW: cs.width, cssH: cs.height, scale: cs.scale, transform: cs.transform,
        smallPx: small ? getComputedStyle(small).fontSize : null,
        visible: cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05,
      };
    };
    const boxes = ids.map(describe);
    const panelBoxes = panels.map(describe);

    const issues = [];
    for (const b of boxes) {
      if (b.missing || !b.visible) continue;
      if (b.w < min - 0.5 || b.h < min - 0.5) issues.push({ type: 'small-target', id: b.id, w: b.w, h: b.h });
      if (b.x < -0.5 || b.y < -0.5 || b.x + b.w > innerWidth + 0.5 || b.y + b.h > innerHeight + 0.5) issues.push({ type: 'offscreen', id: b.id, x: b.x, y: b.y, w: b.w, h: b.h });
    }
    const pairs = [...boxes.map((b) => ({ ...b, interactive: true })), ...panelBoxes];
    for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
      const a = pairs[i], b = pairs[j];
      if (a.missing || b.missing || !a.visible || !b.visible) continue;
      if (a.id === 'move-pad' || b.id === 'move-pad') continue;
      const ow = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ow > 0.5 && oh > 0.5) issues.push({ type: 'overlap', ids: [a.id, b.id], ow: +ow.toFixed(1), oh: +oh.toFixed(1) });
    }

    // The project's own safety gate, with the app's real target list.
    let gate = null;
    try {
      const safety = await import('/src/ui/HudSafety.js');
      const collected = safety.collectHudBoxes(document);
      gate = {
        targets: collected.length,
        issues: safety.auditHudBoxes(collected, { width: innerWidth, height: innerHeight, insets: {}, minTarget: min }),
      };
    } catch (error) { gate = { error: String(error && error.message || error) }; }

    return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, boxes, panelBoxes, issues, gate,
      touchDevice: document.body.classList.contains('touch-device'),
      playing: document.body.classList.contains('playing') };
  }, { ids: IDS, panels: PANELS, min: MIN_TARGET });

  data.tag = tag;
  data.viewport = `${w}x${h}`;
  results.push(data);
  await page.screenshot({ path: `docs/evidence/team30/${tag}-${w}x${h}.png` });
  console.log(`\n=== ${tag} ${w}x${h}  (touch-device=${data.touchDevice} playing=${data.playing} dpr=${data.dpr})`);
  for (const b of [...data.boxes, ...data.panelBoxes]) {
    if (b.missing) { console.log(`  ${b.id.padEnd(14)} MISSING`); continue; }
    const bad = b.w < MIN_TARGET - 0.5 || b.h < MIN_TARGET - 0.5;
    console.log(`  ${b.id.padEnd(14)} ${String(b.w).padStart(6)}x${String(Math.round(b.h * 100) / 100).padEnd(6)} at (${String(b.x).padStart(6)},${String(b.y).padStart(5)}) css:${b.cssW}x${b.cssH} cap:${b.smallPx}${bad ? '  <-- SMALL' : ''}`);
  }
  console.log('  probe issues:', data.issues.length ? JSON.stringify(data.issues) : 'none');
  console.log('  project gate:', data.gate && data.gate.error ? `ERROR ${data.gate.error}` : JSON.stringify(data.gate.issues));
  await context.close();
}

writeFileSync(`docs/evidence/team30/${tag}.json`, JSON.stringify(results, null, 2));
await browser.close();
await server.close();
