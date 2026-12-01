import test from 'node:test';
import assert from 'node:assert/strict';
import { materialForBox, materialForGround, IMPACT_FX, impactFx } from '../src/combat/Materials.js';
import { harborColliders } from '../src/maps/HarborLayout.js';
import { bazaarColliders } from '../src/maps/BazaarLayout.js';
import { shahrakColliders } from '../src/maps/ShahrakLayout.js';
import { rangeColliders } from '../src/maps/RangeLayout.js';

const b = (w, d, h, extra = {}) => ({ minX: 0, maxX: w, minZ: 0, maxZ: d, maxY: h, ...extra });

test('materials: tags win, then shape heuristics (containers metal, crates wood), then the map default', () => {
  assert.equal(materialForBox(b(1, 1, 1, { tag: 'crate' })), 'wood');
  assert.equal(materialForBox(b(4, 2, 1.5, { tag: 'car' })), 'metal');
  assert.equal(materialForBox(b(2, 1, 1, { tag: 'sacks' })), 'cloth');
  assert.equal(materialForBox(b(2.75, 6.06, 2.56)), 'metal', '20 ft container');
  assert.equal(materialForBox(b(2.75, 6.06, 5.1)), 'metal', 'stacked containers');
  assert.equal(materialForBox(b(1.3, 1.3, 2.5)), 'wood', 'crate stack');
  assert.equal(materialForBox(b(.9, .9, 9.5)), 'metal', 'crane leg');
  assert.equal(materialForBox(b(10, .3, 3.2)), 'concrete');
  assert.equal(materialForBox(b(10, .3, 3.2), 'bazaar'), 'brick');
  assert.equal(materialForBox(null), 'concrete');
  assert.equal(materialForBox(b(1, 1, 1, { material: 'glass' })), 'glass');
});

test('materials: ground per map, water beyond the harbor quay', () => {
  assert.equal(materialForGround('range', 3, 3), 'dirt');
  assert.equal(materialForGround('harbor', 0, -31), 'water');
  assert.equal(materialForGround('harbor', 0, 0), 'concrete');
  assert.equal(materialForGround('bazaar', 0, 25), 'dirt');
  assert.equal(materialForGround('shahrak', 0, 2), 'concrete');
});

test('materials: every collider of every map resolves to a known impact profile; maps are not all one material', () => {
  for (const [id, boxes] of [['harbor', harborColliders()], ['bazaar', bazaarColliders()], ['shahrak', shahrakColliders()], ['range', rangeColliders()]]) {
    const seen = new Set();
    for (const box of boxes) { const m = materialForBox(box, id); assert.ok(IMPACT_FX[m], `${id}: ${m}`); seen.add(m); }
    assert.ok(seen.size >= 2, `${id} has only ${[...seen]}`);
  }
  for (const [k, fx] of Object.entries(IMPACT_FX)) {
    assert.ok(fx.hole >= -1 && fx.hole <= 3, k); assert.equal(fx.debrisColor.length, 3); assert.equal(fx.puffColor.length, 3);
    assert.ok(fx.sparks + fx.debris + fx.puff > 0, `${k} shows something`); assert.ok(fx.sparks + fx.debris <= 10, `${k} particle budget`);
  }
  assert.ok(IMPACT_FX.metal.sparks > IMPACT_FX.concrete.sparks); assert.equal(IMPACT_FX.water.hole, -1);
  assert.equal(impactFx('nope'), IMPACT_FX.concrete);
});
