import { segmentBoxEntry } from '../core/collision.js';

const SKIN = .001;
const _box = {};

/** Conservative sphere sweep against the game's AABBs (expanded-box corners
 * deliberately overestimate the sphere). Missing heights remain infinite.
 * The whole eye-to-camera segment is checked, including the shoulder offset.
 * Never depenetrate the gameplay eye: when no full-size camera fits there,
 * return an explicit first-person fallback instead of crossing the obstacle.
 * `out` may alias `desired`; eye must not alias out.
 */
export function constrainCamera(eye, desired, boxes, radius, minFloor, out) {
  const dx = desired.x - eye.x, dy = desired.y - eye.y, dz = desired.z - eye.z;
  const length = Math.hypot(dx, dy, dz);
  let fraction = 1, fallback = eye.y < minFloor;
  if (dy < 0 && desired.y < minFloor) fraction = Math.max(0, (minFloor - eye.y) / dy);
  for (const b of boxes) {
    _box.minX = b.minX - radius; _box.maxX = b.maxX + radius;
    _box.minY = (b.minY ?? -Infinity) - radius; _box.maxY = (b.maxY ?? Infinity) + radius;
    _box.minZ = b.minZ - radius; _box.maxZ = b.maxZ + radius;
    if (eye.x > _box.minX && eye.x < _box.maxX && eye.y > _box.minY && eye.y < _box.maxY && eye.z > _box.minZ && eye.z < _box.maxZ) {
      fallback = true; break;
    }
    const hit = segmentBoxEntry(eye, desired, _box);
    if (hit) fraction = Math.min(fraction, Math.max(0, hit.t - SKIN / Math.max(length, SKIN)));
  }
  fallback ||= fraction * length < SKIN && length > SKIN;
  if (fallback) fraction = 0;
  out.set(eye.x + dx * fraction, eye.y + dy * fraction, eye.z + dz * fraction);
  return { fraction, fallback };
}
