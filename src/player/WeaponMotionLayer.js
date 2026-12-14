import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const D2R = Math.PI / 180;

/**
 * Calibrated hip-fire FP rest pose offsets per weapon slot (render-only, scaled by
 * (1 - aimBlend)^2 so ADS sight alignment stays pixel-exact and protected Weapon.js
 * / ViewCalibration.js hashes remain untouched).
 *  - Tucked lower-right so center reticle & lower-left remain unobstructed
 *  - Subtle inward roll cant (8-10 deg) and slight yaw/pitch aligning bore toward reticle
 */
export const FP_REST_POSE_BY_WEAPON = Object.freeze({
  rifle: Object.freeze({ px: 0.055, py: -0.020, pz: 0.075, pitchDeg: 2.2, yawDeg: 2.5, cantDeg: 9.0 }),
  shotgun: Object.freeze({ px: 0.055, py: -0.020, pz: 0.075, pitchDeg: 2.2, yawDeg: 2.5, cantDeg: 9.0 }),
  sniper: Object.freeze({ px: 0.052, py: -0.022, pz: 0.068, pitchDeg: 2.0, yawDeg: 2.5, cantDeg: 8.8 }),
  pistol: Object.freeze({ px: 0.035, py: -0.015, pz: 0.045, pitchDeg: 1.8, yawDeg: 2.5, cantDeg: 8.5 }),
});

export function resolveHipRestPose(weaponId = 'rifle') {
  const p = FP_REST_POSE_BY_WEAPON[weaponId] || FP_REST_POSE_BY_WEAPON.rifle;
  return {
    px: p.px,
    py: p.py,
    pz: p.pz,
    rx: p.pitchDeg * D2R,
    ry: p.yawDeg * D2R,
    rz: p.cantDeg * D2R,
    cantDeg: p.cantDeg,
  };
}

/**
 * Render-only weapon motion layer applied around renderWorldPasses and reverted
 * cleanly afterwards so protected Weapon.js calibration offsets remain untouched.
 *
 * Features:
 *  - Tactical Sprint (~45 deg raised high-ready pose) with instant ADS/fire/reload blend
 *  - Spring-damped inertia & look-turn lag + landing dip (attenuated under ADS)
 *  - Clean interruption of `V` weapon inspect on ADS, fire, reload, or sprint
 */
export class WeaponMotionLayer {
  constructor() {
    this.savedPos = new THREE.Vector3();
    this.savedRot = new THREE.Euler();
    this.applied = false;
    this.tacSprint = 0;
    this.sprintPhase = 0;
    this.lastYaw = null;
    this.lastPitch = null;
    this.swayX = 0;
    this.swayY = 0;
    this.swayVX = 0;
    this.swayVY = 0;
    this.dip = 0;
    this.dipV = 0;
  }

  reset() {
    this.applied = false;
    this.tacSprint = 0;
    this.sprintPhase = 0;
    this.lastYaw = null;
    this.lastPitch = null;
    this.swayX = 0;
    this.swayY = 0;
    this.swayVX = 0;
    this.swayVY = 0;
    this.dip = 0;
    this.dipV = 0;
  }

  onLand(speed = 0) {
    const mag = clamp((speed - 4.5) / 9, 0, 1);
    if (mag > 0) this.dipV -= 0.42 * mag;
  }

