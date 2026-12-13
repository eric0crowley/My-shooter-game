import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mateSkin, mateLevel, lobbySquad, lineup, botLikes } from '../src/ui/Squad.js';
import { OPERATOR_SKINS, getOperatorSkin } from '../src/characters/OperatorSkins.js';
import { PostMatchScreen, POST_MATCH_SECONDS } from '../src/ui/PostMatch.js';

test('squad: a stable operator + level per teammate, never mythic, never the player\'s own skin', () => {
  for (const name of ['آرش', 'کاوه', 'بهرام', 'سهراب', 'Reza']) {
    for (const avoid of [null, ...OPERATOR_SKINS.map(s => s.id)]) {
      const id = mateSkin(name, avoid);
      assert.equal(id, mateSkin(name, avoid), 'stable');
      assert.notEqual(id, avoid); assert.notEqual(getOperatorSkin(id).rarity, 'mythic');
    }
    for (const lv of [1, 7, 50]) { const l = mateLevel(name, lv); assert.ok(l >= 1 && l <= 50 && Math.abs(l - lv) <= 4, `${name} ${lv} ${l}`); }
  }
  assert.ok(new Set(['آرش', 'کاوه', 'بهرام', 'سهراب'].map(n => mateSkin(n))).size >= 2, 'not everyone in the same skin');
});

test('squad: lobby mates — LAN peers first, then bots, no duplicates', () => {
  const s = lobbySquad({ count: 2, playerLevel: 5, playerSkin: 'op-ranger' });
  assert.deepEqual(s.map(m => m.name), ['آرش', 'کاوه']);
  assert.ok(s.every(m => !m.lan && m.skin !== 'op-ranger' && m.level >= 1));
  const p = lobbySquad({ count: 3, peers: ['Sara', 'آرش'] });
  assert.deepEqual(p.map(m => m.name), ['Sara', 'آرش', 'کاوه']);
  assert.deepEqual(p.map(m => m.lan), [true, true, false]);
});

test('squad: post-match line-up — best in the middle, centre-out slots, you keep your operator, MVP flagged', () => {
  const rows = [{ name: 'تو', you: true, kills: 9, deaths: 2, score: 1200 }, { name: 'آرش', kills: 5 }, { name: 'کاوه', kills: 3 }, { name: 'بهرام', kills: 1 }, { name: 'سهراب', kills: 0 }];
  const L = lineup(rows, { youSkin: 'op-phoenix', playerLevel: 12, mvp: 'تو' });
  assert.equal(L.length, 4, 'four at most');
  assert.deepEqual(L.map(m => m.x), [.66, -.66, 1.98, -1.98]);
  assert.equal(L[0].skin, 'op-phoenix'); assert.equal(L[0].level, 12); assert.ok(L[0].mvp && L[0].you);
  assert.ok(L.slice(1).every(m => !m.mvp && m.skin !== 'op-phoenix'));
  assert.deepEqual(lineup(rows.slice(0, 3)).map(m => m.x), [0, 1.35, -1.35]);
  assert.deepEqual(lineup(rows.slice(0, 1)).map(m => m.x), [0]);
  // slots never overlap: ≥ 1.3 m between neighbours
  const xs = L.map(m => m.x).sort((a, b) => a - b); for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 1.3);
});

test('squad: bot likes — every bot likes the MVP (or you), never themselves, in time order', () => {
  const L = lineup([{ name: 'تو', you: true, kills: 1 }, { name: 'آرش', kills: 6 }, { name: 'کاوه', kills: 2 }], { mvp: 'آرش' });
  for (const r of [0, .5, .99]) {
    const likes = botLikes(L, () => r);
    assert.ok(likes.every(l => l.from !== l.to && l.from !== 'تو'));
    assert.ok(likes.some(l => l.from === 'کاوه' && l.to === 'آرش'));
    for (let i = 1; i < likes.length; i++) assert.ok(likes[i].at >= likes[i - 1].at);
    assert.ok(likes.every(l => l.at > 0 && l.at < POST_MATCH_SECONDS));
  }
  const noMvp = lineup([{ name: 'تو', you: true }, { name: 'آرش' }]);
  assert.ok(botLikes(noMvp, () => .1).some(l => l.to === 'تو'));
});

test('post-match: skipped (callback runs at once) without a stage or rows; closes without the callback', () => {
  let n = 0;
  const pm = new PostMatchScreen(null, null);
  assert.equal(pm.available, false);
  assert.equal(pm.show({ rows: [{ name: 'تو', you: true }] }, () => n++), false); assert.equal(n, 1);
  const calls = [];
  const stage = { setSquad: (m, mode) => calls.push(mode), squadPoints: () => [] };
  const el = { querySelector: () => null, style: {}, classList: { remove() {} } };
  const pm2 = new PostMatchScreen(el, stage, { seconds: 5 });
  assert.equal(pm2.show({ rows: [] }, () => n++), false); assert.equal(n, 2);
  pm2.open = true; pm2.done = () => n++; pm2.close(); assert.equal(n, 2, 'close() skips the callback'); assert.deepEqual(calls, ['lobby']);
});

test('squad + post-match wiring: stage modes, tags, the results wait for the line-up', () => {
  const stage = readFileSync(new URL('../src/ui/MenuStage.js', import.meta.url), 'utf8');
  const lobby = readFileSync(new URL('../src/match/LobbyMenuBinder.js', import.meta.url), 'utf8');
  const lifecycle = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
  for (const k of ['async setSquad(', "this.squadMode === 'lineup'", 'squadPoints()', 'updateTags()', 'setSquadVisible(']) assert.ok(stage.includes(k), k);
  assert.match(html, /id="post-match"/); assert.match(html, /id="squad-tags"/); assert.match(html, /data-pm-continue/);
  assert.match(lifecycle, /postMatch\.show\(\{ rows: matchStats\.table\('ally'\)/);
  assert.match(lifecycle, /const showResults = \(\) => \{ overScreen\.style\.display = 'flex'; startVote\(\); \}/);
  assert.match(lifecycle, /postMatch\.close\(\);\n\s+stopVote\(\);/, 'menu / restart close the line-up');
  assert.match(lobby, /setSquadVisible\(id !== 'operator' && id !== 'loadout'\)/, 'the operator tab shows only your operator');
  assert.match(css, /#start-screen\[data-tab="play"\] \.squad-tags/);
});
