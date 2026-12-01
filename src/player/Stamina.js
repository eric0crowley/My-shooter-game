// Sprint stamina (design cue: FPSRigidBodyWalker in the sample APK; original code).
// value runs 0..1. Emptying the bar locks sprint until it recovers to 35 %.
export const STAMINA = Object.freeze({
  drainPerSecond: 1 / 7,
  regenPerSecond: 1 / 3.2,
  regenDelay: 0.7,
  unlockAt: 0.35,
  speedMultiplier: 1.5,
});

export function createStamina() {
  return { value: 1, locked: false, regenWait: 0, sprinting: false };
}

// wantsSprint: input held/toggled; moving: forward input present;
// blocked: aiming, reloading-free rules etc. decided by the caller.
export function updateStamina(state, dt, { wantsSprint = false, moving = false, blocked = false } = {}, config = STAMINA) {
  const canSprint = wantsSprint && moving && !blocked && !state.locked && state.value > 0;
  state.sprinting = canSprint;
  if (canSprint) {
    state.value = Math.max(0, state.value - config.drainPerSecond * dt);
    state.regenWait = config.regenDelay;
    if (state.value === 0) { state.locked = true; state.sprinting = false; }
  } else {
    // Do not credit the whole frame if only part of it occurred after the
    // recovery delay. This keeps the delay stable across update step sizes.
    const recoverDt = Math.max(0, dt - state.regenWait);
    state.regenWait = Math.max(0, state.regenWait - dt);
    if (recoverDt > 0) state.value = Math.min(1, state.value + config.regenPerSecond * recoverDt);
    if (state.locked && state.value >= config.unlockAt) state.locked = false;
  }
  return state.sprinting;
}

export function resetStamina(state) {
  state.value = 1; state.locked = false; state.regenWait = 0; state.sprinting = false;
  return state;
}
