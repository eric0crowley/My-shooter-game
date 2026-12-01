import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPON_SKINS, RARITY_ORDER, RARITY_LABELS, RARITY_COLORS } from '../src/progression/Loadout.js';
import { CRATES, crateOdds, rollRarity, rollSkin, buildReel, Wallet, matchReward, getCrate, getProgression, STARTING_COINS } from '../src/progression/Crates.js';
import { loadLegacyGameData as loadGameData, PROGRESSION_JSON } from '../test-support/catalog-helper.js';
import { encodeLayout, decodeLayout, normalizeLayout, normalizeEntry, HudLayouts, snapValue, HUD_ELEMENTS, LIMITS } from '../src/ui/HudLayout.js';

const memStore = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), m }; };
const seeded = (seed = 1) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

loadGameData();

test('five rarity tiers (design brief), every skin has a valid tier, label and colour; mythics are animated', () => {
  assert.deepEqual(RARITY_ORDER, ['common', 'rare', 'epic', 'legendary', 'mythic']);
  assert.deepEqual(RARITY_COLORS, { common: '#9AA0A6', rare: '#3B82F6', epic: '#9B5DE5', legendary: '#E8B54A', mythic: '#E0263A' });
  assert.deepEqual(RARITY_LABELS, { common: 'معمولی', rare: 'ممتاز', epic: 'حماسی', legendary: 'افسانه‌ای', mythic: 'اسطوره‌ای' });
  // v1.2: 18 universal skins + 16 signature skins (2 per weapon model)
  assert.equal(WEAPON_SKINS.filter(s => !s.weapon).length, 18);
  assert.equal(WEAPON_SKINS.length, 34);
  for (const s of WEAPON_SKINS) assert.ok(RARITY_ORDER.includes(s.rarity), s.id);
  for (const id of ['digital', 'glacier']) assert.equal(WEAPON_SKINS.find(s => s.id === id).rarity, 'rare', 'old uncommon → rare');
  const mythic = WEAPON_SKINS.filter(s => s.rarity === 'mythic');
  assert.deepEqual(mythic.filter(s => !s.weapon).map(s => s.id).sort(), ['circuit', 'nebula']);
  for (const s of mythic) assert.ok(s.animated && s.reactive);
  assert.equal(new Set(WEAPON_SKINS.map(s => s.id)).size, WEAPON_SKINS.length);
});

test('crates come from progression.json: odds sum to 100%, none has a price, black beats field on mythics', () => {
  const raw = PROGRESSION_JSON();
  assert.deepEqual(CRATES.map(c => c.id), raw.crates.map(c => c.id));
  for (const c of CRATES) {
    const o = crateOdds(c); const sum = Object.values(o).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 100) < 1e-9, c.id);
    assert.equal(c.price, undefined, 'crates are never bought');
    assert.ok(!('common' in o), 'commons are free, never in a crate');
  }
  for (const c of raw.crates) assert.equal(c.price, undefined, `${c.id}: no price in the config`);
  assert.ok(crateOdds(getCrate('black')).mythic > crateOdds(getCrate('field')).mythic);
});

test('rolled rarities follow the published odds (Monte Carlo, 40k rolls)', () => {
  const crate = getCrate('field'), odds = crateOdds(crate), rand = seeded(7), n = 40000, hits = {};
  for (let i = 0; i < n; i++) { const r = rollRarity(crate, rand); hits[r] = (hits[r] || 0) + 1; }
  for (const [r, p] of Object.entries(odds)) assert.ok(Math.abs(hits[r] / n * 100 - p) < 1.2, `${r}: ${hits[r] / n * 100} vs ${p}`);
});

test('forced roll (pity) only gives legendary or mythic; rollSkin returns a real skin of the rolled tier', () => {
  const rand = seeded(3);
  for (let i = 0; i < 300; i++) assert.ok(['legendary', 'mythic'].includes(rollRarity(getCrate('field'), rand, { forceHigh: true })));
  for (let i = 0; i < 300; i++) assert.ok(WEAPON_SKINS.includes(rollSkin(getCrate('black'), rand)));
});

test('reel puts the prize exactly at the win index', () => {
  const prize = WEAPON_SKINS.find(s => s.id === 'nebula');
  const { reel, winIndex } = buildReel(getCrate('field'), prize, seeded(9));
  assert.equal(reel.length, 56); assert.equal(reel[winIndex], prize);
  for (const s of reel) assert.ok(WEAPON_SKINS.includes(s));
});

