import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAcousticZone, probeEnclosure, buildProceduralImpulseData } from '../src/audio/Acoustics.js';
import { elevationCue, spatialize } from '../src/audio/Spatial.js';
import { CalloutController, calloutMessage } from '../src/audio/Callouts.js';
import { SoundEffects } from '../src/audio/SoundEffects.js';

function makeMockAudioContext() {
  const nodes = [];
  const makeParam = (v = 0) => ({
    value: v,
    setValueAtTime(x) { this.value = x; },
    linearRampToValueAtTime(x) { this.value = x; },
    exponentialRampToValueAtTime(x) { this.value = x; },
    setTargetAtTime(x) { this.value = x; },
    cancelScheduledValues() {},
  });
  const makeNode = (kind) => {
    const n = {
      kind,
      gain: makeParam(1),
      frequency: makeParam(1000),
      Q: makeParam(1),
      pan: makeParam(0),
      playbackRate: makeParam(1),
      type: 'lowpass',
      connectedTo: [],
      connect(dest) { this.connectedTo.push(dest); return dest; },
      disconnect() {},
      start() {},
      stop() {},
    };
    nodes.push(n);
    return n;
  };
  return {
    nodes,
    currentTime: 10,
    sampleRate: 44100,
    state: 'running',
    destination: { kind: 'destination' },
    createGain: () => makeNode('gain'),
    createBiquadFilter: () => makeNode('biquad'),
    createConvolver: () => makeNode('convolver'),
    createDynamicsCompressor: () => ({ ...makeNode('comp'), threshold: makeParam(-10), knee: makeParam(12), ratio: makeParam(6), attack: makeParam(0.003), release: makeParam(0.16) }),
    createStereoPanner: () => makeNode('panner'),
    createDelay: (max = 1) => ({ ...makeNode('delay'), delayTime: makeParam(0), max }),
    createOscillator: () => makeNode('osc'),
    createBufferSource: () => makeNode('bufsrc'),
    createBuffer: (ch, len) => {
      const chans = Array.from({ length: ch }, () => new Float32Array(len));
      return { getChannelData: (c = 0) => chans[c] };
    },
  };
}

test('resolveAcousticZone classifies metro tunnels, vaulted rooms, collider enclosures, alleys, and open ground', () => {
  const tunnel = resolveAcousticZone({ mapId: 'metro', zoneName: 'سکو' });
  assert.equal(tunnel.zoneType, 'tunnel');
  assert.ok(tunnel.indoor >= 0.84);
  assert.ok(tunnel.toneHz >= 4000);

  const hall = resolveAcousticZone({ mapId: 'bazaar', zoneName: 'تیمچهٔ سرپوشیده' });
  assert.equal(hall.zoneType, 'indoor');
  assert.ok(hall.indoor >= 0.8);

  const roofCollider = [{ minX: -4, maxX: 4, minY: 2.8, maxY: 3.4, minZ: -4, maxZ: 4 }];
  const enc = probeEnclosure({ x: 0, y: 0, z: 0 }, roofCollider);
  assert.equal(enc.roofed, true);
  assert.equal(resolveAcousticZone({ mapId: 'qayen', zoneName: 'خیابان', position: { x: 0, y: 0, z: 0 }, colliders: roofCollider }).zoneType, 'indoor');

  const alleyWalls = [
    { minX: 2.5, maxX: 4, minY: 0, maxY: 4, minZ: -5, maxZ: 5 },
    { minX: -4, maxX: -2.5, minY: 0, maxY: 4, minZ: -5, maxZ: 5 },
  ];
  const alley = resolveAcousticZone({ mapId: 'qayen', zoneName: 'کوچه', position: { x: 0, y: 0, z: 0 }, colliders: alleyWalls });
  assert.equal(alley.zoneType, 'alley');
  assert.ok(alley.indoor >= 0.5 && alley.indoor < 0.8);

  const open = resolveAcousticZone({ mapId: 'island', zoneName: 'ساحل' });
  assert.equal(open.zoneType, 'open');
  assert.ok(open.indoor < 0.2);
});

test('elevationCue and spatialize distinguish sounds above, level, and below the listener', () => {
  const listener = { x: 0, y: 1.6, z: 0 };
  const above = elevationCue({ x: 5, y: 6.5, z: 0 }, listener);
  const level = elevationCue({ x: 5, y: 1.8, z: 0 }, listener);
  const below = elevationCue({ x: 5, y: -3.5, z: 0 }, listener);

  assert.equal(above.band, 'above');
  assert.ok(above.pitchMul > 1);
  assert.equal(level.band, 'level');
  assert.equal(level.pitchMul, 1);
  assert.equal(below.band, 'below');
  assert.ok(below.pitchMul < 1 && below.brightHz < 5000);

  const mix = spatialize({ x: 6, y: 7, z: 0 }, listener, 0);
  assert.equal(mix.elevation.band, 'above');
  assert.ok(mix.pan > 0.7);
});

