import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { buildMap } from '../src/maps/index.js';
import { addSky, setSkyColors } from '../src/render/Sky.js';
import { createMoodController, WEATHER_MOODS } from '../src/render/MoodWeather.js';
import { GRADES } from '../src/render/Grading.js';
import { MOTE_TIERS } from '../src/render/AmbientMotes.js';

const root = fileURLToPath(new URL('..', import.meta.url));

function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const originalLoad = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
  };
  try {
    return fn();
  } finally {
    globalThis.document = originalDocument;
    THREE.TextureLoader.prototype.load = originalLoad;
  }
}

function setupMapWithAtmosphere(mapId, tier = 'medium') {
  const scene = new THREE.Scene();
  const sky = addSky(scene);
  const renderer = { toneMappingExposure: 1.05 };
  const world = withCanvasMock(() => buildMap(mapId, scene, { tier }));
  if (world.sky) setSkyColors(sky, world.sky);
  const grade = GRADES[world.grading || mapId] || GRADES.neutral;
  renderer.toneMappingExposure = grade.exposure;
  if (world.atmosphere) {
    scene.background = new THREE.Color(world.atmosphere.background);
    scene.fog = new THREE.Fog(...world.atmosphere.fog);
  }
  world.mood?.attachTargets?.({
    scene,
    sky,
    renderer,
    baseExposure: renderer.toneMappingExposure,
  });
  return { scene, sky, renderer, world };
}

test('W1: authored defaults on island, qayen, and persepolis are preserved with zero drift', () => {
  for (const [mapId, expectedMood] of [['island', 'sunny'], ['qayen', 'windy'], ['persepolis', 'goldenHour']]) {
    const { scene, sky, renderer, world } = setupMapWithAtmosphere(mapId, 'medium');
    assert.equal(world.mood.getMood(), expectedMood);
    assert.equal(world.mood.getDefaultMood(), expectedMood);

    const expHorizon = new THREE.Color().setHex(world.sky.horizon, THREE.LinearSRGBColorSpace);
    const expZenith = new THREE.Color().setHex(world.sky.zenith, THREE.LinearSRGBColorSpace);
    const expBg = new THREE.Color(world.atmosphere.background);
    const expFogColor = new THREE.Color(world.atmosphere.fog[0]);
    const expExposure = (GRADES[world.grading || mapId] || GRADES.neutral).exposure;

    assert.ok(sky.material.uniforms.horizon.value.equals(expHorizon), `${mapId} horizon preserved`);
    assert.ok(sky.material.uniforms.zenith.value.equals(expZenith), `${mapId} zenith preserved`);
    assert.ok(scene.background.equals(expBg), `${mapId} background preserved`);
    assert.ok(scene.fog.color.equals(expFogColor), `${mapId} fog color preserved`);
    assert.equal(scene.fog.near, world.atmosphere.fog[1]);
    assert.equal(scene.fog.far, world.atmosphere.fog[2]);
    assert.equal(renderer.toneMappingExposure, expExposure);

    world.update(0.016, { x: 0, y: 1.7, z: 0 });
    assert.ok(sky.material.uniforms.horizon.value.equals(expHorizon));
    assert.equal(renderer.toneMappingExposure, expExposure);
    world.grassField?.dispose?.();
    world.ambientMotes?.dispose?.();
  }
});

