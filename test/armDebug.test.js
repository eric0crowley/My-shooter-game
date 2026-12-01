// v1.8.6 — ?armdebug=normals / ?armdebug=solid exist so a single screenshot can answer "is that dark
// area a hole in the arm or just dark cloth?".
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { armDebugMaterial, ARM_DEBUG_MODES } from '../src/player/ArmDebug.js';

test('no flag keeps the game look', () => {
  assert.equal(armDebugMaterial(undefined), null);
  assert.equal(armDebugMaterial(''), null);
  assert.equal(armDebugMaterial('nonsense'), null);
});

test('normals mode draws both sides so a hole cannot hide', () => {
  const m = armDebugMaterial('normals');
  assert.ok(m.isMeshNormalMaterial);
  assert.equal(m.side, THREE.DoubleSide);
});

test('solid mode is unmistakable magenta', () => {
  const m = armDebugMaterial('solid');
  assert.ok(m.isMeshBasicMaterial);
  assert.equal(m.side, THREE.DoubleSide);
  assert.equal(m.color.getHex(), 0xff2fd0);
});

test('the documented modes are the ones implemented', () => {
  assert.deepEqual(ARM_DEBUG_MODES, ['normals', 'solid']);
  for (const mode of ARM_DEBUG_MODES) assert.ok(armDebugMaterial(mode), `${mode} must build a material`);
});
