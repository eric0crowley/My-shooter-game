import * as THREE from 'three';
import { traceAimRay } from '../player/AimSolution.js';
import { findEnemyFromObject, isRaycastVisible } from '../player/Weapon.js';
import { shotDamage } from './DamageModel.js';
import { penetrationFor } from './Penetration.js';
import { RecoilState } from '../player/WeaponFeel.js';

const D2R = Math.PI / 180;
const EPS = 1e-6;

export const BALLISTIC_PROFILES = Object.freeze({
  sniper: Object.freeze({
    speed: 240,
    gravity: 9.81,
    zeroRange: 25,
    maxFlightTime: 2.4,
    tracerColor: 0xffe4a0,
  }),
});

export function isBallisticWeapon(weaponProfile) {
  return !!weaponProfile && Object.hasOwn(BALLISTIC_PROFILES, weaponProfile.id);
}

export function ballisticProfileFor(weaponProfile) {
  const base = BALLISTIC_PROFILES[weaponProfile?.id];
  if (!base) return null;
  const mul = Number.isFinite(weaponProfile?.muzzleVelMul) && weaponProfile.muzzleVelMul > 0
    ? weaponProfile.muzzleVelMul
    : 1;
  return {
    ...base,
    speed: base.speed * mul,
  };
}

/**
 * Upward elevation angle (radians) so a round launched along sight line
 * intersects the aim ray again at `zeroRange` metres.
 */
export function zeroElevationPitch(zeroRange = 25, speed = 240, gravity = 9.81) {
  if (!(zeroRange > 0) || !(speed > 0) || !(gravity >= 0)) return 0;
  const t = zeroRange / speed;
  const drop = 0.5 * gravity * t * t;
  return Math.atan2(drop, zeroRange);
}

/** Net vertical drop (metres, positive = below line of sight) at `distance` metres. */
export function ballisticDropAt(distance, profile) {
  if (!profile || !(distance > 0) || !(profile.speed > 0)) return 0;
  const g = profile.gravity ?? 9.81;
  const t = distance / profile.speed;
  const rawDrop = 0.5 * g * t * t;
  const zeroPitch = zeroElevationPitch(profile.zeroRange ?? 25, profile.speed, g);
  return rawDrop - Math.tan(zeroPitch) * distance;
}

export function ballisticTimeOfFlight(distance, profile) {
  if (!profile || !(distance > 0) || !(profile.speed > 0)) return 0;
  return distance / profile.speed;
}

/** Holdover in milliradians (positive = aim that many mils above target). */
export function ballisticHoldoverMils(distance, profile) {
  if (!(distance > 0.5)) return 0;
  return (ballisticDropAt(distance, profile) / distance) * 1000;
}

function firstVisibleEnemySegmentHit(raycaster, meshes, origin, direction, maxDist) {
  if (!meshes?.length || !(maxDist > EPS)) return null;
  for (const mesh of meshes) mesh.updateWorldMatrix?.(true, true);
  raycaster.set(origin, direction);
  raycaster.near = 0;
  raycaster.far = maxDist;
  return raycaster.intersectObjects(meshes, true).find((hit) => {
    const target = findEnemyFromObject(hit.object);
    return isRaycastVisible(hit.object) && target && target.alive !== false;
  }) || null;
}

const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3();
const _realUp = new THREE.Vector3();
const _pelletDir = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _nextPos = new THREE.Vector3();
const _segVec = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _zeroUp = new THREE.Vector3();
const _tracerMid = new THREE.Vector3();
const _v = new THREE.Vector3();

/**
 * Pooled projectile ballistics controller for long-range rounds (`sniper`).
 * Steps active rounds along parabolic gravity arcs in simulation time (`dt`)
 * with zero per-frame heap allocations.
 */
