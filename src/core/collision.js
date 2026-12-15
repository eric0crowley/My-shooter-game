// Small 2D (XZ plane) collision helpers used by both the player and the bots.
// We treat every actor as a circle and every wall/obstacle as an axis-aligned
// box, which keeps the math cheap and robust enough for a learning project.

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// v1.5 multi-level maps (Metro): a box with `floor: true` is a walkable
// surface (platform, stair step, balcony slab). An actor whose feet are at
// most `step` below its top walks onto it instead of being blocked; boxes
// fully below the feet or far enough overhead (bridge decks, ceilings) do not
// block either. Maps without floor boxes keep the old behaviour (feet = 0).
export const STEP_UP = 0.55; // player: stairs (0.3 m steps); higher ledges need a jump
export const BOT_STEP_UP = 1.25; // bots climb platform edges (no jump AI)
export const HEADROOM = 2.3; // boxes starting this far above the feet are overhead

/** Does box b block an actor whose feet are at `feet` (horizontal movement)? */
export function boxBlocks(b, feet = 0, step = STEP_UP, height = HEADROOM) {
  if ((b.minY || 0) >= feet + height - 1e-8) return false;
  const top = b.maxY ?? Infinity; // colliders without a height (runtime props) block at every level
  if (b.floor) return top > feet + (b.climb ? STEP_UP : step);
  return top > feet + 0.05;
}

/** Spawning: the highest walkable surface at (x, z) (`over` decks — bridges above a level — excluded). */
export function spawnFloorAt(x, z, boxes = []) {
  let h = typeof boxes?.terrainHeightAt === 'function' ? Math.max(0, boxes.terrainHeightAt(x, z)) : 0;
  for (const b of boxes) if (b.floor && !b.over && b.maxY > h && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) h = b.maxY;
  return h;
}

/**
 * Highest solid surface under (x, z) reachable from above at `feetY`:
 * - walkable `floor` surfaces (`over` bridge decks included only when `feetY` is above them)
 * - solid buildings/obstacles wide enough to stand on (`minWidth >= minRoofSpan`, non-barrel)
 *   when descending from above (`feetY >= b.maxY - 0.6` and `(b.minY || 0) <= feetY + 0.05`).
 */
export function landingSurfaceAt(x, z, feetY = Infinity, boxes = [], minRoofSpan = 1.0) {
  let h = typeof boxes?.terrainHeightAt === 'function' ? Math.max(0, boxes.terrainHeightAt(x, z)) : 0;
  for (const b of boxes) {
    if (!Number.isFinite(b.maxY) || b.maxY <= h) continue;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    if (b.floor) {
      if (!b.over || feetY >= b.maxY - 0.6) h = b.maxY;
      continue;
    }
    if (b.barrel) continue;
    if (Math.min(b.maxX - b.minX, b.maxZ - b.minZ) < minRoofSpan) continue;
    if ((b.minY || 0) <= feetY + 0.05 && feetY >= b.maxY - 0.6) h = b.maxY;
  }
  return h;
}

/** Height of the walkable surface under (x, z) for an actor whose feet are at `feet`. */
export function floorHeightAt(x, z, feet = 0, boxes = [], step = STEP_UP) {
  let h = typeof boxes?.terrainHeightAt === 'function' ? Math.max(0, boxes.terrainHeightAt(x, z)) : 0;
  for (const b of boxes) {
    if (!b.floor || b.maxY > feet + step || b.maxY <= h) continue;
    if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) h = b.maxY;
  }
  return h;
}

/** Lowest solid underside overlapping the actor's horizontal circle.
 * Query from the START feet height so an upward sweep cannot tunnel through
 * even a thin slab. Ground/walls beginning below the feet are not ceilings. */
export function ceilingHeightAt(x, z, radius, feet, boxes = []) {
  let ceiling = Infinity;
  for (const b of boxes) {
    if (!Number.isFinite(b.minY) || b.minY <= feet + .05 || (b.maxY ?? Infinity) <= feet) continue;
    const dx = x - clamp(x, b.minX, b.maxX), dz = z - clamp(z, b.minZ, b.maxZ);
    if (dx * dx + dz * dz < radius * radius - 1e-8) ceiling = Math.min(ceiling, b.minY);
  }
  return ceiling;
}

// Push a circle (center px,pz | radius r) out of every box it overlaps.
// boxes: Array<{ minX, maxX, minZ, maxZ }>
// Returns the corrected [px, pz].
export function resolveCircleBoxes(px, pz, r, boxes, feet = 0, step = STEP_UP, height = HEADROOM) {
  for (const b of boxes) {
    if (!boxBlocks(b, feet, step, height)) continue;
    const cx = clamp(px, b.minX, b.maxX);
    const cz = clamp(pz, b.minZ, b.maxZ);
    const dx = px - cx;
    const dz = pz - cz;
    const d2 = dx * dx + dz * dz;

    if (d2 > 1e-7) {
      // Outside (or on an edge of) the box: push along the shortest exit.
      if (d2 < r * r) {
        const d = Math.sqrt(d2);
        const push = r - d;
        px += (dx / d) * push;
        pz += (dz / d) * push;
      }
    } else {
      // Center is strictly inside the box: eject through the nearest face.
      const left = px - b.minX;
      const right = b.maxX - px;
      const top = pz - b.minZ;
      const bottom = b.maxZ - pz;
      const m = Math.min(left, right, top, bottom);
      if (m === left) px = b.minX - r;
      else if (m === right) px = b.maxX + r;
      else if (m === top) pz = b.minZ - r;
      else pz = b.maxZ + r;
    }
  }
  return [px, pz];
}

