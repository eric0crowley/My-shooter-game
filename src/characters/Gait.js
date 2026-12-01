// Walk cycle maths for the bots (v1.9.3).
//
// Before this the stride of every bot ran on a hard-coded `Math.sin(time * 8)`: eight radians of phase
// per second no matter how fast the bot was actually travelling. A bot only walks at full speed on a
// straight open approach — it strafes at 45% while shooting, backs off to cover at 130%, pushes a bomb
// at 70%, and slides at up to 240%. All of those kept the same leg cadence, which is the classic
// moon-walk: feet pumping at one speed while the body glides at another.
//
// The gait now advances with the distance actually travelled. GAIT_RATE is phase per metre walked, and
// it is chosen so the cadence at the bots' nominal 3.2 m/s is exactly the old 8 rad/s — nothing about a
// normal walk changes, only the cases that used to slide.

/** Radians of leg phase per metre walked. 2.5 × 3.2 m/s = 8 rad/s, the old fixed rate. */
export const GAIT_RATE = 2.5;
/** Nominal bot walking speed (matches the `speed` default in EnemyManager). */
export const NOMINAL_SPEED = 3.2;
/** Below this the legs are still; nudges and collision jitter must not animate a walk. */
export const GAIT_MIN_SPEED = 0.15;
/** Amplitude eases in over this speed so starting and stopping does not snap. */
export const GAIT_SOFT_SPEED = 0.8;
/** Leg swing at full amplitude, radians (the value the bots have always used). */
export const GAIT_SWING = 0.32;

const TAU = Math.PI * 2;
const clean = (value) => (Number.isFinite(value) ? value : 0);
const speedOf = (speed) => Math.max(0, clean(speed));

/** Advance the leg phase by the ground distance covered this frame. Wraps, so it cannot drift. */
export function gaitPhase(phase, speed, dt) {
  const step = clean(dt);
  const s = speedOf(speed);
  const p = clean(phase);
  if (step <= 0 || s < GAIT_MIN_SPEED) return p;
  return (p + s * GAIT_RATE * step) % TAU;
}

/** 0 when standing still, easing up to 1 by GAIT_SOFT_SPEED — a nudge is not a step. */
export function gaitAmplitude(speed) {
  const s = speedOf(speed);
  if (s < GAIT_MIN_SPEED) return 0;
  return Math.min(1, s / GAIT_SOFT_SPEED);
}

/** Sine of the leg phase, scaled by the speed amplitude and an optional per-joint factor. */
export function gaitWave(phase, speed, scale = 1) {
  return Math.sin(clean(phase)) * gaitAmplitude(speed) * scale;
}

/** Cadence in radians per second for a ground speed — handy for reports and tests. */
export function gaitOmega(speed) {
  const s = speedOf(speed);
  return s < GAIT_MIN_SPEED ? 0 : s * GAIT_RATE;
}

// Zombies shamble: shorter, quicker steps than a soldier, and their wave-1 speed is 2.55 m/s. This rate
// keeps the old 5.6 rad/s of the procedural zombie at that speed, so only the faster late waves (up to
// 3.8 m/s) and the slowed ones change — they used to keep the same cadence either way.
export const ZOMBIE_NOMINAL_SPEED = 2.55;
export const ZOMBIE_GAIT_RATE = 5.6 / ZOMBIE_NOMINAL_SPEED;

/** Zombie leg phase advance, same contract as gaitPhase but with the shambling stride. */
export function zombiePhase(phase, speed, dt) {
  const step = clean(dt);
  const s = speedOf(speed);
  const p = clean(phase);
  if (step <= 0 || s < GAIT_MIN_SPEED) return p;
  return (p + s * ZOMBIE_GAIT_RATE * step) % TAU;
}

/** Zombie cadence in rad/s for a ground speed (5.6 at the wave-1 speed). */
export function zombieOmega(speed) {
  const s = speedOf(speed);
  return s < GAIT_MIN_SPEED ? 0 : s * ZOMBIE_GAIT_RATE;
}
