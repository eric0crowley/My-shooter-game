import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ambience, indoorLevel, AMBIENT_PROFILES, ambientProfile } from '../src/audio/Ambience.js';
import { MAPS } from '../src/maps/index.js';
import { bazaarZoneAt } from '../src/maps/BazaarLayout.js';

// minimal Web Audio mock: counts nodes and records connections
function mockCtx() {
  const made = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(v) { this.target = v; } });
  const node = (kind, extra = {}) => { const n = { kind, connect(t) { (this.out ||= []).push(t); return t; }, disconnect() { this.out = []; }, start() { this.started = true; }, stop() { this.stopped = true; }, ...extra }; made.push(n); return n; };
  return {
    made, sampleRate: 8000, currentTime: 0, destination: { kind: 'dest' },
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => node('src', { playbackRate: param() }),
    createBiquadFilter: () => node('filter', { frequency: param(), Q: param() }),
    createGain: () => node('gain', { gain: param() }),
    createOscillator: () => node('osc', { frequency: param() }),
    createStereoPanner: () => node('pan', { pan: param() }),
  };
}

test('ambience: every map has a profile; beds start, one-shots fire, indoors muffles, stop disconnects everything', () => {
  for (const m of MAPS) assert.ok(AMBIENT_PROFILES[m.id], m.id);
  assert.equal(ambientProfile('nope'), AMBIENT_PROFILES.yard);
  const ctx = mockCtx();
  const a = new Ambience({ context: ctx, master: {} });
  assert.ok(a.start('harbor'));
  const srcs = ctx.made.filter(n => n.kind === 'src');
  assert.ok(srcs.length >= 3 && srcs.every(s => s.started), 'wind + waves beds');
  const before = ctx.made.length;
  for (let i = 0; i < 600; i++) a.update(.5); // 5 minutes
  assert.ok(ctx.made.length > before + 10, 'gulls were scheduled');
  a.setIndoor(1);
  assert.ok(a.filter.frequency.target < 2000, 'muffled'); assert.ok(a.bus.gain.target < a.level);
  a.setPaused(true); assert.equal(a.bus.gain.target, 0);
  const nodes = a.nodes.slice(); a.stop();
  assert.ok(nodes.every(n => !n.out || n.out.length === 0)); assert.equal(a.on, false);
  assert.equal(new Ambience({ context: null }).start('yard'), false, 'no audio context: no-op');
});

test('indoor level: halls, warehouses and houses reverberate; streets do not; map zones resolve', () => {
  assert.equal(indoorLevel('بازار سرپوشیده'), 1);
  assert.equal(indoorLevel('تیمچه — سایت B'), 1);
  assert.equal(indoorLevel('انبار جنوبی'), 1);
  assert.equal(indoorLevel('خانهٔ گچی'), .7);
  assert.equal(indoorLevel('خیابان بلند (لانگ)'), 0);
  assert.equal(indoorLevel(null), 0);
  assert.equal(indoorLevel(bazaarZoneAt(18, 10)), 1, 'inside the covered bazaar');
  const sfx = readFileSync(new URL('../src/audio/SoundEffects.js', import.meta.url), 'utf8');
  assert.match(sfx, /createConvolver\(\)/); assert.match(sfx, /setIndoor\(v\)/);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const lifecycle = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');
  assert.match(lifecycle, /ambience\.start\(currentMapId\)/); assert.match(main, /soundEffects\.setIndoor\(v\)/);
});