// Liang–Barsky segment vs AABB test (in XZ) for simple line-of-sight checks.
export function segmentIntersectsBox(x0, z0, x1, z1, b) {
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const p = [-dx, dx, -dz, dz];
  const q = [x0 - b.minX, b.maxX - x0, z0 - b.minZ, b.maxZ - z0];

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false; // parallel and outside this slab
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

// Exact 3D finite-segment test against cover. Missing height fields preserve
// the legacy convention of infinitely tall XZ obstacles.
export function segmentBoxEntry(start, end, box) {
  let enter = 0;
  let exit = 1;
  let normal = { x:0, y:0, z:0 };
  const axes = [
    ['x', start.x, end.x - start.x, box.minX, box.maxX],
    ['y', start.y, end.y - start.y, box.minY ?? -Infinity, box.maxY ?? Infinity],
    ['z', start.z, end.z - start.z, box.minZ, box.maxZ],
  ];
  for (const [axis, origin, delta, min, max] of axes) {
    if (Math.abs(delta) < 1e-10) {
      if (origin < min || origin > max) return null;
      continue;
    }
    let near = (min - origin) / delta;
    let far = (max - origin) / delta;
    let sign = -1;
    if (near > far) { [near, far] = [far, near]; sign = 1; }
    if (near > enter) { enter = near; normal = {x:0,y:0,z:0}; normal[axis] = sign; }
    exit = Math.min(exit, far);
    if (enter > exit) return null;
  }
  return { t:enter, normal };
}

export function segmentIntersectsBox3D(start, end, box) {
  return segmentBoxEntry(start, end, box) !== null;
}

// Zero-allocation 3D finite-segment hit check for hot-path occlusion/culling.
export function segmentHitsBox3D(start, end, box, maxT = 1) {
  let enter = 0, exit = 1;
  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z;
  if (Math.abs(dx) < 1e-10) { if (start.x < box.minX || start.x > box.maxX) return false; }
  else {
    let n = (box.minX - start.x) / dx, f = (box.maxX - start.x) / dx;
    if (n > f) { const t = n; n = f; f = t; }
    if (n > enter) enter = n; if (f < exit) exit = f; if (enter > exit) return false;
  }
  const minY = box.minY ?? -Infinity, maxY = box.maxY ?? Infinity;
  if (Math.abs(dy) < 1e-10) { if (start.y < minY || start.y > maxY) return false; }
  else {
    let n = (minY - start.y) / dy, f = (maxY - start.y) / dy;
    if (n > f) { const t = n; n = f; f = t; }
    if (n > enter) enter = n; if (f < exit) exit = f; if (enter > exit) return false;
  }
  if (Math.abs(dz) < 1e-10) { if (start.z < box.minZ || start.z > box.maxZ) return false; }
  else {
    let n = (box.minZ - start.z) / dz, f = (box.maxZ - start.z) / dz;
    if (n > f) { const t = n; n = f; f = t; }
    if (n > enter) enter = n; if (f < exit) exit = f; if (enter > exit) return false;
  }
  return enter < maxT;
}

// v1.9.40 — slab test that also reports where the segment LEAVES the box,
// so bullet penetration knows the real thickness crossed in metres.
export function segmentBoxSpan(start, end, box) {
  let enter = 0;
  let exit = 1;
  let normal = { x: 0, y: 0, z: 0 };
  const axes = [
    ['x', start.x, end.x - start.x, box.minX, box.maxX],
    ['y', start.y, end.y - start.y, box.minY ?? -Infinity, box.maxY ?? Infinity],
    ['z', start.z, end.z - start.z, box.minZ, box.maxZ],
  ];
  for (const [axis, origin, delta, min, max] of axes) {
    if (Math.abs(delta) < 1e-10) {
      if (origin < min || origin > max) return null;
      continue;
    }
    let near = (min - origin) / delta;
    let far = (max - origin) / delta;
    let sign = -1;
    if (near > far) { [near, far] = [far, near]; sign = 1; }
    if (near > enter) { enter = near; normal = { x: 0, y: 0, z: 0 }; normal[axis] = sign; }
    exit = Math.min(exit, far);
    if (enter > exit) return null;
  }
  if (exit - enter <= 1e-9) {
    const fallbackExit = Math.max(exit, Math.min(1, exit + 1e-9));
    return { enter, exit: fallbackExit, normal };
  }
  return { enter, exit, normal };
}
