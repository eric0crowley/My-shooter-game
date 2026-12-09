import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  GRASS_TIERS,
  GRASS_BLADE_HEIGHT,
  GRASS_SPECIES,
  buildGrassBladeGeometry,
  createGrassField,
} from '../src/render/GrassField.js';
import { MOTE_TIERS, createAmbientMotes } from '../src/render/AmbientMotes.js';
import { WEATHER_MOODS, createMoodController } from '../src/render/MoodWeather.js';
import { buildMap } from '../src/maps/index.js';
import { persepolisHeightAt } from '../src/maps/PersepolisLayout.js';

function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; }
}

test('buildGrassBladeGeometry creates a tapered 3D grass blade with base at y=0', () => {
  const geo = buildGrassBladeGeometry();
  const pos = geo.attributes.position;
  let minY = Infinity;
  let maxY = -Infinity;
  let baseWidth = 0;
  let tipWidth = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const x = Math.abs(pos.getX(i));
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    if (y < 0.05) baseWidth = Math.max(baseWidth, x);
    if (y > 0.45) tipWidth = Math.max(tipWidth, x);
  }
  assert.ok(Math.abs(minY) < 1e-5, 'blade root rests on y=0');
  assert.ok(Math.abs(maxY - GRASS_BLADE_HEIGHT) < 1e-5, `blade height matches ${GRASS_BLADE_HEIGHT}m`);
  assert.ok(tipWidth < baseWidth * 0.25, `tip (${tipWidth}) tapers sharply below base (${baseWidth})`);
});

test('createGrassField enforces graphicsTier limits, skips colliders, and updates uniforms', () => {
  const scene = new THREE.Scene();
  const colliders = [{ minX: -10, maxX: 10, minZ: -10, maxZ: 10, minY: 0, maxY: 3 }];
  const field = createGrassField(scene, {
    tier: 'medium',
    bounds: 30,
    colliders,
    isGrass: (x, z) => x > 0 || z > 0,
  });

  assert.equal(field.mesh.visible, true);
  assert.equal(field.mesh.count, Math.min(field.placed, GRASS_TIERS.medium.count));
  assert.equal(field.uniforms.uMaxDist.value, GRASS_TIERS.medium.maxDist);

  // Verify placed instance coordinates never fall inside the padded collider or non-grass zone
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (let i = 0; i < field.placed; i++) {
    field.mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    assert.ok(!(p.x >= -10 && p.x <= 10 && p.z >= -10 && p.z <= 10), `grass placed inside collider at (${p.x}, ${p.z})`);
  }

  // Tier switching works dynamically (low hides mesh, high unlocks full capacity)
  field.setTier('low');
  assert.equal(field.mesh.visible, false);
  assert.equal(field.mesh.count, 0);

  field.setTier('high');
  assert.equal(field.mesh.visible, true);
  assert.equal(field.mesh.count, Math.min(field.placed, GRASS_TIERS.high.count));
  assert.equal(field.uniforms.uMaxDist.value, GRASS_TIERS.high.maxDist);

  // Update advances wind clock and player focus position
  field.update(0.02, new THREE.Vector3(14, 1.7, -8));
  assert.ok(field.uniforms.uTime.value > 0);
  assert.equal(field.uniforms.uPlayerPos.value.x, 14);
  assert.equal(field.uniforms.uPlayerPos.value.z, -8);

  field.dispose();
  assert.equal(scene.children.includes(field.mesh), false);
});

