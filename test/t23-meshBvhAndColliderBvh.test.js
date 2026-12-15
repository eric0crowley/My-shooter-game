import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import * as THREE from 'three';

import {
  installMeshBvh,
  isMeshBvhInstalled,
  isBvhEligibleMesh,
  buildSceneMeshBvh,
  disposeSceneMeshBvh,
} from '../src/render/MeshBvh.js';
import {
  buildColliderBvh,
  invalidateColliderBvh,
  anyColliderSegmentHit,
  firstColliderSegmentHit,
  forEachColliderSegmentSpan,
} from '../src/core/ColliderBvh.js';
import { segmentBoxEntry, segmentBoxSpan } from '../src/core/collision.js';
import { traceAimRay } from '../src/player/AimSolution.js';
import { botLineOfSight } from '../src/ai/BotCombat.js';
import { raycastPingPoint } from '../src/ui/TacticalComms.js';
import { batchStaticMeshes } from '../src/render/StaticBatcher.js';
import { buildMap } from '../src/maps/index.js';
import { withCanvasMock } from '../tools/perf-baseline.mjs';

function makeRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('T2.3 MeshBvh installs safely, preserves SkinnedMesh.raycast, matches Raycaster hits, and disposes cleanly', () => {
  const skinnedRaycastBefore = THREE.SkinnedMesh.prototype.raycast;
  installMeshBvh();
  assert.equal(isMeshBvhInstalled(), true);
  assert.equal(typeof THREE.BufferGeometry.prototype.computeBoundsTree, 'function');
  assert.equal(typeof THREE.BufferGeometry.prototype.disposeBoundsTree, 'function');
  assert.equal(THREE.SkinnedMesh.prototype.raycast, skinnedRaycastBefore, 'SkinnedMesh raycast remains intact');

  const scene = new THREE.Scene();
  // High-poly static terrain/wall mesh (>= 24 tris)
  const hiGeo = new THREE.SphereGeometry(4, 32, 24);
  const hiMesh = new THREE.Mesh(hiGeo, new THREE.MeshBasicMaterial());
  hiMesh.position.set(12, 2, -15);
  scene.add(hiMesh);

  // Small box (12 tris < 24 threshold) should be skipped
  const tinyMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  scene.add(tinyMesh);

  // Tagged noBvh mesh should be skipped even when high-poly
  const noBvhMesh = new THREE.Mesh(new THREE.SphereGeometry(2, 16, 12), new THREE.MeshBasicMaterial());
  noBvhMesh.userData.noBvh = true;
  scene.add(noBvhMesh);

  // SkinnedMesh should be skipped
  const skinned = new THREE.SkinnedMesh(new THREE.SphereGeometry(2, 16, 12), new THREE.MeshBasicMaterial());
  scene.add(skinned);

  // Reference hit before BVH
  const rc = new THREE.Raycaster();
  rc.firstHitOnly = true;
  hiMesh.updateWorldMatrix(true, true);
  rc.set(new THREE.Vector3(12, 2, 0), new THREE.Vector3(0, 0, -1));
  const refHits = rc.intersectObject(hiMesh, false);
  assert.equal(refHits.length, 1);

  assert.equal(isBvhEligibleMesh(hiMesh), true);
  assert.equal(isBvhEligibleMesh(tinyMesh), false);
  assert.equal(isBvhEligibleMesh(noBvhMesh), false);
  assert.equal(isBvhEligibleMesh(skinned), false);

  const summary = buildSceneMeshBvh(scene);
  assert.equal(summary.built, 1);
  assert.ok(hiGeo.boundsTree, 'boundsTree built on high-poly static mesh');
  assert.equal(tinyMesh.geometry.boundsTree, undefined);
  assert.equal(noBvhMesh.geometry.boundsTree, undefined);
  assert.equal(skinned.geometry.boundsTree, undefined);

  // Hit parity with BVH active
  const bvhHits = rc.intersectObject(hiMesh, false);
  assert.equal(bvhHits.length, 1);
  assert.ok(Math.abs(bvhHits[0].distance - refHits[0].distance) < 1e-5);

  const disposed = disposeSceneMeshBvh(scene);
  assert.equal(disposed, 1);
  assert.equal(hiGeo.boundsTree, null);

  hiGeo.dispose();
  tinyMesh.geometry.dispose();
  noBvhMesh.geometry.dispose();
  skinned.geometry.dispose();
});

