// v1.9.40 — sprint-out time.
// Pure logic so it can be tested without a renderer or a clock.

/** Per-weapon sprint-out windows in seconds. Falls back by class, then default. */
export const SPRINT_OUT_SECONDS = Object.freeze({
  rifle: 0.22,
  smg: 0.16,
  pistol: 0.13,
  shotgun: 0.20,
  sniper: 0.35,
});
export const DEFAULT_SPRINT_OUT = 0.20;

export function sprintOutFor(weapon) {
  if (!weapon) return DEFAULT_SPRINT_OUT;
  if (Number.isFinite(weapon.sprintOut)) return Math.max(0, weapon.sprintOut);
  const byClass = SPRINT_OUT_SECONDS[weapon.id];
  if (Number.isFinite(byClass)) return byClass;
  const cls = weapon.weaponClass ?? weapon.class;
  if (typeof cls === 'string' && Number.isFinite(SPRINT_OUT_SECONDS[cls])) {
    return SPRINT_OUT_SECONDS[cls];
  }
  return DEFAULT_SPRINT_OUT;
}

/**
 * Stateful sprint-out tracker. One instance per player.
 */
export class SprintOut {
  constructor() {
    this.remaining = 0;
    this.wasSprinting = false;
    this.duration = 0;
  }

  reset() {
    this.remaining = 0;
    this.wasSprinting = false;
    this.duration = 0;
  }

  /** Pass the CURRENT sprint state and the armed weapon each frame. */
  update(dt, sprinting, weapon) {
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const now = !!sprinting;

    if (now) {
      if (this.remaining > 0) this.remaining = 0;
      this.wasSprinting = true;
      return this;
    }

    if (this.wasSprinting) {
      this.duration = sprintOutFor(weapon);
      this.remaining = this.duration;
      this.wasSprinting = false;
    }

    if (this.remaining > 0) this.remaining = Math.max(0, this.remaining - step);
    return this;
  }

  /** True while the weapon is still coming up. */
  get locked() {
    return this.remaining > 0;
  }

  /** 0 = fully raised, 1 = just let go of sprint. Drives the raise animation. */
  get progress() {
    if (!(this.duration > 0)) return 0;
    return Math.max(0, Math.min(1, this.remaining / this.duration));
  }
}

export function sprintOutLocked(tracker) {
  return !!tracker && tracker.locked === true;
}
