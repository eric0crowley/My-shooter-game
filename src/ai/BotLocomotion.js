// v1.9.9 — how a body walks, as opposed to where it wants to go.
//
// v1.9.3 gave the bots a gait (legs at the distance really walked) and a turning body. What it did
// not give them is *momentum*: `moveToward` picked the best of seven candidate directions every
// frame and moved the whole per-frame step in that direction at full speed. So a bot could flip its
// heading by ±92° between two frames, arrive at full speed from a standstill, and turn a corner
// without any arc. That reads as sliding, not walking — the complaint that started this version.
//
// This module is the missing half, and it is deliberately pure: no three.js, no colliders, no
// time source. The caller probes for a direction (it has the geometry), this decides how the body
// can move in that direction this frame.
//
// The two numbers that matter, and where they come from:
//  • A walking human leans into a turn at roughly 6–8 m/s² of lateral acceleration, so the arc is
//    r = v² / a: 1.5 m radius at 3.2 m/s, 8.5 m while sliding. That is the radius the player gets.
//  • Ground acceleration is not instant either: ~8 m/s² brings a 3.2 m/s walk up over 0.4 s. Bots
//    that reach full speed in one frame are the other half of why they looked wrong.

export const BOT_MOTION = Object.freeze({
  accel: 8.0,         // m/s² — a 3.2 m/s walk takes ~0.4 s to reach full speed
  brake: 12.0,        // m/s² — stopping is quicker than starting
  lateralAccel: 7.0,  // m/s² of sideways acceleration: this is what sets the turn radius
  maxTurnRate: 9.0,   // rad/s ceiling, so a walking body can still spin on the spot
  holdTime: 0.25,     // s an avoidance side is kept before it is allowed to flip
  turnLoss: 0.12,     // fraction of speed lost per second while carving at the limit
});

const TAU = Math.PI * 2;

/** Normalise and clamp helper the callers keep needing. */
export function wrapAngle(a) {
  if (!Number.isFinite(a)) return 0;
  return ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

/** Signed shortest rotation from `from` to `to`, in (-π, π]. */
export function shortestAngle(from, to) {
  return wrapAngle(to - from);
}

/**
 * Per-bot motion state. `heading` is deliberately NaN so the first frame snaps to the wanted
 * direction instead of spinning a bot around from an arbitrary 0 the moment it spawns.
 */
export function createMotion() {
  return { speed: 0, heading: NaN, offset: 0, hold: 0, blocked: 0 };
}

/** Turn rate (rad/s) this body can manage at this speed. */
export function turnRateFor(speed, options = BOT_MOTION) {
  const rate = Math.abs(speed);
  // standing still: you can pivot freely, there is no momentum to fight
  if (!(rate > 0.05)) return options.maxTurnRate;
  return Math.min(options.maxTurnRate, options.lateralAccel / rate);
}

/** Approach a target speed with acceleration and braking limits, never overshooting. */
export function stepSpeed(speed, target, dt, options = BOT_MOTION) {
  const current = Number.isFinite(speed) ? speed : 0;
  const wanted = Number.isFinite(target) ? Math.max(0, target) : 0;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (step <= 0) return current;
  const rate = wanted > current ? options.accel : options.brake;
  const delta = wanted - current;
  const limit = rate * step;
  return Math.abs(delta) <= limit ? wanted : current + Math.sign(delta) * limit;
}

/**
 * Move the heading toward `desired` at most `turnRateFor(speed)` per second.
 * Returns the new heading and the angle actually turned (unsigned), which the caller uses to
 * charge a little speed for a hard carve.
 */
export function stepHeading(heading, desired, speed, dt, options = BOT_MOTION) {
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (!Number.isFinite(desired)) return { heading: Number.isFinite(heading) ? heading : 0, turned: 0 };
  if (!Number.isFinite(heading)) return { heading: wrapAngle(desired), turned: 0 };
  if (step <= 0) return { heading, turned: 0 };
  const delta = shortestAngle(heading, desired);
  const limit = turnRateFor(speed, options) * step;
  const turn = Math.abs(delta) <= limit ? delta : Math.sign(delta) * limit;
  return { heading: wrapAngle(heading + turn), turned: Math.abs(turn) };
}

/**
 * Pick this frame's avoidance side with hysteresis. The old code re-picked from the same seven
 * probes every frame, so two almost-equal options (left or right of a doorway) could alternate at
 * 60 Hz and produce a visible shiver. A side is now held for `holdTime`, and dropped early only
 * when it stops making progress.
 */
export function chooseOffset(motion, best, dt, options = BOT_MOTION) {
  const state = motion || {};
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const hold = (state.hold || 0) - step;
  if (!Number.isFinite(best)) return { offset: state.offset || 0, hold: Math.max(0, hold) };
  // first choice, a stale choice, or a blocked one: take the probe's answer immediately
  if (!Number.isFinite(state.offset) || hold <= 0 || (state.blocked || 0) > 0) {
    return { offset: best, hold: options.holdTime };
  }
  // still holding: keep the old side unless the probe found something dramatically better
  if (Math.abs(best - state.offset) < 0.6) return { offset: state.offset, hold };
  return { offset: best, hold: options.holdTime };
}

/**
 * One frame of walking. Pure: give it the direction you want and the speed budget, it gives back
 * the heading the body can actually have, the speed it can actually carry, and how far to step.
 *
 * @param {{speed:number, heading:number}|null} motion state from createMotion()
 * @param {{desiredAngle:number, targetSpeed:number, dt:number, options?:object}} input
 * @returns {{speed:number, heading:number, turned:number, dx:number, dz:number}} dx/dz are metres
 */
export function advanceMotion(motion, { desiredAngle, targetSpeed, dt, options = BOT_MOTION } = {}) {
  const state = motion || {};
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  // the speed is stepped first so the turn limit uses the speed the body will actually carry
  const speed = stepSpeed(state.speed ?? 0, targetSpeed, step, options);
  const turn = stepHeading(state.heading, desiredAngle, speed, step, options);
  // carving at the limit costs a little speed, the way leaning hard into a corner does
  const carve = turn.turned > 0 ? Math.min(1, turn.turned / Math.max(1e-6, options.maxTurnRate * step)) : 0;
  const carried = speed * (1 - options.turnLoss * carve * step);
  return {
    speed: carried,
    heading: turn.heading,
    turned: turn.turned,
    dx: Math.sin(turn.heading) * carried * step,
    dz: Math.cos(turn.heading) * carried * step,
  };
}
