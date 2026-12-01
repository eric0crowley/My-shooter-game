import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { TIP_CARDS, pickCards, loadingPercent, faNum, renderLoadingScreen, setLoadingPercent } from '../src/ui/LoadingTips.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');

test('loading 2: every tip card has art that ships, a Persian + English headline/line, Persian digits only', () => {
  assert.ok(TIP_CARDS.length >= 10);
  const ids = new Set();
  for (const c of TIP_CARDS) {
    assert.ok(!ids.has(c.id), c.id); ids.add(c.id);
    assert.ok(existsSync(new URL('../public/' + c.art, import.meta.url)), c.art);
    assert.equal(c.fa.length, 2); assert.equal(c.en.length, 2);
    for (const t of c.fa) { assert.ok(t.length > 2); assert.doesNotMatch(t, /[0-9]/, t); }
    assert.ok(c.fa[1].length <= 90, 'one short line: ' + c.id);
  }
});

test('loading 2: two distinct cards, the first fits the mode, the last pair is avoided', () => {
  for (const mode of ['snd', 'hp', 'dom', 'tdm', 'gungame', 'zombie', null, 'training']) for (const r of [0, .37, .999]) {
    const [a, b] = pickCards(mode, () => r);
    assert.ok(a && b && a !== b, `${mode} ${r}`);
    if (TIP_CARDS.some(c => c.mode === mode)) assert.equal(a.mode, mode);
    assert.ok(!b.mode, 'second card is a general tip');
  }
  const [a, b] = pickCards('snd', () => 0);
  const [c, d] = pickCards('snd', () => 0, [a.id, b.id]);
  assert.notEqual(c.id, a.id); assert.notEqual(d.id, b.id);
  // a mode with one card keeps it even when it was in the last pair, and never borrows another mode's card
  const [t1] = pickCards('tdm', () => 0); const [t2, t3] = pickCards('tdm', () => .9, [t1.id]);
  assert.equal(t2.mode, 'tdm'); assert.ok(!t3.mode);
  for (const r of [0, .5, .99]) for (const c2 of pickCards(null, () => r, ['headshot', 'regen'])) assert.ok(!c2.mode);
});

test('loading 2: percent creeps without loader events, follows real progress, 100 only when done', () => {
  assert.equal(loadingPercent(0, 0), 0);
  assert.ok(loadingPercent(0, 2000) > 30, 'never stuck at 0');
  assert.ok(loadingPercent(0, 600000) <= 90);
  assert.ok(loadingPercent(1, 0) >= 95 && loadingPercent(1, 0) < 100);
  assert.equal(loadingPercent(.2, 0, true), 100);
  let last = 0; for (let t = 0; t <= 10000; t += 500) { const p = loadingPercent(0, t); assert.ok(p >= last); last = p; }
  assert.equal(faNum(47), '۴۷');
  assert.equal(loadingPercent(NaN, 0), 0);
});

function fakeDoc() {
  const mk = (tag) => {
    const el = { tag, children: [], style: { setProperty(k, v) { this[k] = v; } }, classList: { s: new Set(), add(c) { this.s.add(c); } }, textContent: '',
      append(...k) { this.children.push(...k); }, set className(v) { this._c = v; }, get className() { return this._c; } };
    return el;
  };
  const root = mk('div');
  const small = mk('small'), strong = mk('strong'), title = mk('div'), cards = mk('div'), bar = mk('i'), pct = mk('span'), art = mk('div');
  title.querySelector = s => (s === 'small' ? small : strong);
  root.querySelector = s => ({ '.loading-art': art, '.loading-title': title, '.loading-cards': cards, '.loading-bar i': bar, '.loading-pct': pct })[s] || null;
  Object.defineProperty(cards, 'textContent', { set() { cards.children = []; }, get() { return ''; } });
  return { doc: { getElementById: id => (id === 'loading-screen' ? root : null), createElement: mk }, art, root, small, strong, cards, bar, pct };
}

test('loading 2: boot vs match render (map art + name + mode), bar + Persian percent', () => {
  const store = new Map(); const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const b = fakeDoc();
  const ids = renderLoadingScreen(b.doc, { lang: 'fa', match: null, storage, random: () => .2 });
  assert.equal(ids.length, 2); assert.ok(b.root.classList.s.has('is-boot'));
  assert.match(b.art.style.backgroundImage, /menu\/loading-[12]\.webp/);
  assert.equal(b.cards.children.length, 2); assert.equal(b.strong.textContent, 'خشم نبرد');
  assert.equal(store.get('rof-tipcards'), ids.join(','));
  const m = fakeDoc();
  renderLoadingScreen(m.doc, { lang: 'fa', match: { mapName: 'اسکلهٔ لنج', mapArt: 'menu/map-lenj.webp', modeName: 'نبرد تیمی' }, mode: 'tdm', storage, random: () => .5 });
  assert.ok(m.root.classList.s.has('is-match'));
  assert.match(m.art.style.backgroundImage, /map-lenj/);
  assert.equal(m.strong.textContent, 'اسکلهٔ لنج'); assert.equal(m.small.textContent, 'نبرد تیمی');
  setLoadingPercent(m.doc, 47, 'fa'); assert.equal(m.bar.style.width, '47%'); assert.equal(m.pct.textContent, '۴۷٪');
  setLoadingPercent(m.doc, 47, 'en'); assert.equal(m.pct.textContent, '47%');
  assert.equal(renderLoadingScreen(null), null);
});

test('loading 2: markup + styles (logo, title, cards, percent; old tip kept for i18n but hidden)', () => {
  for (const c of ['loading-art', 'loading-logo', 'loading-title', 'loading-cards', 'loading-progress', 'loading-pct']) assert.match(html, new RegExp(`class="${c}"`), c);
  assert.match(html, /id="loading-tip"/);
  assert.match(css, /\.loading-kicker, #loading-tip \{ display: none; \}/);
  assert.match(css, /#loading-screen\.is-match \.loading-art/);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /DefaultLoadingManager\.onProgress/);
  assert.match(main, /canDismiss\(\{ matchExpected: !!loadingMatch && !loadingMatchRejected, running, matchPrepared: loadingMatchPrepared \}\)/, 'a valid match load stays up until resources and runtime are ready; a rejected request returns to the menu');
});

test('C16: no mandatory wait; explicit legacy progress ramps remain supported', async () => {
  const { LOADING_MIN_MS, loadingPercent: lp } = await import('../src/ui/LoadingTips.js');
  assert.deepEqual(LOADING_MIN_MS, { boot: 0, match: 0 });
  assert.ok(lp(1, 1000, false, 8000) < 40, 'not 96 % after one second');
  assert.ok(lp(1, 7900, false, 8000) >= 90);
  let last = 0; for (let t = 0; t <= 9000; t += 250) { const p = lp(1, t, false, 8000); assert.ok(p >= last); last = p; }
  const fs = await import('node:fs');
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /pendingAutoStart && loadingReadiness.ready/, 'pending match starts when resources are ready');
  const java = fs.readFileSync(new URL('../android/app/src/main/java/com/rageoffight/game/MainActivity.java', import.meta.url), 'utf8');
  assert.match(java, /setTextZoom\(100\)/, 'system font scale does not blow up the menu');
});
