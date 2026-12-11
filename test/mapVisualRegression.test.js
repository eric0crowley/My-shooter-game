import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { buildMap, MAPS } from '../src/maps/index.js';
import { withCanvasMock } from '../tools/perf-baseline.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

function inspectMapScene(scene) {
  let meshCount = 0;
  let instancedCount = 0;
  let totalTriangles = 0;
  let nonFiniteVerts = 0;

  scene.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    const geo = obj.geometry;
    if (!geo) return;
    if (obj.isInstancedMesh) instancedCount++;
    else meshCount++;

    const count = geo.index ? geo.index.count : (geo.attributes.position?.count || 0);
    const instances = obj.isInstancedMesh ? (obj.count || 0) : 1;
    totalTriangles += Math.floor((count / 3) * instances);

    const pos = geo.attributes.position;
    if (pos) {
      // Sample evenly across the vertex buffer so even large maps validate quickly
      const step = Math.max(1, Math.floor(pos.count / 128));
      for (let i = 0; i < pos.count; i += step) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) nonFiniteVerts++;
      }
    }
  });

  return { meshCount, instancedCount, totalTriangles, nonFiniteVerts };
}

test('3.6 automated map visual/structural regression across all 11 maps', () => withCanvasMock(() => {
  assert.equal(MAPS.length, 11, 'all 11 maps must remain registered');
  for (const map of MAPS) {
    const scene = new THREE.Scene();
    const world = buildMap(map.id, scene, { tier: 'high', grass: false, motes: false });

    assert.ok(world && Number.isFinite(world.bounds) && world.bounds >= 20, `${map.id}: valid world.bounds`);
    assert.ok(Array.isArray(world.colliders) && world.colliders.length >= 4, `${map.id}: has colliders`);
    assert.ok(world.playerSpawn && Number.isFinite(world.playerSpawn.x + world.playerSpawn.y + world.playerSpawn.z), `${map.id}: valid playerSpawn`);
    assert.ok(Array.isArray(world.enemySpawns) && world.enemySpawns.length >= 4, `${map.id}: has enemySpawns`);

    const stats = inspectMapScene(scene);
    assert.equal(stats.nonFiniteVerts, 0, `${map.id}: zero non-finite geometry vertices`);
    assert.ok(stats.meshCount + stats.instancedCount >= 5, `${map.id}: renders visible map geometry (${stats.meshCount + stats.instancedCount})`);
    assert.ok(stats.totalTriangles > 100 && stats.totalTriangles <= 220_000, `${map.id}: triangle budget OK (${stats.totalTriangles})`);

    if (map.art) {
      const artPath = `${root}public/${map.art}`;
      assert.ok(existsSync(artPath), `${map.id}: menu card art exists (${map.art})`);
      assert.ok(statSync(artPath).size > 1024, `${map.id}: menu card art is non-empty`);
    }
  }
}));
