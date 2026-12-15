import { firstColliderSegmentHit, forEachColliderSegmentSpan } from '../core/ColliderBvh.js';
import { resolvePenetration } from '../combat/Penetration.js';

const EPS = 1e-6;
const MIN_COVER_THICKNESS_M = 0.02;
const boundedRange = value => Number.isFinite(value) ? Math.max(0, value) : 200;

/** One finite ray's closest world/target impact. Shared by the aim preview and
 * the actual pellet path. Cover wins ties, just as Weapon.fire did previously.
 * targetHit.distance is measured from origin (not from the optional near plane).
 */
export function traceAimRay(origin, direction, range, { colliders = [], targetHit = null, near = 0, penetration = null } = {}) {
  range = boundedRange(range); near = Math.min(range, Math.max(0, near));
  const dir = direction.clone().normalize();
  if (dir.lengthSq() < EPS * EPS) dir.set(0, 0, -1);
  const start = origin.clone().addScaledVector(dir, near);
  const end = origin.clone().addScaledVector(dir, range);
  let distance = range, kind = 'range', normal = null, box = null, hit = null;
  const coverHit = firstColliderSegmentHit(start, end, colliders, 1);
  if (coverHit) {
    distance = near + coverHit.t * (range - near);
    normal = coverHit.normal;
    box = coverHit.box;
    kind = 'cover';
  }
  const terrainFn = typeof colliders?.terrainHeightAt === 'function' ? colliders.terrainHeightAt : null;
  if (terrainFn) {
    const maxD = Math.min(range, distance);
    const step = 2.0;
    let prevD = near;
    let prevClear = origin.y + dir.y * near - terrainFn(origin.x + dir.x * near, origin.z + dir.z * near);
    for (let d = near + step; d <= maxD + step * 0.999; d += step) {
      const curD = Math.min(d, maxD);
      const cx = origin.x + dir.x * curD;
      const cz = origin.z + dir.z * curD;
      const curClear = origin.y + dir.y * curD - terrainFn(cx, cz);
      if (curClear <= 0 && prevClear >= 0) {
        let lo = prevD, hi = curD;
        for (let k = 0; k < 5; k++) {
          const mid = (lo + hi) * 0.5;
          const mClear = origin.y + dir.y * mid - terrainFn(origin.x + dir.x * mid, origin.z + dir.z * mid);
          if (mClear <= 0) hi = mid; else lo = mid;
        }
        if (hi < distance || kind === 'range') {
          distance = hi; normal = { x: 0, y: 1, z: 0 }; box = null; kind = 'ground';
        }
        break;
      }
      prevD = curD;
      prevClear = curClear;
      if (curD >= maxD) break;
    }
  } else if (dir.y < -1e-8) {
    const d = -origin.y / dir.y;
    if (d >= near && d <= range && (d < distance || kind === 'range')) {
      distance = d; normal = { x: 0, y: 1, z: 0 }; box = null; kind = 'ground';
    }
  }
  let damageMul = 1;
  let pierced = 0;
  if (penetration) {
    const targetDistance = targetHit && Number.isFinite(targetHit.distance) && targetHit.distance <= range
      ? targetHit.distance : Infinity;
    const segment = range - near;
    const crossings = [];
    forEachColliderSegmentSpan(start, end, colliders, (enter, exit, candidate) => {
      const d = near + enter * segment;
      if (d > range || d > targetDistance) return;
      crossings.push({
        distance: d,
        thickness: Math.max(MIN_COVER_THICKNESS_M, (exit - enter) * segment),
        material: typeof candidate.material === 'string' ? candidate.material : null,
        box: candidate,
      });
    });
    crossings.sort((a, b) => a.distance - b.distance);
    const resolved = resolvePenetration({ budget: penetration, crossings, targetDist: targetDistance, range });
    pierced = resolved.crossed;

    const firstCoverDistance = distance;
    if (resolved.targetReached && targetHit && (kind !== 'ground' || targetHit.distance <= firstCoverDistance) && targetHit.distance >= firstCoverDistance) {
      distance = targetHit.distance; kind = 'target'; hit = targetHit; normal = null; box = null;
      damageMul = resolved.damageMul;
    } else if (!resolved.blockedBy) {
      const last = crossings.filter(c => c.distance < resolved.stopsAt).pop();
      if (last) distance = Math.min(range, last.distance + last.thickness);
    }
  }
  if (targetHit && Number.isFinite(targetHit.distance) && targetHit.distance >= near && targetHit.distance <= range
    && (targetHit.distance < distance || kind === 'range')) {
    distance = targetHit.distance; kind = 'target'; hit = targetHit; normal = null; box = null;
  }
  return { point: origin.clone().addScaledVector(dir, distance), distance, kind, normal, box, hit, damageMul, pierced };
}

/** A camera identifies the desired target, but gameplay damage still starts at
 * the eye. No two-metre minimum: near objects remain exactly where they are.
 * Query only ahead of the eye plane, and stop at the eye-centred range sphere.
 * raycastTarget must return its first valid hit in [near,far], from ray origin.
 */
export function resolveAimSolution(eye, cameraOrigin, direction, {
  colliders = [], range = 200, raycastTarget = null, hitDistance = null, blockMargin = .03,
} = {}) {
  range = boundedRange(range);
  const forward = direction.clone().normalize();
  if (forward.lengthSq() < EPS * EPS) forward.set(0, 0, -1);
  const relative = cameraOrigin.clone().sub(eye), projection = relative.dot(forward);
  const skip = Math.max(0, -projection);
  const discriminant = projection * projection + range * range - relative.lengthSq();
  // Extremely short ranges may not reach the camera ray at all. Fall back to
  // the eye ray rather than aiming backwards or outside gameplay range.
  const cameraFar = -projection + Math.sqrt(Math.max(0, discriminant));
  const validCamera = discriminant >= 0 && cameraFar > skip + EPS;
  const cam = validCamera ? cameraOrigin : eye;
  const near = validCamera ? skip : 0;
  const far = validCamera ? cameraFar : range;
  let cameraHit = raycastTarget?.(cam, forward, far, near) || null;
  if (!cameraHit && Number.isFinite(hitDistance) && hitDistance >= near && hitDistance <= far) cameraHit = { distance: hitDistance };
  const cameraTrace = traceAimRay(cam, forward, far, { colliders, targetHit: cameraHit, near });
  const target = cameraTrace.point;
  const shotDirection = target.clone().sub(eye);
  const targetDistance = shotDirection.length();
  if (targetDistance > EPS) shotDirection.divideScalar(targetDistance); else shotDirection.copy(forward);
  const shotHit = raycastTarget?.(eye, shotDirection, range, 0) || null;
  const shot = traceAimRay(eye, shotDirection, range, { colliders, targetHit: shotHit });
  const blocked = (shot.kind === 'cover' || shot.kind === 'ground') && shot.distance + Math.max(0, blockMargin) < targetDistance;
  return { target, direction: shotDirection, targetDistance, cameraDistance: cameraTrace.distance,
    cameraKind: cameraTrace.kind, cameraOrigin: cam.clone(), origin: eye.clone(), impact: shot.point,
    blocked, shot, cameraTrace };
}
