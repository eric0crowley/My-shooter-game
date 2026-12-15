import { segmentBoxEntry, segmentBoxSpan } from './collision.js';

const BVH_MIN_COLLIDERS = 16;
const MAX_LEAF_SIZE = 4;
const FINITE_Y_FALLBACK = 1e6;
const STACK_CAP = 128;

// Pre-allocated traversal stack so runtime LOS/ballistics queries allocate 0 bytes.
const _stack = new Int32Array(STACK_CAP);
const _cache = new WeakMap();

function finiteMinY(box) {
  return Number.isFinite(box?.minY) ? box.minY : -FINITE_Y_FALLBACK;
}

function finiteMaxY(box) {
  return Number.isFinite(box?.maxY) ? box.maxY : FINITE_Y_FALLBACK;
}

function segIntersectsNodeAabb(
  sx, sy, sz, dx, dy, dz,
  minX, minY, minZ, maxX, maxY, maxZ,
  maxT = 1,
) {
  let t0 = 0;
  let t1 = maxT;

  if (dx === 0) {
    if (sx < minX || sx > maxX) return false;
  } else {
    const inv = 1 / dx;
    let a = (minX - sx) * inv;
    let b = (maxX - sx) * inv;
    if (a > b) { const tmp = a; a = b; b = tmp; }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }

  if (dy === 0) {
    if (sy < minY || sy > maxY) return false;
  } else {
    const inv = 1 / dy;
    let a = (minY - sy) * inv;
    let b = (maxY - sy) * inv;
    if (a > b) { const tmp = a; a = b; b = tmp; }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }

  if (dz === 0) {
    if (sz < minZ || sz > maxZ) return false;
  } else {
    const inv = 1 / dz;
    let a = (minZ - sz) * inv;
    let b = (maxZ - sz) * inv;
    if (a > b) { const tmp = a; a = b; b = tmp; }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }

  return true;
}

export function buildColliderBvh(colliders) {
  const n = Array.isArray(colliders) ? colliders.length : 0;
  if (n < BVH_MIN_COLLIDERS) return null;

  const indices = new Int32Array(n);
  const bMinX = new Float64Array(n);
  const bMinY = new Float64Array(n);
  const bMinZ = new Float64Array(n);
  const bMaxX = new Float64Array(n);
  const bMaxY = new Float64Array(n);
  const bMaxZ = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const b = colliders[i];
    indices[i] = i;
    bMinX[i] = Number.isFinite(b?.minX) ? b.minX : 0;
    bMaxX[i] = Number.isFinite(b?.maxX) ? b.maxX : 0;
    bMinY[i] = finiteMinY(b);
    bMaxY[i] = finiteMaxY(b);
    bMinZ[i] = Number.isFinite(b?.minZ) ? b.minZ : 0;
    bMaxZ[i] = Number.isFinite(b?.maxZ) ? b.maxZ : 0;
  }

  const maxNodes = Math.max(1, n * 2);
  const nodeBounds = new Float64Array(maxNodes * 6);
  const nodeLeft = new Int32Array(maxNodes).fill(-1);
  const nodeRight = new Int32Array(maxNodes).fill(-1);
  const nodeStart = new Int32Array(maxNodes);
  const nodeCount = new Int32Array(maxNodes);
  let nodeCursor = 0;

  function buildNode(start, count) {
    const id = nodeCursor++;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMinZ = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    let cMaxZ = -Infinity;

    for (let i = start; i < start + count; i++) {
      const idx = indices[i];
      if (bMinX[idx] < minX) minX = bMinX[idx];
      if (bMinY[idx] < minY) minY = bMinY[idx];
      if (bMinZ[idx] < minZ) minZ = bMinZ[idx];
      if (bMaxX[idx] > maxX) maxX = bMaxX[idx];
      if (bMaxY[idx] > maxY) maxY = bMaxY[idx];
      if (bMaxZ[idx] > maxZ) maxZ = bMaxZ[idx];
      const cx = (bMinX[idx] + bMaxX[idx]) * 0.5;
      const cy = (bMinY[idx] + bMaxY[idx]) * 0.5;
      const cz = (bMinZ[idx] + bMaxZ[idx]) * 0.5;
      if (cx < cMinX) cMinX = cx;
      if (cx > cMaxX) cMaxX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cy > cMaxY) cMaxY = cy;
      if (cz < cMinZ) cMinZ = cz;
      if (cz > cMaxZ) cMaxZ = cz;
    }

    const base = id * 6;
    nodeBounds[base] = minX;
    nodeBounds[base + 1] = minY;
    nodeBounds[base + 2] = minZ;
    nodeBounds[base + 3] = maxX;
    nodeBounds[base + 4] = maxY;
    nodeBounds[base + 5] = maxZ;

    if (count <= MAX_LEAF_SIZE) {
      nodeStart[id] = start;
      nodeCount[id] = count;
      return id;
    }

    const spanX = cMaxX - cMinX;
    const spanY = cMaxY - cMinY;
    const spanZ = cMaxZ - cMinZ;
    let axis = 0;
    let split = (cMinX + cMaxX) * 0.5;
    if (spanZ >= spanX && spanZ >= spanY) {
      axis = 2;
      split = (cMinZ + cMaxZ) * 0.5;
    } else if (spanY > spanX && spanY > spanZ && spanY < FINITE_Y_FALLBACK) {
      axis = 1;
      split = (cMinY + cMaxY) * 0.5;
    }

    if (Math.max(spanX, spanZ, axis === 1 ? spanY : 0) <= 1e-6) {
      nodeStart[id] = start;
      nodeCount[id] = count;
      return id;
    }

    let left = start;
    let right = start + count - 1;
    while (left <= right) {
      const idx = indices[left];
      const c = axis === 0
        ? (bMinX[idx] + bMaxX[idx]) * 0.5
        : axis === 1
          ? (bMinY[idx] + bMaxY[idx]) * 0.5
          : (bMinZ[idx] + bMaxZ[idx]) * 0.5;
      if (c < split) {
        left++;
      } else {
        const tmp = indices[left];
        indices[left] = indices[right];
        indices[right] = tmp;
        right--;
      }
    }

    let midCount = left - start;
    if (midCount === 0 || midCount === count) {
      midCount = count >> 1;
    }

    nodeStart[id] = start;
    nodeCount[id] = 0;
    nodeLeft[id] = buildNode(start, midCount);
    nodeRight[id] = buildNode(start + midCount, count - midCount);
    return id;
  }

  buildNode(0, n);

  return {
    len: n,
    first: colliders[0],
    mid: colliders[n >> 1],
    last: colliders[n - 1],
    indices,
    nodeBounds,
    nodeLeft,
    nodeRight,
    nodeStart,
    nodeCount,
  };
}