test('wallet: welcome crates, commons owned, opening consumes a crate (never coins), persist', () => {
  const store = memStore(); const w = new Wallet(store);
  assert.equal(w.coins, STARTING_COINS);
  for (const [id, n] of Object.entries(PROGRESSION_JSON().starting)) assert.equal(w.crateCount(id), n, id);
  for (const s of WEAPON_SKINS.filter(s => s.rarity === 'common')) assert.ok(w.owns(s.id));
  assert.ok(!w.owns('nebula'));
  const r = w.open('field', seeded(5));
  assert.ok(r && r.skin);
  assert.equal(w.coins, STARTING_COINS + r.refund, 'opening costs no coins');
  assert.equal(w.crateCount('field'), 0);
  assert.ok(w.owns(r.skin.id));
  assert.equal(w.open('field', seeded(5)), null, 'no crate left');
  w.earn(1e6); assert.equal(w.open('black', seeded(5)), null, 'coins cannot open crates');
  const again = new Wallet(store);
  assert.equal(again.coins, w.coins); assert.ok(again.owns(r.skin.id)); assert.equal(again.opened, 1); assert.equal(again.crateCount('field'), 0, 'welcome gift only once');
});

test('wallet: duplicates follow the config table', () => {
  const w = new Wallet(memStore()); w.grantCrate('field', 400);
  const dupCfg = PROGRESSION_JSON().duplicates;
  let dup = null;
  for (let i = 0; i < 200 && !dup; i++) { const r = w.open('field', seeded(11 + i)); if (r.duplicate) dup = r; }
  assert.ok(dup); assert.equal(dup.refund, dupCfg.coins[dup.skin.rarity]);
  assert.equal(dup.cards, dupCfg.mythic_cards[dup.skin.rarity] || 0);
});

test('wallet: pity guarantees legendary+ within the pity count', () => {
  const w = new Wallet(memStore()); w.grantCrate('field', 100);
  const always0 = () => 0; // always lands on the first (lowest) bucket
  const crate = getCrate('field'); let got = -1;
  for (let i = 1; i <= crate.pity; i++) { const r = w.open('field', always0); if (['legendary', 'mythic'].includes(r.skin.rarity)) { got = i; assert.ok(r.pityHit); break; } }
  assert.equal(got, crate.pity);
  assert.equal(w.pity.field, 0);
});

test('wallet: crates are earned by playing exactly as progression.json says', () => {
  let now = new Date(2026, 10, 27, 12).getTime(); const w = new Wallet(memStore(), () => now);
  const before = { ...w.crates };
  const got = w.rewardMatch({ first: true, won: true, points: 3100, level: 4 });
  const count = (id) => got.filter(g => g.crate.id === id).reduce((a, g) => a + g.count, 0);
  assert.equal(count('operator'), 1, '1st place → operator crate');
  assert.equal(count('field'), 3, 'win + first match today + 3000 points');
  assert.equal(w.crateCount('field'), (before.field || 0) + 3);
  // same day, a loss, few points: nothing
  assert.deepEqual(w.rewardMatch({ first: false, won: false, points: 100, level: 4 }), []);
  // crossing level 5 → black crate; points accumulate across matches (3200 → 6100 crosses 6000)
  const lvl = w.rewardMatch({ points: 2900, level: 5 });
  assert.equal(lvl.find(g => g.crate.id === 'black')?.count, 1);
  assert.equal(lvl.find(g => g.crate.id === 'field')?.count, 1);
  now += 24 * 3600e3; // next day
  assert.equal(w.rewardMatch({ points: 0, level: 5 }).find(g => g.crate.id === 'field')?.count, 1, 'daily first match');
});

test('progression config is validated: junk never throws, unknown crates in earn rules are dropped', async () => {
  const { normalizeProgression } = await import('../src/progression/Crates.js');
  const c = normalizeProgression({ crates: [{ id: 'xx', weights: { epic: -5, rare: 'a', legendary: 2 } }, { id: 'BAD ID' }, null], earn: [{ event: 'match_win', crate: 'nope' }, { event: 'match_win', crate: 'xx', count: -3 }], duplicates: 'zz' });
  assert.deepEqual(c.crates.map(k => k.id), ['xx']);
  assert.equal(c.crates[0].weights.epic, 0); assert.equal(c.crates[0].weights.rare, 0); assert.equal(c.crates[0].weights.legendary, 2);
  assert.equal(c.earn.length, 1); assert.equal(c.earn[0].count, 1);
  assert.doesNotThrow(() => normalizeProgression(null));
  assert.equal(getProgression().crates.length, PROGRESSION_JSON().crates.length, 'normalising does not replace the live config');
});

