import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LOUDNESS_DEFAULTS,
  measureBufferLoudness,
  computeNormalizationGain,
  AudioLoudnessTable,
} from '../src/audio/AudioLoudness.js';

function fakeBuffer(channels) {
  return {
    numberOfChannels: channels.length,
    getChannelData: (c) => Float32Array.from(channels[c]),
  };
}

test('roadmap 2.7: active RMS skips silent tails and normalizes quiet & loud buffers safely', () => {
  const quiet = fakeBuffer([[0.04, -0.04, 0.04, -0.04, 0, 0, 0, 0, 0, 0]]);
  const mQuiet = measureBufferLoudness(quiet);
  assert.ok(Math.abs(mQuiet.rms - 0.04) < 1e-6);
  assert.equal(mQuiet.activeSamples, 4);
  const gQuiet = computeNormalizationGain(mQuiet);
  assert.equal(gQuiet, LOUDNESS_DEFAULTS.maxGain);

  const hot = fakeBuffer([[0.95, -0.95, 0.95, -0.95]]);
  const mHot = measureBufferLoudness(hot);
  const gHot = computeNormalizationGain(mHot);
  assert.ok(gHot < 0.4, `hot sample attenuated (${gHot})`);
  assert.ok(mHot.peak * gHot <= LOUDNESS_DEFAULTS.targetPeak + 1e-6);

  const spiky = fakeBuffer([[0.9, 0.01, 0.01, 0.01, 0.01, 0.01]]);
  const gSpiky = computeNormalizationGain(measureBufferLoudness(spiky));
  assert.ok(0.9 * gSpiky <= LOUDNESS_DEFAULTS.targetPeak + 1e-6, 'peak cap prevents clipping');

  const silent = fakeBuffer([[0, 0, 0]]);
  assert.equal(computeNormalizationGain(measureBufferLoudness(silent)), 1);
});

test('roadmap 2.7: AudioLoudnessTable caches per-clip gains and SoundEffects wires compressor + gain scaling', () => {
  const table = new AudioLoudnessTable();
  const gain = table.register('sfx:test_quiet', fakeBuffer([[0.08, -0.08, 0.08, -0.08]]));
  assert.equal(gain, 2);
  assert.equal(table.gainFor('sfx:test_quiet'), 2);
  assert.equal(table.gainFor('sfx:unknown'), 1);
  assert.ok(table.stats('sfx:test_quiet').rms > 0.07);

  const sfxSrc = readFileSync(new URL('../src/audio/SoundEffects.js', import.meta.url), 'utf8');
  assert.match(sfxSrc, /createDynamicsCompressor/);
  assert.match(sfxSrc, /this\.loudness\.register/);
  assert.match(sfxSrc, /this\.loudness\.gainFor/);
});
