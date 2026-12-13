import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MatchStats, updateWinStreak, boardHtml, WIN_STREAK_KEY } from '../src/modes/MatchStats.js';

const roster = [{ name: 'آرش', team: 'ally' }, { name: 'کاوه', team: 'ally' }, { name: 'شغال', team: 'enemy' }, { name: 'گرگ', team: 'enemy' }];

test('results: kills / deaths / score per player from player kills, bot kills and player deaths', () => {
  const m = new MatchStats(); m.reset(roster);
  m.playerKill('شغال', { points: 150, headshot: true });
  m.playerKill('گرگ', { points: 100 });
  m.botKill('آرش', 'گرگ', 'ally');
  m.botKill('شغال', 'کاوه', 'enemy');
  m.playerDied('شغال');
  m.playerDied(null); // fall / explosion: no killer credited
  const you = m.you;
  assert.deepEqual([you.kills, you.deaths, you.score, you.headshots], [2, 2, 250, 1]);
  const row = n => m.rows.get(n);
  assert.deepEqual([row('شغال').kills, row('شغال').deaths, row('شغال').score], [2, 1, 200]);
  assert.deepEqual([row('گرگ').kills, row('گرگ').deaths], [0, 2]);
  assert.deepEqual([row('آرش').kills, row('کاوه').deaths], [1, 1]);
  // unknown names (feed placeholders) are ignored, new names join the right team
  m.botKill('—', 'آرش', null); assert.equal(row('آرش').deaths, 1); assert.ok(!m.rows.has('—'));
  m.botKill('پلنگ', 'کاوه', 'enemy'); assert.equal(row('پلنگ').team, 'enemy');
  // zombies / training have no names → only the player's row moves
  const z = new MatchStats(); z.reset([]); z.playerKill(null, { points: 50 }); assert.equal(z.rows.size, 1); assert.equal(z.you.kills, 1);
});

test('results: accuracy and headshot rate (clamped, no NaN), tables sorted, MVP from the winning team', () => {
  const m = new MatchStats(); m.reset(roster);
  assert.equal(m.accuracy(), 0); assert.equal(m.headshotRate(), 0);
  for (let i = 0; i < 10; i++) m.shot();
  for (let i = 0; i < 4; i++) m.hit(i === 0);
  assert.equal(m.accuracy(), 40); assert.equal(m.headshotRate(), 25);
  for (let i = 0; i < 30; i++) m.hit(); assert.equal(m.accuracy(), 100, 'pellets never exceed 100 %');
  m.playerKill('شغال', { points: 100 });
  m.botKill('گرگ', 'آرش', 'enemy'); m.botKill('گرگ', 'کاوه', 'enemy'); m.botKill('شغال', 'آرش', 'enemy');
  assert.deepEqual(m.table('enemy').map(r => r.name), ['گرگ', 'شغال']);
  assert.equal(m.table('ally')[0].name, 'تو');
  assert.equal(m.mvp('win'), 'تو');
  assert.equal(m.mvp('lose'), 'گرگ');
  assert.equal(m.mvp('draw'), 'گرگ');
  const e = new MatchStats(); e.reset(roster); assert.equal(e.mvp('win'), null, 'no MVP without kills');
});

test('results: win streak — win adds, loss resets, draw / no result keeps; best kept; corrupt storage safe', () => {
  const store = new Map(); const st = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.deepEqual(updateWinStreak(st, 'win'), { cur: 1, best: 1 });
  assert.deepEqual(updateWinStreak(st, 'win'), { cur: 2, best: 2 });
  assert.deepEqual(updateWinStreak(st, 'draw'), { cur: 2, best: 2 });
  assert.deepEqual(updateWinStreak(st, null), { cur: 2, best: 2 });
  assert.deepEqual(updateWinStreak(st, 'lose'), { cur: 0, best: 2 });
  store.set(WIN_STREAK_KEY, '{oops'); assert.deepEqual(updateWinStreak(st, 'win'), { cur: 1, best: 1 });
  assert.deepEqual(updateWinStreak(null, 'win'), { cur: 1, best: 1 });
});

test('results: scoreboard markup — both teams, scores, you + MVP rows, Persian digits, names escaped', () => {
  const m = new MatchStats(); m.reset([...roster, { name: '<b>x</b>', team: 'enemy' }]);
  m.playerKill('شغال', { points: 120 });
  const h = boardHtml(m, { result: 'win', allyScore: 40, enemyScore: 31 });
  assert.match(h, /board-team ally/); assert.match(h, /board-team enemy/);
  assert.match(h, /تیم شما/); assert.match(h, /۴۰/); assert.match(h, /۱۲۰/);
  assert.match(h, /board-row you mvp/); assert.match(h, /<em>MVP<\/em>/);
  assert.doesNotMatch(h, /<b><b>x/); assert.match(h, /&lt;b&gt;x/);
  assert.doesNotMatch(h.replace(/<[^>]+>/g, ''), /[0-9]/, 'Persian digits only in the visible text');
  assert.match(boardHtml(m, { lang: 'en' }), /YOUR TEAM/);
});

test('results: wired into the game-over screen', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const modeSrc = readFileSync(new URL('../src/match/ModeControllersBinder.js', import.meta.url), 'utf8');
  const combatSrc = readFileSync(new URL('../src/match/CombatFeedbackBinder.js', import.meta.url), 'utf8');
  const lifecycle = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');
  const combined = `${main}\n${modeSrc}\n${combatSrc}\n${lifecycle}`;
  const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
  for (const id of ['final-acc', 'final-hsrate', 'final-winstreak', 'final-board']) assert.match(html, new RegExp(`id="${id}"`), id);
  for (const hook of ['matchStats.shot()', 'matchStats.hit(', 'matchStats.playerKill(', 'matchStats.botKill(', 'matchStats.playerDied(', 'matchStats.reset(', 'settleMatch(', 'boardHtml(']) assert.ok(combined.includes(hook), hook);
  assert.equal((combined.match(/matchStats\.playerDied\(/g) || []).length, 3, 'team, S&D and FFA deaths');
  assert.match(css, /#game-over\.has-board \.compact-panel \{ width: min\(100%, 860px\); display: grid;/);
});
