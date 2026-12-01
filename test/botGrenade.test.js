import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_GRENADE, planLob, shouldThrow, updateCamp, allyInBlast, canSeePoint, settleDistance,
} from '../src/ai/BotGrenade.js';

const from = { x: 0, y: 1.35, z: 0 };

// Integrate the solved launch exactly the way the game moves a grenade: hold the velocity constant
// horizontally, pull it down with the same gravity, and see where it actually comes down.
function simulate(plan, dt = 1 / 240) {
  let p = { ...plan.from };
  let v = { ...plan.vel };
  let t = 0;
  while (t < 6) {
    v.y -= plan.gravity * dt;
    p = { x: p.x + v.x * dt, y: p.y + v.y * dt, z: p.z + v.z * dt };
    t += dt;
    if (p.y <= 0.09 && v.y < 0) return { ...p, t };
  }
  return null;
}

test('the solved arc touches down where the solver says it will', () => {
  for (const distance of [8, 12, 17, 22]) {
    const plan = planLob(from, { x: 0, y: 0.9, z: -distance });
    const landing = simulate(plan);
    assert.ok(landing, `no landing for ${distance} m`);
    const miss = Math.hypot(landing.x - plan.impact.x, landing.z - plan.impact.z);
    assert.ok(miss < 0.5, `touchdown ${miss.toFixed(2)} m from the solved point at ${distance} m`);
  }
});

test('the throw is shortened to make up for the roll after the bounce', () => {
  const plan = planLob(from, { x: 0, y: 0.9, z: -15 });
  assert.ok(plan.rollOut > 0.5, 'a lobbed grenade does roll');
  // it is thrown short of the resting spot, by exactly the predicted roll-out
  const thrown = Math.hypot(plan.impact.x - from.x, plan.impact.z - from.z);
  const rest = Math.hypot(plan.landing.x - from.x, plan.landing.z - from.z);
  assert.ok(thrown < rest);
  assert.ok(Math.abs((rest - thrown) - plan.rollOut) < 0.05);
});

test('the roll-out model behaves like friction, not like a random number', () => {
  assert.equal(settleDistance(0, 10), 0);
  assert.equal(settleDistance(10, 0), 0);
  assert.ok(settleDistance(12, 10) > settleDistance(6, 10), 'faster sideways rolls further');
  assert.ok(settleDistance(12, 14) > settleDistance(12, 8), 'a harder drop rolls further');
  // ballpark: a 12 m/s throw arriving at 10 m/s slips a few metres, not twenty
  const d = settleDistance(12, 10);
  assert.ok(d > 1.5 && d < 8, `slip ${d.toFixed(2)} m`);
});

test('the grenade comes down past the player, not on the front of their cover', () => {
  const target = { x: 0, y: 0.9, z: -12 };
  const plan = planLob(from, target);
  const toTarget = Math.hypot(target.x - from.x, target.z - from.z);
  const toLanding = Math.hypot(plan.landing.x - from.x, plan.landing.z - from.z);
  assert.ok(Math.abs(toLanding - (toTarget + BOT_GRENADE.aimBehind)) < 0.01);
});

test('the arc is high enough to clear cover and the dodge window is honest', () => {
  const plan = planLob(from, { x: 0, y: 0.9, z: -14 });
  assert.ok(plan.vel.y > 3, 'a lobbed grenade must go up');
  assert.ok(plan.flight > 0.5 && plan.flight < 1.4);
  // windup + fuse is what the player gets from the warning sound to the bang
  assert.ok(Math.abs(plan.dodge - (BOT_GRENADE.windup + BOT_GRENADE.fuse)) < 0.01);
  assert.ok(plan.dodge > 2.5, 'at least a couple of seconds to run');
});

test('the throw velocity is clamped so a weird aim cannot launch a bullet', () => {
  const plan = planLob(from, { x: 0.2, y: 30, z: -2 });
  const speed = Math.hypot(plan.vel.x, plan.vel.y, plan.vel.z);
  assert.ok(speed <= BOT_GRENADE.maxSpeed + 1e-6, `speed ${speed}`);
});

test('a bot only throws when you are hiding, in range, and it still has its one grenade', () => {
  const ok = { distance: 12, blindFor: 3, visible: false, used: 0, cooldown: 0 };
  assert.equal(shouldThrow(ok), true);
  assert.equal(shouldThrow({ ...ok, visible: true }), false, 'no grenade at someone you can simply shoot');
  assert.equal(shouldThrow({ ...ok, blindFor: 1 }), false, 'must be hiding for a moment first');
  assert.equal(shouldThrow({ ...ok, distance: 4 }), false, 'too close: the bot would blow itself up');
  assert.equal(shouldThrow({ ...ok, distance: 40 }), false, 'too far to bother');
  assert.equal(shouldThrow({ ...ok, used: 1 }), false, 'one per life');
  assert.equal(shouldThrow({ ...ok, cooldown: 5 }), false, 'not immediately again');
  assert.equal(shouldThrow({ ...ok, allyNear: true }), false, 'never on a teammate');
  assert.equal(shouldThrow({ ...ok, alive: false }), false);
  assert.equal(shouldThrow({ ...ok, winding: true }), false);
});

test('hiding in the same spot is measured, and walking away resets it', () => {
  let track = null;
  const spot = { x: 2, z: -8 };
  for (let i = 0; i < 21; i++) track = updateCamp(track, spot, 0.1);   // 2 s in one spot
  assert.ok(track.time >= 1.99, `tracked ${track.time.toFixed(2)} s`);
  track = updateCamp(track, { x: 2.4, z: -7.7 }, 0.1);                 // shuffling still counts
  assert.ok(track.time > 2);
  track = updateCamp(track, { x: 9, z: -2 }, 0.1);                     // ran away
  assert.equal(track.time, 0);
  assert.equal(track.x, 9);
});

test('a teammate standing in the blast stops the throw', () => {
  const landing = { x: 0, z: -13 };
  assert.equal(allyInBlast(landing, [{ x: 0, z: -12 }]), true);
  assert.equal(allyInBlast(landing, [{ x: 8, z: -12 }]), false);
  assert.equal(allyInBlast(landing, []), false);
  assert.equal(allyInBlast(landing, [null, undefined]), false);
});

test('the line-of-sight test honours real cover but not a kerb', () => {
  const wall = { minX: -2, maxX: 2, minZ: -7, maxZ: -6, minY: 0, maxY: 2.6 };
  const kerb = { minX: -2, maxX: 2, minZ: -7, maxZ: -6, minY: 0, maxY: 0.6 };
  const bot = { x: 0, y: 0, z: 0 };
  const player = { x: 0, y: 0, z: -13 };
  assert.equal(canSeePoint(bot, player, [wall]), false, 'a wall blocks the view');
  assert.equal(canSeePoint(bot, player, [kerb]), true, 'you can see (and shoot) over a kerb');
  assert.equal(canSeePoint(bot, player, []), true);
  assert.equal(canSeePoint(bot, { x: 12, y: 0, z: -2 }, [wall]), true, 'a wall elsewhere does not matter');
});
