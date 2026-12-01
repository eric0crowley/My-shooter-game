// Adapted from Claude-of-Duty src/weapons/mathx.js (MIT), see public/third-party/claude-of-duty.
const TAU = Math.PI * 2;

/**
 * Critically-ish damped spring on a scalar. `f` is the natural frequency in Hz,
 * `z` the damping ratio (1 = no overshoot, 0.5 = lively, >1 = sluggish).
 * Semi-implicit integration so it stays stable at large dt.
 */
export class Spring {
  constructor(f = 12, z = 1, value = 0) {
    this.f = f;
    this.z = z;
    this.x = value;
    this.v = 0;
    this.target = value;
  }

  set(v) {
    this.x = v;
    this.v = 0;
    this.target = v;
    return this;
  }

  /** Instantaneous velocity kick — the recoil impulse path. */
  kick(dv) {
    this.v += dv;
    return this;
  }

  step(dt, target = this.target) {
    this.target = target;
    const w = TAU * this.f;
    // Semi-implicit Euler: solve for v(n+1) then integrate x with it.
    const denom = 1 + 2 * this.z * w * dt + w * w * dt * dt;
    this.v = (this.v + w * w * dt * (target - this.x)) / denom;
    this.x += this.v * dt;
    return this.x;
  }
}

