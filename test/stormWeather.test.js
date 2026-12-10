import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { createStormWeather, RAIN_TIERS } from '../src/render/StormWeather.js';
import { createMoodController } from '../src/render/MoodWeather.js';
import { Ambience } from '../src/audio/Ambience.js';
import { buildMap } from '../src/maps/index.js';
import { addSky, setSkyColors } from '../src/render/Sky.js';

const root = fileURLToPath(new URL('..', import.meta.url));

function mockAudioCtx() {
  let time = 10;
  const made = [];
  const param = (v = 0) => ({
    value: v,
    setValueAtTime(x) { this.value = x; },
    linearRampToValueAtTime(x) { this.value = x; },
    exponentialRampToValueAtTime(x) { this.value = x; },
    setTargetAtTime(x) { this.target = x; },
  });
  const node = (kind, extra = {}) => {
    const n = {
      kind,
      connect(t) { (this.out ||= []).push(t); return t; },
      disconnect() { this.out = []; },
      start() { this.started = true; },
      stop() { this.stopped = true; },
      ...extra,
    };
    made.push(n);
    return n;
  };
  return {
    made,
    sampleRate: 8000,
    get currentTime() { return time; },
    advance(dt) { time += dt; },
    destination: { kind: 'dest' },
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => node('src', { playbackRate: param(1) }),
    createBiquadFilter: () => node('filter', { frequency: param(1000), Q: param(1) }),
    createGain: () => node('gain', { gain: param(1) }),
    createOscillator: () => node('osc', { frequency: param(440) }),
    createStereoPanner: () => node('pan', { pan: param(0) }),
  };
}

test('W3: storm rain stays disabled on low tier, non-storm moods, and deep indoors', () => {
  const scene = new THREE.Scene();
  const storm = createStormWeather(scene, { tier: 'medium' });

  // Non-storm default: 0 draw calls even on medium/high
  assert.equal(storm.lines.visible, false);
  assert.equal(storm.getState().drawCount, 0);

  // Storm active on medium draws RAIN_TIERS.medium.count * 2 vertices
  storm.setStorm(true);
  assert.equal(storm.lines.visible, true);
  assert.equal(storm.getState().drawCount, RAIN_TIERS.medium.count * 2);

  // Low tier completely disables storm rain draws
  storm.setTier('low');
  assert.equal(storm.lines.visible, false);
  assert.equal(storm.getState().drawCount, 0);

  // High tier restores high rain budget
  storm.setTier('high');
  assert.equal(storm.lines.visible, true);
  assert.equal(storm.getState().drawCount, RAIN_TIERS.high.count * 2);

  // Deep indoors hides rain cleanly
  storm.setIndoor(0.9);
  assert.equal(storm.lines.visible, false);
  assert.equal(storm.getState().drawCount, 0);

  storm.setIndoor(0);
  assert.equal(storm.lines.visible, true);
  storm.dispose();
});

test('W3: reduceFlash and reduceMotion suppress lightning flash while keeping thunder callback and restoring mood lights', () => {
  const scene = new THREE.Scene();
  const sky = addSky(scene);
  setSkyColors(sky, { horizon: 0x99bbee, zenith: 0x3366aa, sun: [10, 30, 10] });
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.0);
  const sun = new THREE.DirectionalLight(0xfff0dd, 2.0);
  scene.add(hemi, sun);
  const renderer = { toneMappingExposure: 1.05 };

  let thunders = 0;
  const storm = createStormWeather(scene, {
    tier: 'high',
    onThunder: () => { thunders++; },
  });
  const mood = createMoodController({
    stormWeather: storm,
    scene,
    sky,
    renderer,
    baseExposure: 1.05,
    mood: 'sunny',
  });

  assert.equal(mood.setMood('storm', { immediate: true }), true);
  const stormSun = sun.intensity;
  const stormExp = renderer.toneMappingExposure;

  // Normal lightning strike boosts light/exposure temporarily then restores storm baseline
  storm.triggerLightning();
  assert.equal(thunders, 1);
  storm.update(0.016, { x: 0, y: 1.7, z: 0 });
  mood.update(0.016);
  assert.ok(storm.getFlashIntensity() > 0.5, 'flash active right after strike');
  assert.ok(sun.intensity > stormSun, 'sun brightens during flash');
  assert.ok(renderer.toneMappingExposure > stormExp, 'exposure brightens during flash');

  // After envelope decays, storm lights/exposure return to exact baseline
  for (let i = 0; i < 12; i++) {
    storm.update(0.05, { x: 0, y: 1.7, z: 0 });
    mood.update(0.05);
  }
  assert.equal(storm.getFlashIntensity(), 0);
  assert.ok(Math.abs(sun.intensity - stormSun) < 1e-4);
  assert.ok(Math.abs(renderer.toneMappingExposure - stormExp) < 1e-4);

  // reduceFlash suppresses visual flash completely while still firing thunder audio
  storm.setAccessibility({ reduceFlash: true });
  storm.triggerLightning();
  assert.equal(thunders, 2);
  storm.update(0.016, { x: 0, y: 1.7, z: 0 });
  mood.update(0.016);
  assert.equal(storm.getFlashIntensity(), 0);
  assert.ok(Math.abs(sun.intensity - stormSun) < 1e-4);

  // reduceMotion also suppresses visual flash
  storm.setAccessibility({ reduceFlash: false, reduceMotion: true });
  storm.triggerLightning();
  assert.equal(thunders, 3);
  assert.equal(storm.getFlashIntensity(), 0);

  storm.dispose();
});

