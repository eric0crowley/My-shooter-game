import test from 'node:test';
import assert from 'node:assert/strict';
import { ScoreKeeper, loadBest, saveBest, KILL_POINTS } from '../src/ui/CombatFeed.js';
import { applyModelStats, getModelSpec, WEAPON_MODELS } from '../src/progression/Loadout.js';

test('score keeper: points, headshot/explosion bonuses, multi-kills and streaks', () => {
  const k = new ScoreKeeper();
  let r = k.kill({ time: 0, victim: 'walker' });
  assert.equal(r.points, KILL_POINTS.walker); assert.equal(r.chainName, null);
  r = k.kill({ time: 2, victim: 'breaker', headshot: true });
  assert.equal(r.chainName, 'دوبل کیل'); assert.equal(r.points, 300 + 50 + 50);
  r = k.kill({ time: 5.5, victim: 'stalker', explosion: true });
  assert.equal(r.chainName, 'تریپل کیل'); assert.equal(r.points, 150 + 25 + 100);
  r = k.kill({ time: 20, victim: 'bot' });
  assert.equal(r.chainName, null);
  r = k.kill({ time: 40, victim: 'walker' });
  assert.equal(r.streakName, 'پنج حذف بی‌وقفه'); assert.equal(k.bestStreak, 5); assert.equal(k.headshots, 1);
  const total = k.score; k.died();
  assert.equal(k.streak, 0); assert.equal(k.score, total); assert.equal(k.bestStreak, 5);
  k.reset(); assert.equal(k.score, 0);
});

test('best score is stored per mode and only when beaten', () => {
  const m = new Map(); const st = { getItem: x => m.get(x) ?? null, setItem: (x, v) => m.set(x, v) };
  assert.equal(loadBest(st, 'zombie'), 0);
  assert.ok(saveBest(st, 'zombie', 900)); assert.ok(!saveBest(st, 'zombie', 500));
  assert.equal(loadBest(st, 'zombie'), 900); assert.equal(loadBest(st, 'training'), 0);
  assert.equal(loadBest({ getItem: () => '{bad' }, 'zombie'), 0);
});

test('weapon models change stats in the intended direction', () => {
  const base = { damage: 22, fireRate: .1, spread: .012, mag: 30, reload: 1.4 };
  const ak = applyModelStats(base, getModelSpec('rifle', 'ak47'));
  const m4 = applyModelStats(base, getModelSpec('rifle', 'm4a1'));
  assert.ok(ak.damage > base.damage && ak.fireRate > base.fireRate && ak.spread > base.spread);
  assert.ok(m4.damage < base.damage && m4.fireRate < base.fireRate && m4.spread < base.spread);
  assert.deepEqual(applyModelStats(base, getModelSpec('rifle', 'carbine')), { ...base, recoil: 1 });
  assert.ok(ak.recoil > 1 && m4.recoil < 1);
  for (const list of Object.values(WEAPON_MODELS)) for (const m of list) assert.ok(m.stats && typeof m.blurb === 'string', m.id);
});
