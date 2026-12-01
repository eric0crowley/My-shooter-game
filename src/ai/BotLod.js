// v1.9 — animation level of detail for bots.
//
// Free-for-all puts eight fighters on the map, and the expensive part of a bot is not its brain: it is
// the skeletal animation (skinning + mixer update) for every one of them, every frame, even when it is
// a pixel high at the far end of the map. A skeleton that is 40 m away does not need 60 updates a
// second — 20 is indistinguishable, and 10 is enough past 70 m.
//
// The brain, weapons and hit tests are NOT throttled: only the visual pose. That keeps what you can
// shoot at exactly where it looks like it is.

/** Updates per second for a bot by distance from the camera (metres). */
export const ANIM_RATE = Object.freeze({ near: 0, mid: 20, far: 10, midDistance: 34, farDistance: 70 });

/** How often (Hz) this bot's skeleton should be updated. `0` means "every frame". */
export function animationRate(distance, { midDistance = ANIM_RATE.midDistance, farDistance = ANIM_RATE.farDistance } = {}) {
  // an unknown distance means "we have no camera to measure from": treat it as far away, i.e. cheap
  if (!Number.isFinite(distance)) return ANIM_RATE.far;
  if (distance < midDistance) return 0;
  if (distance < farDistance) return ANIM_RATE.mid;
  return ANIM_RATE.far;
}

/**
 * Decide whether to update the skeleton on this frame, and how much time to hand the animation.
 *
 * @param {number} accum seconds accumulated since the last update
 * @param {number} dt this frame's delta
 * @param {number} distance metres to the camera
 * @returns {{update: boolean, accum: number, dt: number}}
 *   `accum` is what the caller should store back; `dt` is the time to pass to the mixer when updating.
 */
export function animationDue(accum, dt, distance, options = {}) {
  const carried = Number.isFinite(accum) && accum > 0 ? accum : 0;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const rate = animationRate(distance, options);
  // very close, or the caller asked for no throttling: every frame, untouched time
  if (rate <= 0) return { update: true, accum: 0, dt: step };
  const total = carried + step;
  // 1e-9 so that exactly hitting the interval (6 frames at 10 Hz) is not lost to float rounding
  if (total * rate >= 1 - 1e-9) return { update: true, accum: 0, dt: Math.min(total, 0.2) };
  return { update: false, accum: total, dt: 0 };
}