  update(dt, {
    weapon,
    yaw = 0,
    pitch = 0,
    sprinting = false,
    onGround = true,
    strafe = 0,
    reduceMotion = false,
  } = {}) {
    if (!(dt > 0) || !weapon) return;
    const stepDt = Math.min(dt, 0.05);

    const ads = weapon.aimBlend || 0;
    const firing = !!weapon.triggerDown || (weapon.current?.cooldown || 0) > 0;
    const reloading = !!weapon.current?.reloading;

    // Interrupt `V` inspect immediately on ADS, fire, reload, or tactical sprint.
    if ((weapon.inspectT || 0) > 0 && (weapon.aimHeld || firing || reloading || sprinting)) {
      weapon.inspectT = 0;
    }

    const wantTac = sprinting && onGround && ads < 0.12 && !firing && !reloading && (weapon.inspectT || 0) <= 0 ? 1 : 0;
    const rate = wantTac > this.tacSprint ? 10.5 : 18;
    this.tacSprint += (wantTac - this.tacSprint) * (1 - Math.exp(-rate * stepDt));
    if (Math.abs(wantTac - this.tacSprint) < 0.002) this.tacSprint = wantTac;
    if (this.tacSprint > 0.01) this.sprintPhase += stepDt * 10.5;

    if (reduceMotion) {
      this.swayX = this.swayY = this.swayVX = this.swayVY = 0;
      this.dip = this.dipV = 0;
      this.lastYaw = yaw;
      this.lastPitch = pitch;
      return;
    }

    if (this.lastYaw === null) {
      this.lastYaw = yaw;
      this.lastPitch = pitch;
    }
    const rawDYaw = Math.atan2(Math.sin(yaw - this.lastYaw), Math.cos(yaw - this.lastYaw));
    const rawDPitch = pitch - this.lastPitch;
    this.lastYaw = yaw;
    this.lastPitch = pitch;

    const invDt = stepDt > 1e-4 ? 1 / stepDt : 60;
    const targetX = clamp(-rawDYaw * invDt * 0.0042 + clamp(strafe, -1, 1) * 0.006, -0.022, 0.022);
    const targetY = clamp(-rawDPitch * invDt * 0.0036, -0.018, 0.018);

    // Critically damped spring (omega = 22, zeta = 0.82)
    const omega = 22;
    const zeta = 0.82;
    const k = omega * omega;
    const c = 2 * zeta * omega;

    const ax = k * (targetX - this.swayX) - c * this.swayVX;
    this.swayVX += ax * stepDt;
    this.swayX += this.swayVX * stepDt;

    const ay = k * (targetY - this.swayY) - c * this.swayVY;
    this.swayVY += ay * stepDt;
    this.swayY += this.swayVY * stepDt;

    // Landing compression spring
    const dw = 20;
    const dc = 2 * 0.72 * dw;
    this.dipV += (-dw * dw * this.dip - dc * this.dipV) * stepDt;
    this.dip = clamp(this.dip + this.dipV * stepDt, -0.04, 0.025);
  }

  applyToView(view, { aimBlend = 0, reduceMotion = false, weaponId = 'rifle' } = {}) {
    if (!view || this.applied) return false;
    this.savedPos.copy(view.position);
    this.savedRot.copy(view.rotation);
    this.applied = true;

    const ads = clamp(aimBlend, 0, 1);
    const adsScale = 1 - ads * 0.85;
    const tac = this.tacSprint * (1 - clamp(ads * 2.2, 0, 1));
    const hipWeight = (1 - ads) * (1 - ads) * (1 - tac);
    const stride = reduceMotion ? 0 : Math.sin(this.sprintPhase);
    const strideAbs = reduceMotion ? 0 : Math.abs(Math.cos(this.sprintPhase));

    if (hipWeight > 1e-4) {
      const rest = FP_REST_POSE_BY_WEAPON[weaponId] || FP_REST_POSE_BY_WEAPON.rifle;
      view.position.x += rest.px * hipWeight;
      view.position.y += rest.py * hipWeight;
      view.position.z += rest.pz * hipWeight;
      view.rotation.x += rest.pitchDeg * D2R * hipWeight;
      view.rotation.y += rest.yawDeg * D2R * hipWeight;
      view.rotation.z += rest.cantDeg * D2R * hipWeight;
    }

    if (tac > 0.002) {
      // High-ready tactical sprint (~45 deg diagonal barrel raise)
      view.position.x += (-0.052 + 0.012 * stride) * tac;
      view.position.y += (0.048 - 0.014 * strideAbs) * tac;
      view.position.z += -0.022 * tac;
      view.rotation.x += (0.58 + 0.035 * strideAbs) * tac;
      view.rotation.y += (0.24 - 0.04 * stride) * tac;
      view.rotation.z += (-0.34 + 0.03 * stride) * tac;
    }

    if (!reduceMotion) {
      view.position.x += this.swayX * adsScale;
      view.position.y += (this.swayY + this.dip) * adsScale;
      view.rotation.y += -this.swayX * 1.45 * adsScale;
      view.rotation.x += (this.swayY * 1.2 + this.dip * 1.6) * adsScale;
      view.rotation.z += -this.swayX * 1.8 * adsScale;
    }
    return true;
  }

  revertView(view) {
    if (!view || !this.applied) return false;
    view.position.copy(this.savedPos);
    view.rotation.copy(this.savedRot);
    this.applied = false;
    return true;
  }
}
