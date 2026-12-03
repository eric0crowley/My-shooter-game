// CoD-style health: no regen while under fire, then a ramped refill.
// Tuning follows the design notes in Claude-of-Duty (MIT, player/tuning.js):
// regen starts ~4.6 s after the last hit and refills in ~2.5 s. Zombie
// survival is a little stricter so health pickups still matter.
export const REGEN = Object.freeze({
  training: Object.freeze({ delay: 4.6, rate: 34, ramp: .55 }),
  zombie: Object.freeze({ delay: 5.5, rate: 20, ramp: .8 }),
  br: Object.freeze({ delay: 6.0, rate: 18, ramp: .8 }),
});

export function regenStep(health, max, sinceDamage, dt, cfg = REGEN.training) {
  if (!(health > 0) || health >= max || !Number.isFinite(dt) || dt <= 0 || !Number.isFinite(sinceDamage)) return health;
  // sinceDamage is the END of this step. Integrate the regeneration rate
  // over the actual interval, so the part before the delay never heals and
  // the ramp gives the same result at different simulation frame rates.
  const end = Math.max(0, sinceDamage - cfg.delay);
  const start = Math.max(0, sinceDamage - dt - cfg.delay);
  if (end <= start) return health;
  const area = t => cfg.ramp > 0 && t < cfg.ramp
    ? t * t / (2 * cfg.ramp)
    : t - Math.max(0, cfg.ramp) / 2;
  return Math.min(max, health + cfg.rate * (area(end) - area(start)));
}

// 0 above 40 % health, rising to 1 at 10 %: drives the vignette and heartbeat.
export function lowHealthLevel(health, max) {
  const f = max > 0 ? health / max : 1;
  if (!(health > 0) || f >= .4) return 0;
  return Math.min(1, (.4 - f) / .3);
}
