// Objective coordinates are world-space FEET, never camera/eye positions.
// Allow small steps / ramps, but not a jump or a neighbouring floor.
export const OBJECTIVE_HEIGHT_TOLERANCE = .75;
const height = p => p?.y === undefined ? 0 : p.y;

export function sameObjectiveLevel(a, b, tolerance = OBJECTIVE_HEIGHT_TOLERANCE) {
  return !!a && !!b && Number.isFinite(height(a)) && Number.isFinite(height(b))
    && Math.abs(height(a) - height(b)) <= tolerance;
}

export function insideObjective(feet, objective, radius = objective?.r) {
  return sameObjectiveLevel(feet, objective)
    && (feet.x - objective.x) ** 2 + (feet.z - objective.z) ** 2 <= radius * radius;
}

/** Current physical feet: follows crouch/slide eye blending and jumping.
 * An omitted eyeNow is the standing-height contract used by older callers. */
export function playerFeetPosition(player, out = {}) {
  const eye = player.camera.position;
  out.x = eye.x; out.z = eye.z;
  out.y = eye.y - (player.eyeNow?.() ?? player.eyeHeight ?? 1.7);
  return out;
}
