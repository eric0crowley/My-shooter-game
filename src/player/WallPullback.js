import * as THREE from 'three';
import { segmentBoxEntry } from '../core/collision.js';

const _pullOrigin = new THREE.Vector3();
const _pullEnd = new THREE.Vector3();
const _pullDir = new THREE.Vector3();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const WEAPON_REACH = {
  pistol: 0.62,
  rifle: 0.88,
  shotgun: 0.96,
  sniper: 1.08,
};

/**
 * AAA-P1-3: Render-only tactical weapon pullback when standing close to a wall
 * or tall cover in first-person view. Keeps gameplay hitscan/aim untouched while
 * compressing and angling the FPP viewmodel + articulated SkinViewArms cleanly.
 */
export class WallPullbackController {
  constructor() {
    this.amount = 0;
    this.target = 0;
    this.closestDistance = Infinity;
    this.applied = { pz: 0, py: 0, rx: 0, ry: 0, active: false };
  }

  reset() {
    this.amount = 0;
    this.target = 0;
    this.closestDistance = Infinity;
    this.applied.pz = 0;
    this.applied.py = 0;
    this.applied.rx = 0;
    this.applied.ry = 0;
    this.applied.active = false;
  }

  update(dt, {
    eye = null,
    forward = null,
    colliders = null,
    weaponId = 'rifle',
    aimBlend = 0,
    running = false,
    gameOver = false,
    thirdPerson = false,
    unarmed = false,
    scoped = false,
  } = {}) {
    if (!running || gameOver || thirdPerson || unarmed || scoped || !eye || !forward) {
      this.target = 0;
      this.closestDistance = Infinity;
      this.amount = dt > 0 ? this.amount * Math.exp(-18 * Math.min(dt, 0.05)) : 0;
      if (this.amount < 1e-4) this.amount = 0;
      return this.amount;
    }

    const reach = WEAPON_REACH[weaponId] || WEAPON_REACH.rifle;
    _pullDir.set(forward.x, forward.y, forward.z);
    if (_pullDir.lengthSq() < 1e-8) _pullDir.set(0, 0, -1);
    else _pullDir.normalize();

    _pullOrigin.set(eye.x, eye.y, eye.z);
    _pullEnd.copy(_pullOrigin).addScaledVector(_pullDir, reach);

    let minDist = reach;
    if (Array.isArray(colliders)) {
      for (let i = 0; i < colliders.length; i++) {
        const entry = segmentBoxEntry(_pullOrigin, _pullEnd, colliders[i]);
        if (!entry) continue;
        const d = entry.t * reach;
        if (d < minDist) minDist = d;
      }
    }
    this.closestDistance = minDist < reach ? minDist : Infinity;

    const minClear = 0.28;
    const raw = minDist < reach ? clamp((reach - minDist) / Math.max(0.05, reach - minClear), 0, 1) : 0;
    // Slight attenuation while ADS so iron-sight/optic framing compresses smoothly.
    this.target = raw * (1 - 0.35 * clamp(aimBlend || 0, 0, 1));

    if (dt > 0) {
      const k = 1 - Math.exp(-16 * Math.min(dt, 0.05));
      this.amount += (this.target - this.amount) * k;
      if (this.amount < 1e-4 && this.target === 0) this.amount = 0;
    }
    return this.amount;
  }

  applyToView(view, { reduceMotion = false } = {}) {
    if (!view || this.amount <= 1e-4 || !view.position || !view.rotation) {
      this.applied.active = false;
      return false;
    }
    const a = this.amount;
    const pz = 0.16 * a;
    const py = reduceMotion ? 0 : -0.045 * a;
    const rx = reduceMotion ? 0 : 0.42 * a;
    const ry = reduceMotion ? 0 : 0.34 * a;

    view.position.z += pz;
    view.position.y += py;
    view.rotation.x += rx;
    view.rotation.y += ry;

    this.applied.pz = pz;
    this.applied.py = py;
    this.applied.rx = rx;
    this.applied.ry = ry;
    this.applied.active = true;
    return true;
  }

  revertView(view) {
    if (!this.applied.active || !view?.position || !view?.rotation) {
      this.applied.active = false;
      return false;
    }
    view.position.z -= this.applied.pz;
    view.position.y -= this.applied.py;
    view.rotation.x -= this.applied.rx;
    view.rotation.y -= this.applied.ry;
    this.applied.active = false;
    return true;
  }
}