export function invalidateColliderBvh(colliders) {
  if (colliders && typeof colliders === 'object') _cache.delete(colliders);
}

export function getColliderBvh(colliders) {
  if (!Array.isArray(colliders) || colliders.length < BVH_MIN_COLLIDERS) return null;
  const n = colliders.length;
  const cached = _cache.get(colliders);
  if (
    cached &&
    cached.len === n &&
    cached.first === colliders[0] &&
    cached.mid === colliders[n >> 1] &&
    cached.last === colliders[n - 1]
  ) {
    return cached;
  }
  const built = buildColliderBvh(colliders);
  if (built) _cache.set(colliders, built);
  return built;
}

/**
 * Returns true if any collider blocks the 3D segment `start -> end`.
 * Uses BVH pruning when `colliders.length >= 16` with 0 heap allocations.
 */
export function anyColliderSegmentHit(start, end, colliders) {
  if (!Array.isArray(colliders) || !colliders.length) return false;
  const bvh = getColliderBvh(colliders);
  if (!bvh) {
    for (let i = 0; i < colliders.length; i++) {
      if (segmentBoxEntry(start, end, colliders[i]) !== null) return true;
    }
    return false;
  }

  const sx = start.x;
  const sy = start.y;
  const sz = start.z;
  const dx = end.x - sx;
  const dy = end.y - sy;
  const dz = end.z - sz;
  const { nodeBounds, nodeLeft, nodeRight, nodeStart, nodeCount, indices } = bvh;

  let sp = 0;
  _stack[sp++] = 0;
  while (sp > 0) {
    const node = _stack[--sp];
    const base = node * 6;
    if (!segIntersectsNodeAabb(
      sx, sy, sz, dx, dy, dz,
      nodeBounds[base], nodeBounds[base + 1], nodeBounds[base + 2],
      nodeBounds[base + 3], nodeBounds[base + 4], nodeBounds[base + 5],
      1,
    )) {
      continue;
    }
    const count = nodeCount[node];
    if (count > 0) {
      const s = nodeStart[node];
      for (let i = s; i < s + count; i++) {
        if (segmentBoxEntry(start, end, colliders[indices[i]]) !== null) return true;
      }
    } else {
      const right = nodeRight[node];
      const left = nodeLeft[node];
      if (right >= 0 && sp < STACK_CAP) _stack[sp++] = right;
      if (left >= 0 && sp < STACK_CAP) _stack[sp++] = left;
    }
  }
  return false;
}

/**
 * Finds the earliest collider entry along `start -> end`, breaking exact
 * `t` ties by lowest original array index for deterministic parity with linear scans.
 */
