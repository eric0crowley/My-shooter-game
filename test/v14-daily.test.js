import test from 'node:test';
import assert from 'node:assert/strict';
import { DailyChallenges, dailyFor, dayKey, DAILY_POOL, DAILY_COUNT } from '../src/progression/Daily.js';
import { matchXp } from '../src/progression/PlayerCard.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('daily: three distinct challenges, same all day, different over a week, needs inside the pool range', () => {
  const a = dailyFor('2026-11-27'), b = dailyFor('2026-11-27');
  assert.deepEqual(a, b);
  assert.equal(a.length, DAILY_COUNT); assert.equal(new Set(a.map(c => c.id)).size, DAILY_COUNT);
  for (const c of a) { const p = DAILY_POOL.find(x => x.id === c.id); assert.ok(c.need >= p.n[0] && c.need <= p.n[1]); assert.ok(c.text.includes(new Intl.NumberFormat('fa-IR').format(c.need)), c.text); }
  const week = new Set(); for (let d = 1; d <= 7; d++) week.add(dailyFor(`2026-12-0${d}`).map(c => c.id).join());
  assert.ok(week.size >= 4, 'varies day to day');
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('daily: progress sums (or keeps the best for chains), finishes once, persists, rolls over at midnight', () => {
  const store = mem(); let now = new Date(2026, 10, 27, 10);
  const d = new DailyChallenges(store, () => now);
  // force a known set for the test
  d.list = [{ id: 'kills', ev: 'kill', need: 3, text: '3', coins: 10, xp: 20 }, { id: 'chain', ev: 'chain', need: 5, best: true, text: '5', coins: 10, xp: 20 }];
  const keep = d.list; d.ensureToday = function () { return (this.list = keep); };
  assert.deepEqual(d.record('kill'), []); d.record('kill');
  assert.equal(d.record('kill').length, 1);
  assert.deepEqual(d.record('kill'), [], 'once');
  d.record('chain', 3); d.record('chain', 2);
  assert.equal(d.status().find(c => c.id === 'chain').have, 3, 'best, not sum');
  assert.equal(d.record('chain', 6)[0].id, 'chain');
  const again = new DailyChallenges(store, () => now);
  assert.equal(again.done.kills, true); assert.equal(again.progress.kills, 3);
  now = new Date(2026, 10, 28, 0, 1);
  again.ensureToday();
  assert.deepEqual(again.done, {}); assert.equal(again.day, '2026-11-28');
  assert.equal(matchXp({ score: 100, kills: 2, bonus: 170 }) - matchXp({ score: 100, kills: 2 }), 170);
});
