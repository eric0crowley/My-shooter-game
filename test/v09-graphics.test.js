import test from 'node:test';
import assert from 'node:assert/strict';
import { detectTier, resolveTier, pixelRatioFor, DynamicResolution, FrameLimiter, TIER_PRESETS } from '../src/render/Graphics.js';
import { normalizeSettings } from '../src/core/Settings.js';

test('v0.9 graphics: GPU → tier (Galaxy A52 = Adreno 618 → medium)', () => {
  assert.equal(detectTier({ renderer: 'Adreno (TM) 618', touch: true, memory: 8 }), 'medium');
  assert.equal(detectTier({ renderer: 'Adreno (TM) 618', touch: true, memory: 2 }), 'low');
  assert.equal(detectTier({ renderer: 'Adreno (TM) 506', touch: true }), 'low');
  assert.equal(detectTier({ renderer: 'Adreno (TM) 740', touch: true }), 'high');
  assert.equal(detectTier({ renderer: 'Mali-G52 MC2', touch: true }), 'low');
  assert.equal(detectTier({ renderer: 'Mali-G57 MC2', touch: true }), 'low');
  assert.equal(detectTier({ renderer: 'Mali-G68 MC4', touch: true }), 'medium');
  assert.equal(detectTier({ renderer: 'Mali-G710 MC10', touch: true, memory: 8 }), 'high');
  assert.equal(detectTier({ renderer: '', touch: true, memory: 3 }), 'low');
  assert.equal(detectTier({ renderer: '', touch: true }), 'medium');
  assert.equal(detectTier({ renderer: 'Google SwiftShader', touch: false }), 'low');
  assert.equal(detectTier({ renderer: 'Intel(R) UHD Graphics 620', touch: false }), 'medium');
  assert.equal(detectTier({ renderer: 'NVIDIA GeForce RTX 3060', touch: false }), 'high');
  assert.equal(resolveTier('high', { renderer: 'Mali-G52', touch: true }), 'high');
  assert.equal(resolveTier('auto', { renderer: 'Mali-G52', touch: true }), 'low');
});

test('v0.9 graphics: pixel ratio caps per tier (A52 dpr 2.625)', () => {
  assert.equal(pixelRatioFor('low', 2.625), 1);
  assert.equal(pixelRatioFor('medium', 2.625), 1.5);
  assert.equal(pixelRatioFor('high', 2.625), 2);
  assert.equal(pixelRatioFor('medium', 2.625, .7), 1.05);
  assert.equal(pixelRatioFor('medium', 1), 1);
  assert.ok(pixelRatioFor('low', 1, .1) >= .5);
  for (const t of Object.values(TIER_PRESETS)) assert.ok(['off', 'static', 'dynamic'].includes(t.shadows));
  assert.equal(TIER_PRESETS.low.shadows, 'off');
  assert.equal(TIER_PRESETS.medium.shadows, 'static');
});

test('v0.9 graphics: dynamic resolution drops fast, recovers slowly, respects bounds', () => {
  const d = new DynamicResolution({ target: 60, min: .65 });
  const run = (fps, seconds) => { const out = []; for (let t = 0; t < seconds; t += 1 / fps) { const r = d.frame(1 / fps); if (r !== null) out.push(r); } return out; };
  assert.deepEqual(run(60, 1), [], 'warm-up second ignored');
  const drops = run(30, 12);
  assert.ok(drops.length >= 1 && drops[0] < 1);
  assert.equal(d.scale, .65, 'bottoms out at min');
  const ups = run(60, 30);
  assert.ok(ups.length >= 1 && ups.every((v, i) => i === 0 || v > ups[i - 1]));
  assert.ok(d.scale <= 1);
  run(60, 120); assert.equal(d.scale, 1);
  d.enabled = false; assert.equal(d.frame(1 / 10), null);
  assert.equal(d.frame(2), null, 'hitches (tab switches) are ignored');
});

test('v0.9 graphics: frame limiter halves a 120 Hz display to 60 and to 30', () => {
  const count = (cap, hz, seconds = 2) => { const l = new FrameLimiter(cap); let n = 0; for (let i = 0; i < hz * seconds; i++) if (l.tick(i / hz)) n++; return n / seconds; };
  assert.ok(Math.abs(count(60, 120) - 60) <= 1, String(count(60, 120)));
  assert.ok(Math.abs(count(30, 120) - 30) <= 1, String(count(30, 120)));
  assert.ok(Math.abs(count(60, 90) - 45) <= 1.5 || Math.abs(count(60, 90) - 60) <= 1.5, String(count(60, 90)));
  assert.ok(Math.abs(count(60, 60) - 60) <= 1, String(count(60, 60)));
  assert.equal(count(0, 120), 120);
});

test('v0.9 settings: graphics, FPS cap, dynamic resolution, camera mode', () => {
  const d = normalizeSettings({});
  assert.equal(d.graphics, 'auto'); assert.equal(d.fpsCap, 60); assert.equal(d.dynamicResolution, true); assert.equal(d.cameraMode, 'fpp');
  assert.equal(normalizeSettings({ highGraphics: true }).graphics, 'high', 'old HDRI checkbox migrates');
  assert.equal(normalizeSettings({ graphics: 'low', fpsCap: '30', cameraMode: 'tpp' }).fpsCap, 30);
  assert.equal(normalizeSettings({ graphics: 'ultra' }).graphics, 'auto');
  assert.equal(normalizeSettings({ fpsCap: 144 }).fpsCap, 60);
  assert.equal(normalizeSettings({ cameraMode: 'tpp' }).cameraMode, 'tpp');
});