export function firstColliderSegmentHit(start, end, colliders, maxT = 1, out = null) {
  if (!Array.isArray(colliders) || !colliders.length) return null;
  let bestT = maxT;
  let bestIdx = Infinity;
  let bestNormalX = 0;
  let bestNormalY = 0;
  let bestNormalZ = 0;
  let bestBox = null;

  const bvh = getColliderBvh(colliders);
  if (!bvh) {
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      const entry = segmentBoxEntry(start, end, box);
      if (!entry) continue;
      if (entry.t < bestT || (entry.t === bestT && bestBox === null)) {
        bestT = entry.t;
        bestIdx = i;
        bestNormalX = entry.normal.x;
        bestNormalY = entry.normal.y;
        bestNormalZ = entry.normal.z;
        bestBox = box;
      }
    }
  } else {
    const sx = start.x;
    const sy = start.y;
    const sz = start.z;
    const dx = end.x - sx;
    const dy = end.y - sy;
    const dz = end.z - sz;
    const { nodeBounds, nodeLeft, nodeRight, nodeStart, nodeCount, indices } = bvh;

    let sp = 0;
    _stack[sp++] = 0;
    while (sp > 0) {
      const node = _stack[--sp];
      const base = node * 6;
      if (!segIntersectsNodeAabb(
        sx, sy, sz, dx, dy, dz,
        nodeBounds[base], nodeBounds[base + 1], nodeBounds[base + 2],
        nodeBounds[base + 3], nodeBounds[base + 4], nodeBounds[base + 5],
        bestT,
      )) {
        continue;
      }
      const count = nodeCount[node];
      if (count > 0) {
        const s = nodeStart[node];
        for (let i = s; i < s + count; i++) {
          const idx = indices[i];
          const box = colliders[idx];
          const entry = segmentBoxEntry(start, end, box);
          if (!entry) continue;
          if (entry.t < bestT || (entry.t === bestT && idx < bestIdx)) {
            bestT = entry.t;
            bestIdx = idx;
            bestNormalX = entry.normal.x;
            bestNormalY = entry.normal.y;
            bestNormalZ = entry.normal.z;
            bestBox = box;
          }
        }
      } else {
        const right = nodeRight[node];
        const left = nodeLeft[node];
        if (right >= 0 && sp < STACK_CAP) _stack[sp++] = right;
        if (left >= 0 && sp < STACK_CAP) _stack[sp++] = left;
      }
    }
  }

  if (!bestBox) return null;
  if (out) {
    out.t = bestT;
    out.box = bestBox;
    if (!out.normal) out.normal = { x: bestNormalX, y: bestNormalY, z: bestNormalZ };
    else { out.normal.x = bestNormalX; out.normal.y = bestNormalY; out.normal.z = bestNormalZ; }
    return out;
  }
  return { t: bestT, normal: { x: bestNormalX, y: bestNormalY, z: bestNormalZ }, box: bestBox };
}

/**
 * Invokes `onSpan(enter, exit, box)` for every collider intersecting `start -> end`,
 * using BVH pruning when `colliders.length >= 16`.
 */
export function forEachColliderSegmentSpan(start, end, colliders, onSpan) {
  if (!Array.isArray(colliders) || !colliders.length || typeof onSpan !== 'function') return;
  const bvh = getColliderBvh(colliders);
  if (!bvh) {
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      const span = segmentBoxSpan(start, end, box);
      if (span) onSpan(span.enter, span.exit, box);
    }
    return;
  }

  const sx = start.x;
  const sy = start.y;
  const sz = start.z;
  const dx = end.x - sx;
  const dy = end.y - sy;
  const dz = end.z - sz;
  const { nodeBounds, nodeLeft, nodeRight, nodeStart, nodeCount, indices } = bvh;

  let sp = 0;
  _stack[sp++] = 0;
  while (sp > 0) {
    const node = _stack[--sp];
    const base = node * 6;
    if (!segIntersectsNodeAabb(
      sx, sy, sz, dx, dy, dz,
      nodeBounds[base], nodeBounds[base + 1], nodeBounds[base + 2],
      nodeBounds[base + 3], nodeBounds[base + 4], nodeBounds[base + 5],
      1,
    )) {
      continue;
    }
    const count = nodeCount[node];
    if (count > 0) {
      const s = nodeStart[node];
      for (let i = s; i < s + count; i++) {
        const box = colliders[indices[i]];
        const span = segmentBoxSpan(start, end, box);
        if (span) onSpan(span.enter, span.exit, box);
      }
    } else {
      const right = nodeRight[node];
      const left = nodeLeft[node];
      if (right >= 0 && sp < STACK_CAP) _stack[sp++] = right;
      if (left >= 0 && sp < STACK_CAP) _stack[sp++] = left;
    }
  }
}
