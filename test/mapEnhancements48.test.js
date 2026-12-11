import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { withCanvasMock } from '../tools/perf-baseline.mjs';
import { buildMap } from '../src/maps/index.js';

test('4.8/D7: yard defines sky/atmosphere, range distance dashes, and perimeter floodlights within budget', () => withCanvasMock(() => {
  const scene = new THREE.Scene();
  const world = buildMap('yard', scene, { tier: 'medium', grass: false, motes: false });
  assert.ok(world.sky && Array.isArray(world.sky.sun) && world.sky.sun.length === 3);
  assert.ok(world.atmosphere && Array.isArray(world.atmosphere.fog) && world.atmosphere.fog.length === 3);
  assert.equal(world.mood, null, 'yard remains baseline map without dynamic mood controller');
  assert.equal(world.colliders.length, 15, 'yard colliders unchanged');

  let instancedCount = 0;
  let totalDraws = 0;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    totalDraws++;
    if (o.isInstancedMesh) instancedCount++;
  });
  assert.ok(instancedCount >= 9, `yard instanced detail layers present (${instancedCount})`);
  assert.ok(totalDraws <= 24, `yard stays under mobile draw budget (${totalDraws})`);
}));

test('4.8/D7: outpost adds site boundaries, awnings, and horizon watchtowers inside Batched boxes', async () => {
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('outpost', scene, { tier: 'medium', grass: false, motes: false }));
  await world.ready;
  assert.ok(world.stats.boxes >= 120, `outpost enriched with batched site/porch/horizon detail (${world.stats.boxes} boxes)`);
  assert.ok(world.stats.meshes <= 6, `outpost merged into few meshes (${world.stats.meshes})`);
});

test('4.8/D7: qayen and island provide shadowless directional + hemisphere lighting within mobile draw budget', async () => {
  for (const id of ['qayen', 'island']) {
    const scene = new THREE.Scene();
    const world = withCanvasMock(() => buildMap(id, scene, { tier: 'medium', grass: false, motes: false }));
    await world.ready;
    const hemis = [];
    const dirs = [];
    scene.traverse((o) => {
      if (o.isHemisphereLight) hemis.push(o);
      if (o.isDirectionalLight) dirs.push(o);
    });
    assert.equal(hemis.length, 1, `${id} has 1 hemisphere light`);
    assert.equal(dirs.length, 1, `${id} has 1 directional sun light`);
    assert.equal(dirs[0].castShadow, false, `${id} keeps shadow-pass cost zero on large BR map`);
  }
});
