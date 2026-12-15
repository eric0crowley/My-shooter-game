import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { SoundEffects, LICENSED_DIR, LICENSED_SPRITES, LICENSED_SPRITE_INDEX } from '../src/audio/SoundEffects.js';

const dir = `public/${LICENSED_DIR}`;

test('T2.2 audio-sprites exist, are OggS, match SHA256SUMS, and are documented in NOTICE.md & CREDITS.md', () => {
  const sums = Object.fromEntries(
    fs.readFileSync(`${dir}SHA256SUMS`, 'utf8').trim().split('\n').map((l) => {
      const [h, f] = l.split(/\s+/);
      return [f, h];
    })
  );
  const notice = fs.readFileSync(`${dir}NOTICE.md`, 'utf8');
  const credits = fs.readFileSync('CREDITS.md', 'utf8');

  const spriteNames = Object.keys(LICENSED_SPRITES);
  assert.deepEqual(spriteNames, ['sprite_surfaces', 'sprite_lowhealth', 'sprite_flashbang']);
  for (const name of spriteNames) {
    const file = `${name}.ogg`;
    const buf = fs.readFileSync(dir + file);
    assert.equal(buf.subarray(0, 4).toString(), 'OggS', `${file} is an OGG stream`);
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), sums[file], `checksum ${file}`);
    assert.ok(notice.includes(`\`${file}\``), `NOTICE lists ${file}`);
    assert.ok(credits.includes(file), `CREDITS lists ${file}`);
  }
  const total = fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(dir + f).size, 0);
  assert.ok(total < 3 * 1024 * 1024, `pack stays under 3 MiB (${total} B)`);
});

test('T2.2 sprite index defines non-overlapping offsets and durations for all 22 cues', () => {
  assert.equal(Object.keys(LICENSED_SPRITE_INDEX).length, 22);
  for (const [sprite, cues] of Object.entries(LICENSED_SPRITES)) {
    let prevEnd = 0;
    for (const [cue, spec] of Object.entries(cues)) {
      assert.ok(spec.offset >= prevEnd, `${sprite}.${cue} does not overlap previous cue`);
      assert.ok(spec.duration > 0.1, `${sprite}.${cue} has positive duration`);
      prevEnd = spec.offset + spec.duration;
    }
  }
});

test('SoundEffects slices sprite cues via AudioBufferSourceNode.start(when, offset, duration) and falls back cleanly', () => {
  const starts = [];
  const makeGain = () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} }, connect() {}, disconnect() {} });
  const fakeCtx = {
    currentTime: 2.0,
    sampleRate: 48000,
    destination: {},
    createGain: makeGain,
    createBiquadFilter: () => ({ type: 'lowpass', frequency: { value: 1800, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: { value: 0 }, connect() {}, disconnect() {} }),
    createOscillator: () => ({ type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {}, start() {}, stop() {} }),
    createBuffer: (_c, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({ buffer: null, playbackRate: { value: 1 }, connect() {}, disconnect() {}, start(w, o, d) { starts.push({ w, o, d }); }, stop() {} }),
  };

  const se = new SoundEffects();
  se.context = fakeCtx;
  se.master = makeGain();
  se.duckGain = makeGain();
  se.noiseBuffer = fakeCtx.createBuffer(1, 240, 48000);

  // Fallback before sprites load
  assert.equal(se.flashbang({ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }), false);
  se.footstep(false, 'grass');
  se.land(10, 'grass');
  se.heartbeat(0.9);
  assert.equal(starts.filter((s) => s.o !== undefined).length, 0);

  // Register decoded sprite buffers
  const fakeBuf = { duration: 13, numberOfChannels: 1, sampleRate: 48000, getChannelData: () => new Float32Array(4800) };
  for (const sprite of Object.keys(LICENSED_SPRITES)) se.samples.set(`sfx:hz:${sprite}`, fakeBuf);

  se.footstep(false, 'grass');
  se.land(10, 'wood');
  se.heartbeat(0.9);
  assert.equal(se.flashbang({ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }), true);

  const sliced = starts.filter((s) => s.o !== undefined && s.d !== undefined);
  assert.ok(sliced.length >= 4, 'step, land, heartbeat/breath, and flashbang all slice sprite offsets');
  const flashSlice = sliced[sliced.length - 1];
  assert.equal(flashSlice.o, LICENSED_SPRITE_INDEX.gr_flashbang_2.offset);
  assert.equal(flashSlice.d, LICENSED_SPRITE_INDEX.gr_flashbang_2.duration);
});
