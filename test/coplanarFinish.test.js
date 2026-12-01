// v1.8.1 — finish plates must never share a plane with the structure under them.
// Metro (platform floor, ticket-hall floor, stair treads) and Lenj (low-wall cap, well lid, thatch
// lattice) laid a thin box exactly on top of a structural box: two faces in one plane, which the
// depth buffer cannot order — the shimmer reported as "z-fighting at grazing angles".
import test from 'node:test';
import assert from 'node:assert/strict';
import { finishPlate, FINISH_LIFT } from '../src/maps/BoxBatch.js';

const top = (box) => box.centerY + box.sy / 2;
const bottom = (box) => box.centerY - box.sy / 2;

test('the old "centre = topY - thickness / 2" placement is exactly coplanar', () => {
  const thickness = 0.02, structureTop = 3;
  const old = { centerY: structureTop - thickness / 2, sy: thickness };
  // the plate's top face and the structure's top face were the same plane -> depth fight
  assert.ok(Math.abs(top(old) - structureTop) < 1e-9, 'plate top sat in the structure top plane — the bug');
});

test('finishPlate lifts the plate out of the structure plane', () => {
  const thickness = 0.02, structureTop = 3;
  const p = finishPlate(structureTop, thickness);
  const plate = { centerY: p.centerY, sy: thickness };
  assert.ok(Math.abs(top(plate) - p.top) < 1e-12);
  assert.ok(Math.abs(bottom(plate) - p.bottom) < 1e-12);
  assert.ok(bottom(plate) < structureTop - 1e-4, 'bottom is buried inside the structure, not in its plane');
  assert.ok(top(plate) > structureTop + 1e-4, 'top is clear of the structure plane');
  assert.ok(Math.abs(top(plate) - structureTop) >= FINISH_LIFT - 1e-9, 'no shared top plane with the structure');
  assert.ok(Math.abs(bottom(plate) - structureTop) >= FINISH_LIFT - 1e-9);
});

test('the lift is far below what a phone screen can resolve', () => {
  assert.ok(FINISH_LIFT > 0);
  assert.ok(FINISH_LIFT <= 0.003, `${FINISH_LIFT} m must stay under 3 mm`);
  // walkable height is defined by colliders, so this only moves pixels
  const p = finishPlate(1.2, 0.02);
  assert.ok(Math.abs((p.top - 1.2)) <= 0.003);
});

test('any plate thickness still clears the structure plane', () => {
  for (const thickness of [0.005, 0.02, 0.1, 0.28]) {
    for (const y of [0, 1.2, 3.7, 12.5]) {
      const p = finishPlate(y, thickness);
      assert.ok(p.bottom < y, `thickness ${thickness}: bottom ${p.bottom} must be below ${y}`);
      assert.ok(p.top > y, `thickness ${thickness}: top ${p.top} must be above ${y}`);
    }
  }
});

test('a custom lift is honoured and never zero', () => {
  const p = finishPlate(2, 0.02, 0.01);
  assert.ok(Math.abs(p.top - 2.01) < 1e-9);
  assert.ok(Math.abs(p.bottom - 1.99) < 1e-9);
});
