import test from 'node:test';
import assert from 'node:assert/strict';
import { SoundEffects } from '../src/audio/SoundEffects.js';

// A tiny stand-in for WebAudio: enough surface for the one-shot path, and it records stop() calls so
// the test can see which voice the budget cut.
function fakeAudio() {
  const stopped = [];
  const param = () => ({
    value: 1,
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    cancelScheduledValues() {}, setTargetAtTime() {},
  });
  const node = (extra = {}) => ({ connect() {}, disconnect() {}, ...extra });
  const context = {
    currentTime: 0,
    sampleRate: 8000,
    state: 'running',
    destination: node(),
    createGain: () => node({ gain: param() }),
    createBiquadFilter: () => node({ type: '', frequency: param(), Q: param() }),
    createBufferSource: () => {
      const source = node({
        buffer: null, playbackRate: param(),
        start() { source.started = true; },
        stop(at) { stopped.push({ source, at }); },
      });
      return source;
    },
  };
  const effects = new SoundEffects();
  effects.context = context;
  effects.master = context.createGain();
  effects.samples.set('sfx:shot', { duration: 0.2 });
  return { effects, stopped };
}

test('v1.9.4 audio: the mixer never runs more than 24 one-shot voices at once', () => {
  const { effects, stopped } = fakeAudio();
  assert.equal(effects.maxVoices, 24);
  for (let i = 0; i < 24; i++) effects.sfx('shot', { volume: .5 });
  assert.equal(effects.voices.size, 24, 'the first 24 play');
  assert.equal(stopped.length, 0, 'and nothing was cut yet');
  effects.sfx('shot', { volume: .5 });
  assert.equal(effects.voices.size, 24, 'the 25th voice evicts one instead of stacking');
  assert.equal(stopped.length, 1, 'exactly one voice was cut');
  assert.ok(stopped[0].at > 0, 'it was stopped a moment later, not silently killed mid-sample');
  // a long firefight stays bounded instead of growing forever
  for (let i = 0; i < 200; i++) effects.sfx('shot', { volume: .5 });
  assert.equal(effects.voices.size, 24);
  assert.ok(effects.voices.size <= effects.maxVoices);
});

test('v1.9.4 audio: finished sounds leave the budget, announcer lines are never cut', () => {
  const { effects, stopped } = fakeAudio();
  effects.sfx('shot', { volume: .5, priority: true });  // the announcer, first in line
  const announcer = [...effects.voices.keys()][0];
  for (let i = 0; i < 40; i++) effects.sfx('shot', { volume: .5 });
  assert.equal(effects.voices.has(announcer), true, 'the priority voice survived the flood');
  assert.ok(!stopped.some(s => s.source === announcer), 'and was never stopped');
  // a source that ends frees its slot
  const before = effects.voices.size;
  const [source, entry] = [...effects.voices.entries()][1];
  source.onended?.();
  assert.equal(effects.voices.size, before - 1, 'onended frees the voice');
  assert.equal(entry.gain.gain.value >= 0, true);
});

test('v1.9.4 audio: the budget survives a context that is not there yet', () => {
  const effects = new SoundEffects();
  assert.equal(effects.sfx('shot', { volume: .5 }), false, 'no context, no voice');
  assert.equal(effects.voices.size, 0);
  effects.context = null;
  effects.budgetVoice({}, null);   // must not throw
  effects.release(null);
  assert.equal(effects.voices.size, 0);
});
