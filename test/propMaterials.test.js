// v1.9.40 — the map props now declare a material, so penetration has something
// real to read in-game. Before this, every collider fell back to concrete and
// the new cover model was invisible to the player.

import test from 'node:test';
import assert from 'node:assert/strict';
import { propCollider, PROP_MATERIAL, PROP_DEFAULT_MATERIAL, PROP_SIZES, PROP_LAYOUT } from '../src/world/MapProps.js';
import { materialOf, MATERIALS, penetrationFor, resolvePenetration } from '../src/combat/Penetration.js';
import { impactFx, IMPACT_FX } from '../src/combat/Materials.js';

const colliders = () => PROP_LAYOUT.map((d) => propCollider(d)).filter(Boolean);

test('every colliding prop carries a material tag', () => {
  const list = colliders();
  assert.ok(list.length > 0, 'layout has colliding props');
  for (const box of list) {
    assert.equal(typeof box.material, 'string', `${box.minX},${box.minZ} has no material`);
    assert.ok(box.material.length > 0);
  }
});

test('every declared material is a real one the penetration model knows', () => {
  for (const [id, mat] of Object.entries(PROP_MATERIAL)) {
    assert.ok(MATERIALS[mat], `${id} -> unknown material '${mat}'`);
  }
});

test('every prop in the size table has a material (no silent concrete fallbacks)', () => {
  for (const id of Object.keys(PROP_SIZES)) {
    assert.ok(PROP_MATERIAL[id], `${id} has no entry in PROP_MATERIAL`);
  }
});

test('materialOf reads the tag off a collider', () => {
  const box = { minX: 0, maxX: 1, minZ: 0, maxZ: 1, minY: 0, maxY: 2, material: 'sheetmetal' };
  assert.equal(materialOf(box), MATERIALS.sheetmetal);
  assert.equal(materialOf({ minX: 0 }), MATERIALS[PROP_DEFAULT_MATERIAL], 'untagged -> default');
  assert.equal(materialOf(null), MATERIALS[PROP_DEFAULT_MATERIAL]);
  assert.equal(materialOf({ material: 'unobtainium' }), MATERIALS[PROP_DEFAULT_MATERIAL], 'unknown tag -> default');
});

// --- the gameplay claim: which props stop a rifle and which do not ------------

// a rifle shot (budget 1.0) meeting ONE surface at 5 m, with a target behind it
const shot = (thickness, mat) => resolvePenetration({
  budget: 1.0,
  crossings: [{ distance: 5, thickness, material: mat }],
  targetDist: 12,
  range: 100,
});
const shotAt = (budget, thickness, mat) => resolvePenetration({
  budget, crossings: [{ distance: 5, thickness, material: mat }], targetDist: 12, range: 100,
});

test('a rifle round goes through a car door but not through the car body twice', () => {
  const door = shot(0.05, 'sheetmetal');       // 5 cm of sheet metal
  assert.ok(door.crossed === 1 && door.damageMul > 0, 'thin car panel is not cover');
  assert.ok(door.damageMul > 0.5);

  const barrier = shot(0.64, 'concrete');      // a road barrier is real cover
  assert.equal(barrier.crossed, 0, 'concrete barrier must stop a rifle');
});

test('a sheet-metal trash can is not cover, a steel utility box is', () => {
  assert.equal(shot(0.05, 'sheetmetal').crossed, 1, 'trash can');
  assert.equal(shot(0.30, 'steel').crossed, 0, 'utility box');
});

test('cardboard and tyres do not stop a rifle; a propane tank does', () => {
  assert.equal(shot(0.35, PROP_MATERIAL.cardboard_box_01).crossed, 1, 'cardboard');
  assert.equal(shot(0.16, PROP_MATERIAL.old_tyre).crossed, 1, 'tyre');
  assert.equal(shot(0.34, PROP_MATERIAL.propane_tank).crossed, 0, 'propane tank');
});

test('both the rifle and the pistol shoot through a thin sheet-metal panel', () => {
  // 5 cm of sheet metal costs 0.0625 of a rifle budget and 0.21 of a pistol budget.
  const rifle = shotAt(penetrationFor({ id: 'rifle' }), 0.05, 'sheetmetal');
  const pistol = shotAt(penetrationFor({ id: 'pistol' }), 0.05, 'sheetmetal');
  assert.equal(rifle.crossed, 1);
  assert.equal(pistol.crossed, 1, 'a car door is not pistol-proof');
});

test('the pistol is stopped by a steel wall the rifle also cannot cross', () => {
  // a shipping-container wall is ~20 cm of steel: cost 1.67 of a rifle budget
  const rifle = shotAt(penetrationFor({ id: 'rifle' }), 0.20, 'steel');
  const pistol = shotAt(penetrationFor({ id: 'pistol' }), 0.20, 'steel');
  assert.equal(rifle.crossed, 0, 'rifle stopped by container steel');
  assert.equal(pistol.crossed, 0, 'pistol stopped too');
});

test('the sniper crosses steel that stops the rifle', () => {
  // 0.20 m of steel = 1.67 rifle budgets. Only the sniper (2.5) gets through.
  const rifle = shotAt(1.0, 0.20, 'steel');
  const sniper = shotAt(2.5, 0.20, 'steel');
  assert.equal(rifle.crossed, 0, 'rifle stopped by container steel');
  assert.equal(sniper.crossed, 1, 'sniper walks through it');
});

test('propCollider keeps its geometry contract (material did not disturb it)', () => {
  const box = propCollider(['covered_car', 25.2, 22.5, Math.PI, true]);
  assert.ok(box.maxX > box.minX && box.maxZ > box.minZ, 'non-degenerate');
  assert.equal(box.minY, 0);
  assert.equal(box.maxY, PROP_SIZES.covered_car[2], 'height unchanged');
  assert.equal(propCollider(['covered_car', 0, 0, 0, false]), null, 'non-colliding stays null');
});

test('impactFx maps penetration material tags to sparks/sound instead of falling back to concrete', () => {
  assert.equal(impactFx('sheetmetal'), IMPACT_FX.metal);
  assert.equal(impactFx('steel'), IMPACT_FX.metal);
  assert.equal(impactFx('plywood'), IMPACT_FX.wood);
  assert.equal(impactFx('sandbag'), IMPACT_FX.dirt);
});