test('T2.3 MeshBvh accelerates static world meshes and cleans up on world.dispose()', async () => {
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('island', scene, { tier: 'medium' }));
  await world.ready;
  batchStaticMeshes(scene);

  const stats = buildSceneMeshBvh(scene, { minTriangles: 24 });
  assert.ok(stats.built >= 1, 'Island builds high-poly static MeshBVHs');
  assert.ok(stats.triangles > 5000, `expected > 5000 BVH triangles, got ${stats.triangles}`);

  world.dispose();
  let remainingBoundsTrees = 0;
  scene.traverse((o) => {
    if (o.geometry?.boundsTree) remainingBoundsTrees++;
  });
  assert.equal(remainingBoundsTrees, 0, 'world.dispose() clears all boundsTrees');
});

test('T2.3 ColliderBvh matches linear segmentBoxEntry/segmentBoxSpan 100% across Metro and Qayen colliders', async () => {
  for (const mapId of ['metro', 'qayen']) {
    const scene = new THREE.Scene();
    const world = withCanvasMock(() => buildMap(mapId, scene, { tier: 'low' }));
    await world.ready;
    const colliders = world.colliders;
    assert.ok(colliders.length >= 90, `${mapId} has ${colliders.length} colliders`);
    const bvh = buildColliderBvh(colliders);
    assert.ok(bvh, 'ColliderBvh constructed');

    const rand = makeRng(mapId === 'metro' ? 42 : 99);
    const bounds = world.bounds || 80;
    for (let i = 0; i < 250; i++) {
      const start = {
        x: (rand() * 2 - 1) * bounds,
        y: rand() * 8,
        z: (rand() * 2 - 1) * bounds,
      };
      const end = {
        x: (rand() * 2 - 1) * bounds,
        y: rand() * 8,
        z: (rand() * 2 - 1) * bounds,
      };

      // Linear baseline for earliest hit
      let linT = 1;
      let linBox = null;
      let linNormal = null;
      for (let j = 0; j < colliders.length; j++) {
        const e = segmentBoxEntry(start, end, colliders[j]);
        if (!e) continue;
        if (e.t < linT || (e.t === linT && linBox === null)) {
          linT = e.t;
          linBox = colliders[j];
          linNormal = e.normal;
        }
      }

      const bvhHit = firstColliderSegmentHit(start, end, colliders, 1);
      if (linBox === null) {
        assert.equal(bvhHit, null, `${mapId} ray ${i}: expected null`);
        assert.equal(anyColliderSegmentHit(start, end, colliders), false);
      } else {
        assert.ok(bvhHit, `${mapId} ray ${i}: expected hit`);
        assert.equal(anyColliderSegmentHit(start, end, colliders), true);
        assert.ok(Math.abs(bvhHit.t - linT) < 1e-12, `${mapId} ray ${i}: t mismatch`);
        assert.equal(bvhHit.box, linBox, `${mapId} ray ${i}: exact box mismatch`);
        assert.deepEqual(bvhHit.normal, linNormal);
      }

      // Linear baseline for penetration spans
      const linSpans = [];
      for (let j = 0; j < colliders.length; j++) {
        const s = segmentBoxSpan(start, end, colliders[j]);
        if (s) linSpans.push({ box: colliders[j], enter: s.enter, exit: s.exit });
      }
      const bvhSpans = [];
      forEachColliderSegmentSpan(start, end, colliders, (enter, exit, box) => {
        bvhSpans.push({ box, enter, exit });
      });
      assert.equal(bvhSpans.length, linSpans.length, `${mapId} ray ${i}: span count mismatch`);
      const byBox = new Map(linSpans.map((s) => [s.box, s]));
      for (const s of bvhSpans) {
        const ref = byBox.get(s.box);
        assert.ok(ref, 'unexpected span box');
        assert.ok(Math.abs(s.enter - ref.enter) < 1e-12);
        assert.ok(Math.abs(s.exit - ref.exit) < 1e-12);
      }
    }

    // Smoke test integrated callers from the map's real player spawn
    const sp = world.playerSpawn || new THREE.Vector3();
    const eye = new THREE.Vector3(sp.x, (sp.y || 0) + 1.7, sp.z);
    const dir = new THREE.Vector3(0.4, -0.05, -0.9).normalize();
    const aim = traceAimRay(eye, dir, 90, { colliders, penetration: 1.0 });
    assert.ok(Number.isFinite(aim.distance) && aim.distance >= 0);
    assert.equal(typeof botLineOfSight({ x: sp.x, y: sp.y || 0, z: sp.z }, { x: sp.x + 10, y: (sp.y || 0) + 1.4, z: sp.z - 10 }, colliders), 'boolean');
    const ping = raycastPingPoint(eye, dir, colliders, 75);
    assert.ok(Number.isFinite(ping.distance) && ping.distance >= 1.5);

    world.dispose();
  }
});

