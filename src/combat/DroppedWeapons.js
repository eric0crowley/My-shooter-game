import * as THREE from 'three';
import { floorHeightAt, resolveCircleBoxes } from '../core/collision.js';

const _r = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _velAt = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _spin = new THREE.Quaternion();
const _localSamples = [-0.26, 0, 0.26];

function cloneWeaponVisual(source) {
  if (!source?.clone) return null;
  const clone = source.clone(true);
  clone.visible = true;
  clone.scale.setScalar(1);
  clone.traverse((o) => {
    if (!o.isMesh) return;
    o.raycast = () => {};
    o.castShadow = false;
    // Hide any muzzle-flash helper sphere cloned from the live gun.
    if (o.geometry?.type === 'SphereGeometry' && o.material?.color?.getHex?.() === 0xffc369) {
      o.visible = false;
    }
  });
  return clone;
}

function disposeNonShared(obj) {
  if (!obj) return;
  obj.parent?.remove(obj);
  obj.traverse((o) => {
    if (!o.isMesh || o.userData?.sharedOperatorAsset) return;
    o.geometry?.dispose?.();
    if (Array.isArray(o.material)) o.material.forEach((m) => m?.dispose?.());
    else o.material?.dispose?.();
  });
}

export function stepDroppedWeapon(item, dt, colliders = []) {
  if (!item || !(item.life > 0)) return false;
  const stepDt = Math.min(0.05, Math.max(0, dt));
  item.life = Math.max(0, item.life - stepDt);
  if (item.life <= 0) return false;
  if (stepDt <= 0) return true;

  if (!item.sleeping) {
    item.vel.y -= item.gravity * stepDt;
    const linDamp = Math.pow(0.97, stepDt * 60);
    const angDamp = Math.pow(0.95, stepDt * 60);
    item.vel.multiplyScalar(linDamp);
    item.angVel.multiplyScalar(angDamp);

    const prevX = item.pos.x;
    const prevZ = item.pos.z;
    item.pos.addScaledVector(item.vel, stepDt);

    const omega = item.angVel.length();
    if (omega > 1e-4) {
      _axis.copy(item.angVel).divideScalar(omega);
      _spin.setFromAxisAngle(_axis, omega * stepDt);
      item.quat.premultiply(_spin).normalize();
    }

    if (colliders?.length) {
      const [rx, rz] = resolveCircleBoxes(item.pos.x, item.pos.z, 0.22, colliders, item.pos.y);
      const pushX = rx - item.pos.x;
      const pushZ = rz - item.pos.z;
      const pushLen = Math.hypot(pushX, pushZ);
      if (pushLen > 1e-4) {
        item.pos.x = rx;
        item.pos.z = rz;
        const nx = pushX / pushLen;
        const nz = pushZ / pushLen;
        const vn = item.vel.x * nx + item.vel.z * nz;
        if (vn < 0) {
          item.vel.x -= (1 + 0.32) * vn * nx;
          item.vel.z -= (1 + 0.32) * vn * nz;
          item.angVel.y += (item.pos.x - prevX - (item.pos.z - prevZ)) * 2.5;
        }
      }
    }

    const halfScale = item.halfLength / 0.26;
    let deepestPen = 0;
    let deepestOffset = 0;
    for (let i = 0; i < _localSamples.length; i++) {
      const s = _localSamples[i] * halfScale;
      _r.set(0, 0, s).applyQuaternion(item.quat);
      _pt.copy(item.pos).add(_r);
      const floorY = floorHeightAt(_pt.x, _pt.z, item.pos.y + 0.35, colliders);
      const pen = floorY + item.thickness - _pt.y;
      if (pen > deepestPen) {
        deepestPen = pen;
        deepestOffset = s;
      }
    }

    if (deepestPen > 0) {
      item.pos.y += deepestPen;
      _r.set(0, 0, deepestOffset).applyQuaternion(item.quat);
      _velAt.copy(item.angVel).cross(_r).add(item.vel);
      if (_velAt.y < 0) {
        const impact = -_velAt.y;
        const bounce = impact > item.restThreshold ? item.restitution : 0;
        const jn = impact * (1 + bounce);
        item.vel.y += jn;
        // Lever-arm torque tilts the rifle flat when either stock or barrel strikes first.
        const lever = Math.max(0.08, item.halfLength * item.halfLength);
        item.angVel.x += (-_r.z * jn) / (lever * 3.2);
        item.angVel.z += (_r.x * jn) / (lever * 3.2);
        const slideDamp = Math.max(0.25, 1 - item.friction * 0.65);
        item.vel.x *= slideDamp;
        item.vel.z *= slideDamp;
        item.angVel.multiplyScalar(0.76);
        if (impact >= 1.5 && item.bounces < 2) {
          item.bounces++;
          item.bounced = true;
        }
      }
      if (item.vel.lengthSq() < 0.025 && item.angVel.lengthSq() < 0.08) {
        item.vel.set(0, 0, 0);
        item.angVel.set(0, 0, 0);
        item.sleeping = true;
      }
    }
  }
  return true;
}

