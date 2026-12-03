// v1.9.9 — a sprint has a turning circle.
//
// The complaint that earned this file: "my walking feels natural, but my sprint turns too tight".
// Both halves are true and both have the same cause. Walking is 6.2 m/s with 90 m/s² of ground
// acceleration, which is already near-instant (0.07 s to reach full speed); below that speed the
// arcade snap is what makes a shooter feel crisp and it stays untouched. Above it — the 1.5×
// sprint, 9.3 m/s — the same acceleration can swing the velocity vector through 180° in two
// frames, so a sprint corner is a pivot on the spot. Nothing human does that.
//
// A real body turns by leaning: lateral acceleration is the budget, and the arc it buys is
// r = v² / a. At 9.3 m/s and 30 m/s² that is a 2.9 m radius, i.e. a half turn in about a second.
// The limit is blended in over the walk→sprint band, so normal movement is bit-for-bit what it
// was and only the top speed pays.

export const SPRINT_MOMENTUM = Object.freeze({
  walkSpeed: 6.2,      // m/s — at or below this the player keeps the crisp arcade control
  band: 0.5,           // fraction of walkSpeed over which the limit fades in fully
  lateralAccel: 30,    // m/s² of sideways authority: r = v² / a
  minTurnRate: 1.2,    // rad/s floor, so a bumpy frame cannot lock the stick completely
});

const EPS = 1e-6;

/** Smallest signed rotation from `from` to `to`, in (-π, π]. */
export function wrapTurn(from, to) {
  const tau = Math.PI * 2;
  let delta = (to - from) % tau;
  if (delta > Math.PI) delta -= tau;
  if (delta < -Math.PI) delta += tau;
  return delta;
}

/** How much of the sprint limit applies at this speed: 0 at a walk, 1 at full sprint. */
export function sprintBlend(speed, options = SPRINT_MOMENTUM) {
  const s = Number.isFinite(speed) ? Math.abs(speed) : 0;
  const over = s - options.walkSpeed;
  if (over <= 0) return 0;
  return Math.min(1, over / Math.max(EPS, options.walkSpeed * options.band));
}

/**
 * Clamp a frame's velocity change to the sprint turning circle.
 *
 * @param {number} prevX previous frame's velocity (m/s)
 * @param {number} prevZ
 * @param {number} nextX the velocity the movement code wants this frame
 * @param {number} nextZ
 * @param {number} dt seconds
 * @param {object} [options] SPRINT_MOMENTUM-shaped, plus optional `strength` (0..1) when the
 *   caller knows the intent (the controller does: it knows whether the sprint key is down, which
 *   is more honest than guessing from a speed a diagonal walk can also reach)
 * @returns {{x: number, z: number, turned: number, limited: boolean, blend: number}}
 */
export function limitSprintTurn(prevX, prevZ, nextX, nextZ, dt, options = SPRINT_MOMENTUM) {
  const px = Number.isFinite(prevX) ? prevX : 0;
  const pz = Number.isFinite(prevZ) ? prevZ : 0;
  const nx = Number.isFinite(nextX) ? nextX : 0;
  const nz = Number.isFinite(nextZ) ? nextZ : 0;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const prevSpeed = Math.hypot(px, pz);
  const nextSpeed = Math.hypot(nx, nz);
  const asked = options.strength;
  const blend = Number.isFinite(asked) ? Math.min(1, Math.max(0, asked)) : sprintBlend(prevSpeed, options);
  // a walk, a standstill, or a frame with nothing to turn: untouched
  if (!step || blend <= 0 || nextSpeed < EPS || prevSpeed < EPS) {
    return { x: nx, z: nz, turned: 0, limited: false, blend };
  }
  const delta = wrapTurn(Math.atan2(px, pz), Math.atan2(nx, nz));
  const allowance = Math.max(options.minTurnRate * blend, options.lateralAccel / Math.max(prevSpeed, EPS)) * blend * step;
  if (Math.abs(delta) <= allowance) return { x: nx, z: nz, turned: Math.abs(delta), limited: false, blend };
  // keep the speed the movement code asked for, keep the arc the body can actually make
  const heading = Math.atan2(px, pz) + Math.sign(delta) * allowance;
  return {
    x: Math.sin(heading) * nextSpeed,
    z: Math.cos(heading) * nextSpeed,
    turned: allowance,
    limited: true,
    blend,
  };
}