test('T2.3 ColliderBvh invalidates cleanly on splice/push mutations', () => {
  const colliders = [];
  for (let i = 0; i < 20; i++) {
    colliders.push({ minX: i * 4, maxX: i * 4 + 1, minY: 0, maxY: 3, minZ: -1, maxZ: 1 });
  }
  const barrier = { minX: 100, maxX: 102, minY: 0, maxY: 4, minZ: -2, maxZ: 2 };
  colliders.push(barrier);

  assert.equal(anyColliderSegmentHit({ x: 101, y: 1, z: -5 }, { x: 101, y: 1, z: 5 }, colliders), true);

  // Remove the barrier (like BarrelSystem.explode)
  colliders.pop();
  invalidateColliderBvh(colliders);
  assert.equal(anyColliderSegmentHit({ x: 101, y: 1, z: -5 }, { x: 101, y: 1, z: 5 }, colliders), false);

  // Restore it (like BarrelSystem.restore)
  colliders.push(barrier);
  invalidateColliderBvh(colliders);
  assert.equal(anyColliderSegmentHit({ x: 101, y: 1, z: -5 }, { x: 101, y: 1, z: 5 }, colliders), true);
});

test('T2.3 BVH benchmark: MeshBVH outperforms brute-force Raycaster on high-poly mesh', () => {
  installMeshBvh();
  const geo = new THREE.SphereGeometry(10, 96, 72); // ~13.8k triangles
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.updateWorldMatrix(true, true);

  const rc = new THREE.Raycaster();
  rc.firstHitOnly = true;
  const origins = [];
  const dirs = [];
  const rand = makeRng(2026);
  for (let i = 0; i < 64; i++) {
    origins.push(new THREE.Vector3((rand() - 0.5) * 24, (rand() - 0.5) * 24, 22));
    dirs.push(new THREE.Vector3((rand() - 0.5) * 0.4, (rand() - 0.5) * 0.4, -1).normalize());
  }

  const t0 = performance.now();
  for (let r = 0; r < 64; r++) {
    rc.set(origins[r], dirs[r]);
    rc.intersectObject(mesh, false);
  }
  const bruteMs = performance.now() - t0;

  geo.computeBoundsTree();
  const t1 = performance.now();
  for (let r = 0; r < 64; r++) {
    rc.set(origins[r], dirs[r]);
    rc.intersectObject(mesh, false);
  }
  const bvhMs = performance.now() - t1;

  assert.ok(bvhMs < bruteMs, `expected BVH (${bvhMs.toFixed(2)}ms) < brute (${bruteMs.toFixed(2)}ms)`);
  geo.disposeBoundsTree();
  geo.dispose();
});
