import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceStep, stepStride, STAND_SPEED } from '../src/audio/BotSteps.js';

// Walk a bot for `seconds` at `speed` and count the footfalls. Returns gap times too.
function walk(seconds, speed, { dt = 1 / 60, zombie = false } = {}) {
  let distance = 0, steps = 0, since = 0;
  const gaps = [];
  for (let t = 0; t < seconds; t += dt) {
    const r = advanceStep(distance, speed, dt, { zombie });
    distance = r.distance;
    since += dt;
    if (r.step) { steps += 1; gaps.push(since); since = 0; }
  }
  return { steps, gaps };
}

test('a walking bot is heard and is not a machine gun of footsteps', () => {
  const { steps, gaps } = walk(4, 3.4);
  assert.ok(steps >= 6 && steps <= 10, `expected ~8 steps in 4 s, got ${steps}`);
  const gap = gaps[1];
  assert.ok(gap > 0.3 && gap < 0.6, `walk gap ${gap.toFixed(2)} s is not a walk`);
});

test('sprinting quickens the rhythm but keeps the same sound', () => {
  const walkGap = walk(4, 3.4).gaps[1];
  const runGap = walk(4, 6.2).gaps[1];
  assert.ok(runGap < walkGap, `sprint ${runGap.toFixed(2)} s should be faster than walk ${walkGap.toFixed(2)} s`);
  assert.ok(runGap > 0.2, 'sprint must not become a rattle');
});

test('a bot that is not moving makes no sound at all', () => {
  let distance = 0, steps = 0;
  for (let i = 0; i < 600; i += 1) {
    const r = advanceStep(distance, STAND_SPEED - 0.01, 1 / 60);
    distance = r.distance; if (r.step) steps += 1;
  }
  assert.equal(steps, 0);
  // The counter never grows while standing, so the first real step is not instant on move.
  assert.ok(distance <= 0.6);
});

test('a bot pressed against a wall (moving but no displacement) stays silent', () => {
  // EnemyManager feeds *measured* displacement, so a blocked bot reports ~0 speed. Two seconds of
  // pushing a crate must not produce a single footfall.
  let steps = 0;
  for (let i = 0; i < 120; i += 1) if (advanceStep(0, 0.05, 1 / 60).step) steps += 1;
  assert.equal(steps, 0);
});

test('a respawn / round-start teleport does not fire a burst of footsteps', () => {
  let distance = 0, steps = 0;
  for (let i = 0; i < 60; i += 1) {
    const r = advanceStep(distance, 45, 1 / 60);
    distance = r.distance; if (r.step) steps += 1;
  }
  assert.equal(steps, 0, 'a 45 m/s teleport is not a gait');
});

test('stride grows with speed, and a zombie covers the most ground per shuffle', () => {
  assert.ok(stepStride(true) > stepStride(false), 'a sprint stride is longer than a walk stride');
  assert.ok(stepStride(false, true) > stepStride(false), 'a zombie drags its feet further apart than a bot walks');
});

test('a zombie shuffles slower than a walking bot', () => {
  const botGap = walk(5, 2.4).gaps[1];
  const zombieGap = walk(5, 2.4, { zombie: true }).gaps[1];
  assert.ok(zombieGap > botGap, 'zombie steps should be further apart');
});