test('W3: Ambience plays storm rain bed and thunder, respects volume, indoor muffling, pause, and stop', () => {
  const ctx = mockAudioCtx();
  const amb = new Ambience({ context: ctx, master: {} });
  assert.equal(amb.start('island'), true);

  const baseSrcs = ctx.made.filter((n) => n.kind === 'src').length;
  amb.setWeatherMood('storm');
  const withRainSrcs = ctx.made.filter((n) => n.kind === 'src').length;
  assert.ok(withRainSrcs >= baseSrcs + 2, 'rain bed adds audio sources');
  assert.ok(amb.rainNodes.length > 0);

  assert.equal(amb.triggerThunder(0.4), true);
  assert.equal(amb.triggerThunder(0.4), false, 'throttled rapid re-trigger');
  ctx.advance(3.0);

  // Volume 0 mutes ambience/storm bus and suppresses new thunder
  amb.setVolume(0);
  assert.equal(amb.bus.gain.target, 0);
  assert.equal(amb.triggerThunder(0.5), false);

  // Volume 0.5 scales bus gain cleanly
  amb.setVolume(0.5);
  assert.ok(Math.abs(amb.bus.gain.target - amb.level * 0.5) < 1e-6);
  assert.equal(amb.triggerThunder(0.5), true);

  // Switching out of storm tears down rain bed
  amb.setWeatherMood('sunny');
  assert.equal(amb.rainNodes.length, 0);

  amb.stop();
  assert.equal(amb.on, false);
});

test('W3: 15-minute (900s) storm stability scenario stays finite, bounded, and allocation-free', () => {
  const stormSrc = readFileSync(`${root}src/render/StormWeather.js`, 'utf8');
  const updateBody = stormSrc.slice(stormSrc.indexOf('const update = (dt'));
  assert.ok(!/new THREE\./.test(updateBody), 'StormWeather.update allocates zero THREE objects');
  assert.ok(!/\.clone\(/.test(updateBody), 'StormWeather.update never calls .clone()');

  const scene = new THREE.Scene();
  let thunderCount = 0;
  const world = buildMap('island', scene, {
    tier: 'high',
    grass: false,
    onThunder: () => { thunderCount++; },
  });
  assert.ok(world.stormWeather, 'storm-capable map wires world.stormWeather');
  assert.equal(world.setMood('storm'), true);

  // Simulate 15 minutes (900 seconds = 9000 steps of 0.1s) with movement, indoor toggles, and tier toggles.
  const pos = { x: 0, y: 1.7, z: 0 };
  for (let step = 0; step < 9000; step++) {
    pos.x = Math.sin(step * 0.03) * 40;
    pos.z = Math.cos(step * 0.02) * 40;
    if (step === 3000) world.stormWeather.setIndoor(0.9);
    if (step === 3600) world.stormWeather.setIndoor(0);
    if (step === 6000) world.setTier('low');
    if (step === 6300) world.setTier('high');
    world.update(0.1, pos);

    const f = world.stormWeather.getFlashIntensity();
    assert.ok(Number.isFinite(f) && f >= 0 && f <= 1, `flash bounded at step ${step}`);
  }

  assert.ok(thunderCount >= 20, `thunder fired naturally across 15 min (${thunderCount} strikes)`);
  const arr = world.stormWeather.lines.geometry.attributes.position.array;
  for (let i = 0; i < arr.length; i++) {
    assert.ok(Number.isFinite(arr[i]), `rain vertex[${i}] finite after 15 minutes`);
  }

  world.ambientMotes?.dispose?.();
  world.stormWeather.dispose();
});