test('wallet survives corrupt storage and unknown skin ids', () => {
  const s = memStore(); s.setItem('rof-wallet-v1', '{bad json');
  assert.equal(new Wallet(s).coins, STARTING_COINS);
  s.setItem('rof-wallet-v1', JSON.stringify({ coins: -50, owned: ['nope', 'nebula'] }));
  const w = new Wallet(s); assert.equal(w.coins, 0); assert.ok(w.owns('nebula')); assert.ok(!w.owns('nope'));
});

test('match reward grows with performance and is capped', () => {
  assert.ok(matchReward({}) > 0);
  assert.ok(matchReward({ kills: 20, points: 3000, bestStreak: 8 }) > matchReward({ kills: 3 }));
  assert.equal(matchReward({ kills: 9999, points: 1e7, wave: 99 }), 600);
});

test('HUD layout code round-trips and only stores changed elements', () => {
  const layout = { 'touch-fire': { x: -12.3, y: -20, s: 1.35, o: .8 }, radar: { x: 0, y: 0, s: 1, o: .4 }, 'top-bar': { x: 0, y: 0, s: 1, o: 1 } };
  const code = encodeLayout(layout);
  assert.match(code, /^ROF1-[A-Za-z0-9_-]+$/);
  const back = decodeLayout(code);
  assert.deepEqual(back, normalizeLayout(layout));
  assert.ok(!('top-bar' in back));
  assert.deepEqual(decodeLayout(encodeLayout({})), {});
});

test('HUD layout decoding rejects junk and clamps hostile values', () => {
  for (const bad of ['', 'hello', 'ROF1-%%%', 'ROF1-' + Buffer.from('zz:1,2,3,4').toString('base64'), null, 42]) assert.equal(decodeLayout(bad), null, String(bad));
  const evil = 'ROF1-' + Buffer.from('0:9999,-9999,50,0').toString('base64').replace(/=+$/, '');
  const l = decodeLayout(evil);
  assert.deepEqual(l[HUD_ELEMENTS[0].id], { x: LIMITS.offset, y: -LIMITS.offset, s: LIMITS.scaleMax, o: LIMITS.opacityMin });
  assert.deepEqual(normalizeEntry({ x: NaN, s: 'big' }), { x: 0, y: 0, s: 1, o: 1 });
});

test('HUD layouts: 3 slots, active slot and snap persist', () => {
  const store = memStore(); const h = new HudLayouts(store);
  assert.equal(h.slots.length, 3); assert.equal(h.active, 0); assert.equal(h.snap, true);
  h.active = 2; h.current = { radar: { x: 5, y: 5, s: 1, o: .5 } }; h.snap = false; h.save();
  const again = new HudLayouts(store);
  assert.equal(again.active, 2); assert.equal(again.snap, false); assert.deepEqual(again.current, { radar: { x: 5, y: 5, s: 1, o: .5 } });
  assert.deepEqual(again.slots[0], {});
  assert.equal(snapValue(3.4, 1), 3); assert.equal(snapValue(3.6, 1), 4); assert.equal(snapValue(3.37, 0), 3.37);
});

import { skylineLayout, SKYLINE_MODELS } from '../src/render/Skyline.js';
import { readFileSync, existsSync } from 'node:fs';

test('skyline stays fully outside the 60 m arena walls and is deterministic', () => {
  const layout = skylineLayout({ half: 30 });
  assert.ok(layout.length > 40);
  assert.deepEqual(layout, skylineLayout({ half: 30 }));
  for (const [id, x, z, rot, s] of layout) {
    assert.ok(SKYLINE_MODELS[id], id);
    const [w, d] = SKYLINE_MODELS[id]; const quarter = Math.abs(Math.sin(rot)) > .7;
    const hx = (quarter ? d : w) * s / 2, hz = (quarter ? w : d) * s / 2;
    // the footprint box must not overlap the arena incl. the 1 m wall
    const insideX = Math.abs(x) - hx < 31, insideZ = Math.abs(z) - hz < 31;
    assert.ok(!(insideX && insideZ), `${id} at ${x},${z} intrudes`);
  }
});

test('every skyline model ships with its texture and CC0 licence', () => {
  const dir = new URL('../public/third-party/kenney-city-industrial/', import.meta.url);
  for (const id of Object.keys(SKYLINE_MODELS)) assert.ok(existsSync(new URL(id + '.glb', dir)), id);
  assert.ok(existsSync(new URL('Textures/colormap.png', dir)));
  assert.match(readFileSync(new URL('License.txt', dir), 'utf8'), /Creative Commons Zero, CC0/);
});
