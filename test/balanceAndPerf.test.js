import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { BOT_DIFFICULTY, botDamage, botHitChance, getBotDifficulty } from '../src/ai/BotDifficulty.js';
import { WEAPONS } from '../src/player/Weapon.js';
import { Radar } from '../src/ui/Radar.js';
import { NavigationGrid } from '../src/ai/Navigation.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// ------------------------------------------------------------------ balance: how fast can a bot kill you
/**
 * Expected seconds a single bot needs to kill a standing player, straight from the tuning table:
 * shots = health / damage, each shot lands with probability `botHitChance` at 6 m, and shots are
 * `fireRate` apart.
 */
function secondsToKill(difficulty, health = 100) {
  const tuning = getBotDifficulty(difficulty);
  const damage = botDamage(difficulty, 12);
  const chance = botHitChance({ difficulty, distance: 6, shootRange: 22, targetSpeed: 0, sinceContact: 9 });
  const shots = Math.ceil(health / damage);
  return (shots / chance) * tuning.fireRate;
}

test('v1.9.2 balance: a bot hit hurts more, and the three difficulties finally differ', () => {
  assert.equal(botDamage('easy', 12), 10);
  assert.equal(botDamage('normal', 12), 12);
  assert.equal(botDamage('hard', 12), 15);
  // a bot that already carries its own damage (older data / LAN peer) is scaled, not replaced
  assert.equal(botDamage('normal', 10), 10);
  assert.equal(botDamage('hard', 10), 13);
  // nonsense never produces a zero-damage bot that can never kill anything
  assert.ok(botDamage('nonsense', NaN) > 0);
});

test('v1.9.2 balance: easier difficulties stay easier, and a normal bot is no longer harmless', () => {
  const easy = secondsToKill('easy'), normal = secondsToKill('normal'), hard = secondsToKill('hard');
  assert.ok(easy > normal && normal > hard, `easy ${easy} normal ${normal} hard ${hard}`);
  // before this change one normal bot needed ~38 s of standing in the open; that read as "bots are dumb"
  assert.ok(normal < 30, `normal bot still needs ${normal.toFixed(1)} s to kill a standing player`);
  assert.ok(hard < 20, `hard bot needs ${hard.toFixed(1)} s`);
  // and it is still not an aimbot: even on hard you get several seconds to react
  assert.ok(hard > 6, `hard bot is too lethal: ${hard.toFixed(1)} s`);
  assert.ok(BOT_DIFFICULTY.normal.damage > BOT_DIFFICULTY.easy.damage);
});

test('v1.9.2 balance: the shotgun can finally one-shot at point blank', () => {
  const shotgun = WEAPONS.find((w) => w.id === 'shotgun');
  assert.ok(shotgun, 'shotgun missing');
  const pointBlank = shotgun.damage * shotgun.pellets;
  assert.ok(pointBlank >= 100, `point-blank shotgun does ${pointBlank} damage against a 100 HP bot`);
  // but not by a silly margin: a second target must still need a second shell
  assert.ok(pointBlank < 200, 'the shotgun must not one-shot two enemies');
});

// ------------------------------------------------------------------ radar: build the data only when it draws
test('v1.9.2: the radar collects its data 15 times a second, not on every frame', () => {
  const noop = () => {};
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => { t[k] = v; return true; } });
  const canvas = { clientWidth: 132, width: 132, height: 132, getContext: () => ctx };
  const radar = new Radar(canvas, [], 40, 26);
  let built = 0;
  const frames = 60; // one second at 60 FPS
  for (let i = 0; i < frames; i++) radar.update(1 / 60, () => { built++; return { position: { x: 0, z: 0 }, yaw: 0 }; });
  // ~15 draws a second (the timer is reset to 1/15), definitely not one per frame
  assert.ok(built >= 12 && built <= 16, `the radar data was built ${built} times in one second`);
  assert.ok(built <= frames / 3, 'most frames must skip the collection entirely');

  // a plain object still works for callers that already have the data
  const before = built;
  radar.timer = 0;
  radar.update(0, { position: { x: 0, z: 0 }, yaw: 0 });
  assert.equal(built, before, 'an object argument is drawn, not called');
});

