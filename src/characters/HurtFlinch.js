import * as THREE from 'three';

/**
 * Clean-room procedural upper-body hit-react spring (MIT pattern from ThreeJS_UE_TPS_FPS HurtFlinch).
 * Layers an additive, lightly-damped spring impulse across spine/chest/head bones after animation
 * mixer or procedural gait posing runs — zero per-frame allocations and zero drift via reversible
 * pre-update unapply / post-update apply.
 */

const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();
const _inv = new THREE.Quaternion();

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);

export class HurtFlinch {
  constructor({ stiffness = 195, damping = 17, maxAngle = 0.52 } = {}) {
    this.stiffness = stiffness;
    this.damping = damping;
    this.maxAngle = maxAngle;
    this.pitch = 0;
    this.pitchV = 0;
    this.yaw = 0;
    this.yawV = 0;
    this.roll = 0;
    this.rollV = 0;
    this.active = false;
    this._applied = [];
  }

  reset() {
    this.unapply();
    this.pitch = this.pitchV = 0;
    this.yaw = this.yawV = 0;
    this.roll = this.rollV = 0;
    this.active = false;
  }

  /**
   * Inject a directional hit-reaction impulse.
   * @param {object} opts
   * @param {number} [opts.strength=1] Normalized hit strength (~0.3..1.4)
   * @param {number} [opts.yawSign=0] Lateral twist sign (-1..+1 from shooter relative angle)
   * @param {boolean} [opts.headshot=false] Extra head snap-back for headshots
   */
  impulse({ strength = 1, yawSign = 0, headshot = false } = {}) {
    const s = clamp(Number.isFinite(strength) ? strength : 1, 0.2, 1.5);
    const lat = clamp(Number.isFinite(yawSign) ? yawSign : 0, -1, 1);
    const headBoost = headshot ? 1.45 : 1.0;
    this.pitchV = clamp(this.pitchV - 4.4 * s * headBoost, -11, 11);
    this.yawV = clamp(this.yawV + 3.1 * s * lat, -9, 9);
    this.rollV = clamp(this.rollV + (lat !== 0 ? 2.2 * s * lat : 1.2 * s), -8, 8);
    this.active = true;
  }

  update(dt) {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return false;
    const clampedDt = Math.min(0.05, dt);
    const steps = clampedDt > 0.025 ? 2 : 1;
    const h = clampedDt / steps;
    const k = this.stiffness;
    const c = this.damping;
    const maxA = this.maxAngle;

    for (let i = 0; i < steps; i++) {
      const pAcc = -k * this.pitch - c * this.pitchV;
      const yAcc = -k * this.yaw - c * this.yawV;
      const rAcc = -k * this.roll - c * this.rollV;
      this.pitchV += pAcc * h;
      this.yawV += yAcc * h;
      this.rollV += rAcc * h;
      this.pitch = clamp(this.pitch + this.pitchV * h, -maxA, maxA);
      this.yaw = clamp(this.yaw + this.yawV * h, -maxA, maxA);
      this.roll = clamp(this.roll + this.rollV * h, -maxA * 0.75, maxA * 0.75);
    }

    if (
      Math.abs(this.pitch) < 0.0015 && Math.abs(this.pitchV) < 0.02
      && Math.abs(this.yaw) < 0.0015 && Math.abs(this.yawV) < 0.02
      && Math.abs(this.roll) < 0.0015 && Math.abs(this.rollV) < 0.02
    ) {
      this.pitch = this.pitchV = 0;
      this.yaw = this.yawV = 0;
      this.roll = this.rollV = 0;
      this.active = false;
    }
    return this.active;
  }

  /**
   * Undo previously applied additive quaternions before animation/pose update so clips that omit
   * a bone track never accumulate drift.
   */
  unapply() {
    for (let i = 0; i < this._applied.length; i++) {
      const entry = this._applied[i];
      if (!entry.hasApplied || !entry.bone) continue;
      _inv.copy(entry.q).invert();
      entry.bone.quaternion.multiply(_inv);
      entry.hasApplied = false;
    }
  }

  _slot(index, bone) {
    let entry = this._applied[index];
    if (!entry) {
      entry = { bone, q: new THREE.Quaternion(), hasApplied: false };
      this._applied[index] = entry;
    }
    entry.bone = bone;
    return entry;
  }

  /**
   * Layer additive flinch rotation onto spine/chest/head bones after animation posing.
   */
  applyToBones({ spine = null, chest = null, head = null } = {}) {
    if (!this.active) return;
    let idx = 0;
    if (spine) {
      const slot = this._slot(idx++, spine);
      _e.set(this.pitch * 0.36, this.yaw * 0.42, this.roll * 0.30, 'YXZ');
      _q.setFromEuler(_e);
      spine.quaternion.multiply(_q);
      slot.q.copy(_q);
      slot.hasApplied = true;
    }
    if (chest) {
      const slot = this._slot(idx++, chest);
      _e.set(this.pitch * 0.48, this.yaw * 0.55, this.roll * 0.38, 'YXZ');
      _q.setFromEuler(_e);
      chest.quaternion.multiply(_q);
      slot.q.copy(_q);
      slot.hasApplied = true;
    }
    if (head) {
      const slot = this._slot(idx++, head);
      _e.set(this.pitch * 0.58, this.yaw * 0.35, this.roll * 0.25, 'YXZ');
      _q.setFromEuler(_e);
      head.quaternion.multiply(_q);
      slot.q.copy(_q);
      slot.hasApplied = true;
    }
  }
}
