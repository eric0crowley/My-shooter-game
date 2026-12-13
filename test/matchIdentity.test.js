import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchStats, boardHtml } from '../src/modes/MatchStats.js';
import { lineup, botLikes } from '../src/ui/Squad.js';
const a = { id: 'bot:1', name: 'هم‌نام', team: 'ally' };
const b = { id: 'bot:2', name: 'هم‌نام', team: 'enemy' };
const c = { id: 'bot:3', name: 'تو', team: 'enemy' };
function stats() { const m = new MatchStats(); m.reset([a, b, c]); return m; }
test('C21 stable roster IDs preserve identical display names, including local player name', () => {
  const m = stats(); assert.equal(m.rows.size, 4);
  assert.notEqual(m.row(a), m.row(b)); assert.notEqual(m.row(c), m.you);
});
test('C21 bot and player kill/death attribution uses actor ID', () => {
  const m = stats(); m.botKill(a, b, 'ally'); m.playerKill(c, { points: 150, headshot: true }); m.playerDied(b);
  assert.deepEqual([m.row(a).kills, m.row(a).deaths], [1, 0]);
  assert.deepEqual([m.row(b).kills, m.row(b).deaths], [1, 1]);
  assert.deepEqual([m.row(c).kills, m.row(c).deaths], [0, 1]);
  assert.deepEqual([m.you.kills, m.you.deaths, m.you.score], [1, 1, 150]);
});
test('C21 ID-only event still resolves renamed actor', () => {
  const m = stats(); m.playerKill({ id: b.id, name: 'نام تازه' });
  assert.equal(m.row(b).deaths, 1); assert.equal(m.rows.size, 4);
});
test('C21 ambiguous legacy name is ignored rather than crediting an arbitrary actor', () => {
  const m = stats(); m.playerDied(a.name);
  assert.equal(m.row(a).kills, 0); assert.equal(m.row(b).kills, 0);
  assert.equal(m.rows.size, 4); assert.equal(m.you.deaths, 1);
});
test('C21 MVP identity singles out exactly one same-name row and lineup member', () => {
  const m = stats(); m.botKill(b, a, 'enemy');
  assert.equal(m.mvpRow('lose').id, b.id);
  const h = boardHtml(m, { result: 'lose' });
  assert.equal((h.match(/<em>MVP<\/em>/g) || []).length, 1);
  const members = lineup([m.row(a), m.row(b)], { mvpId: b.id });
  assert.deepEqual(members.map(r => r.mvp), [false, true]);
  assert.deepEqual(members.map(r => r.id), [a.id, b.id]);
});
test('C21 likes address identity rather than a duplicate display name', () => {
  const likes = botLikes([{ ...a }, { ...b, mvp: true }, { id: 'local', name: 'تو', you: true }], () => .9);
  assert.equal(likes.find(l => l.from === a.name).toId, b.id);
});
test('C21 local identity and winning-team MVP survive reset', () => {
  const m = stats(); m.playerKill(b); const old = m.you;
  m.reset([a, b]); assert.notEqual(old, m.you);
  assert.equal(m.you.kills, 0); assert.equal(m.mvpRow(), null);
  m.botKill(a, b, 'ally'); assert.equal(m.mvpRow('win').id, a.id);
});

test('C21 legacy rosters with duplicate names also keep separate rows', () => {
  const m = new MatchStats(); m.reset([{ name: 'تو', team: 'enemy' }, { name: 'A' }, { name: 'A' }]);
  assert.equal(m.rows.size, 4); assert.equal(m.table('enemy').length, 3);
  assert.equal(m.row('A'), null);
});

import { PostMatchScreen } from '../src/ui/PostMatch.js';
test('C21 actual post-match like counter updates the second same-name identity only', () => {
  const pm = new PostMatchScreen(null, null, { lang: () => 'en' });
  pm.members = [a, b]; pm.count = new Map([[a.id, 0], [b.id, 0]]);
  const labels = [{ textContent: '0' }, { textContent: '0' }];
  pm.cards = labels.map(label => ({ querySelector: () => label, classList: { add() {}, remove() {} } }));
  pm.addLike(b.id);
  assert.deepEqual(labels.map(l => l.textContent), ['0', '1']);
  assert.equal(pm.count.get(a.id), 0); assert.equal(pm.count.get(b.id), 1);
});

import { readFileSync } from 'node:fs';
test('C21 game wiring sends actor IDs on every statistics path, and MVP ID to post-match', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const modeSrc = readFileSync(new URL('../src/match/ModeControllersBinder.js', import.meta.url), 'utf8');
  const combatSrc = readFileSync(new URL('../src/match/CombatFeedbackBinder.js', import.meta.url), 'utf8');
  const lifecycle = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');
  const combined = `${main}\n${modeSrc}\n${combatSrc}`;
  assert.match(main, /id: `bot:\$\{e.netId\}`/);
  assert.match(lifecycle, /matchStats.reset\(enemyMgr.enemies.filter\(e => e.sndName\).map\(statsActor\)\)/);
  assert.match(combined, /matchStats.playerKill\(statsActor\(enemy\)/);
  assert.equal((combined.match(/matchStats.playerDied\(statsActor\(by\)\)/g) || []).length, 3, 'team, S&D and FFA death paths all keep the actor id');
  assert.match(combined, /matchStats.botKill\(statsActor\(by\), statsActor\(enemy\)/);
  assert.match(lifecycle, /mvpId: matchStats.mvpRow\(result\)\?\.id/);
});
