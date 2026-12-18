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
  rifle: Object.freeze({ px: 0.120, py: 0.036, pz: 0.038, pitchDeg: 0.6, yawDeg: 4.8, cantDeg: 9.0 }),
  shotgun: Object.freeze({ px: 0.118, py: 0.034, pz: 0.040, pitchDeg: 0.6, yawDeg: 4.8, cantDeg: 9.0 }),
  sniper: Object.freeze({ px: 0.115, py: 0.032, pz: 0.036, pitchDeg: 0.6, yawDeg: 4.6, cantDeg: 8.8 }),
  pistol: Object.freeze({ px: 0.060, py: 0.025, pz: 0.025, pitchDeg: 0.8, yawDeg: 3.5, cantDeg: 8.5 }),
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
    this.walkPhase = 0;
    this.crouchBlend = 0;
    this.airLagY = 0;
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
    this.walkPhase = 0;
    this.crouchBlend = 0;
    this.airLagY = 0;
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
    moveSpeed = 0,
    velY = 0,
    crouchBlend = 0,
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
    this.crouchBlend += (clamp(crouchBlend, 0, 1) - this.crouchBlend) * (1 - Math.exp(-14 * stepDt));

    if (reduceMotion) {
      this.swayX = this.swayY = this.swayVX = this.swayVY = 0;
      this.dip = this.dipV = 0;
      this.airLagY = 0;
      this.lastYaw = yaw;
      this.lastPitch = pitch;
      return;
    }

    if (onGround && moveSpeed > 0.4 && wantTac < 0.3) {
      this.walkPhase += stepDt * (ads > 0.35 ? 6.2 : 8.4) * clamp(moveSpeed / 5.5, 0.4, 1.25);
    }
    const targetAirY = onGround ? 0 : clamp(-velY * 0.0022, -0.016, 0.012);
    this.airLagY += (targetAirY - this.airLagY) * (1 - Math.exp(-12 * stepDt));

    if (this.lastYaw === null) {
      this.lastYaw = yaw;
      this.lastPitch = pitch;
    }
    const rawDYaw = Math.atan2(Math.sin(yaw - this.lastYaw), Math.cos(yaw - this.lastYaw));
    const rawDPitch = pitch - this.lastPitch;
    this.lastYaw = yaw;
    this.lastPitch = pitch;

    const invDt = stepDt > 1e-4 ? 1 / stepDt : 60;
    // Moving while aiming stays locked tight by dampening turn/strafe sway faster under ADS.
    const moveDamp = 1 - ads * 0.55;
    const targetX = clamp(-rawDYaw * invDt * 0.0042 * moveDamp + clamp(strafe, -1, 1) * 0.0055 * moveDamp, -0.022, 0.022);
    const targetY = clamp(-rawDPitch * invDt * 0.0036 * moveDamp, -0.018, 0.018);

    // Underdamped spring (omega = 22, zeta = 0.82)
    const omega = 22;
    const zeta = 0.82;
    const k = omega * omega;
    const c = 2 * zeta * omega;

    // Split slow ticks to keep semi-implicit springs stable at 20 Hz.
    const steps = Math.ceil(stepDt * 60);
    const h = stepDt / steps;
    for (let i = 0; i < steps; i++) {
      const ax = k * (targetX - this.swayX) - c * this.swayVX;
      this.swayVX += ax * h;
      this.swayX += this.swayVX * h;

      const ay = k * (targetY - this.swayY) - c * this.swayVY;
      this.swayVY += ay * h;
      this.swayY += this.swayVY * h;

      // Landing compression spring
      const dw = 20;
      const dc = 2 * 0.72 * dw;
      this.dipV += (-dw * dw * this.dip - dc * this.dipV) * h;
      this.dip = clamp(this.dip + this.dipV * h, -0.04, 0.025);
    }

  }

  applyToView(view, { aimBlend = 0, reduceMotion = false, weaponId = 'rifle' } = {}) {
    if (!view || this.applied) return false;
    this.savedPos.copy(view.position);
    this.savedRot.copy(view.rotation);
    this.applied = true;

    const ads = clamp(aimBlend, 0, 1);
    const adsScale = 1 - ads * 0.88;
    const tac = this.tacSprint * (1 - clamp(ads * 2.2, 0, 1));
    const hipT = 1 - clamp(ads / 0.78, 0, 1);
    const hipWeight = hipT * hipT * (1 - tac);
    const stride = reduceMotion ? 0 : Math.sin(this.sprintPhase);
    const strideAbs = reduceMotion ? 0 : Math.abs(Math.cos(this.sprintPhase));
    const walkS = reduceMotion ? 0 : Math.sin(this.walkPhase) * (1 - tac) * (1 - ads * 0.78);
    const walkC = reduceMotion ? 0 : Math.abs(Math.cos(this.walkPhase)) * (1 - tac) * (1 - ads * 0.82);

    if (hipWeight > 1e-4) {
      const rest = FP_REST_POSE_BY_WEAPON[weaponId] || FP_REST_POSE_BY_WEAPON.rifle;
      view.position.x += rest.px * hipWeight;
      view.position.y += rest.py * hipWeight;
      view.position.z += rest.pz * hipWeight;
      view.rotation.x += rest.pitchDeg * D2R * hipWeight;
      view.rotation.y += rest.yawDeg * D2R * hipWeight;
      view.rotation.z += (rest.cantDeg * D2R + this.crouchBlend * 0.045) * hipWeight;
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
      view.position.x += this.swayX * adsScale + walkS * 0.0028;
      view.position.y += (this.swayY + this.dip + this.airLagY) * adsScale - walkC * 0.0022;
      view.rotation.y += -this.swayX * 1.45 * adsScale;
      view.rotation.x += (this.swayY * 1.2 + this.dip * 1.6 + this.airLagY * 1.4) * adsScale;
      view.rotation.z += -this.swayX * 1.8 * adsScale - walkS * 0.008;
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
