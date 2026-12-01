import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { animationRate, animationDue, ANIM_RATE } from '../src/ai/BotLod.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('a bot in your face is animated every frame, a distant one is not', () => {
  assert.equal(animationRate(2), 0, '0 means "every frame"');
  assert.equal(animationRate(20), 0);
  assert.equal(animationRate(45), ANIM_RATE.mid);
  assert.equal(animationRate(120), ANIM_RATE.far);
  assert.equal(animationRate(Infinity), ANIM_RATE.far, 'unknown distance is treated as far away');
  assert.ok(ANIM_RATE.mid > ANIM_RATE.far);
});

test('past 34 m the skeleton updates about 20 times a second', () => {
  let accum = 0, updates = 0;
  const dt = 1 / 60, seconds = 1;
  for (let i = 0; i < seconds * 60; i++) {
    const due = animationDue(accum, dt, 50);
    accum = due.accum;
    if (due.update) updates += 1;
  }
  assert.ok(updates >= 19 && updates <= 21, `updated ${updates} times in a second`);
});

test('past 70 m it drops to about 10 a second, and never stops entirely', () => {
  let accum = 0, updates = 0;
  for (let i = 0; i < 60; i++) {
    const due = animationDue(accum, 1 / 60, 90);
    accum = due.accum;
    if (due.update) updates += 1;
  }
  assert.ok(updates >= 9 && updates <= 11, `updated ${updates} times in a second`);
  assert.ok(updates > 0, 'a far bot must still animate, or it freezes mid-stride');
});

test('a throttled update is handed the time it skipped, so the animation keeps its real speed', () => {
  let accum = 0, handed = 0;
  for (let i = 0; i < 60; i++) {
    const due = animationDue(accum, 1 / 60, 80);
    accum = due.accum;
    handed += due.dt;
  }
  // what the mixer received plus what is still waiting must add up to the whole second
  assert.ok(Math.abs(handed + accum - 1) < 0.01, `handed ${handed.toFixed(3)} s, pending ${accum.toFixed(3)} s`);
});

test('a long stall cannot be handed to the mixer as one giant step', () => {
  const due = animationDue(0, 5, 90);
  assert.equal(due.update, true);
  assert.ok(due.dt <= 0.2, `dt ${due.dt}`);
});

test('close bots are never throttled and lose no time', () => {
  let accum = 0;
  for (let i = 0; i < 30; i++) {
    const due = animationDue(accum, 1 / 60, 8);
    assert.equal(due.update, true);
    assert.equal(due.accum, 0);
    assert.ok(Math.abs(due.dt - 1 / 60) < 1e-9);
    accum = due.accum;
  }
});

test('nonsense inputs do not break the scheduler', () => {
  const broken = animationDue(NaN, NaN, NaN);
  assert.equal(broken.update, false, 'no time passed, so nothing to update');
  assert.equal(broken.accum, 0);
  assert.equal(animationDue(-5, -1, 50).accum, 0);
  const d = animationDue(0, 1 / 60, Infinity);
  assert.equal(d.update, false, 'unknown distance is treated as far away, so it is throttled');
});

test('the game actually uses it, and resets it on every spawn', () => {
  const enemy = read('src/ai/EnemyManager.js');
  assert.match(enemy, /import \{ animationDue \} from '\.\/BotLod\.js';/);
  assert.match(enemy, /const lod = animationDue\(this\.animAccum \|\| 0, dt, this\.animDistance \?\? Infinity\);/);
  assert.match(enemy, /this\.animAccum = lod\.accum;/);
  assert.match(enemy, /this\.animAccum = 0;/);
  assert.match(enemy, /this\.animDistance = camPos \? Math\.hypot\(camPos\.x - p\.x, camPos\.z - p\.z\) : Infinity;/);
});
