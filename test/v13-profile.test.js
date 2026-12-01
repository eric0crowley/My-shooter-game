import test from 'node:test';
import assert from 'node:assert/strict';
import { levelFromXp, xpForLevel, matchXp, normalizeProfile, recordMatch, loadProfile, saveProfile, FRAMES, MAX_LEVEL, PROFILE_KEY } from '../src/progression/PlayerCard.js';
import { TIPS, TIPS_EN, pickTip } from '../src/ui/LoadingTips.js';
import { translatePage, EN } from '../src/core/I18n.js';
import { readFileSync } from 'node:fs';

test('player card: level curve, XP per match, level-gated frames', () => {
  assert.deepEqual(levelFromXp(0), { level: 1, into: 0, need: xpForLevel(1), progress: 0 });
  assert.equal(levelFromXp(xpForLevel(1)).level, 2);
  assert.equal(levelFromXp(xpForLevel(1) + xpForLevel(2) - 1).level, 2);
  assert.equal(levelFromXp(1e9).level, MAX_LEVEL); assert.equal(levelFromXp(1e9).progress, 1);
  assert.ok(matchXp({ score: 400, kills: 5, won: true }) > matchXp({ score: 400, kills: 5 }));
  assert.equal(matchXp({}), 25, 'finishing a match is always worth something');
  // frames above the level fall back to none
  assert.equal(normalizeProfile({ frame: 'gold' }).frame, 'none');
  const rich = { frame: 'gold', stats: { xp: 99999 } }; assert.equal(normalizeProfile(rich).frame, 'gold');
  assert.ok(FRAMES.every((f, i) => !i || f.level > FRAMES[i - 1].level));
});

test('player card: names are sanitised, matches accumulate, storage is safe', () => {
  assert.equal(normalizeProfile({ name: '  <b>Ali</b>\u0007  ' }).name, 'bAli/b');
  assert.equal(normalizeProfile({ name: 'x'.repeat(40) }).name.length, 14);
  assert.equal(normalizeProfile({ name: '   ' }).name, 'اپراتور');
  let p = normalizeProfile();
  const r1 = recordMatch(p, { score: 2000, kills: 20, headshots: 6, won: true });
  assert.equal(r1.profile.stats.matches, 1); assert.equal(r1.profile.stats.wins, 1); assert.equal(r1.profile.stats.bestScore, 2000);
  assert.ok(r1.levelUp >= 2, 'a big match levels up');
  const r2 = recordMatch(r1.profile, { score: 100, kills: 1 });
  assert.equal(r2.profile.stats.kills, 21); assert.equal(r2.profile.stats.bestScore, 2000); assert.equal(r2.levelUp, 0);
  const store = new Map(); const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.ok(saveProfile(storage, { ...r2.profile, name: 'Reza' })); assert.ok(store.has(PROFILE_KEY));
  assert.equal(loadProfile(storage).name, 'Reza'); assert.equal(loadProfile(storage).stats.kills, 21);
  const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  assert.equal(loadProfile(broken).name, 'اپراتور'); assert.equal(saveProfile(broken, p), false);
});

test('loading tips: never the same tip twice in a row; Persian digits only in the Persian list', () => {
  assert.ok(TIPS.length >= 12 && TIPS_EN.length >= 8);
  for (let last = 0; last < TIPS.length; last++) for (const r of [0, .3, .99]) {
    const i = pickTip(TIPS.length, last, () => r); assert.notEqual(i, last); assert.ok(i >= 0 && i < TIPS.length);
  }
  assert.equal(pickTip(1, 0), 0);
  for (const t of TIPS) assert.doesNotMatch(t, /[0-9]/, t);
});

test('i18n: every English selector matches index.html; Persian is untouched', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(translatePage(null, 'en'), 0); assert.equal(translatePage({}, 'fa'), 0);
  for (const [sel] of EN) {
    const id = sel.match(/#([\w-]+)/)?.[1], tab = sel.match(/data-menu-(?:tab|page)="(\w+)"/)?.[1], forId = sel.match(/for="([\w-]+)"/)?.[1];
    if (id) assert.match(html, new RegExp(`id="${id}"`), sel);
    if (tab) assert.match(html, new RegExp(`="${tab}"`), sel);
    if (forId) assert.match(html, new RegExp(`for="${forId}"`), sel);
  }
  assert.match(html, /id="loading-tip"/); assert.match(html, /id="player-card"/); assert.match(html, /id="lang-select"/);
});
