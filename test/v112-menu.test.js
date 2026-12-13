// v1.1.2: main-menu regressions from the A52 screenshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../src/ui/MainMenu.js', import.meta.url), 'utf8');
const stage = readFileSync(new URL('../src/ui/MenuStage.js', import.meta.url), 'utf8');

test('returning to the menu never forces display:flex over the CSS grid layout', () => {
  const glue = readFileSync(new URL('../src/lan/Glue.js', import.meta.url), 'utf8');
  const lifecycle = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');
  assert.match(css, /\.overlay\.main-menu\s*\{[^}]*display:\s*grid/);
  assert.doesNotMatch(main, /startScreen\.style\.display\s*=\s*['"]flex['"]/);
  assert.doesNotMatch(glue, /startScreen\.style\.display\s*=\s*['"]flex['"]/);
  assert.doesNotMatch(lifecycle, /startScreen\.style\.display\s*=\s*['"]flex['"]/);
  // every way back (match end, LAN, disconnect) goes through showMainMenu()
  assert.ok(((main.match(/showMainMenu\(\);/g) || []).length + (glue.match(/showMainMenu\(\);/g) || []).length + (lifecycle.match(/showMainMenu\(\);/g) || []).length) >= 3);
});

test('showMainMenu clears combat overlays that tinted the lobby red', () => {
  const frameHud = readFileSync(new URL('../src/hud/FrameHud.js', import.meta.url), 'utf8');
  const body = main.slice(main.indexOf('function showMainMenu()'), main.indexOf('function showMainMenu()') + 700);
  assert.match(body, /startScreen\.style\.display = ''/);
  assert.match(body, /lowHealthCtl\.reset\(\)/);
  assert.match(frameHud, /--low', '0'/);
  assert.match(body, /damage-vignette/);
});

test('menu renders at full device pixels; matches keep dynamic resolution', () => {
  const worldBoot = readFileSync(new URL('../src/match/WorldBootSetup.js', import.meta.url), 'utf8');
  const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  assert.match(worldBoot, /getMenuSharp\(\)\s*\n?\s*\?\s*Math\.min\(window\.devicePixelRatio/);
  assert.match(frameLoop, /state\.menuSharp = menuVisible;\s*\n\s*applyPixelRatio\(\);/);
});

test('weapon cards show stats, not licence text; slot tabs name the skin', () => {
  assert.doesNotMatch(menu, /querySelector\('small'\)\.textContent = m\.source/);
  assert.match(menu, /slot-skin rarity-/);
  assert.match(css, /\.slot-skin em/);
});

test('menu stage frames the operator in the free area left of the panel', () => {
  assert.match(stage, /setViewOffset\(/);
  assert.match(stage, /clearViewOffset\(\)/);
  assert.match(stage, /showcaseFit/);
});

// ---------- v1.1.2 template audio ----------
import { existsSync, readdirSync, statSync } from 'node:fs';
import { TEMPLATE_SFX, TEMPLATE_DIR, templateWeaponVoice, fitRate, surfaceFor } from '../src/audio/SoundEffects.js';

const tplDir = new URL(`../public/${TEMPLATE_DIR}`, import.meta.url);

test('every template sound the code loads ships in the APK, with a NOTICE row', () => {
  const notice = readFileSync(new URL('NOTICE.md', tplDir), 'utf8');
  for (const name of TEMPLATE_SFX) {
    assert.ok(existsSync(new URL(`${name}.ogg`, tplDir)), `${name}.ogg missing`);
    assert.ok(notice.includes(`\`${name}.ogg\``), `${name} not in NOTICE.md`);
  }
  assert.doesNotMatch(readdirSync(tplDir).join(' '), /Fesliyan|Destructor/i, 'music track with unclear licence must not ship');
  const bytes = readdirSync(tplDir).reduce((n, f) => n + statSync(new URL(f, tplDir)).size, 0);
  assert.ok(bytes < 1.5 * 1024 * 1024, `template audio is ${bytes} bytes`);
});

test('template weapon voices: per-model reloads, shotgun shell loop, sniper keeps its bolt', () => {
  assert.equal(templateWeaponVoice('rifle', 'ak47').reload, 'ak_reload');
  assert.equal(templateWeaponVoice('rifle', 'm4a1').reload, 'm4_reload');
  assert.equal(templateWeaponVoice('rifle', 'unknown').reload, 'm4_reload');
  assert.equal(templateWeaponVoice('pistol').reload, 'pistol_reload');
  assert.ok(templateWeaponVoice('shotgun').last);
  assert.equal(templateWeaponVoice('sniper').reload, null);
  for (const v of ['rifle', 'pistol', 'shotgun', 'sniper']) assert.ok(TEMPLATE_SFX.includes(templateWeaponVoice(v).ready));
});

test('reload clips are time-fitted within a natural pitch range', () => {
  assert.equal(fitRate(2.4, 2.4), 1);
  assert.equal(fitRate(2.4, 1.2), 1.4);
  assert.equal(fitRate(1, 3), .85);
  assert.equal(fitRate(0, 2), 1);
});

test('footstep surface follows the map and what the player stands on', () => {
  assert.equal(surfaceFor('range', 0), 'gravel');
  assert.equal(surfaceFor('yard', 0), 'stone');
  assert.equal(surfaceFor('harbor', 0), 'concrete');
  assert.equal(surfaceFor('harbor', 2.6), 'metal');
  assert.equal(surfaceFor('range', 1.2), 'wood');
  assert.equal(surfaceFor('unknown', 0), 'concrete');
});