test('W1: smooth dt-based transition drives Sky, fog, lights, and exposure and restores baseline', () => {
  const { scene, sky, renderer, world } = setupMapWithAtmosphere('persepolis', 'high');
  const startHorizon = sky.material.uniforms.horizon.value.clone();
  const startFogFar = scene.fog.far;
  const startExposure = renderer.toneMappingExposure;

  const hemi = [];
  const dirs = [];
  scene.traverse((o) => {
    if (o.isHemisphereLight) hemi.push({ light: o, intensity: o.intensity });
    if (o.isDirectionalLight) dirs.push({ light: o, intensity: o.intensity });
  });
  assert.ok(hemi.length > 0 && dirs.length > 0, 'persepolis has scene lights');

  assert.equal(world.setMood('storm'), true);
  assert.equal(world.mood.isTransitioning(), true);

  // dt = 0 must not jump sky/fog/exposure instantaneously.
  world.update(0, { x: 0, y: 1.7, z: 0 });
  assert.equal(scene.fog.far, startFogFar);
  assert.equal(renderer.toneMappingExposure, startExposure);

  // Mid-transition step moves partway toward storm targets.
  world.update(0.25, { x: 0, y: 1.7, z: 0 });
  const midFogFar = scene.fog.far;
  const midExposure = renderer.toneMappingExposure;
  assert.ok(midFogFar < startFogFar, 'fog far pulls closer in storm');
  assert.ok(midExposure < startExposure, 'exposure lowers in storm');
  assert.ok(dirs[0].light.intensity < dirs[0].intensity, 'sun dims in storm');
  assert.ok(hemi[0].light.intensity < hemi[0].intensity, 'hemi dims in storm');
  assert.ok(!sky.material.uniforms.horizon.value.equals(startHorizon), 'sky horizon shifts toward storm');

  // Converge fully over multiple frames.
  for (let i = 0; i < 40; i++) world.update(0.25, { x: 0, y: 1.7, z: 0 });
  assert.equal(world.mood.isTransitioning(), false);
  const stormFogFar = scene.fog.far;
  assert.ok(stormFogFar < midFogFar, 'storm fog far converged tighter than midpoint');

  // Transition back to default mood restores authored baseline.
  assert.equal(world.setMood('goldenHour'), true);
  for (let i = 0; i < 50; i++) world.update(0.25, { x: 0, y: 1.7, z: 0 });
  assert.equal(world.mood.isTransitioning(), false);
  assert.ok(Math.abs(scene.fog.far - startFogFar) < 1e-3);
  assert.ok(Math.abs(renderer.toneMappingExposure - startExposure) < 1e-4);
  assert.ok(Math.abs(dirs[0].light.intensity - dirs[0].intensity) < 1e-4);
  const h = sky.material.uniforms.horizon.value;
  assert.ok(Math.abs(h.r - startHorizon.r) + Math.abs(h.g - startHorizon.g) + Math.abs(h.b - startHorizon.b) < 1e-4);

  world.grassField?.dispose?.();
  world.ambientMotes?.dispose?.();
});

test('W1: invalid mood and unsupported maps return false with zero side-effect', () => {
  const { scene, sky, renderer, world } = setupMapWithAtmosphere('island', 'medium');
  const beforeHorizon = sky.material.uniforms.horizon.value.clone();
  const beforeFogFar = scene.fog.far;
  const beforeExp = renderer.toneMappingExposure;

  assert.equal(world.setMood('blizzard'), false);
  assert.equal(world.setMood(''), false);
  assert.equal(world.setMood(null), false);
  assert.equal(world.mood.getMood(), 'sunny');
  assert.equal(world.mood.isTransitioning(), false);
  world.update(0.25, { x: 0, y: 1.7, z: 0 });
  assert.ok(sky.material.uniforms.horizon.value.equals(beforeHorizon));
  assert.equal(scene.fog.far, beforeFogFar);
  assert.equal(renderer.toneMappingExposure, beforeExp);
  world.grassField?.dispose?.();
  world.ambientMotes?.dispose?.();

  for (const mapId of ['yard']) {
    const s = new THREE.Scene();
    const w = withCanvasMock(() => buildMap(mapId, s, { tier: 'medium' }));
    const fogBefore = w.atmosphere?.fog ? [...w.atmosphere.fog] : null;
    assert.equal(w.mood, null, `${mapId} has no mood controller`);
    assert.equal(w.setMood('storm'), false, `${mapId} rejects setMood`);
    assert.equal(w.setMood('invalid'), false, `${mapId} rejects invalid mood`);
    if (fogBefore) assert.deepEqual(w.atmosphere.fog, fogBefore);
  }
});

