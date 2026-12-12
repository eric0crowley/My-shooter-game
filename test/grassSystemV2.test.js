import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createGrassField } from '../src/render/GrassField.js';
import { createMoodController } from '../src/render/MoodWeather.js';
import { addSky, setSkyTier, updateSky } from '../src/render/Sky.js';
import { buildMap } from '../src/maps/index.js';

function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; }
}

test('AAA-P1-4b GrassSystem v2: 256x256 InteractionMap stamps, decays, and skips on low tier', () => {
  const scene = new THREE.Scene();
  const field = createGrassField(scene, { tier: 'medium', bounds: 40 });
  const interTex = field.maps.interactionMap;
  assert.equal(interTex.image.width, 256);
  assert.equal(interTex.image.height, 256);

  // Stamping at world origin sets crush channel (B > 0) and push direction
  field.stampInteraction(0, 0, 1, 0, 1.5, 0.9);
  const centerIdx = (128 * 256 + 128) * 4;
  assert.ok(interTex.image.data[centerIdx + 2] > 200, 'center texel crushed');
  assert.ok(interTex.image.data[centerIdx] > 240, '+X push direction encoded');

  const beforeDecay = interTex.image.data[centerIdx + 2];
  field.update(0.016, new THREE.Vector3(0, 1.7, 0));
  const afterDecay = interTex.image.data[centerIdx + 2];
  assert.ok(afterDecay < beforeDecay, 'interaction crush decays each frame');

  // Low tier disables interaction stamping & renders 0 draws
  field.setTier('low');
  const vBefore = interTex.version;
  field.stampInteraction(4, 4, 0, 1, 1.5, 0.95);
  field.update(0.016, new THREE.Vector3(4, 1.7, 4));
  assert.equal(interTex.version, vBefore, 'low tier skips interaction texture upload');
  assert.equal(field.getStats().visibleDraws, 0);

  field.dispose();
});

test('AAA-P1-4b GrassSystem v2: 512x512 GrassMap/ColorMap/HeightMap + camera frustum tile-LOD <= 32 draws', () => {
  const scene = new THREE.Scene();
  const field = createGrassField(scene, {
    tier: 'high',
    bounds: 100,
    tiled: true,
    colliders: [{ minX: -12, maxX: 12, minZ: -12, maxZ: 12, minY: 0, maxY: 3 }],
    isGrass: (x, z) => x > -80 && z > -80,
    heightAt: (x, z) => 2.5 + 0.02 * x - 0.01 * z,
    sunDir: [20, 40, 10],
  });

  // Verify 512x512 world maps
  assert.equal(field.maps.grassMap.image.width, 512);
  assert.equal(field.maps.grassMap.image.height, 512);
  assert.equal(field.maps.colorMap.image.width, 512);
  assert.equal(field.maps.heightMap.image.width, 512);

  // Collider center (0,0) -> texel (256, 256) should have 0 density
  const cIdx = (256 * 512 + 256) * 4;
  assert.equal(field.maps.grassMap.image.data[cIdx], 0, 'collider masks out grassMap density');

  // Grass zone (40, 40) -> texel ~ (358, 358) should have non-zero density & accurate RG16 height
  const tx = Math.floor(((40 + 100) / 200) * 512);
  const tz = Math.floor(((40 + 100) / 200) * 512);
  const gIdx = (tz * 512 + tx) * 4;
  assert.ok(field.maps.grassMap.image.data[gIdx] > 180, 'eligible zone has high grassMap density');
  const hData = field.maps.heightMap.image.data;
  const decodedH = (hData[gIdx] / 255 + hData[gIdx + 1] / (255 * 255)) * 64 - 16;
  const expectedH = 2.5 + 0.02 * 40 - 0.01 * 40;
  assert.ok(Math.abs(decodedH - expectedH) < 0.06, `decoded height ${decodedH} close to ${expectedH}`);

  // Camera frustum culling caps visible draws <= 32 and culls behind-camera tiles
  const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 300);
  cam.position.set(0, 1.7, 0);
  cam.lookAt(0, 1.7, -30);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  field.update(0.016, cam.position, {
    camera: cam,
    movers: [{ x: 10, z: -15, dx: 0.6, dz: -0.8, radius: 1.4, strength: 0.9 }],
  });
  const stats = field.getStats();
  assert.equal(stats.tiled, true);
  assert.ok(stats.visibleTiles > 0 && stats.visibleDraws <= 32, `expected <=32 draws, got ${stats.visibleDraws}`);
  assert.ok(stats.visibleBlades > 1000, `expected dense LOD blades, got ${stats.visibleBlades}`);

  // Low tier disables tile pool completely
  field.setTier('low');
  assert.equal(field.tileGroup.visible, false);
  assert.equal(field.getStats().visibleDraws, 0);

  // Full dispose removes tileGroup & mesh from scene cleanly
  field.dispose();
  assert.equal(scene.children.includes(field.mesh), false);
  assert.equal(scene.children.includes(field.tileGroup), false);
});

test('AAA-P1-4b Island/Qayen tiled GrassField, storm uWetness, and high-tier Sky FBM clouds', () => {
  const scene = new THREE.Scene();
  const island = withCanvasMock(() => buildMap('island', scene, { tier: 'medium' }));
  assert.ok(island.grassField.tileGroup, 'island enables tiled GrassSystem v2');

  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 500);
  cam.position.set(20, 1.7, 20);
  cam.lookAt(20, 1.7, -20);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  island.update(0.02, cam.position, { camera: cam });
  assert.ok(island.grassField.getStats().visibleDraws <= 32);

  // Storm mood drives uWetness toward 1
  const mood = createMoodController({ grassField: island.grassField, mood: 'sunny' });
  mood.setMood('storm');
  for (let i = 0; i < 10; i++) mood.update(0.05);
  assert.ok(island.grassField.uniforms.uWetness.value > 0.5, 'storm ramps uWetness for wet sheen');

  // Sky clouds are active ONLY on high tier
  const sky = addSky(scene);
  setSkyTier(sky, 'low');
  assert.equal(sky.material.uniforms.uCloudIntensity.value, 0);
  updateSky(sky, 0.05);
  assert.equal(sky.material.uniforms.uTime.value, 0);

  setSkyTier(sky, 'high');
  assert.ok(sky.material.uniforms.uCloudIntensity.value > 0.2);
  updateSky(sky, 0.05);
  assert.ok(sky.material.uniforms.uTime.value > 0);

  island.grassField.dispose();
});
