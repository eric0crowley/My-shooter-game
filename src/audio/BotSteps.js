// v1.8.13: one step every N metres, not every N seconds.
//
// Tying footsteps to a timer makes a bot tap-dance when it is stuck against a wall (it keeps "trying"
// to walk) and makes a slow bot sound identical to a sprinting one. Distance walked fixes both: a
// blocked bot walks nothing, so it is silent, and the stride grows when it sprints, so the rhythm
// speeds up on its own. Pure numbers, no audio and no three.js, so it can be unit-tested.

/** Metres between two footfalls. Bots lope; zombies shuffle. */
export function stepStride(sprint = false, zombie = false) {
  if (zombie) return 1.75;
  return sprint ? 2.0 : 1.6;
}

/** Speed (m/s) above which a moving bot counts as sprinting. */
export const SPRINT_SPEED = 4.6;
export const ZOMBIE_SPRINT_SPEED = 3.6;
/** Below this the bot is standing still or drifting on the spot; no steps, and the counter decays. */
export const STAND_SPEED = 1.2;
/** Above this the bot was teleported (round start, respawn) — that is not walking. */
export const TELEPORT_SPEED = 20;

/**
 * Advance the step counter by one frame.
 * @param {number} distance metres accumulated so far since the last footfall
 * @param {number} speed measured speed this frame (m/s)
 * @param {number} dt frame time (s)
 * @param {{zombie?: boolean}} options
 * @returns {{distance: number, step: boolean, sprint: boolean, stride: number}}
 */
export function advanceStep(distance, speed, dt, { zombie = false } = {}) {
  const stride = stepStride(false, zombie);
  const carried = Number.isFinite(distance) && distance > 0 ? distance : 0;
  const v = Number.isFinite(speed) ? speed : 0;
  if (v > TELEPORT_SPEED) return { distance: 0, step: false, sprint: false, stride };
  if (!(v > STAND_SPEED)) return { distance: Math.min(carried, 0.6), step: false, sprint: false, stride };
  const sprint = v > (zombie ? ZOMBIE_SPRINT_SPEED : SPRINT_SPEED);
  const walked = carried + v * Math.max(0, Number.isFinite(dt) ? dt : 0);
  const needed = stepStride(sprint, zombie);
  if (walked >= needed) return { distance: 0, step: true, sprint, stride: needed };
  return { distance: walked, step: false, sprint, stride: needed };
}
