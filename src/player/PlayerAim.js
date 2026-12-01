import * as THREE from 'three';
import { resolveAimSolution } from './AimSolution.js';

/** Semantic (unshaken) aim camera. Advance once per simulation substep, refresh
 * with dt=0 for immediate input shots and presentation. No shot is queued or
 * delayed, so quick taps and existing automatic cadence retain their contract.
 * Every query samples CURRENT eye/look and rechecks collision/fallback; it never
 * trusts a tppOffset cached by the preceding rendered frame.
 */
export class PlayerAim {
  constructor({ camera, viewMode, colliders = [], getState = () => ({}), raycastTarget = null }) {
    Object.assign(this, { camera, viewMode, colliders, getState, raycastTarget });
    this.eye = new THREE.Vector3(); this.forward = new THREE.Vector3();
    this.cameraOrigin = new THREE.Vector3(); this.offset = new THREE.Vector3();
    this.frameId = 0; this.stepId = 0; this.queryId = 0; this.lastSolution = null;
  }
  beginFrame() { this.frameId++; }
  prepare(dt = 0) {
    if (Number.isFinite(dt) && dt > 0) this.stepId++;
    this.camera.updateWorldMatrix(true, false);
    this.camera.getWorldPosition(this.eye); this.camera.getWorldDirection(this.forward);
    const pitch = Math.asin(Math.max(-1, Math.min(1, this.forward.y)));
    const yaw = Math.atan2(-this.forward.x, -this.forward.z);
    this.offset.copy(this.viewMode.update(dt, { ...this.getState(), eye: this.eye, yaw, pitch, colliders: this.colliders }));
    this.cameraOrigin.copy(this.eye).add(this.offset);
    return this.offset;
  }
  resolve(origin, direction, range, phase = 'shot') {
    this.prepare(0);
    const eye = origin || this.eye, forward = direction || this.forward;
    // origin can be supplied by Weapon.fire; offset is refreshed from the same
    // gameplay camera, never the visually displaced world-render camera.
    this.cameraOrigin.copy(eye).add(this.offset);
    const solution = resolveAimSolution(eye, this.cameraOrigin, forward, { range, colliders: this.colliders, raycastTarget: this.raycastTarget });
    solution.stamp = { frameId: this.frameId, stepId: this.stepId, queryId: ++this.queryId, phase,
      thirdPerson: this.viewMode.thirdPerson, blend: this.viewMode.blend };
    this.lastSolution = solution;
    return solution;
  }
}
