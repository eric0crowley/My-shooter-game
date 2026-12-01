import test from 'node:test';
import assert from 'node:assert/strict';
import { SoundEffects } from '../src/audio/SoundEffects.js';

// A deferred play() stands in for a browser that takes time to grant playback.
// Timers are deterministic so these tests do not rely on sound hardware.
function fixture() {
  const oldAudio = globalThis.Audio, oldSet = globalThis.setInterval, oldClear = globalThis.clearInterval;
  const sounds = [], timers = new Map(); let next = 1;
  class FakeAudio {
    constructor(url) {
      this.url = url; this.volume = 0; this.paused = false; sounds.push(this);
      this.promise = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
    }
    play() { return this.promise; }
    pause() { this.paused = true; }
  }
  globalThis.Audio = FakeAudio;
  globalThis.setInterval = fn => { const id = next++; timers.set(id, fn); return id; };
  globalThis.clearInterval = id => timers.delete(id);
  return { sounds, timers, tick() { for (const fn of [...timers.values()]) fn(); },
    restore() { globalThis.Audio = oldAudio; globalThis.setInterval = oldSet; globalThis.clearInterval = oldClear; } };
}

test('late play resolution after music disabled cannot start fading the obsolete track in', async () => {
  const f = fixture();
  try {
    const s = new SoundEffects(); s.music('menu');
    const old = f.sounds[0]; s.setMusicEnabled(false);
    old.resolve(); await Promise.resolve(); await Promise.resolve();
    for (let i = 0; i < 30; i++) f.tick();
    assert.equal(old.paused, true);
    assert.equal(old.volume, 0);
    assert.equal(s.musicEl, null); assert.equal(s.musicKind, null);
    assert.equal(f.timers.size, 0);
  } finally { f.restore(); }
});

test('late old playback cannot compete with a newer music track', async () => {
  const f = fixture();
  try {
    const s = new SoundEffects(); s.music('menu'); const old = f.sounds[0];
    s.music('win'); const current = f.sounds[1];
    current.resolve(); await Promise.resolve(); await Promise.resolve();
    old.resolve(); await Promise.resolve(); await Promise.resolve();
    for (let i = 0; i < 30; i++) f.tick();
    assert.equal(old.paused, true); assert.equal(old.volume, 0);
    assert.equal(s.musicEl, current); assert.equal(s.musicKind, 'win');
    assert.ok(current.volume > 0); assert.equal(f.timers.size, 0);
  } finally { f.restore(); }
});

test('late rejection of an old track does not cancel the new one', async () => {
  const f = fixture();
  try {
    const s = new SoundEffects(); s.music('menu'); const old = f.sounds[0];
    s.music('win'); const current = f.sounds[1]; current.resolve(); old.reject(new Error('denied'));
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    for (let i = 0; i < 30; i++) f.tick();
    assert.equal(s.musicEl, current); assert.equal(s.musicKind, 'win'); assert.ok(current.volume > 0);
  } finally { f.restore(); }
});