test('buildMap attaches GrassField to island/qayen/persepolis and ticks it in world.update', () => {
  const sceneHigh = new THREE.Scene();
  const islandHigh = buildMap('island', sceneHigh, { tier: 'high' });
  assert.ok(islandHigh.grassField, 'island builds grassField');
  assert.equal(islandHigh.grassField.mesh.visible, true);
  assert.ok(islandHigh.grassField.mesh.count > 1000, 'island high tier renders dense instanced blades');
  islandHigh.update(0.03, new THREE.Vector3(24, 1.7, 24));
  assert.ok(islandHigh.grassField.uniforms.uTime.value > 0);
  assert.equal(islandHigh.grassField.uniforms.uPlayerPos.value.x, 24);

  const sceneLow = new THREE.Scene();
  const islandLow = buildMap('island', sceneLow, { tier: 'low' });
  assert.ok(islandLow.grassField);
  assert.equal(islandLow.grassField.mesh.visible, false);
  assert.equal(islandLow.grassField.mesh.count, 0);

  const qayenScene = new THREE.Scene();
  const qayen = withCanvasMock(() => buildMap('qayen', qayenScene, { tier: 'medium' }));
  assert.ok(qayen.grassField && qayen.grassField.mesh.count > 0);

  const persepolisScene = new THREE.Scene();
  const persepolis = withCanvasMock(() => buildMap('persepolis', persepolisScene, { tier: 'medium' }));
  assert.ok(persepolis.grassField && persepolis.grassField.mesh.count > 0);
  assert.equal(typeof persepolis.heightAt, 'function');
  assert.equal(persepolisHeightAt(21, 10), 0.016);
  assert.equal(persepolisHeightAt(21, -2), 0);

  // Verify persepolis blades placed on the raised earth patches sit at y = 0.016
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  let earthBlades = 0;
  for (let i = 0; i < persepolis.grassField.placed; i++) {
    persepolis.grassField.mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    const expectedY = persepolis.heightAt(p.x, p.z);
    assert.ok(Math.abs(p.y - expectedY) < 1e-5, `persepolis blade (${p.x}, ${p.z}) y=${p.y} !== ${expectedY}`);
    if (expectedY > 0) earthBlades++;
  }
  assert.ok(earthBlades > 0, 'persepolis places grass on raised earth patches using heightAt');
});

test('createGrassField guards non-positive/NaN bounds and exposes single-source uBladeHeight', () => {
  for (const badBounds of [-10, 0, NaN, -Infinity]) {
    const scene = new THREE.Scene();
    const field = createGrassField(scene, { tier: 'high', bounds: badBounds });
    assert.equal(field.placed, 0, `bounds=${badBounds} should place 0 blades`);
    assert.equal(field.mesh.count, 0, `bounds=${badBounds} should render 0 instances`);
    assert.equal(field.mesh.visible, false, `bounds=${badBounds} should hide mesh`);
    field.setTier('high');
    assert.equal(field.mesh.count, 0);
    assert.equal(field.mesh.visible, false);
    field.dispose();
  }

  const scene = new THREE.Scene();
  const okField = createGrassField(scene, { tier: 'high', bounds: 12 });
  assert.equal(okField.uniforms.uBladeHeight.value, GRASS_BLADE_HEIGHT);
  okField.dispose();
});

test('createGrassField and buildMap evaluate heightAt, bounds, and isGrass per tuft blade on steep slopes', () => {
  const scene = new THREE.Scene();
  const bounds = 30;
  const slopeHeight = (x, z) => 15 + 0.5 * x - 0.25 * z; // 30m vertical range across [-30, 30]
  const field = createGrassField(scene, {
    tier: 'high',
    bounds,
    heightAt: slopeHeight,
    isGrass: (x, z) => x >= -28 && z >= -28,
    colliders: [{ minX: -5, maxX: 5, minZ: -5, maxZ: 5, minY: 0, maxY: 2 }],
  });

  assert.equal(field.placed, GRASS_TIERS.high.count);
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (let i = 0; i < field.placed; i++) {
    field.mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    assert.ok(Math.abs(p.x) <= bounds && Math.abs(p.z) <= bounds, `blade ${i} outside bounds: (${p.x}, ${p.z})`);
    assert.ok(p.x >= -28 && p.z >= -28, `blade ${i} outside isGrass zone: (${p.x}, ${p.z})`);
    assert.ok(!(p.x >= -5 && p.x <= 5 && p.z >= -5 && p.z <= 5), `blade ${i} inside collider: (${p.x}, ${p.z})`);
    const expectedY = slopeHeight(p.x, p.z);
    assert.ok(Math.abs(p.y - expectedY) < 1e-5, `blade ${i} at (${p.x}, ${p.z}) y=${p.y} !== ${expectedY}`);
  }
  field.dispose();

  // buildMap forwards heightAt (including custom options.heightAt) cleanly
  const hillScene = new THREE.Scene();
  const hillHeight = (x, z) => 2 + 0.1 * x + 0.05 * z;
  const hillWorld = buildMap('island', hillScene, { tier: 'high', heightAt: hillHeight });
  assert.equal(hillWorld.heightAt, hillHeight);
  for (let i = 0; i < hillWorld.grassField.placed; i++) {
    hillWorld.grassField.mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    const expectedY = hillHeight(p.x, p.z);
    assert.ok(Math.abs(p.y - expectedY) < 1e-5, `buildMap hill blade ${i} y=${p.y} !== ${expectedY}`);
  }
});

