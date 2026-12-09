// v1.9.40 — bullet penetration through thin cover.
// These tests pin the behaviour players will feel: a rifle punches through a
// fence and keeps killing; concrete always stops it; anything behind the target
// cannot protect the target.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MATERIALS, DEFAULT_MATERIAL, WEAPON_PENETRATION,
  penetrationFor, materialOf, thicknessAlong, resolvePenetration, penetratedDamage,
} from '../src/combat/Penetration.js';
import { segmentBoxSpan, segmentBoxEntry } from '../src/core/collision.js';

const box = (minX, maxX, minZ, maxZ, extra = {}) => ({ minX, maxX, minZ, maxZ, ...extra });

// ---------------------------------------------------------------- materials
test('every material declares a finite penetration and a 0..1 retention', () => {
  for (const [name, m] of Object.entries(MATERIALS)) {
    assert.ok(Number.isFinite(m.penetration) && m.penetration >= 0, `${name}.penetration`);
    assert.ok(m.retention >= 0 && m.retention <= 1, `${name}.retention`);
  }
});

test('rock and terrain can never be penetrated', () => {
  assert.equal(MATERIALS.rock.penetration, 0);
  assert.equal(MATERIALS.terrain.penetration, 0);
  assert.equal(MATERIALS.rock.retention, 0);
});

test('glass stops the round least, concrete stops it most', () => {
  assert.ok(MATERIALS.glass.retention > MATERIALS.sandbag.retention);
  assert.ok(MATERIALS.sandbag.retention > MATERIALS.concrete.retention);
  assert.ok(MATERIALS.glass.penetration > MATERIALS.concrete.penetration);
});

test('an untagged collider is treated as concrete, not as air', () => {
  assert.equal(materialOf(box(0, 1, 0, 1)), MATERIALS[DEFAULT_MATERIAL]);
  assert.equal(materialOf(null), MATERIALS[DEFAULT_MATERIAL]);
  assert.equal(materialOf({ material: 'plywood' }), MATERIALS.plywood);
  assert.equal(materialOf({ material: 'not-a-material' }), MATERIALS[DEFAULT_MATERIAL]);
});

test('map layout box.tag values map cleanly to penetration materials', () => {
  assert.equal(materialOf({ tag: 'fence' }), MATERIALS.fence);
  assert.equal(materialOf({ tag: 'crate' }), MATERIALS.wood);
  assert.equal(materialOf({ tag: 'kiosk' }), MATERIALS.sheetmetal);
  assert.equal(materialOf({ tag: 'container' }), MATERIALS.steel);
  assert.equal(materialOf({ tag: 'sacks' }), MATERIALS.sandbag);
  assert.equal(materialOf({ tag: 'unknown-prop' }), MATERIALS[DEFAULT_MATERIAL]);
});

// ---------------------------------------------------------------- weapon budget
test('weapon budgets are ordered pistol < rifle < sniper', () => {
  assert.ok(WEAPON_PENETRATION.pistol < WEAPON_PENETRATION.rifle);
  assert.ok(WEAPON_PENETRATION.rifle < WEAPON_PENETRATION.sniper);
  assert.ok(WEAPON_PENETRATION.shotgun < WEAPON_PENETRATION.rifle);
});

test('penetrationFor reads the roster id, then the stat, then the default', () => {
  assert.equal(penetrationFor({ id: 'rifle' }), WEAPON_PENETRATION.rifle);
  assert.equal(penetrationFor({ id: 'unknown-gun', penetration: 7 }), 7);
  assert.equal(penetrationFor({ id: 'unknown-gun' }), 1.0);
  assert.equal(penetrationFor(null), 1.0);
});

// ---------------------------------------------------------------- thickness
test('thickness is the entry→exit span scaled to metres', () => {
  assert.equal(thicknessAlong(0.2, 0.4, 50), 10);
  assert.equal(thicknessAlong(0.5, 0.5, 50), 0);
  assert.equal(thicknessAlong(0.4, 0.2, 50), 0);      // inverted span cannot be negative
  assert.equal(thicknessAlong(NaN, 0.4, 50), 0);
  assert.equal(thicknessAlong(0.2, 0.4, NaN), 0);
});

// ---------------------------------------------------------------- segmentBoxSpan
test('segmentBoxSpan reports the real distance a ray spends inside a box', () => {
  // a 1 m thick wall at z = -10, ray travelling -z from origin
  const wall = box(-5, 5, -10.5, -9.5, { minY: 0, maxY: 3 });
  const span = segmentBoxSpan({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -20 }, wall);
  assert.ok(span, 'ray must cross the wall');
  assert.ok(Math.abs((span.exit - span.enter) * 20 - 1) < 1e-6, 'crosses exactly 1 m');
});

test('segmentBoxSpan is null for a miss, and matches segmentBoxEntry on entry', () => {
  const wall = box(-5, 5, -10.5, -9.5);
  assert.equal(segmentBoxSpan({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -20 }, box(50, 60, 50, 60)), null);
  const a = segmentBoxEntry({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -20 }, wall);
  const b = segmentBoxSpan({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -20 }, wall);
  assert.equal(a.t, b.enter);
});

// ---------------------------------------------------------------- the model
test('no cover: the round reaches the target undamaged', () => {
  const r = resolvePenetration({ budget: 4, crossings: [], targetDist: 30 });
  assert.equal(r.targetReached, true);
  assert.equal(r.damageMul, 1);
  assert.equal(r.crossed, 0);
  assert.equal(r.blockedBy, null);
});

