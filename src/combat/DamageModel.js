// v1.9.5 — the weapon damage formula, pulled out of Weapon.js so it can be
// measured instead of guessed. The shot path used to compute this inline, which
// meant the only way to answer "how many sniper body shots kill a bot?" was to
// read the numbers by hand. Everything here is pure: profile in, damage out.

/** Fallback band when a profile has no `falloff` (matches the old inline default). */
export const DEFAULT_FALLOFF = [12, 57, .5];

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Distance multiplier for one pellet.
 * `falloff = [near, far, floor]`: full damage up to `near`, then a straight line
 * down to `floor ×` at `far` and flat past it.
 */
export function distanceScale(distance, falloff) {
  const [near, far, floor] = falloff || DEFAULT_FALLOFF;
  const d = Number.isFinite(distance) ? distance : 0;
  const span = Math.max(1, far - near);
  const k = 1 - ((d - near) / span) * (1 - floor);
  return Math.min(1, Math.max(floor, k));
}

/**
 * Damage of a single pellet/bullet at `distance`, for the given hit part.
 * `mul` is the runtime multiplier (gunsmith/attachment damage).
 */
export function shotDamage(profile, distance, { part = 'body', mul = 1 } = {}) {
  if (!profile) return 0;
  const base = (profile.damage || 0) * (mul || 1) * distanceScale(distance, profile.falloff);
  return part === 'head' ? base * (profile.headshot || 2) : base;
}

/** Full damage of one trigger pull (every pellet landing) at `distance`. */
export function volleyDamage(profile, distance, opts) {
  if (!profile) return 0;
  const pellets = Math.max(1, profile.pellets || 1);
  return shotDamage(profile, distance, opts) * pellets;
}

/** How many trigger pulls of `profile` it takes to drop `health` HP. */
export function shotsToKill(profile, distance, { health = 100, ...opts } = {}) {
  const per = volleyDamage(profile, distance, opts);
  if (!(per > 0)) return Infinity;
  return Math.ceil(health / per);
}

/**
 * Seconds from the first shot to the killing shot — i.e. the player still has to
 * aim and the first bullet still has to travel. A one-shot kill is 0 s of extra
 * trigger time, which is exactly why the sniper band matters.
 */
export function timeToKill(profile, distance, opts = {}) {
  if (!profile) return Infinity;
  const shots = shotsToKill(profile, distance, opts);
  if (!Number.isFinite(shots)) return Infinity;
  return Math.max(0, shots - 1) * (profile.fireRate || 0);
}

/** Damage that survives the health pool: 0 HP left is the only kill condition. */
export function survivesBodyShot(profile, distance, health = 100, opts = {}) {
  return volleyDamage(profile, distance, { part: 'body', ...opts }) < health;
}

export { clamp01 };
