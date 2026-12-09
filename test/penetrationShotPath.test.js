// v1.9.40 — integration guard for bullet penetration.
// The pure model is covered by penetration.test.js; this file proves the SHOT
// PATH honours it, including the geometry traps (shooting over low cover,
// cover behind the target, no-target exit points, penetration disabled).

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { traceAimRay } from '../src/player/AimSolution.js';

const O = () => new THREE.Vector3(0, 1.5, 0);          // eye height
const FWD = () => new THREE.Vector3(0, 0, -1);
const wall = (z, t, material, { halfW = 5, top = 3 } = {}) =>
  ({ minX: -halfW, maxX: halfW, minY: 0, maxY: top, minZ: z - t / 2, maxZ: z + t / 2, material });
const targetAt = (z) => ({ distance: -z, object: {}, point: new THREE.Vector3(0, 1.2, z) });

test('a concrete wall blocks a rifle round', () => {
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-10, 0.3, 'concrete')], targetHit: targetAt(-25), penetration: 1 });
  assert.equal(r.kind, 'cover');
  assert.equal(r.damageMul, 1, 'a blocked shot never reaches damage');
});

test('a 3 cm sheet-metal panel lets the rifle through and keeps most damage', () => {
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-10, 0.03, 'sheetmetal')], targetHit: targetAt(-25), penetration: 1 });
  assert.equal(r.kind, 'target');
  assert.ok(r.damageMul > 0.7, `retention ${r.damageMul}`);
  assert.equal(r.pierced, 1);
});

test('a 1 m wall below the eye line is shot over, not through', () => {
  const r = traceAimRay(O(), FWD(), 100, {
    colliders: [wall(-10, 0.4, 'concrete', { top: 1.0 })],
    targetHit: targetAt(-25), penetration: 1,
  });
  assert.equal(r.kind, 'target');
  assert.equal(r.pierced, 0);
});

test('cover behind the target cannot protect it', () => {
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-30, 0.03, 'sheetmetal')], targetHit: targetAt(-10), penetration: 1 });
  assert.equal(r.kind, 'target');
  assert.equal(r.pierced, 0);
});

test('no target behind a pierced wall: the round exits on the far side', () => {
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-10, 0.05, 'sheetmetal')], targetHit: null, penetration: 1 });
  // the wall spans 9.975..10.025, so exiting it puts the impact just past 10.025
  assert.ok(r.distance > 10.02, `distance ${r.distance}`);
  assert.equal(r.pierced, 1, 'the crossing must be reported even without a target');
});

test('no target behind concrete: the round stops at the wall face', () => {
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-10, 0.3, 'concrete')], targetHit: null, penetration: 1 });
  assert.ok(Math.abs(r.distance - 9.85) < 0.02, `distance ${r.distance}`);
  assert.equal(r.kind, 'cover');
});

test('penetration=null keeps the legacy behaviour exactly', () => {
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-10, 0.03, 'sheetmetal')], targetHit: targetAt(-25) });
  assert.equal(r.kind, 'cover');
  assert.equal(r.damageMul, 1);
  assert.equal(r.pierced, 0);
});

test('a pistol is stopped by a container wall the sniper punches through', () => {
  const containerWall = [wall(-10, 0.15, 'steel')];
  const pistol = traceAimRay(O(), FWD(), 100, { colliders: containerWall, targetHit: targetAt(-25), penetration: 0.3 });
  const sniper = traceAimRay(O(), FWD(), 100, { colliders: containerWall, targetHit: targetAt(-25), penetration: 2.5 });
  assert.equal(pistol.kind, 'cover');
  assert.equal(sniper.kind, 'target');
});

test('a downward shot still stops at the ground plane', () => {
  const r = traceAimRay(new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(0, -1, 0), 100, { colliders: [], targetHit: null, penetration: 1 });
  assert.equal(r.kind, 'ground');
});

test('an untagged collider still blocks (safe default: concrete)', () => {
  const untagged = { minX: -5, maxX: 5, minY: 0, maxY: 3, minZ: -10.2, maxZ: -9.8 };
  const r = traceAimRay(O(), FWD(), 100, { colliders: [untagged], targetHit: targetAt(-25), penetration: 1 });
  assert.equal(r.kind, 'cover');
});

test('each extra panel costs damage — a 6-panel plywood wall is not free', () => {
  const panels = [0, 1, 2, 3, 4, 5].map(i => wall(-8 - i, 0.2, 'plywood'));
  const r = traceAimRay(O(), FWD(), 100, { colliders: panels, targetHit: targetAt(-25), penetration: 1 });
  assert.equal(r.pierced, 6, 'the rifle does punch through 6 x 0.2 m of plywood');
  assert.ok(r.damageMul < 0.45, `6 crossings must gut the round, got ${r.damageMul}`);
  const one = traceAimRay(O(), FWD(), 100, { colliders: [panels[0]], targetHit: targetAt(-25), penetration: 1 });
  assert.ok(r.damageMul < one.damageMul, 'more cover must always mean less damage');
});

test('a wooden wall the budget cannot afford stops the round', () => {
  // 1 m of wood costs 2.0 of a rifle's 1.0 budget.
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-10, 1.0, 'wood')], targetHit: targetAt(-25), penetration: 1 });
  assert.equal(r.kind, 'cover');
  assert.equal(r.pierced, 0);
});

test('a single 0.5 m sandbag wall stops a rifle outright', () => {
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-10, 0.5, 'sandbag')], targetHit: targetAt(-25), penetration: 1 });
  assert.equal(r.kind, 'cover');
  assert.equal(r.pierced, 0);
});

test('penetration never reports damage above the base shot', () => {
  const r = traceAimRay(O(), FWD(), 100, { colliders: [wall(-10, 0.01, 'glass')], targetHit: targetAt(-25), penetration: 2.5 });
  assert.ok(r.damageMul <= 1);
  assert.ok(r.damageMul > 0);
});
