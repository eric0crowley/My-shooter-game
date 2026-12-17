import * as THREE from 'three';
import {
  computeBoundsTree,
  disposeBoundsTree,
  acceleratedRaycast,
  CENTER,
} from 'three-mesh-bvh';

let installed = false;

/**
 * Installs three-mesh-bvh prototypes once onto BufferGeometry and Mesh.
 * THREE.SkinnedMesh keeps its own bone-transform raycast prototype so dynamic
 * operator/zombie skeletons retain exact posed hitboxes.
 */
export function installMeshBvh() {
  if (installed) return false;
  if (THREE.BufferGeometry?.prototype) {
    THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
    THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  }
  if (THREE.Mesh?.prototype) {
    THREE.Mesh.prototype.raycast = acceleratedRaycast;
  }
  installed = true;
  return true;
}

export function isMeshBvhInstalled() {
  return installed;
}

function geometryTriangleCount(geometry) {
  if (!geometry?.attributes?.position) return 0;
  if (geometry.index) return Math.floor(geometry.index.count / 3);
  return Math.floor(geometry.attributes.position.count / 3);
}

export function isBvhEligibleMesh(obj, minTriangles = 24) {
  if (!obj || !obj.isMesh || obj.isSkinnedMesh || obj.isInstancedMesh) return false;
  if (obj.userData?.noBvh || obj.userData?.enemy || obj.userData?.ignoreHit) return false;
  if (obj.morphTargetInfluences) return false;
  const geo = obj.geometry;
  if (!geo || geo.boundsTree || !geo.attributes?.position) return false;
  return geometryTriangleCount(geo) >= minTriangles;
}

/**
 * Builds MeshBVH trees on eligible static meshes under `root` for O(log N)
 * Three.js Raycaster queries (`firstHitOnly` and general scene raycasts).
 */
export function buildSceneMeshBvh(root, {
  minTriangles = 24,
  strategy = CENTER,
  maxDepth = 32,
  maxLeafSize = 10,
} = {}) {
  installMeshBvh();
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let built = 0;
  let skipped = 0;
  let triangles = 0;
  if (!root || typeof root.traverse !== 'function') {
    return { built, skipped, triangles, buildMs: 0 };
  }
  const seen = new Set();
  root.traverse((obj) => {
    if (!obj?.isMesh) return;
    const geo = obj.geometry;
    if (!geo || seen.has(geo)) return;
    if (!isBvhEligibleMesh(obj, minTriangles)) {
      skipped += 1;
      return;
    }
    seen.add(geo);
    try {
      geo.computeBoundsTree({ strategy, maxDepth, maxLeafSize });
      built += 1;
      triangles += geometryTriangleCount(geo);
    } catch {
      skipped += 1;
    }
  });
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    built,
    skipped,
    triangles,
    buildMs: Math.round((t1 - t0) * 100) / 100,
  };
}

/**
 * Cooperative time-sliced MeshBVH builder for late-arriving async GLB map props.
 * Keeps main-thread slices within `budgetMs` so loading large props never stalls frames.
 */
export function buildSceneMeshBvhAsync(root, {
  minTriangles = 24,
  strategy = CENTER,
  maxDepth = 32,
  maxLeafSize = 10,
  budgetMs = 4.5,
  isAborted = null,
} = {}) {
  installMeshBvh();
  const queue = [];
  let skipped = 0;
  if (root && typeof root.traverse === 'function') {
    const seen = new Set();
    root.traverse((obj) => {
      if (!obj?.isMesh) return;
      const geo = obj.geometry;
      if (!geo || seen.has(geo)) return;
      if (!isBvhEligibleMesh(obj, minTriangles)) {
        skipped += 1;
        return;
      }
      seen.add(geo);
      queue.push(geo);
    });
  }
  if (!queue.length) {
    return Promise.resolve({ built: 0, skipped, triangles: 0, slices: 0 });
  }
  let idx = 0;
  let built = 0;
  let triangles = 0;
  let slices = 0;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const schedule = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 0));

  return new Promise((resolve) => {
    const step = () => {
      if (isAborted?.()) {
        resolve({ built, skipped, triangles, slices, aborted: true });
        return;
      }
      slices += 1;
      const sliceStart = now();
      while (idx < queue.length) {
        const geo = queue[idx++];
        if (!geo.boundsTree) {
          try {
            geo.computeBoundsTree({ strategy, maxDepth, maxLeafSize });
            built += 1;
            triangles += geometryTriangleCount(geo);
          } catch {
            skipped += 1;
          }
        }
        if (idx < queue.length && (now() - sliceStart) >= budgetMs) break;
      }
      if (idx < queue.length) schedule(step);
      else resolve({ built, skipped, triangles, slices });
    };
    step();
  });
}

/**
 * Releases MeshBVH boundsTree references across all geometries under `root`.
 */
export function disposeSceneMeshBvh(root) {
  let disposed = 0;
  if (!root || typeof root.traverse !== 'function') return disposed;
  root.traverse((obj) => {
    const geo = obj?.geometry;
    if (!geo || !geo.boundsTree) return;
    if (typeof geo.disposeBoundsTree === 'function') {
      geo.disposeBoundsTree();
    } else {
      geo.boundsTree = null;
    }
    disposed += 1;
  });
  return disposed;
}