test('W2-b: shahrak, bazaar, and metro complete active map atmosphere coverage without changing navigation or modes', () => {
  const cases = [
    ['shahrak', 'goldenHour', 'storm', 'blizzard'],
    ['bazaar', 'goldenHour', 'windy', 'blizzard'],
    ['metro', 'calm', null, 'storm'],
  ];

  for (const [mapId, defMood, altMood, rejectedMood] of cases) {
    const { scene, sky, renderer, world } = setupMapWithAtmosphere(mapId, 'medium');
    assert.ok(world.sky, `${mapId} defines sky config`);
    assert.ok(world.mood, `${mapId} has mood controller`);
    assert.equal(world.mood.getMood(), defMood, `${mapId} default mood`);
    assert.ok(world.ambientMotes && world.ambientMotes.points.visible, `${mapId} motes active on medium`);
    assert.equal(world.grassField, undefined, `${mapId} keeps lanes/halls free of grass`);

    const expHorizon = new THREE.Color().setHex(world.sky.horizon, THREE.LinearSRGBColorSpace);
    const expFogFar = world.atmosphere.fog[2];
    const expExposure = (GRADES[world.grading || mapId] || GRADES.neutral).exposure;

    assert.equal(world.setMood(rejectedMood), false, `${mapId} rejects '${rejectedMood}'`);
    assert.equal(world.mood.getMood(), defMood);
    assert.equal(world.mood.isTransitioning(), false);
    world.update(0.25, { x: 0, y: 1.7, z: 0 });
    assert.ok(sky.material.uniforms.horizon.value.equals(expHorizon));
    assert.equal(scene.fog.far, expFogFar);
    assert.equal(renderer.toneMappingExposure, expExposure);

    if (altMood) {
      assert.equal(world.setMood(altMood), true, `${mapId} supports '${altMood}'`);
      for (let i = 0; i < 40; i++) world.update(0.25, { x: 0, y: 1.7, z: 0 });
      assert.equal(world.mood.isTransitioning(), false);
      assert.ok(!sky.material.uniforms.horizon.value.equals(expHorizon), `${mapId} sky shifted in '${altMood}'`);

      assert.equal(world.setMood(defMood), true);
      for (let i = 0; i < 50; i++) world.update(0.25, { x: 0, y: 1.7, z: 0 });
      assert.ok(Math.abs(scene.fog.far - expFogFar) < 1e-3);
    } else {
      for (const outdoor of ['sunny', 'goldenHour', 'windy']) {
        assert.equal(world.setMood(outdoor), false, `${mapId} underground rejects outdoor '${outdoor}'`);
      }
      assert.equal(world.setMood('calm'), true);
    }

    world.setTier('low');
    assert.equal(world.ambientMotes.points.visible, false);
    assert.equal(world.ambientMotes.points.geometry.drawRange.count, 0);
    world.ambientMotes.dispose();
  }
});

test('W2-a: range, outpost, lenj, and harbor atmosphere defaults, transitions, and unsupported mood rejection', () => {
  const cases = [
    ['range', 'sunny', 'storm', 'calm', false],
    ['outpost', 'windy', 'goldenHour', 'calm', true],
    ['lenj', 'goldenHour', 'windy', 'calm', false],
    ['harbor', 'calm', 'storm', 'sunny', false],
  ];

  for (const [mapId, defMood, altMood, rejectedMood, expectsGrass] of cases) {
    const { scene, sky, renderer, world } = setupMapWithAtmosphere(mapId, 'medium');
    assert.ok(world.sky, `${mapId} defines sky config`);
    assert.ok(world.mood, `${mapId} has mood controller`);
    assert.equal(world.mood.getMood(), defMood, `${mapId} default mood`);
    assert.equal(world.mood.getDefaultMood(), defMood);
    assert.ok(world.ambientMotes && world.ambientMotes.points.visible, `${mapId} motes active on medium`);
    assert.equal(Boolean(world.grassField), expectsGrass, `${mapId} grass expectation`);
    if (expectsGrass) {
      assert.ok(world.grassField.placed > 200, `${mapId} perimeter scrub placed (${world.grassField.placed})`);
    }

    const expHorizon = new THREE.Color().setHex(world.sky.horizon, THREE.LinearSRGBColorSpace);
    const expBg = new THREE.Color(world.atmosphere.background);
    const expFogNear = world.atmosphere.fog[1];
    const expFogFar = world.atmosphere.fog[2];
    const expExposure = (GRADES[world.grading || mapId] || GRADES.neutral).exposure;

    assert.ok(sky.material.uniforms.horizon.value.equals(expHorizon), `${mapId} horizon baseline`);
    assert.ok(scene.background.equals(expBg), `${mapId} background baseline`);
    assert.equal(scene.fog.near, expFogNear);
    assert.equal(scene.fog.far, expFogFar);
    assert.equal(renderer.toneMappingExposure, expExposure);

    // Unsupported mood for this specific map returns false with zero side-effects.
    assert.equal(world.setMood(rejectedMood), false, `${mapId} rejects unsupported mood '${rejectedMood}'`);
    assert.equal(world.mood.getMood(), defMood);
    assert.equal(world.mood.isTransitioning(), false);
    world.update(0.25, { x: 0, y: 1.7, z: 0 });
    assert.ok(sky.material.uniforms.horizon.value.equals(expHorizon), `${mapId} sky unchanged after rejected mood`);
    assert.equal(scene.fog.far, expFogFar, `${mapId} fog unchanged after rejected mood`);
    assert.equal(renderer.toneMappingExposure, expExposure, `${mapId} exposure unchanged after rejected mood`);

    // Supported mood transitions smoothly and restores baseline.
    assert.equal(world.setMood(altMood), true, `${mapId} supports '${altMood}'`);
    assert.equal(world.mood.isTransitioning(), true);
    for (let i = 0; i < 40; i++) world.update(0.25, { x: 0, y: 1.7, z: 0 });
    assert.equal(world.mood.isTransitioning(), false);
    assert.ok(!sky.material.uniforms.horizon.value.equals(expHorizon), `${mapId} sky shifted in '${altMood}'`);

    assert.equal(world.setMood(defMood), true);
    for (let i = 0; i < 50; i++) world.update(0.25, { x: 0, y: 1.7, z: 0 });
    assert.equal(world.mood.isTransitioning(), false);
    assert.ok(Math.abs(scene.fog.far - expFogFar) < 1e-3, `${mapId} fog restored`);
    assert.ok(Math.abs(renderer.toneMappingExposure - expExposure) < 1e-4, `${mapId} exposure restored`);

    // Low tier disables motes (and grass if present) cleanly.
    world.setTier('low');
    assert.equal(world.ambientMotes.points.visible, false);
    assert.equal(world.ambientMotes.points.geometry.drawRange.count, 0);
    if (world.grassField) {
      assert.equal(world.grassField.mesh.visible, false);
      assert.equal(world.grassField.mesh.count, 0);
    }

    world.grassField?.dispose?.();
    world.ambientMotes?.dispose?.();
  }
});