test('SoundEffects applies acoustic profiles, elevation filtering, armor crack, and shot slapback', async () => {
  const prevWin = globalThis.window;
  const ctx = makeMockAudioContext();
  globalThis.window = { AudioContext: function FakeCtx() { return ctx; } };
  try {
    const sfx = new SoundEffects();
    sfx.samplesLoading = Promise.resolve();
    await sfx.unlock();
    const fakeBuf = { duration: 0.2 };
    sfx.samples.set('sfx:hz:shot_scar', fakeBuf);
    sfx.samples.set('sfx:ak47_distant_a', fakeBuf);
    sfx.samples.set('sfx:ak47_distant_b', fakeBuf);
    sfx.samples.set('sfx:hz:hitmarker_head', fakeBuf);
    sfx.samples.set('sfx:hz:headshot_0', fakeBuf);
    sfx.samples.set('sfx:hz:headshot_1', fakeBuf);
    sfx.samples.set('sfx:tp:impact_metal_1', fakeBuf);
    sfx.samples.set('sfx:tp:impact_metal_2', fakeBuf);
    sfx.samples.set('sfx:tp:impact_metal_3', fakeBuf);

    sfx.setAcousticProfile(resolveAcousticZone({ mapId: 'metro', zoneName: 'تونل مترو' }));
    assert.ok(sfx.reverbSend.gain.value > 0.5);
    assert.ok(sfx.reverbTone.frequency.value >= 4000);
    assert.equal(sfx._activeIrZone, 'tunnel');
    assert.ok(sfx.slapDelayNode && sfx.slapDelayNode.delayTime.value > 0.03);
    assert.ok(sfx.slapGainNode && sfx.slapGainNode.gain.value > 0.05);

    const openIr = buildProceduralImpulseData(44100, 'open');
    const tunnelIr = buildProceduralImpulseData(44100, 'tunnel');
    assert.equal(openIr.channels.length, 2);
    assert.ok(tunnelIr.duration > openIr.duration);
    assert.ok(openIr.channels[0].some((v) => v !== 0));

    const beforeSources = ctx.nodes.filter(n => n.kind === 'bufsrc').length;
    sfx.shot('rifle', 'scar', false);
    const afterSources = ctx.nodes.filter(n => n.kind === 'bufsrc').length;
    assert.ok(afterSources - beforeSources >= 2, 'indoor/tunnel shot emits primary + slapback tail');

    assert.equal(sfx.sfx('hz:shot_scar', {
      position: { x: 4, y: 7, z: 0 },
      listener: { x: 0, y: 1.6, z: 0 },
      camera: { rotation: { y: 0 } },
    }), true);
    const highShelves = ctx.nodes.filter(n => n.kind === 'biquad' && n.type === 'highshelf');
    assert.ok(highShelves.length >= 1, 'elevated sound gets high-shelf brightness');

    sfx.hit(true, true, { armor: true, chain: 3 });
    assert.ok(ctx.nodes.some(n => n.kind === 'osc'), 'killConfirm/armorCrack synthesize confirmation cues');
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('CalloutController formats fa/en callouts, enforces cooldowns, and honors announcer toggle', () => {
  assert.equal(calloutMessage('reload', 'fa'), 'خشاب عوض می‌کنم!');
  assert.equal(calloutMessage('reload', 'en'), 'Reloading!');
  assert.equal(calloutMessage('grenade', 'en'), 'Frag out!');

  let t = 10000;
  let lang = 'fa';
  let enabled = true;
  const audioCalls = [];
  const feedCalls = [];
  const ctl = new CalloutController({
    soundEffects: { callout: (kind, opts) => audioCalls.push({ kind, opts }) },
    combatFeed: { callout: (msg, kind) => feedCalls.push({ msg, kind }) },
    getLang: () => lang,
    isEnabled: () => enabled,
    now: () => t,
  });

  assert.equal(ctl.trigger('reload'), 'خشاب عوض می‌کنم!');
  assert.equal(ctl.trigger('grenade'), null, 'global gap throttles rapid callout');
  t += 2000;
  lang = 'en';
  assert.equal(ctl.trigger('grenade'), 'Frag out!');
  assert.equal(ctl.trigger('grenade'), null, 'per-kind cooldown suppresses duplicate');
  t += 5000;
  enabled = false;
  assert.equal(ctl.trigger('armorBreak'), null, 'disabled announcer suppresses callouts');
  assert.equal(audioCalls.length, 2);
  assert.equal(feedCalls.length, 2);
});
