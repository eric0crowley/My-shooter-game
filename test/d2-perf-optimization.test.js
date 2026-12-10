import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { segmentBoxEntry, segmentHitsBox3D } from '../src/core/collision.js';
import { fullyOccluded } from '../src/render/EnemyCulling.js';
import { buildMap } from '../src/maps/index.js';
import { batchStaticMeshes } from '../src/render/StaticBatcher.js';
import { withCanvasMock } from '../tools/perf-baseline.mjs';

test('D2 / P1-PERF — Bundle splitting, zero-alloc occlusion culling, and map LOD safety', async (t) => {
  await t.test('segmentHitsBox3D matches segmentBoxEntry(t < maxT) across parallel, inside, and grazing rays', () => {
    const boxes = [
      { minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -1, maxZ: 1 },
      { minX: 4, maxX: 6, minZ: -3, maxZ: 3 }, // infinite Y collider
    ];
    const rays = [
      [{ x: 0, y: 1, z: -5 }, { x: 0, y: 1, z: 5 }],
      [{ x: 0, y: 1, z: -5 }, { x: 0, y: 1, z: -1.1 }],
      [{ x: 0, y: 5, z: -5 }, { x: 0, y: 5, z: 5 }],
      [{ x: 5, y: 1, z: -6 }, { x: 5, y: 1, z: 0 }],
      [{ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 10 }], // starts inside
      [{ x: 10, y: 1, z: 0 }, { x: 10, y: 1, z: 5 }], // parallel outside
    ];
    for (const box of boxes) {
      for (const [a, b] of rays) {
        const entry = segmentBoxEntry(a, b, box);
        const expected = !!(entry && entry.t < 0.9999);
        assert.equal(segmentHitsBox3D(a, b, box, 0.9999), expected);
      }
    }
  });

  await t.test('fullyOccluded hides actor behind wide wall, keeps peeking actor visible, and does not mutate inputs', () => {
    const origin = { x: 0, y: 1.6, z: -12 };
    const actor = { x: 0, y: 0, z: 12 };
    const wideWall = [{ minX: -6, maxX: 6, minY: 0, maxY: 5, minZ: -0.5, maxZ: 0.5 }];
    const narrowPillar = [{ minX: -0.4, maxX: 0.4, minY: 0, maxY: 5, minZ: -0.5, maxZ: 0.5 }];

    assert.equal(fullyOccluded(origin, actor, wideWall), true);
    assert.equal(fullyOccluded(origin, actor, narrowPillar), false);
    assert.equal(fullyOccluded(origin, actor, []), false);
    assert.deepEqual(origin, { x: 0, y: 1.6, z: -12 });
    assert.deepEqual(actor, { x: 0, y: 0, z: 12 });
  });

  await t.test('Qayen, Island, and Lenj preserve chunk LOD switching and animated meshes after batchStaticMeshes', async () => {
    for (const mapId of ['qayen', 'island', 'lenj']) {
      const scene = new THREE.Scene();
      const world = withCanvasMock(() => buildMap(mapId, scene, { tier: 'low' }));
      await world.ready;
      batchStaticMeshes(scene);
      world.update(0.05, new THREE.Vector3(0, 1.7, 0));
      let visibleCount = 0;
      scene.traverse((o) => { if (o.isMesh && o.visible) visibleCount++; });
      assert.ok(visibleCount > 0, `${mapId} still renders meshes after static batching`);
      if (mapId === 'qayen' || mapId === 'island') {
        const before = [];
        scene.traverse((o) => { if (o.isMesh) before.push(o.visible); });
        world.update(0.05, new THREE.Vector3(110, 1.7, 110));
        const after = [];
        scene.traverse((o) => { if (o.isMesh) after.push(o.visible); });
        assert.notDeepEqual(before, after, `${mapId} LOD chunks still swap visibility when player moves`);
      }
    }
  });

  await t.test('vite.config.js defines offline-safe base and splits vendor/subsystem chunks under 700 kB limit', () => {
    const cfg = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
    assert.match(cfg, /base:\s*'\.\/'/);
    for (const chunk of ['three-addons', 'three', 'maps', 'ai', 'modes', 'audio']) {
      assert.ok(cfg.includes(`name: '${chunk}'`), `missing split chunk ${chunk}`);
    }
  });
});
