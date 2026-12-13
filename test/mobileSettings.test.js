import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeSettings } from '../src/core/Settings.js';
import { applyLayout, LIMITS } from '../src/ui/HudLayout.js';
import { PerfReport } from '../src/core/PerfReport.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// ------------------------------------------------------------------ settings: button size
test('the button-size preference is stored, clamped and defaults to 100 %', () => {
  assert.equal(normalizeSettings({}).touchScale, 1);
  assert.equal(normalizeSettings({ touchScale: 1.2 }).touchScale, 1.2);
  assert.equal(normalizeSettings({ touchScale: 9 }).touchScale, 1.5, 'never bigger than the limit');
  assert.equal(normalizeSettings({ touchScale: 0.1 }).touchScale, 0.7, 'and never smaller');
  assert.equal(normalizeSettings({ touchScale: 'abc' }).touchScale, 1);
});

// A tiny stand-in for the document: applyLayout only touches getElementById(...).style
function fakeDoc(ids) {
  const els = new Map(ids.map((id) => [id, { style: {} }]));
  return { getElementById: (id) => els.get(id) || null, els };
}

test('the size slider scales every touch button and nothing else', () => {
  const ids = ['touch-fire', 'touch-jump', 'move-pad', 'top-bar', 'radar'];
  const doc = fakeDoc(ids);
  applyLayout({}, doc, { touchScale: 1.3 });
  assert.equal(doc.els.get('touch-fire').style.scale, '1.3');
  assert.equal(doc.els.get('move-pad').style.scale, '1.3');
  assert.equal(doc.els.get('top-bar').style.scale, '', 'the score bar is not a button');
  assert.equal(doc.els.get('radar').style.scale, '');
});

test('a button the player already resized keeps both scales, inside the limits', () => {
  const doc = fakeDoc(['touch-fire']);
  applyLayout({ 'touch-fire': { x: 0, y: 0, s: 1.4, o: 1 } }, doc, { touchScale: 1.2 });
  // 1.4 × 1.2 = 1.68, which is still inside the layout limit
  assert.equal(doc.els.get('touch-fire').style.scale, '1.68');
  applyLayout({ 'touch-fire': { x: 0, y: 0, s: 1.8, o: 1 } }, doc, { touchScale: 1.5 });
  assert.equal(doc.els.get('touch-fire').style.scale, String(LIMITS.scaleMax), 'clamped, never gigantic');
});

test('a default layout with a neutral slider changes nothing', () => {
  const doc = fakeDoc(['touch-fire']);
  applyLayout({}, doc, { touchScale: 1 });
  assert.equal(doc.els.get('touch-fire').style.scale, '');
});

test('the settings screen really has the slider and the one-tap optimisation', () => {
  const html = read('index.html');
  assert.match(html, /id="touch-scale"/);
  assert.match(html, /اندازهٔ دکمه‌های لمسی/);
  assert.match(html, /id="optimize-btn"/);
  assert.match(html, /بهینه‌سازی خودکار برای گوشی من/);

  const main = read('src/main.js');
  const lobby = read('src/match/LobbyMenuBinder.js');
  assert.match(lobby, /const applyHudLayout = \(\) => \{[^}]*setTouchScale\(preferences\.touchScale\);[^}]*applyLayout\(hudLayouts\.current, document, \{ touchScale: preferences\.touchScale \}\);[^}]*\};/);
  assert.match(main, /touchScaleSlider\?\.addEventListener\('input'/);
  assert.match(main, /optimizeButton\?\.addEventListener\('click'/);
  // the one-tap button must actually change the expensive settings
  const block = main.slice(main.indexOf("optimizeButton?.addEventListener('click'"));
  const body = block.slice(0, block.indexOf('});') + 3);
  for (const key of ['preferences.graphics', 'preferences.fpsCap', 'preferences.dynamicResolution', 'preferences.reduceMotion', 'preferences.showStats']) {
    assert.ok(body.includes(key), `the optimisation does not set ${key}`);
  }
  assert.ok(body.includes('applyGraphicsTier()'), 'it must apply the new tier immediately');
});

// ------------------------------------------------------------------ performance report
test('a steady 60 FPS reads as 60 FPS, with no stutter', () => {
  const report = new PerfReport();
  for (let i = 0; i < 120; i++) report.push(1 / 60);
  const s = report.summary();
  assert.equal(s.fps, 60);
  assert.equal(s.low, 60);
  assert.equal(s.stutter, 0);
  assert.equal(s.frames, 120);
});

test('the 1 % low is what the bad moments felt like, not the average', () => {
  const report = new PerfReport();
  for (let i = 0; i < 99; i++) report.push(1 / 60);
  report.push(1 / 20);          // one heavy frame: 20 FPS
  const s = report.summary();
  assert.ok(s.fps >= 55, `average ${s.fps}`);
  assert.ok(s.low <= 25, `1 % low ${s.low} must show the hitch`);
  assert.ok(s.worst >= 45, `worst frame ${s.worst} ms`);
  assert.ok(s.stutter > 0, 'and it counts as a slow frame');
});

test('stalls (tab switch, breakpoint) are ignored instead of poisoning the numbers', () => {
  const report = new PerfReport();
  for (let i = 0; i < 10; i++) report.push(1 / 60);
  assert.equal(report.push(2.5), false);
  assert.equal(report.push(NaN), false);
  assert.equal(report.push(-1), false);
  assert.equal(report.summary().frames, 10);
  assert.equal(report.dropped, 1);
});

test('an empty report is harmless', () => {
  const s = new PerfReport().summary();
  assert.equal(s.fps, 0);
  assert.equal(s.frames, 0);
});

test('the report text can be pasted into a chat and says what matters', () => {
  const report = new PerfReport();
  for (let i = 0; i < 120; i++) report.push(i % 10 === 0 ? 1 / 28 : 1 / 60);
  const text = report.text({ mode: 'همه علیه همه', bots: 8, tier: 'medium', calls: 310, triangles: 512000, pixelRatio: 1.25 });
  for (const needle of ['همه علیه همه', 'ربات‌های زنده: 8', 'میانگین', 'بدترین ۱٪', 'کیفیت: medium', 'draw: 310', '512k', '×1.25']) {
    assert.ok(text.includes(needle), `report is missing "${needle}": ${text}`);
  }
});

test('the HUD shows it and lets the player copy it', () => {
  const main = read('src/main.js');
  const frameHud = read('src/hud/FrameHud.js');
  const frameLoop = read('src/match/FrameLoop.js');
  assert.match(main, /import \{ PerfReport \} from '\.\/core\/PerfReport\.js';/);
  assert.match(frameLoop, /updatePerfStatsOverlay\(/);
  assert.match(frameHud, /perfReport\.push\(wallElapsed\);/);
  assert.match(frameHud, /perfStats\.textContent = `\$\{sample\.fps\} FPS · میانگین \$\{stats\.fps\} · بدترین ۱٪ \$\{stats\.low\}/);
  assert.match(main, /perfStats\?\.addEventListener\('click'/);
  assert.match(main, /await navigator\.clipboard\?\.writeText\(text\)/);
});