export class DroppedWeaponPool {
  constructor(scene, { capacity = 6, ttl = 9.0, onBounce = null } = {}) {
    this.scene = scene;
    this.capacity = Math.max(1, capacity);
    this.ttl = ttl;
    this.onBounce = onBounce;
    this.items = [];
    this.next = 0;
  }

  spawn({ object = null, position, quaternion = null, length = 0.56, shooterPos = null, rand = Math.random } = {}) {
    if (!position) return null;
    const mesh = cloneWeaponVisual(object);
    if (!mesh) return null;

    const slotIndex = this.items.length < this.capacity ? this.items.length : (this.next++ % this.capacity);
    if (this.items[slotIndex]?.mesh) disposeNonShared(this.items[slotIndex].mesh);

    const pos = new THREE.Vector3(position.x, position.y, position.z);
    const quat = quaternion ? quaternion.clone().normalize() : new THREE.Quaternion();

    // Toss away from the fatal shot with an upward pop and realistic tumble.
    let dirX = (rand() - 0.5) * 2;
    let dirZ = (rand() - 0.5) * 2;
    if (shooterPos) {
      dirX = pos.x - shooterPos.x;
      dirZ = pos.z - shooterPos.z;
    }
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const side = (rand() - 0.5) * 1.4;
    const speed = 1.2 + rand() * 1.1;

    const item = {
      mesh,
      pos,
      quat,
      vel: new THREE.Vector3(nx * speed - nz * side, 2.0 + rand() * 0.9, nz * speed + nx * side),
      angVel: new THREE.Vector3((rand() - 0.5) * 14, (rand() - 0.5) * 10, (rand() - 0.5) * 14),
      halfLength: Math.max(0.18, Math.min(0.45, length * 0.5)),
      thickness: 0.045,
      gravity: 20,
      restitution: 0.36,
      restThreshold: 0.35,
      friction: 0.62,
      life: this.ttl,
      maxLife: this.ttl,
      bounces: 0,
      bounced: false,
      sleeping: false,
    };

    mesh.position.copy(pos);
    mesh.quaternion.copy(quat);
    this.scene?.add(mesh);
    this.items[slotIndex] = item;
    return item;
  }

  update(dt, colliders = []) {
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (!item || !(item.life > 0)) continue;
      item.bounced = false;
      const alive = stepDroppedWeapon(item, dt, colliders);
      if (item.bounced && this.onBounce) this.onBounce(item.pos);
      if (!alive) {
        disposeNonShared(item.mesh);
        this.items[i] = null;
        continue;
      }
      const fade = item.life < 1.0 ? Math.max(0.001, item.life / 1.0) : 1;
      item.mesh.position.copy(item.pos);
      item.mesh.quaternion.copy(item.quat);
      item.mesh.scale.setScalar(fade);
    }
  }

  clear() {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i]?.mesh) disposeNonShared(this.items[i].mesh);
      this.items[i] = null;
    }
    this.items.length = 0;
    this.next = 0;
  }

  dispose() {
    this.clear();
  }
}
