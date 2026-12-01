import test from 'node:test';
import assert from 'node:assert/strict';
import { analogStick } from '../src/player/TouchStick.js';

test('analog stick has a radial dead zone, proportional movement and clamped knob', () => {
  assert.deepEqual(analogStick(0, 0, 50), { x: 0, forward: 0, knobX: 0, knobY: 0 });
  assert.equal(analogStick(5, 0, 50).x, 0);
  const half = analogStick(25, 0, 50); assert.ok(half.x > 0 && half.x < 1);
  assert.equal(analogStick(0, -50, 50).forward, 1);
  assert.equal(analogStick(100, 0, 50).knobX, 50);
  const diagonal = analogStick(60, -60, 50);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.forward) - 1) < 1e-9);
  assert.equal(analogStick(10, 0, 0).x, 0);
});
