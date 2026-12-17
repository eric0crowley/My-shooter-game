import * as THREE from 'three';

/**
 * Clean-room procedural terrain-slope FootIK & pelvic grounding for humanoid rigs
 * (MIT pattern inspired by threejs-ue-tps-fps FootIK).
 *
 * Skeleton-agnostic: supports UAL (`pelvis`, `foot_l`, `foot_r`) and Mixamo/OwnRig
 * (`Hips`, `LeftFoot`, `RightFoot`). Applies reversible post-mixer world-space ankle
 * slope alignment and pelvic sink (`unapply()` before `mixer.update`, `applyToBones()`
 * after) with zero per-frame allocations and zero drift.
 */

const _up = new THREE.Vector3(0, 1, 0);
const _normal = new THREE.Vector3();
const _worldSlopeQ = new THREE.Quaternion();
const _parentWorldQ = new THREE.Quaternion();
const _parentInvQ = new THREE.Quaternion();
const _localDeltaQ = new THREE.Quaternion();
const _invDeltaQ = new THREE.Quaternion();
const _mat3 = new THREE.Matrix3();
const _pelvisShift = new THREE.Vector3();

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);

export function findFootIkBones(root) {
  if (!root || typeof root.getObjectByName !== 'function') return null;
  const pelvis = root.getObjectByName('pelvis') || root.getObjectByName('Hips') || null;
  const footL = root.getObjectByName('foot_l') || root.getObjectByName('LeftFoot') || null;
  const footR = root.getObjectByName('foot_r') || root.getObjectByName('RightFoot') || null;
  if (!pelvis && !footL && !footR) return null;
  return { pelvis, footL, footR };
}

export class FootIK {
  constructor({ maxTilt = 0.36, maxSink = 0.11, sampleRadius = 0.28, smoothRate = 12 } = {}) {
    this.maxTilt = maxTilt;
    this.maxSink = maxSink;
    this.sampleRadius = sampleRadius;
    this.smoothRate = smoothRate;
    this.slopeX = 0;
    this.slopeZ = 0;
    this.sinkY = 0;
    this.active = false;
    this._appliedQuats = [];
    this._pelvisBone = null;
    this._pelvisLocalShift = new THREE.Vector3();
    this._hasPelvisShift = false;
  }

  reset() {
    this.unapply();
    this.slopeX = 0;
    this.slopeZ = 0;
    this.sinkY = 0;
    this.active = false;
  }

  update(dt, {
    x = 0,
    z = 0,
    terrainHeightAt = null,
    enabled = true,
  } = {}) {
    let targetSlopeX = 0;
    let targetSlopeZ = 0;
    let targetSinkY = 0;

    if (enabled && typeof terrainHeightAt === 'function') {
      const r = this.sampleRadius;
      const hPosX = terrainHeightAt(x + r, z);
      const hNegX = terrainHeightAt(x - r, z);
      const hPosZ = terrainHeightAt(x, z + r);
      const hNegZ = terrainHeightAt(x, z - r);
      if (Number.isFinite(hPosX) && Number.isFinite(hNegX) && Number.isFinite(hPosZ) && Number.isFinite(hNegZ)) {
        const dx = (hPosX - hNegX) / (2 * r);
        const dz = (hPosZ - hNegZ) / (2 * r);
        const maxSlope = Math.tan(this.maxTilt);
        targetSlopeX = clamp(dx, -maxSlope, maxSlope);
        targetSlopeZ = clamp(dz, -maxSlope, maxSlope);
        const span = Math.max(Math.abs(hPosX - hNegX), Math.abs(hPosZ - hNegZ));
        targetSinkY = span > 0.02 ? -Math.min(this.maxSink, span * 0.42) : 0;
      }
    }

    const k = Number.isFinite(dt) && dt > 0 ? 1 - Math.exp(-this.smoothRate * Math.min(dt, 0.05)) : 1;
    this.slopeX += (targetSlopeX - this.slopeX) * k;
    this.slopeZ += (targetSlopeZ - this.slopeZ) * k;
    this.sinkY += (targetSinkY - this.sinkY) * k;

    this.active = Math.abs(this.slopeX) > 0.012 || Math.abs(this.slopeZ) > 0.012 || Math.abs(this.sinkY) > 0.002;
    if (!this.active && !enabled) {
      this.slopeX = this.slopeZ = this.sinkY = 0;
    }
    return this.active;
  }

  unapply() {
    for (let i = 0; i < this._appliedQuats.length; i++) {
      const slot = this._appliedQuats[i];
      if (!slot.hasApplied || !slot.bone) continue;
      _invDeltaQ.copy(slot.q).invert();
      slot.bone.quaternion.premultiply(_invDeltaQ);
      slot.hasApplied = false;
    }
    if (this._hasPelvisShift && this._pelvisBone) {
      this._pelvisBone.position.sub(this._pelvisLocalShift);
      this._hasPelvisShift = false;
    }
  }

  _quatSlot(index, bone) {
    let slot = this._appliedQuats[index];
    if (!slot) {
      slot = { bone, q: new THREE.Quaternion(), hasApplied: false };
      this._appliedQuats[index] = slot;
    }
    slot.bone = bone;
    return slot;
  }

  applyToBones(bones, root = null) {
    if (!this.active || !bones) return false;
    if (root && typeof root.updateMatrixWorld === 'function') root.updateMatrixWorld(true);

    // World-space surface normal (-dh/dx, 1, -dh/dz) aligned from +Y.
    _normal.set(-this.slopeX, 1, -this.slopeZ).normalize();
    _worldSlopeQ.setFromUnitVectors(_up, _normal);

    if (bones.pelvis && Math.abs(this.sinkY) > 0.002 && bones.pelvis.parent) {
      _mat3.setFromMatrix4(bones.pelvis.parent.matrixWorld);
      const det = _mat3.determinant();
      if (Math.abs(det) > 1e-10) {
        _mat3.invert();
        _pelvisShift.set(0, this.sinkY, 0).applyMatrix3(_mat3);
        bones.pelvis.position.add(_pelvisShift);
        this._pelvisBone = bones.pelvis;
        this._pelvisLocalShift.copy(_pelvisShift);
        this._hasPelvisShift = true;
      }
    }

    let idx = 0;
    for (const foot of [bones.footL, bones.footR]) {
      if (!foot || !foot.parent) continue;
      foot.parent.getWorldQuaternion(_parentWorldQ);
      _parentInvQ.copy(_parentWorldQ).invert();
      _localDeltaQ.copy(_parentInvQ).multiply(_worldSlopeQ).multiply(_parentWorldQ);
      foot.quaternion.premultiply(_localDeltaQ);
      const slot = this._quatSlot(idx++, foot);
      slot.q.copy(_localDeltaQ);
      slot.hasApplied = true;
    }
    return idx > 0 || this._hasPelvisShift;
  }
}
