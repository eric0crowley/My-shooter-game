// Spawn protection (v1.9.4).
//
// Before this, a respawn was a free kill: `teamRespawnPlayer`, `ffaRespawnPlayer` and the S&D round
// start dropped the player on the map with no immunity window at all, and a bot that was already
// aiming could land a hit on the very next frame. Every shooter in the genre gives the freshly
// spawned player ~1–2 seconds, and the shield ends early if the player moves or shoots so it cannot
// be camped.
//
// This module is deliberately pure (no DOM, no three.js) so the rules are unit-testable: arm on spawn,
// step once per simulation step, absorb hits while it is up, and drop it when the player leaves the
// spawn point or pulls the trigger.

/** Seconds of immunity after a spawn, and how far the player may walk before it ends. */
export const SPAWN_SHIELD = Object.freeze({ duration: 1.6, breakDistance: 0.75 });

export function createSpawnShield() {
  return { remaining: 0, anchor: null, absorbed: 0, broken: false };
}

/** Start (or restart) the protection window, anchored to a spawn position in the XZ plane. */
export function armSpawnShield(shield, position = null, duration = SPAWN_SHIELD.duration) {
  const seconds = Number.isFinite(duration) ? Math.max(0, duration) : SPAWN_SHIELD.duration;
  shield.remaining = seconds;
  shield.absorbed = 0;
  shield.broken = false;
  const x = Number(position?.x), z = Number(position?.z);
  shield.anchor = Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
  return shield;
}

/** True while hits are absorbed. */
export function shieldActive(shield) {
  return !!shield && shield.remaining > 0;
}

/** Drop the protection now (the player fired, so they are committed to the fight). */
export function breakSpawnShield(shield) {
  if (!shield || shield.remaining <= 0) return false;
  shield.remaining = 0;
  shield.broken = true;
  return true;
}

/**
 * Advance the window by one step.
 * @returns {{active: boolean, remaining: number, ended: boolean}} `ended` is true only on the step
 *   where protection ran out, which is what the HUD uses to clear its indicator.
 */
export function stepSpawnShield(shield, dt, position = null) {
  if (!shield || !(shield.remaining > 0)) return { active: false, remaining: 0, ended: false };
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const before = shield.remaining;
  shield.remaining = Math.max(0, shield.remaining - step);
  if (shield.remaining > 0 && shield.anchor && Number.isFinite(position?.x) && Number.isFinite(position?.z)) {
    const travelled = Math.hypot(position.x - shield.anchor.x, position.z - shield.anchor.z);
    if (travelled > SPAWN_SHIELD.breakDistance) shield.remaining = 0;
  }
  return { active: shield.remaining > 0, remaining: shield.remaining, ended: before > 0 && shield.remaining <= 0 };
}

/**
 * Run one incoming hit through the shield.
 * @returns {boolean} true when the shield absorbed it (the caller must not apply damage).
 */
export function absorbSpawnHit(shield, amount = 0) {
  if (!shieldActive(shield)) return false;
  const damage = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  shield.absorbed += damage;
  return true;
}

/** 0..1 for the HUD ring, so the indicator drains instead of blinking out. */
export function shieldFraction(shield, duration = SPAWN_SHIELD.duration) {
  if (!shieldActive(shield)) return 0;
  const total = Number.isFinite(duration) && duration > 0 ? duration : SPAWN_SHIELD.duration;
  return Math.max(0, Math.min(1, shield.remaining / total));
}