test('GRASS_SPECIES profiles, AmbientMotes, and MoodWeather work together and scale with graphicsTier', () => {
  // Verify species geometry height & bowed curve
  const bowedGeo = buildGrassBladeGeometry(GRASS_SPECIES.bowed.bladeHeight, {
    baseWidth: GRASS_SPECIES.bowed.baseWidth,
    lean: GRASS_SPECIES.bowed.lean,
  });
  const pos = bowedGeo.attributes.position;
  let maxY = 0;
  let maxZ = 0;
  for (let i = 0; i < pos.count; i++) {
    maxY = Math.max(maxY, pos.getY(i));
    maxZ = Math.max(maxZ, pos.getZ(i));
  }
  assert.ok(Math.abs(maxY - GRASS_SPECIES.bowed.bladeHeight) < 1e-5);
  assert.ok(Math.abs(maxZ - GRASS_SPECIES.bowed.lean) < 1e-5);

  // AmbientMotes wraps particles around focusPos and honors graphicsTier
  const scene = new THREE.Scene();
  const motes = withCanvasMock(() => createAmbientMotes(scene, { tier: 'medium', radius: 12 }));
  assert.equal(motes.points.visible, true);
  assert.equal(motes.points.geometry.drawRange.count, MOTE_TIERS.medium.count);
  motes.update(0.03, { x: 80, y: 2, z: -40 });
  const mPos = motes.points.geometry.attributes.position;
  for (let i = 0; i < MOTE_TIERS.medium.count; i++) {
    assert.ok(Math.abs(mPos.getX(i) - 80) <= 12.1);
    assert.ok(Math.abs(mPos.getZ(i) - (-40)) <= 12.1);
  }
  motes.setTier('low');
  assert.equal(motes.points.visible, false);
  assert.equal(motes.points.geometry.drawRange.count, 0);
  motes.setTier('high');
  assert.equal(motes.points.visible, true);
  assert.equal(motes.points.geometry.drawRange.count, MOTE_TIERS.high.count);
  motes.dispose();

  // Island map wires bowed species + ambientMotes + MoodWeather + synchronized tier toggle
  const islandScene = new THREE.Scene();
  const island = withCanvasMock(() => buildMap('island', islandScene, { tier: 'medium' }));
  assert.equal(island.grassField.species.bladeHeight, GRASS_SPECIES.bowed.bladeHeight);
  assert.ok(island.ambientMotes && island.ambientMotes.points.visible);
  assert.ok(island.mood && island.mood.getMood() === 'sunny');

  const sunnyWind = island.grassField.uniforms.uWindStrength.value;
  const sunnyCanopy = island.canopyWind.uniforms.uWindStrength.value;
  assert.equal(island.setMood('storm'), true);
  assert.equal(island.mood.getMood(), 'storm');
  assert.ok(island.grassField.uniforms.uWindStrength.value > sunnyWind * 1.3);
  assert.ok(island.canopyWind.uniforms.uWindStrength.value > sunnyCanopy * 1.3);
  assert.equal(island.setMood('unknown-mood'), false);

  island.update(0.02, { x: 10, y: 1.7, z: 10 });
  assert.ok(island.canopyWind.uniforms.uTime.value > 0);
  island.grassField.setTier('low');
  assert.equal(island.ambientMotes.points.visible, false);
  island.grassField.setTier('high');
  assert.equal(island.ambientMotes.points.visible, true);
  assert.equal(island.ambientMotes.points.geometry.drawRange.count, MOTE_TIERS.high.count);
  assert.ok(WEATHER_MOODS.goldenHour.tipGlowMul > 1);

  const qayenScene = new THREE.Scene();
  const qayen = withCanvasMock(() => buildMap('qayen', qayenScene, { tier: 'medium' }));
  assert.ok(qayen.canopyWind && qayen.canopyWind.baseWind > 0);
  assert.equal(qayen.grassField.species.bladeHeight, GRASS_SPECIES.fescue.bladeHeight);
  assert.equal(qayen.mood.getMood(), 'windy');
});
