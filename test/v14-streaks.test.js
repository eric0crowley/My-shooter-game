import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StreakTracker, KILLSTREAKS, SKILL_CARDS, MAX_STREAKS, normalizeStreakPrefs, toggleStreak, defaultStreakPrefs, loadStreakPrefs, saveStreakPrefs, skillPerks, airstrikePoints, usesStreaks, usesSkillCard, shouldShowEnemyOnRadar } from '../src/combat/Killstreaks.js';
import { PERKS } from '../src/combat/Perks.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('killstreaks: earned at the exact life streak, queued once, survive until used, oldest first', () => {
  const t = new StreakTracker(['airstrike', 'resupply', 'uav']);
  assert.deepEqual(t.selected, ['resupply', 'uav', 'airstrike'], 'sorted by cost');
  assert.deepEqual(t.onKill(1), []);
  assert.deepEqual(t.onKill(2), ['resupply']);
  assert.deepEqual(t.onKill(3), ['uav']);
  assert.equal(t.next, 'resupply');
  assert.deepEqual(t.progress(3), { id: 'airstrike', have: 3, need: 5 });
  // death resets the life streak (ScoreKeeper), not the earned queue; earning the same again does not duplicate
  assert.deepEqual(t.onKill(2), []);
  assert.equal(t.use(), 'resupply'); assert.equal(t.use(), 'uav'); assert.equal(t.use(), null);
  assert.deepEqual(t.onKill(5), ['airstrike']);
  assert.equal(t.progress(9), null);
  t.reset(); assert.equal(t.next, null);
  assert.ok(usesStreaks('tdm') && usesStreaks('dom') && usesStreaks('training'));
  assert.ok(!usesStreaks('snd') && !usesStreaks('zombie') && !usesStreaks('gungame'));
  assert.ok(usesSkillCard('snd') && !usesSkillCard('zombie'));
});

test('loadout cards: 1..3 streaks, a skill card mapped to a real perk, persisted and sanitised', () => {
  let p = defaultStreakPrefs();
  assert.equal(p.streaks.length, MAX_STREAKS);
  p = toggleStreak(p, 'barrage');
  assert.equal(p.streaks.length, MAX_STREAKS); assert.ok(p.streaks.includes('barrage'));
  p = toggleStreak(toggleStreak(toggleStreak(p, p.streaks[0]), p.streaks[1]), 'nope');
  assert.ok(p.streaks.length >= 1);
  const one = normalizeStreakPrefs({ streaks: ['uav'] });
  assert.deepEqual(toggleStreak(one, 'uav').streaks, ['uav'], 'never empty');
  assert.deepEqual(normalizeStreakPrefs({ streaks: ['x', 'uav', 'uav'], skill: 'bad' }), { streaks: ['uav'], skill: 'hands' });
  const s = mem(); saveStreakPrefs(s, { streaks: ['barrage', 'uav'], skill: 'tough' });
  assert.deepEqual(loadStreakPrefs(s), { streaks: ['uav', 'barrage'], skill: 'tough' });
  for (const c of SKILL_CARDS) { const perks = skillPerks(c.id); const [id] = Object.keys(perks); assert.ok(PERKS.some(x => x.id === id), c.id); }
  assert.ok(KILLSTREAKS.every((k, i) => i === 0 || k.kills > KILLSTREAKS[i - 1].kills));
});

test('airstrike: five points on the aim line centred on the target; wiring present in main/HUD', () => {
  const pts = airstrikePoints({ x: 10, z: 0 }, 0, 5, 3);
  assert.equal(pts.length, 5);
  assert.deepEqual(pts[2], { x: 10, z: 0 });
  assert.ok(pts.every(p => Math.abs(p.x - 10) < 1e-9), 'yaw 0 looks along -z');
  assert.ok(Math.abs(pts[0].z - 6) < 1e-9 && Math.abs(pts[4].z + 6) < 1e-9);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const frameHud = readFileSync(new URL('../src/hud/FrameHud.js', import.meta.url), 'utf8');
  const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(main, /streakTracker\.onKill\(scoreKeeper\.streak\)/);
  assert.match(main, /selfDamage: false/);
  assert.match(frameLoop, /updateRadar\(dt\);/);
  assert.match(frameHud, /enemyMgr\.elapsed < getUavUntil\(\)/);
  assert.match(html, /id="streak-btn"/); assert.match(html, /id="streak-menu"/);
});

test('P0 4.4: enemies are hidden on radar in all modes unless UAV is active (no firing reveal)', () => {
  const enemy = { alive: true, team: 'enemy', lastShotAt: 9.9 };
  const ally = { alive: true, team: 'ally', lastShotAt: 9.9 };
  const dead = { alive: false, team: 'enemy', lastShotAt: 9.9 };
  assert.equal(shouldShowEnemyOnRadar(enemy, false), false);
  assert.equal(shouldShowEnemyOnRadar(enemy, true), true);
  assert.equal(shouldShowEnemyOnRadar(ally, true), false);
  assert.equal(shouldShowEnemyOnRadar(dead, true), false);

  // Expiry boundary: active only while elapsed < uavUntil (never at elapsed >= uavUntil)
  const uavUntil = 12.0;
  assert.equal(shouldShowEnemyOnRadar(enemy, 11.99 < uavUntil), true);
  assert.equal(shouldShowEnemyOnRadar(enemy, 12.0 < uavUntil), false);
  assert.equal(shouldShowEnemyOnRadar(enemy, 12.5 < uavUntil), false);

  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const frameHud = readFileSync(new URL('../src/hud/FrameHud.js', import.meta.url), 'utf8');
  const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  const radarBlock = frameHud.slice(frameHud.indexOf('export function createRadarUpdater('), frameHud.indexOf('export function syncScopeAndOpticOverlay('));
  assert.match(radarBlock, /shouldShowEnemyOnRadar\(e,\s*uavActive\)/);
  assert.doesNotMatch(radarBlock, /lastShotAt/);
  assert.doesNotMatch(radarBlock, /teamOrSnd/);
  assert.match(frameLoop, /if \(preferences\.showRadar\) updateRadar\(dt\);/);

  // Allies, storm, marks and waypoint remain wired in radar.update payload
  assert.match(radarBlock, /marks:/);
  assert.match(radarBlock, /storm:/);
  assert.match(radarBlock, /waypoint:/);
  assert.match(radarBlock, /allies:\s*radarAllies/);
});