test('W1: world.setTier updates grass, ambient motes (even without grass), and canopy wind explicitly', () => {
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('island', scene, { tier: 'high', grass: false }));
  assert.equal(world.grassField, undefined);
  assert.ok(world.ambientMotes && world.ambientMotes.points.visible);
  assert.equal(world.ambientMotes.points.geometry.drawRange.count, MOTE_TIERS.high.count);
  assert.equal(world.canopyWind.isActive(), true);

  world.setTier('low');
  assert.equal(world.ambientMotes.points.visible, false);
  assert.equal(world.ambientMotes.points.geometry.drawRange.count, 0);
  assert.equal(world.canopyWind.isActive(), false);
  assert.equal(world.canopyWind.uniforms.uWindStrength.value, 0);

  // Mood changes while on low tier must not re-enable canopy wind.
  assert.equal(world.setMood('storm'), true);
  assert.equal(world.canopyWind.uniforms.uWindStrength.value, 0);

  world.setTier('medium');
  assert.equal(world.ambientMotes.points.visible, true);
  assert.equal(world.ambientMotes.points.geometry.drawRange.count, MOTE_TIERS.medium.count);
  assert.equal(world.canopyWind.isActive(), true);
  world.update(0.016, { x: 0, y: 1.7, z: 0 });
  assert.ok(world.canopyWind.uniforms.uWindStrength.value > 0);
  world.ambientMotes.dispose();
});

test('W1: MoodWeather update path allocates zero Three.js objects per frame', () => {
  const src = readFileSync(`${root}src/render/MoodWeather.js`, 'utf8');
  const updateBody = src.slice(src.indexOf('const update = (dt) => {'));
  const stepBody = src.slice(src.indexOf('const stepAtmosphere = (alpha) => {'), src.indexOf('const attachTargets ='));
  for (const [label, slice] of [['update', updateBody], ['stepAtmosphere', stepBody]]) {
    assert.ok(!/new THREE\./.test(slice), `${label} must not allocate THREE objects`);
    assert.ok(!/\.clone\(/.test(slice), `${label} must not call .clone()`);
  }
  assert.ok(Object.keys(WEATHER_MOODS).length === 5);

  const mood = createMoodController({ mood: 'sunny' });
  assert.equal(mood.setMood('goldenHour', { immediate: true }), true);
  assert.equal(mood.isTransitioning(), false);
});
