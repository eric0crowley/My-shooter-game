// v1.1.1 touch sprint ("sprint lock", CODM-style) — original code.
//
// Phone bug (v1.1): the sprint button only toggled a flag that the sim loop
// cleared on the very next frame unless the stick was already pushed forward,
// and the stick reached full walk speed at 90 % of its radius — so on a phone
// "sprint" was invisible. Now:
//   * push the stick past its ring (straight-ish ahead) → sprint locks at once;
//   * hold the stick at the rim for a moment → sprint locks;
//   * tap the sprint button → sprint arms; it engages as soon as you move
//     forward and stays armed for a few seconds if you have not moved yet;
//   * lock ends when you stop moving forward (lift the finger / pull back),
//     or when the button is tapped again.

export const SPRINT_LOCK = Object.freeze({
  forwardMin: 0.35, // forward stick share that still counts as "moving forward"
  rimMag: 0.95, // stick magnitude (distance / radius) that counts as the rim
  rimHold: 0.3, // seconds at the rim before sprint locks
  beyondMag: 1.15, // dragging past the ring locks immediately
  coneDeg: 35, // how far from straight ahead the stick may point
  armTimeout: 4, // seconds a button tap waits for forward movement
});

export function createSprintControl() {
  return { latched: false, source: null, engaged: false, rimTime: 0, armTime: 0 };
}

export function resetSprintControl(s) {
  s.latched = false; s.source = null; s.engaged = false; s.rimTime = 0; s.armTime = 0;
  return s;
}

/** Button tap: toggles. Returns the new latched state. */
export function toggleSprintControl(s) {
  if (s.latched) return !!resetSprintControl(s).latched;
  s.latched = true; s.source = 'button'; s.engaged = false; s.armTime = 0;
  return true;
}

function inCone(forward, x, cfg) {
  if (!(forward > 0)) return false;
  return Math.atan2(Math.abs(x), forward) * 180 / Math.PI <= cfg.coneDeg;
}

/**
 * Per sim step.
 * stick: { active, forward, x, mag } (mag = raw finger distance / stick radius)
 * keyboardForward: W held (desktop / BT keyboard).
 * Returns true while sprint is wanted.
 */
export function updateSprintControl(s, dt, { active = false, forward = 0, x = 0, mag = 0, keyboardForward = false } = {}, cfg = SPRINT_LOCK) {
  const movingForward = keyboardForward || forward > cfg.forwardMin;
  const aimedAhead = active && inCone(forward, x, cfg);
  if (!s.latched) {
    if (aimedAhead && mag >= cfg.beyondMag) {
      s.latched = true; s.source = 'stick'; s.engaged = true; s.rimTime = 0;
    } else if (aimedAhead && mag >= cfg.rimMag) {
      s.rimTime += dt;
      if (s.rimTime >= cfg.rimHold) { s.latched = true; s.source = 'stick'; s.engaged = true; s.rimTime = 0; }
    } else s.rimTime = 0;
    return s.latched;
  }
  // latched
  if (active && forward < -0.2) return !!resetSprintControl(s).latched; // pulled back
  if (movingForward) { s.engaged = true; s.armTime = 0; return true; }
  if (s.engaged) return !!resetSprintControl(s).latched; // stopped moving forward
  s.armTime += dt; // armed by the button, waiting for movement
  if (s.armTime >= cfg.armTimeout) resetSprintControl(s);
  return s.latched;
}
