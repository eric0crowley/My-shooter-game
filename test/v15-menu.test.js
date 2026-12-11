import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { MODE_CARDS, isMenuMode, loadSelectedMode, saveSelectedMode, tapMode, wheelDelta, MODE_STORAGE_KEY } from '../src/ui/MenuV2.js';
import { EN } from '../src/core/I18n.js';

const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');

test('menu 2: every mode card has a button (or is the upcoming Hardpoint), artwork and both languages', () => {
  const ids = MODE_CARDS.map(m => m.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const m of MODE_CARDS) {
    assert.ok(m.fa && m.en && m.tag && m.tagEn, m.id);
    assert.ok(existsSync(new URL(`../public/${m.art}`, import.meta.url)), `art for ${m.id}`);
    assert.match(html, new RegExp(`id="${m.btn}"`), m.btn);
  }
  // mockup order: Gun Game, Zombie, Training first
  const pos = id => html.indexOf(`id="${id}"`);
  // menu 3: Bot training is the quick icon in the top bar; the six match modes keep the mockup order
  assert.ok(pos('start-training-btn') < pos('start-gungame-btn'), 'training icon sits in the top bar');
  assert.ok(pos('start-gungame-btn') < pos('start-zombie-btn') && pos('start-zombie-btn') < pos('start-tdm-btn'));
  const grid = html.slice(html.indexOf('<div class="mode-grid"'), html.indexOf('id="map-label-row"'));
  assert.equal((grid.match(/class="mode-card/g) || []).length, 8, 'eight picture cards in the grid (BR joined in v1.9.13)');
  assert.doesNotMatch(grid, /start-training-btn/);
  for (const b of ['start-gungame-btn', 'start-zombie-btn', 'start-training-btn', 'start-tdm-btn', 'start-dom-btn', 'start-snd-btn', 'start-ffa-btn', 'start-br-btn']) {
    const card = html.slice(pos(b), html.indexOf('</button>', pos(b)));
    assert.match(card, /class="mode-tag"/, b); assert.match(card, /class="mode-art"/, b);
  }
  assert.ok(existsSync(new URL('../public/menu/logo-fa.webp', import.meta.url)));
  assert.ok(existsSync(new URL('../public/menu/emblem.webp', import.meta.url)));
  assert.match(html, /id="menu-play-btn"/); assert.match(html, /data-play-mode/); assert.match(html, /data-footer-version/);
  assert.match(html, /class="brand-logo"[^>]*alt="خشم نبرد"/);
  assert.ok(EN.some(([sel]) => sel === '#menu-play-btn strong'));
});

test('menu 2: selection is remembered; unknown / unavailable modes fall back; second tap starts', () => {
  assert.equal(loadSelectedMode(null), 'training');
  const s = mem();
  assert.equal(saveSelectedMode(s, 'dom'), true); assert.equal(s.m.get(MODE_STORAGE_KEY), 'dom');
  assert.equal(loadSelectedMode(s), 'dom');
  assert.equal(loadSelectedMode(s, ['training', 'zombie']), 'training', 'saved mode not on this build');
  assert.equal(loadSelectedMode(mem({ [MODE_STORAGE_KEY]: 'bogus' })), 'training');
  assert.equal(loadSelectedMode(mem(), ['zombie']), 'zombie');
  assert.equal(saveSelectedMode(s, 'nope'), false); assert.equal(isMenuMode('snd'), true);
  assert.equal(saveSelectedMode({ setItem() { throw new Error('blocked'); } }, 'snd'), false);
  assert.deepEqual(tapMode('training', 'snd'), { selected: 'snd', start: false });
  assert.deepEqual(tapMode('snd', 'snd'), { selected: 'snd', start: true });
});

test('menu 2: mouse wheel scrolls the card rows sideways (RTL aware) and hands over at the ends', () => {
  const row = { scrollLeft: 0, scrollWidth: 1000, clientWidth: 400, rtl: true };
  assert.equal(wheelDelta({ deltaY: 100 }, row), -100, 'RTL: forward = toward negative scrollLeft');
  assert.equal(wheelDelta({ deltaY: -100 }, row), 0, 'already at the start');
  assert.equal(wheelDelta({ deltaY: 100 }, { ...row, scrollLeft: -600 }), 0, 'at the end → page scrolls');
  assert.equal(wheelDelta({ deltaY: -100 }, { ...row, scrollLeft: -600 }), 100);
  assert.equal(wheelDelta({ deltaY: 100 }, { ...row, rtl: false }), 100);
  assert.equal(wheelDelta({ deltaX: 80, deltaY: 10 }, row), 0, 'trackpad sideways swipe is native');
  assert.equal(wheelDelta({ deltaY: 100 }, { ...row, scrollWidth: 400 }), 0, 'nothing to scroll');
});

test('menu 2 CSS: horizontal rows, red theme, PLAY only on the play tab, phone landscape rules', () => {
  assert.match(css, /v1\.5 main menu 2/);
  assert.match(css, /\.main-menu \.mode-grid, \.main-menu \.map-grid \{[^}]*grid-auto-flow: column/);
  assert.match(css, /--menu-red: #e8202c/);
  assert.match(css, /\.main-menu:not\(\[data-tab="play"\]\)[^{]*\.menu-play \{ display: none; \}/);
  // menu 2's phone row (138 px cards) still serves portrait; landscape phones use menu 3 (below)
  const phone2 = css.slice(css.indexOf('/* landscape phone (830×385)'), css.indexOf('/* portrait phone'));
  assert.match(phone2, /\.main-menu \.mode-grid \{ grid-auto-columns: 138px/);
  const phone3 = css.slice(css.lastIndexOf('/* landscape phone (830×385)'));
  assert.match(phone3, /menu 3/);
  assert.match(phone3, /--top: 44px; --col: clamp\(246px, 31vw, 300px\)/);
});

const v3 = css.slice(css.indexOf('v1.5 main menu 3'));
const v3Main = v3.slice(0, v3.lastIndexOf('/* landscape phone (830×385)'));

test('menu 3 (approved mockup v3): poster, fire-eye logo, player card, icon tabs, season strip', () => {
  assert.ok(existsSync(new URL('../docs/images/menu-mockup-v3.png', import.meta.url)), 'approved mockup kept in docs');
  for (const f of ['home-bg', 'hero-immortal', 'logo-rof']) assert.ok(existsSync(new URL(`../public/menu/${f}.webp`, import.meta.url)), f);
  assert.match(html, /id="start-screen" class="overlay main-menu" data-tab="play"/, 'play tab is the default before MainMenu runs');
  assert.match(html, /class="menu-hero"[^>]*>.*class="hero-ring".*src="menu\/hero-immortal\.webp"/);
  assert.equal((html.match(/class="hero-embers"><(i)><\/i>/g) || []).length, 1);
  assert.match(html, /class="brand-logo" src="menu\/logo-rof\.webp" alt="خشم نبرد"/);
  assert.match(html, /class="player-avatar"/);
  // all seven tabs still exist; settings + credits are icon buttons in the top-right cluster
  for (const t of ['play', 'loadout', 'operator', 'crates', 'lan', 'settings', 'credits']) assert.match(html, new RegExp(`data-menu-tab="${t}"`), t);
  const icons = html.slice(html.indexOf('class="menu-icons"'), html.indexOf('</span>\n        </div>', html.indexOf('class="menu-icons"')));
  assert.match(icons, /id="start-training-btn" class="mode-card icon-mode"[^>]*aria-label="تمرین با ربات"/);
  assert.ok(icons.indexOf('start-training-btn') < icons.indexOf('data-menu-tab="settings"'));
  assert.match(icons, /icon-tab[^>]*data-menu-tab="settings"/); assert.match(icons, /icon-tab[^>]*data-menu-tab="credits"/);
  const nav = html.slice(html.indexOf('<nav class="menu-nav"'), html.indexOf('</nav>'));
  assert.equal((nav.match(/data-menu-tab=/g) || []).length, 5, 'five text tabs across the top');
  // match options moved to Settings (still present, still by id)
  const settings = html.slice(html.indexOf('data-menu-page="settings"'), html.indexOf('data-menu-page="credits"'));
  assert.match(settings, /id="stylized-zombies"/); assert.match(settings, /id="lightweight-bots"/);
  assert.match(html, /class="season-emblem" src="menu\/emblem\.webp"/);
  assert.ok(EN.some(([sel]) => sel === '.season-text strong'));
});

test('menu 3 CSS: landscape-only layout with the mockup positions', () => {
  assert.match(v3Main, /@media \(orientation: landscape\)/);
  assert.match(v3Main, /\.overlay\.main-menu\[data-tab="play"\] \{ background: #0a0708 url\("\/menu\/home-bg\.webp"\)/, 'public path so Vite rewrites it for base ./');
  assert.match(v3Main, /\.main-menu\[data-tab="play"\] > \.menu-hero \{ display: block;/);
  assert.match(v3Main, /\.overlay\.main-menu \.mode-grid \{[^}]*grid-auto-flow: row; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);[^}]*grid-auto-rows: calc\(\(100% - 4px\) \/ 2\)/, 'modes: 3 × 2 picture cards, all visible');
  assert.match(v3Main, /\.overlay\.main-menu \.mode-card > \.mode-art \{ position: absolute; inset: 0;[^}]*opacity: 1;/, 'artwork fills the whole card');
  assert.match(css, /\.main-menu \.menu-icons \.mode-card\.icon-mode > :not\(\.mode-icon\) \{ display: none !important; \}/);
  assert.match(v3Main, /\.overlay\.main-menu \.card-row-modes \{[^}]*right: max\(var\(--pad\)/);
  assert.match(v3Main, /\.overlay\.main-menu \.map-grid \{[^}]*grid-auto-columns: 100%;[^}]*scroll-snap-type: x mandatory/, 'one big map card');
  assert.match(v3Main, /\.overlay\.main-menu > \.menu-play \{ right: [^;]+; bottom: [^;]+;/, 'PLAY bottom-right');
  assert.match(v3Main, /\.overlay\.main-menu \.daily-panel \{ position: absolute; left: /, 'daily missions bottom-left');
  assert.match(v3Main, /\.overlay\.main-menu > \.menu-nav \{ top: [^;]+; left: 50%; transform: translateX\(-50%\)/, 'tabs top-centre');
  assert.match(v3Main, /\.overlay\.main-menu:not\(\[data-tab="play"\]\) > \.menu-footer \{ display: none; \}/);
  assert.match(v3Main, /prefers-reduced-motion: reduce\) \{ \.hero-embers \{ display: none; \}/);
  assert.match(css, /\.menu-hero, \.player-avatar, \.season-emblem \{ display: none; \}/, 'hidden in portrait (menu 2)');
});

test('menu 3: the 3D operator does not render behind the Play poster; rows are tagged', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  // v1.6: the post-match line-up uses the stage too; otherwise the Play poster still skips it
  assert.match(frameLoop, /if \(postVisible \|\| !menuPoster\(\)\) menuStage\.render\(\);/);
  assert.match(frameLoop, /const postVisible = postMatch\.open;/);
  assert.match(main, /const menuPoster = \(\) => \(startScreen\.dataset\.tab \|\| 'play'\) === 'play' && innerWidth > innerHeight;/);
  const mv2 = readFileSync(new URL('../src/ui/MenuV2.js', import.meta.url), 'utf8');
  assert.match(mv2, /'card-row card-row-' \+ \(row\.classList\.contains\('mode-grid'\) \? 'modes' : 'maps'\)/);
});

test('menu 2: every map card has artwork on disk', async () => {
  const { MAPS } = await import('../src/maps/index.js');
  for (const m of MAPS) {
    assert.match(m.art || '', /^menu\/map-[a-z]+\.webp$/, m.id);
    assert.ok(existsSync(new URL(`../public/${m.art}`, import.meta.url)), m.art);
  }
});
