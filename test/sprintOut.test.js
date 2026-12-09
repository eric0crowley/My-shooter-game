// v1.9.40 — sprint-out time. These tests pin the feel: you cannot shoot at
// full sprint speed, a lighter weapon comes up faster, and re-sprinting
// cancels a raise instead of queueing it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SPRINT_OUT_SECONDS, DEFAULT_SPRINT_OUT, sprintOutFor, SprintOut } from '../src/player/SprintOut.js';
import { WEAPONS } from '../src/player/Weapon.js';

const run = (tracker, seconds, sprinting, weapon, step = 1 / 60) => {
  let t = 0;
  while (t < seconds - 1e-9) {
    const dt = Math.min(step, seconds - t);
    tracker.update(dt, sprinting, weapon);
    t += dt;
  }
  return tracker;
};

// ------------------------------------------------------------- per-weapon table
test('every roster weapon has a sprint-out window', () => {
  for (const w of WEAPONS) {
    const v = sprintOutFor(w);
    assert.ok(Number.isFinite(v) && v > 0, `${w.id} -> ${v}`);
  }
});

test('the sniper is the slowest and the pistol the fastest', () => {
  assert.equal(sprintOutFor({ id: 'sniper' }), SPRINT_OUT_SECONDS.sniper);
  assert.equal(sprintOutFor({ id: 'pistol' }), SPRINT_OUT_SECONDS.pistol);
  assert.ok(SPRINT_OUT_SECONDS.sniper > SPRINT_OUT_SECONDS.rifle);
  assert.ok(SPRINT_OUT_SECONDS.rifle > SPRINT_OUT_SECONDS.pistol);
});

test('window lengths stay in the human range (100-400 ms)', () => {
  for (const [id, v] of Object.entries(SPRINT_OUT_SECONDS)) {
    assert.ok(v >= 0.1 && v <= 0.4, `${id} = ${v}s`);
  }
});

test('sprintOutFor prefers the explicit stat, then the class, then the default', () => {
  assert.equal(sprintOutFor({ id: 'unknown', sprintOut: 0.5 }), 0.5);
  assert.equal(sprintOutFor({ id: 'unknown', weaponClass: 'smg' }), SPRINT_OUT_SECONDS.smg);
  assert.equal(sprintOutFor({ id: 'unknown', class: 'smg' }), SPRINT_OUT_SECONDS.smg);
  assert.equal(sprintOutFor({ id: 'unknown' }), DEFAULT_SPRINT_OUT);
  assert.equal(sprintOutFor(null), DEFAULT_SPRINT_OUT);
});

// ------------------------------------------------------------- the tracker
test('a fresh tracker is not locked', () => {
  const t = new SprintOut();
  assert.equal(t.locked, false);
  assert.equal(t.progress, 0);
});

test('standing still never opens the window', () => {
  const t = new SprintOut();
  run(t, 1, false, { id: 'rifle' });
  assert.equal(t.locked, false);
});

test('the window opens on the sprint→stop edge and lasts the weapon window', () => {
  const t = new SprintOut();
  run(t, 0.5, true, { id: 'rifle' });          // sprinting
  assert.equal(t.locked, false, 'sprinting itself is not the raise window');

  t.update(0, false, { id: 'rifle' });          // release
  assert.equal(t.locked, true);
  assert.equal(t.remaining, SPRINT_OUT_SECONDS.rifle);

  run(t, SPRINT_OUT_SECONDS.rifle * 0.75, false, { id: 'rifle' });
  assert.equal(t.locked, true, 'still raising at 75% of the window');

  run(t, SPRINT_OUT_SECONDS.rifle * 0.3, false, { id: 'rifle' });
  assert.equal(t.locked, false, 'window closed');
  assert.equal(t.remaining, 0);
});

test('a sniper takes measurably longer to raise than a pistol', () => {
  const sniper = new SprintOut(); const pistol = new SprintOut();
  run(sniper, 0.3, true, { id: 'sniper' }); sniper.update(0, false, { id: 'sniper' });
  run(pistol, 0.3, true, { id: 'pistol' }); pistol.update(0, false, { id: 'pistol' });
  run(sniper, 0.16, false, { id: 'sniper' });
  run(pistol, 0.16, false, { id: 'pistol' });
  assert.equal(sniper.locked, true, 'sniper still coming up');
  assert.equal(pistol.locked, false, 'pistol already up');
});

test('re-sprinting cancels the raise instead of queueing it', () => {
  const t = new SprintOut();
  run(t, 0.3, true, { id: 'rifle' });
  t.update(0, false, { id: 'rifle' });
  assert.equal(t.locked, true);
  run(t, 0.05, false, { id: 'rifle' });
  run(t, 0.05, true, { id: 'rifle' });          // sprint again
  assert.equal(t.locked, false, 'canceled');
  assert.equal(t.remaining, 0);
});

test('remaining never goes negative, however long you idle', () => {
  const t = new SprintOut();
  run(t, 0.3, true, { id: 'rifle' });
  t.update(0, false, { id: 'rifle' });
  run(t, 5, false, { id: 'rifle' });
  assert.equal(t.remaining, 0);
  assert.equal(t.progress, 0);
});

test('progress runs 1 → 0 across the window and drives a raise animation', () => {
  const t = new SprintOut();
  run(t, 0.3, true, { id: 'rifle' });
  t.update(0, false, { id: 'rifle' });
  assert.equal(t.progress, 1, 'starts fully lowered');
  run(t, SPRINT_OUT_SECONDS.rifle / 2, false, { id: 'rifle' });
  const mid = t.progress;
  assert.ok(mid > 0.35 && mid < 0.65, `midpoint ${mid}`);
  run(t, SPRINT_OUT_SECONDS.rifle, false, { id: 'rifle' });
  assert.equal(t.progress, 0, 'ends fully raised');
});

test('a zero or negative dt does not corrupt the countdown', () => {
  const t = new SprintOut();
  run(t, 0.3, true, { id: 'rifle' });
  t.update(0, false, { id: 'rifle' });
  const before = t.remaining;
  t.update(0, false, { id: 'rifle' });
  t.update(-1, false, { id: 'rifle' });
  t.update(NaN, false, { id: 'rifle' });
  assert.equal(t.remaining, before);
});

test('reset() clears the window (used on respawn and weapon swap)', () => {
  const t = new SprintOut();
  run(t, 0.3, true, { id: 'rifle' });
  t.update(0, false, { id: 'rifle' });
  assert.equal(t.locked, true);
  t.reset();
  assert.equal(t.locked, false);
  assert.equal(t.remaining, 0);
  assert.equal(t.wasSprinting, false);
});

test('the window is a real delay, not the old 55 ms decay', () => {
  // The pre-1.9.40 behaviour opened the fire gate ~55 ms after releasing sprint.
  // With a rifle window of 220 ms, a shot 80 ms after release must still be blocked.
  const t = new SprintOut();
  run(t, 0.3, true, { id: 'rifle' });
  t.update(0, false, { id: 'rifle' });
  run(t, 0.08, false, { id: 'rifle' });
  assert.equal(t.locked, true, '80 ms after sprint, the rifle is still coming up');
});
