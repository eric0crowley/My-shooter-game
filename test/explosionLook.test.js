import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blastPlan, particleState, particleLook, fireRamp, smokeRamp, blastLight, ringRadius,
  spriteAlpha, TIER_DENSITY,
} from '../src/combat/Blast.js';

const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test('a fireball cools: white-hot core, orange middle, soot at the end', () => {
  const samples = [0, 0.15, 0.35, 0.6, 0.85, 1].map(fireRamp);
  for (let i = 1; i < samples.length; i++) {
    assert.ok(lum(samples[i]) < lum(samples[i - 1]) + 1e-6, `brightness must fall at stop ${i}`);
  }
  const [r, g, b] = fireRamp(0);
  assert.ok(r > 0.95 && g > 0.9 && b > 0.8, 'the first instant is nearly white');
  for (const c of samples) for (const v of c) assert.ok(v >= 0 && v <= 1, 'colours stay in range');
});

test('smoke appears after the flash, thickens, then thins out to nothing', () => {
  assert.ok(smokeRamp(0).alpha < 0.02, 'no smoke at the instant of detonation');
  assert.ok(smokeRamp(1).alpha < 0.05, 'no smoke left at the end');
  assert.ok(smokeRamp(0.35).alpha > smokeRamp(0.9).alpha);
  assert.ok(smokeRamp(0.35).alpha > 0.2, 'the plume is actually visible');
});

test('the light flash peaks at once and is gone quickly', () => {
  assert.equal(blastLight(-0.01), 0);
  assert.ok(blastLight(0) > 0.7, 'brightest right at the detonation');
  assert.ok(blastLight(0.1) < blastLight(0.02), 'decays');
  assert.equal(blastLight(0.34), 0, 'dark by the end of the flash');
  assert.equal(blastLight(5), 0);
});

test('the dust ring spreads outward and stops', () => {
  assert.equal(ringRadius(-1, 6), 0);
  const r = [0.05, 0.15, 0.3, 0.5].map((t) => ringRadius(t, 6));
  for (let i = 1; i < r.length; i++) assert.ok(r[i] > r[i - 1], 'the ring only ever grows');
  assert.ok(Math.abs(ringRadius(0.5, 6) - 6 * 2.4) < 1e-6);
  assert.ok(Math.abs(ringRadius(3, 6) - 6 * 2.4) < 1e-6, 'it clamps instead of growing forever');
});

test('the same seed makes the same explosion, a different seed does not', () => {
  const a = blastPlan({ radius: 6, tier: 'high', seed: 42 });
  const b = blastPlan({ radius: 6, tier: 'high', seed: 42 });
  const c = blastPlan({ radius: 6, tier: 'high', seed: 43 });
  assert.deepEqual(a.fire[0], b.fire[0]);
  assert.notDeepEqual(a.fire[0], c.fire[0]);
});

test('a bigger blast is a bigger blast; a weaker phone gets fewer particles', () => {
  const small = blastPlan({ radius: 4, tier: 'high', seed: 1 });
  const big = blastPlan({ radius: 10, tier: 'high', seed: 1 });
  assert.ok(big.scale > small.scale);
  assert.ok(big.fire.length > small.fire.length);
  assert.ok(big.light.intensity > small.light.intensity);

  const low = blastPlan({ radius: 6, tier: 'low', seed: 1 });
  const high = blastPlan({ radius: 6, tier: 'high', seed: 1 });
  assert.ok(low.fire.length < high.fire.length, 'low tier thins the embers');
  assert.ok(low.smoke.length < high.smoke.length);
  assert.ok(low.density === TIER_DENSITY.low && high.density === TIER_DENSITY.high);
  assert.ok(low.fire.length >= 4, 'but never so few that the explosion disappears');
});

test('embers fly outward and upward, and nothing ends up underground', () => {
  const plan = blastPlan({ radius: 6, tier: 'high', seed: 7 });
  for (const p of plan.fire) {
    const early = { ...particleState(p, p.delay + 0.02) };
    const late = { ...particleState(p, p.delay + p.life * 0.6) };
    const dist = (s) => Math.hypot(s.x, s.y, s.z);
    assert.ok(dist(late) > dist(early), 'debris moves away from the blast');
    assert.ok(late.y >= -1e-9, 'fire rises, it does not sink through the floor');
  }
  for (const p of plan.smoke) {
    const mid = particleState(p, p.delay + p.life * 0.5);
    assert.ok(mid && mid.y > 0, 'smoke rises');
  }
});

test('particles are invisible before their delay and after they die', () => {
  const plan = blastPlan({ radius: 6, tier: 'high', seed: 3 });
  for (const p of plan.fire) {
    assert.equal(particleState(p, p.delay - 0.001), null);
    assert.equal(particleState(p, p.delay + p.life + 0.001), null);
    assert.ok(particleState(p, p.delay + p.life * 0.5));
  }
});

test('everything is over within a few seconds, so nothing leaks into the next fight', () => {
  const plan = blastPlan({ radius: 10, tier: 'high', seed: 5 });
  const end = Math.max(...[...plan.fire, ...plan.smoke, ...plan.sparks].map((p) => p.delay + p.life));
  assert.ok(end < 5, `blast should be done in under 5 s, took ${end.toFixed(2)}`);
});

test('fire fades and swells, smoke swells more, sparks shrink as they cool', () => {
  const plan = blastPlan({ radius: 6, tier: 'high', seed: 9 });
  const f = plan.fire[0], s = plan.smoke[0], sp = plan.sparks[0];
  const fA = [0.1, 0.9].map((k) => particleLook('fire', f, k));
  assert.ok(fA[1].alpha < fA[0].alpha && fA[1].size > fA[0].size);
  const sA = [0.2, 0.9].map((k) => particleLook('smoke', s, k));
  assert.ok(sA[1].size > sA[0].size * 1.5, 'smoke billows outward');
  const spA = [0.1, 0.9].map((k) => particleLook('sparks', sp, k));
  assert.ok(spA[1].alpha < spA[0].alpha);
  for (const look of [...fA, ...sA, ...spA]) {
    assert.ok(look.alpha >= 0 && look.alpha <= 1);
    assert.ok(look.size > 0);
  }
});

test('the puff sprite is soft in the middle, transparent at the rim, and repeatable', () => {
  const a = spriteAlpha(64, 11);
  const b = spriteAlpha(64, 11);
  assert.deepEqual(a, b, 'same seed, same sprite');
  const at = (x, y) => a[y * 64 + x];
  assert.ok(at(32, 32) > 180, 'centre is opaque');
  assert.ok(at(1, 1) < 8 && at(62, 62) < 8, 'corners are empty');
  assert.ok(Math.max(...a) >= 200 && Math.min(...a) === 0);
});
