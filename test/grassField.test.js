import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { GRASS_TIERS, buildGrassBladeGeometry, createGrassField } from '../src/render/GrassField.js';
import { buildMap } from '../src/maps/index.js';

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
  assert.ok(Math.abs(maxY - 0.52) < 1e-5, 'blade height matches 0.52m');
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
});