export class BallisticSystem {
  constructor(scene, { capacity = 16 } = {}) {
    this.scene = scene;
    this.capacity = capacity;
    this.raycaster = new THREE.Raycaster();
    this.next = 0;
    this.projectiles = [];
    for (let i = 0; i < capacity; i++) {
      this.projectiles.push({
        active: false,
        origin: new THREE.Vector3(),
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        muzzle: new THREE.Vector3(),
        gravity: 9.81,
        speed: 240,
        age: 0,
        maxAge: 2.4,
        traveled: 0,
        maxRange: 220,
        damageMul: 1,
        weaponProfile: null,
        weapon: null,
        piercedCount: 0,
      });
    }

    this.mesh = null;
    this._obj = new THREE.Object3D();
    if (scene) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      geo.translate(0, 0, -0.5);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe4a0,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
      this.mesh.name = 'ballistic-tracers';
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.mesh.frustumCulled = false;
      this.mesh.raycast = () => {};
      this.mesh.renderOrder = 3;
      for (let i = 0; i < capacity; i++) this._hideTracer(i);
      scene.add(this.mesh);
    }
  }

  get activeCount() {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.projectiles[i].active) n++;
    return n;
  }

  _hideTracer(i) {
    if (!this.mesh) return;
    this._obj.position.set(0, -999, 0);
    this._obj.scale.set(0, 0, 0);
    this._obj.updateMatrix();
    this.mesh.setMatrixAt(i, this._obj.matrix);
  }

  _syncTracer(i, p) {
    if (!this.mesh) return;
    _segVec.copy(p.pos).sub(p.prevPos);
    const segLen = _segVec.length();
    if (segLen < 0.05 || p.traveled < 2.2) {
      this._hideTracer(i);
      return;
    }
    _segDir.copy(_segVec).divideScalar(segLen);
    const visLen = Math.min(4.2, Math.max(0.6, segLen * 1.4));
    this._obj.position.copy(p.pos);
    this._obj.lookAt(
      p.pos.x + _segDir.x,
      p.pos.y + _segDir.y,
      p.pos.z + _segDir.z,
    );
    this._obj.scale.set(0.016, 0.016, visLen);
    this._obj.updateMatrix();
    this.mesh.setMatrixAt(i, this._obj.matrix);
  }

  spawn({ origin, dir, muzzleFrom = null, profile, weaponProfile, damageMul = 1, weapon }) {
    const p = this.projectiles[this.next];
    this.next = (this.next + 1) % this.capacity;
    p.active = true;
    p.origin.copy(origin);
    p.pos.copy(origin);
    p.prevPos.copy(origin);
    p.muzzle.copy(muzzleFrom || origin);
    p.speed = profile.speed;
    p.gravity = profile.gravity ?? 9.81;
    p.vel.copy(dir).normalize().multiplyScalar(p.speed);
    p.age = 0;
    p.maxAge = profile.maxFlightTime ?? 2.4;
    p.traveled = 0;
    p.maxRange = weaponProfile?.range ?? 220;
    p.damageMul = damageMul;
    // Snapshot weapon stats at trigger pull so switching weapons mid-flight preserves ballistics.
    p.weaponProfile = {
      id: weaponProfile.id,
      damage: weaponProfile.damage,
      falloff: weaponProfile.falloff ? [...weaponProfile.falloff] : null,
      headshot: weaponProfile.headshot,
      pellets: weaponProfile.pellets || 1,
      range: p.maxRange,
    };
    p.weapon = weapon;
    p.piercedCount = 0;
    if (this.mesh && weapon?.skinFx?.tracer != null) {
      this.mesh.material.color.setHex(weapon.skinFx.tracer);
    }
    return p;
  }

  update(dt) {
    if (!(dt > 0)) return;
    let dirty = false;
    for (let i = 0; i < this.capacity; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;
      dirty = true;
      p.prevPos.copy(p.pos);
      const stepDist = p.vel.length() * dt;
      const substeps = Math.max(1, Math.min(6, Math.ceil(stepDist / 8)));
      const subDt = dt / substeps;
      const weapon = p.weapon;
      const enemies = weapon?.getEnemyMeshes ? weapon.getEnemyMeshes().filter((m) => m.visible) : [];
      const colliders = weapon?.colliders || [];
      const pen = penetrationFor(p.weaponProfile);

      for (let s = 0; s < substeps && p.active; s++) {
        p.age += subDt;
        const vyBefore = p.vel.y;
        p.vel.y -= p.gravity * subDt;
        const vyAvg = 0.5 * (vyBefore + p.vel.y);
        _nextPos.set(
          p.pos.x + p.vel.x * subDt,
          p.pos.y + vyAvg * subDt,
          p.pos.z + p.vel.z * subDt,
        );
        _segVec.copy(_nextPos).sub(p.pos);
        const segLen = _segVec.length();
        if (!(segLen > EPS)) {
          p.pos.copy(_nextPos);
          continue;
        }
        _segDir.copy(_segVec).divideScalar(segLen);
        const remainingRange = Math.max(0, p.maxRange - p.traveled);
        const queryLen = Math.min(segLen, remainingRange);
        const targetHit = firstVisibleEnemySegmentHit(this.raycaster, enemies, p.pos, _segDir, queryLen);
        const impact = traceAimRay(p.pos, _segDir, queryLen, {
          colliders,
          targetHit,
          penetration: pen,
        });

        if (impact.kind === 'target' && impact.hit) {
          const totalDist = p.traveled + impact.distance;
          const part = impact.hit.object.userData?.part === 'head' ? 'head' : 'body';
          const dmg = shotDamage(p.weaponProfile, totalDist, {
            part,
            mul: p.damageMul * (impact.damageMul ?? 1),
          });
          const enemy = findEnemyFromObject(impact.hit.object);
          if (enemy) {
            if (weapon?.resolveRemoteHit) weapon.resolveRemoteHit(enemy, dmg, { part, from: p.origin });
            else enemy.takeDamage(dmg, { part, from: p.origin });
            weapon?.onEnemyHit?.(enemy, dmg, impact.hit.point, _segDir, part);
            weapon?.onHit?.({ headshot: part === 'head', killed: enemy.alive === false });
          }
          p.pos.copy(impact.point);
          p.traveled = totalDist;
          p.active = false;
          break;
        }

        if ((impact.kind === 'cover' || impact.kind === 'ground') && impact.normal) {
          if (!impact.pierced) weapon?.onImpact?.(impact.point, impact.normal, impact.box);
          p.pos.copy(impact.point);
          p.traveled += impact.distance;
          p.active = false;
          break;
        }

        p.pos.copy(_nextPos);
        p.traveled += segLen;
        if (p.age >= p.maxAge || p.traveled >= p.maxRange || p.pos.y < -12) {
          p.active = false;
          break;
        }
      }

      if (p.active) this._syncTracer(i, p);
      else this._hideTracer(i);
    }
    if (dirty && this.mesh) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (let i = 0; i < this.capacity; i++) {
      this.projectiles[i].active = false;
      this._hideTracer(i);
    }
    if (this.mesh) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Fires one ballistic weapon round from `weapon` (mirrors Weapon.fire() without touching Weapon.js). */
  fireWeapon(weapon) {
    const w = weapon.current;
    const ctxBuild = weapon?.view?.userData?.gsBuildContext?.();
    const barrelDev = ctxBuild?.barrel || w?.barrelDevice;
    const muzzleVelMul = barrelDev === 'longbarrel' ? 1.15 : barrelDev === 'shortbarrel' ? 0.88 : (w?.muzzleVelMul || 1);
    const profile = ballisticProfileFor({ ...w, muzzleVelMul });
    if (!profile) return false;

    w.ammo--;
    w.cooldown = w.fireRate;
    weapon.flashTime = weapon.flashDur || 0.05;
    weapon.inspectT = 0;
    weapon.ensureFx?.();
    const spread = weapon.getSpread();
    weapon.shotPenalty = Math.min(0.025, (weapon.shotPenalty || 0) + 0.02);
    weapon.recoilSpring?.kick(3.5);

    const prof = weapon.profile();
    weapon.recoil ||= new RecoilState(7);
    const punch = { ...weapon.recoil.shot(prof, { scale: (w.recoil || 1) * (1 - 0.15 * (weapon.crouchBlend || 0)), ads: weapon.aimBlend || 0 }) };
    if (weapon.scopeSway) {
      punch.x += weapon.scopeSway.x;
      punch.y += weapon.scopeSway.y;
    }
    if (weapon.view?.isObject3D && weapon.kick?.kick) {
      const s = (w.recoil || 1) * ((weapon.recoil?.index === 1) ? 1.15 : 0.86 + Math.random() * 0.3);
      weapon.kick.kick({ ...prof.kick, back: prof.kick.back * s, up: prof.kick.up * s });
    }
    if (weapon.flashSprite && weapon.parts?.muzzle) {
      weapon.flashSprite.material.map = weapon.flashTextures[(Math.random() * weapon.flashTextures.length) | 0];
      weapon.flashSprite.material.rotation = Math.random() * Math.PI * 2;
      weapon.flashSprite.position.copy(weapon.parts.muzzle).add(_v.set(0, 0, -0.03));
      weapon.flashSprite.scale.setScalar((weapon.aimBlend > 0.5 ? 0.14 : 0.21) * (0.85 + Math.random() * 0.4));
      if (weapon.flashSprite.parent !== weapon.view) weapon.view.add(weapon.flashSprite);
    }
    weapon.onShot?.(w.id);

    weapon.camera.updateMatrixWorld();
    weapon.camera.getWorldPosition(_origin);
    weapon.camera.getWorldDirection(_dir);
    if (weapon.aimResolver) _dir.copy(weapon.aimResolver(_origin, _dir, w.range));

    _right.crossVectors(_dir, _up).normalize();
    _realUp.crossVectors(_right, _dir).normalize();
    if (punch.x || punch.y) {
      _dir.addScaledVector(_right, Math.tan(punch.x * D2R))
        .addScaledVector(_realUp, Math.tan(punch.y * D2R))
        .normalize();
      _right.crossVectors(_dir, _up).normalize();
      _realUp.crossVectors(_right, _dir).normalize();
    }

    const muzzleFrom = weapon.muzzleWorld ? weapon.muzzleWorld(_muzzle) : _origin;
    weapon.shotCount = (weapon.shotCount || 0) + 1;

    const zeroPitch = zeroElevationPitch(profile.zeroRange, profile.speed, profile.gravity);
    const pellets = Math.max(1, w.pellets || 1);
    for (let p = 0; p < pellets; p++) {
      _pelletDir.copy(_dir);
      if (spread > 0) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.sqrt(Math.random()) * spread;
        _pelletDir.addScaledVector(_right, Math.cos(ang) * rad);
        _pelletDir.addScaledVector(_realUp, Math.sin(ang) * rad);
        _pelletDir.normalize();
      }
      _zeroUp.crossVectors(_pelletDir, _up);
      if (_zeroUp.lengthSq() > EPS) {
        _zeroUp.crossVectors(_zeroUp, _pelletDir).normalize();
        _pelletDir.addScaledVector(_zeroUp, Math.tan(zeroPitch)).normalize();
      }
      if (p === 0) weapon.onFireIntent?.(w.id, _pelletDir);
      this.spawn({
        origin: _origin,
        dir: _pelletDir,
        muzzleFrom,
        profile,
        weaponProfile: w,
        damageMul: weapon.damageMul || 1,
        weapon,
      });
    }
    // Advance immediately by a tiny initial step (~1ms) so close point-blank
    // targets respond cleanly within the same trigger frame if within ~25 cm.
    _tracerMid.copy(_origin);
    this.update(0.002);
    return true;
  }
}

export function attachWeaponBallistics(weapon, ballistics) {
  if (!weapon || !ballistics || weapon._ballisticsAttached) return weapon;
  const baseFire = weapon.fire.bind(weapon);
  weapon._ballisticsAttached = true;
  weapon.ballistics = ballistics;
  weapon.fire = function fireWithBallistics() {
    if (isBallisticWeapon(weapon.current)) return ballistics.fireWeapon(weapon);
    return baseFire();
  };
  return weapon;
}