// ------------------------------------------------------------------ pathfinding: same answers, no new buffers
test('v1.9.2: A-star reuses its scratch buffers and still returns the same paths', () => {
  const boxes = [
    { minX: -20, maxX: -19, minZ: -20, maxZ: 20, minY: 0, maxY: 4 }, { minX: 19, maxX: 20, minZ: -20, maxZ: 20, minY: 0, maxY: 4 },
    { minX: -20, maxX: 20, minZ: -20, maxZ: -19, minY: 0, maxY: 4 }, { minX: -20, maxX: 20, minZ: 19, maxZ: 20, minY: 0, maxY: 4 },
    // dividing wall with a doorway at z ≈ 0
    { minX: -0.2, maxX: 0.2, minZ: -19, maxZ: -1, minY: 0, maxY: 4 }, { minX: -0.2, maxX: 0.2, minZ: 1, maxZ: 19, minY: 0, maxY: 4 },
  ];
  const grid = new NavigationGrid(boxes, 20, 2, 0.65);
  const buffers = [grid._cost, grid._parent, grid._done, grid._stampOf, grid._heapId, grid._heapF];

  const first = grid.findPath({ x: -10, z: 8 }, { x: 10, z: -8 });
  assert.ok(first.length > 3, 'a route through the doorway exists');
  const second = grid.findPath({ x: -10, z: 8 }, { x: 10, z: -8 });
  assert.deepEqual(second, first, 'the second search must not be polluted by the first one');
  const reverse = grid.findPath({ x: 10, z: -8 }, { x: -10, z: 8 });
  assert.ok(reverse.length > 3, 'and it works in the other direction too');

  // the same typed arrays are still in place: nothing was reallocated
  assert.deepEqual([grid._cost, grid._parent, grid._done, grid._stampOf, grid._heapId, grid._heapF], buffers);

  // every waypoint after the first is one grid step from the one before it, and walkable
  // (the first waypoint is the nearest cell centre, which may be up to ~3 m from the exact query)
  for (let i = 1; i < first.length; i++) {
    const step = Math.hypot(first[i].x - first[i - 1].x, first[i].z - first[i - 1].z);
    assert.ok(step <= 2 * Math.SQRT2 + 1e-9, `teleporting waypoint, ${step} m`);
  }
  for (const point of first) {
    const cell = grid.cell(point);
    assert.equal(grid.blocked[cell.z * grid.width + cell.x], 0, 'a waypoint is inside an obstacle');
  }

  // a target sealed inside a box: the route stops outside it instead of pretending to arrive
  // (known limitation, docs/AUDIT-FA.md §3.5 — the bot walks up to the wall and waits there)
  const box = { minX: 10, maxX: 16, minZ: 10, maxZ: 16, minY: 0, maxY: 4 };
  const sealed = new NavigationGrid(boxes.concat([box]), 20, 2, 0.65);
  const intoBox = sealed.findPath({ x: 0, z: 0 }, { x: 13, z: 13 });
  for (const point of intoBox) {
    const inside = point.x > box.minX && point.x < box.maxX && point.z > box.minZ && point.z < box.maxZ;
    assert.equal(inside, false, 'the path must never route through the sealed box');
  }
});

// ------------------------------------------------------------------ hot paths stay allocation-free
test('v1.9.2: the per-frame movement and per-shot ray code no longer builds vectors', () => {
  const player = read('src/player/Player.js');
  const update = player.slice(player.indexOf('  update(dt, input, bounds) {'), player.indexOf('  update(dt, input, bounds) {') + 6000);
  assert.equal((update.match(/new THREE\.Vector3\(/g) || []).length, 0, 'Player.update allocates a Vector3 per call');
  assert.match(player, /const _forward = new THREE\.Vector3\(\);/);

  const weapon = read('src/player/Weapon.js');
  const fire = weapon.slice(weapon.indexOf('  fire() {'), weapon.indexOf('// Named sub-parts'));
  assert.equal((fire.match(/new THREE\.Vector3\(/g) || []).length, 0, 'Weapon.fire allocates vectors per shot');
  assert.equal((fire.match(/\.clone\(\)/g) || []).length, 0, 'Weapon.fire clones per pellet');
  assert.match(weapon, /const _rayOrigin = new THREE\.Vector3\(\)/);
});

test('v1.9.2: the shipped bot carries the new base damage and the HUD wiring still matches', () => {
  const enemy = read('src/ai/EnemyManager.js');
  assert.match(enemy, /damage: 12, \/\/ v1\.9\.2/);
  assert.match(enemy, /targetPlayer\.damage\(botDamage\(difficulty, this\.damage\), from\)/);
  const snd = read('src/ai/SndBots.js');
  assert.match(snd, /t\.player\.damage\(botDamage\(difficulty, bot\.damage\), from\)/);
  const frameLoop = read('src/match/FrameLoop.js');
  const frameHud = read('src/hud/FrameHud.js');
  assert.match(frameLoop, /updateRadar\(dt\);/);
  assert.match(frameHud, /radar\.update\(dt, \(\) => \{/, 'the radar must get a builder, not a prebuilt object');
});