test('a rifle punches through a thin fence and still hurts', () => {
  const r = resolvePenetration({
    budget: WEAPON_PENETRATION.rifle,
    crossings: [{ distance: 5, thickness: 0.05, material: 'fence' }],
    targetDist: 30,
  });
  assert.equal(r.targetReached, true);
  assert.equal(r.crossed, 1);
  assert.equal(r.blockedBy, null);
  assert.ok(r.damageMul > 0.85, `retention ${r.damageMul}`);
});

test('concrete stops a rifle round cold', () => {
  const r = resolvePenetration({
    budget: WEAPON_PENETRATION.rifle,
    crossings: [{ distance: 5, thickness: 0.25, material: 'concrete' }],
    targetDist: 30,
  });
  assert.equal(r.targetReached, false);
  assert.equal(r.damageMul, 0);
  assert.ok(r.blockedBy, 'something must be named as the blocker');
  assert.equal(r.blockedBy.distance, 5);
});

test('rock is impassable even for the sniper', () => {
  const r = resolvePenetration({
    budget: WEAPON_PENETRATION.sniper,
    crossings: [{ distance: 3, thickness: 0.01, material: 'rock' }],
    targetDist: 40,
  });
  assert.equal(r.targetReached, false);
  assert.equal(r.damageMul, 0);
});

test('a sniper round survives a sheet-metal container wall, a pistol does not', () => {
  const crossing = [{ distance: 6, thickness: 0.2, material: 'steel' }];
  const sn = resolvePenetration({ budget: WEAPON_PENETRATION.sniper, crossings: crossing, targetDist: 50 });
  const pi = resolvePenetration({ budget: WEAPON_PENETRATION.pistol, crossings: crossing, targetDist: 50 });
  assert.equal(sn.targetReached, true);
  assert.equal(pi.targetReached, false);
});

test('two sandbags cost more than one', () => {
  const one = resolvePenetration({ budget: 1, crossings: [{ distance: 5, thickness: 0.15, material: 'sandbag' }], targetDist: 20 });
  const two = resolvePenetration({
    budget: 1,
    crossings: [{ distance: 5, thickness: 0.15, material: 'sandbag' }, { distance: 6, thickness: 0.15, material: 'sandbag' }],
    targetDist: 20,
  });
  assert.ok(two.damageMul < one.damageMul, `${one.damageMul} vs ${two.damageMul}`);
  assert.equal(two.crossed, 2);
});

test('cover BEHIND the target cannot protect it', () => {
  const r = resolvePenetration({
    budget: 4,
    crossings: [{ distance: 40, thickness: 5, material: 'concrete' }],
    targetDist: 20,
  });
  assert.equal(r.targetReached, true);
  assert.equal(r.crossed, 0);
  assert.equal(r.damageMul, 1);
});

test('crossings beyond weapon range are ignored', () => {
  const r = resolvePenetration({
    budget: 4,
    crossings: [{ distance: 150, thickness: 0.02, material: 'fence' }],
    targetDist: Infinity,
    range: 120,
  });
  assert.equal(r.crossed, 0);
  assert.equal(r.targetReached, false);
});

test('the budget is spent, not reset: a wall of sandbags eventually stops the round', () => {
  // 0.35 m of sandbag costs a rifle 1.0 of its budget, so the 4th bag must win.
  const crossings = Array.from({ length: 6 }, (_, i) => ({ distance: 2 + i, thickness: 0.2, material: 'sandbag' }));
  const r = resolvePenetration({ budget: 1.0, crossings, targetDist: 20 });
  assert.equal(r.targetReached, false);
  assert.ok(r.crossed >= 1 && r.crossed < 6, `crossed ${r.crossed}`);
  assert.equal(r.crossed, 1, '0.2/0.35 = 0.57 each, so the second bag exceeds the budget');
});

test('damage never increases, and penetration never yields more than the base', () => {
  const r = resolvePenetration({ budget: 9, crossings: [{ distance: 2, thickness: 0.1, material: 'glass' }], targetDist: 30 });
  assert.ok(r.damageMul <= 1);
  assert.equal(penetratedDamage(100, r.damageMul), 100 * r.damageMul);
  assert.ok(penetratedDamage(100, r.damageMul) <= 100);
});

test('penetratedDamage clamps hostile multipliers', () => {
  assert.equal(penetratedDamage(100, 2), 100, 'a >1 multiplier must not grant damage');
  assert.equal(penetratedDamage(100, -1), 0);
  assert.equal(penetratedDamage(100, NaN), 100);
  assert.equal(penetratedDamage(NaN, 1), 0);
});

test('degenerate input never throws', () => {
  assert.doesNotThrow(() => resolvePenetration());
  assert.doesNotThrow(() => resolvePenetration({ crossings: [null, undefined, {}] }));
  assert.equal(resolvePenetration({ budget: NaN, crossings: [] }).damageMul, 1);
});

test('the documented player-facing promise holds end to end', () => {
  // A rifle (4 m) vs the two cover cases a player actually meets in this game.
  const fenceShot = resolvePenetration({
    budget: penetrationFor({ id: 'rifle' }),
    crossings: [{ distance: 8, thickness: 0.08, material: 'sheetmetal' }],
    targetDist: 25,
  });
  const wallShot = resolvePenetration({
    budget: penetrationFor({ id: 'rifle' }),
    crossings: [{ distance: 8, thickness: 0.3, material: 'brick' }],
    targetDist: 25,
  });
  assert.equal(fenceShot.targetReached, true, 'fence: kill is possible');
  assert.ok(fenceShot.damageMul > 0.7, 'fence: most damage survives');
  assert.equal(wallShot.targetReached, false, 'brick: the wall wins');
});
