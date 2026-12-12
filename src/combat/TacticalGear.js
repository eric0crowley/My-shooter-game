import * as THREE from 'three';
import { segmentBoxEntry, floorHeightAt } from '../core/collision.js';

export const TACTICAL_TYPES = Object.freeze(['smoke', 'flash']);
export const MELEE_RANGE = 2.45;
export const MELEE_COOLDOWN = 0.48;
export const MELEE_DAMAGE = 65;
export const MELEE_HEAD_DAMAGE = 125;
export const SMOKE_RADIUS = 4.6;
export const SMOKE_DURATION = 9.5;
export const FLASH_RADIUS = 18;

export const ACTIVE_SMOKE_CLOUDS = [];

export function clearActiveSmokeClouds() {
  ACTIVE_SMOKE_CLOUDS.length = 0;
}

export function isSegmentBlockedBySmoke(from, to, clouds = ACTIVE_SMOKE_CLOUDS) {
  if (!clouds?.length || !from || !to) return false;
  const dx = to.x - from.x;
  const dy = (to.y || 0) - (from.y || 0);
  const dz = to.z - from.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (!(lenSq > 1e-6)) return false;

  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    const r = c.radius || SMOKE_RADIUS;
    const t = Math.max(0, Math.min(1, ((c.x - from.x) * dx + ((c.y + 1.1) - (from.y || 0)) * dy + (c.z - from.z) * dz) / lenSq));
    const px = from.x + dx * t - c.x;
    const py = (from.y || 0) + dy * t - (c.y + 1.1);
    const pz = from.z + dz * t - c.z;
    if (px * px + py * py + pz * pz <= r * r) return true;
  }
  return false;
}

export function computeFlashIntensity(origin, targetPos, targetForward, colliders = []) {
  if (!origin || !targetPos) return 0;
  const dx = origin.x - targetPos.x;
  const dy = (origin.y ?? 1.2) - (targetPos.y ?? 1.5);
  const dz = origin.z - targetPos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (!(dist <= FLASH_RADIUS)) return 0;
  if (dist > 0.35 && colliders?.length) {
    const a = { x: targetPos.x, y: targetPos.y ?? 1.5, z: targetPos.z };
    const b = { x: origin.x, y: (origin.y ?? 1.2) + 0.15, z: origin.z };
    for (let i = 0; i < colliders.length; i++) {
      if (segmentBoxEntry(a, b, colliders[i]) !== null) return 0;
    }
  }
  const falloff = 1 - Math.max(0, dist - 2.5) / (FLASH_RADIUS - 2.5);
  let facing = 0.65;
  if (targetForward && dist > 1e-4) {
    const dot = (dx * targetForward.x + dz * targetForward.z) / Math.hypot(dx, dz || 1e-4);
    facing = dot > 0.25 ? 1.0 : dot > -0.25 ? 0.65 : 0.32;
  }
  return Math.max(0, Math.min(1, falloff * facing));
}

export function performQuickMelee({
  origin,
  forward,
  enemies = [],
  barrels = null,
  colliders = [],
  onHit = null,
  onSwing = null,
} = {}) {
  if (!origin || !forward) return { swung: false, hit: false };
  onSwing?.();
  const fwdLen = Math.hypot(forward.x, forward.y, forward.z) || 1;
  const fx = forward.x / fwdLen;
  const fy = forward.y / fwdLen;
  const fz = forward.z / fwdLen;

  let bestEnemy = null;
  let bestDist = MELEE_RANGE + 0.01;
  let bestHead = false;

  for (const enemy of enemies) {
    if (!enemy || enemy.alive === false || enemy.team === 'ally') continue;
    const ep = enemy.group?.position || enemy.position;
    if (!ep) continue;
    const tx = ep.x - origin.x;
    const ty = (ep.y + 1.15) - origin.y;
    const tz = ep.z - origin.z;
    const dist = Math.hypot(tx, ty, tz);
    if (dist > MELEE_RANGE || dist >= bestDist) continue;
    const dot = dist > 1e-4 ? (tx * fx + ty * fy + tz * fz) / dist : 1;
    if (dot < 0.42) continue;
    let blocked = false;
    for (let i = 0; i < colliders.length; i++) {
      if (segmentBoxEntry(origin, { x: ep.x, y: ep.y + 1.15, z: ep.z }, colliders[i]) !== null) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    bestEnemy = enemy;
    bestDist = dist;
    bestHead = fy > 0.12 || Math.abs((ep.y + 1.65) - origin.y) < 0.42;
  }

  if (bestEnemy) {
    const damage = bestHead ? MELEE_HEAD_DAMAGE : MELEE_DAMAGE;
    const info = typeof bestEnemy.takeDamage === 'function'
      ? bestEnemy.takeDamage(damage, { part: bestHead ? 'head' : 'body', weapon: 'melee', from: origin })
      : null;
    onHit?.({ enemy: bestEnemy, damage, headshot: bestHead, killed: info?.killed ?? !bestEnemy.alive });
    return { swung: true, hit: true, enemy: bestEnemy, damage, headshot: bestHead, killed: !bestEnemy.alive };
  }

  if (barrels?.hitAt) {
    const probe = { x: origin.x + fx * 1.4, y: origin.y + fy * 1.4, z: origin.z + fz * 1.4 };
    barrels.hitAt(probe, 50);
  }
  return { swung: true, hit: false };
}

export class TacticalSystem {
  constructor(scene, {
    colliders = () => [],
    enemies = () => [],
    player = null,
    camera = null,
    getElapsed = () => 0,
    onSmokePop = null,
    onFlashPop = null,
  } = {}) {
    this.scene = scene;
    this.colliders = colliders;
    this.enemies = enemies;
    this.player = player;
    this.camera = camera;
    this.getElapsed = getElapsed;
    this.onSmokePop = onSmokePop;
    this.onFlashPop = onFlashPop;

    this.selected = 'smoke';
    this.charges = 1;
    this.meleeCooldown = 0;
    this.throwCooldown = 0;
    this.flashAlpha = 0;
    this.projectiles = [];
    this.smokeVisuals = [];
    this.flashBursts = [];
  }

  reset() {
    this.charges = 1;
    this.meleeCooldown = 0;
    this.throwCooldown = 0;
    this.flashAlpha = 0;
    clearActiveSmokeClouds();
    for (const p of this.projectiles) {
      this.scene?.remove(p.mesh);
      p.mesh?.geometry?.dispose?.();
      p.mesh?.material?.dispose?.();
    }
    this.projectiles.length = 0;
    for (const sv of this.smokeVisuals) {
      this.scene?.remove(sv.group);
      sv.group?.traverse?.((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    }
    this.smokeVisuals.length = 0;
    for (const fb of this.flashBursts) {
      this.scene?.remove(fb.mesh);
      fb.mesh?.geometry?.dispose?.();
      fb.mesh?.material?.dispose?.();
    }
    this.flashBursts.length = 0;
  }

  cycleType() {
    this.selected = this.selected === 'smoke' ? 'flash' : 'smoke';
    return this.selected;
  }

  throwFrom(origin, dir, kind = this.selected, { free = false } = {}) {
    if (!free) {
      if (this.charges <= 0 || this.throwCooldown > 0) return false;
      this.charges -= 1;
      this.throwCooldown = 0.6;
    }
    const type = kind === 'flash' ? 'flash' : 'smoke';
    const mesh = this.scene ? new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8),
      new THREE.MeshStandardMaterial({ color: type === 'smoke' ? 0x5c7261 : 0xd9c87a, roughness: 0.5 })
    ) : null;
    if (mesh) {
      mesh.position.set(origin.x, origin.y, origin.z);
      this.scene.add(mesh);
    }
    this.projectiles.push({
      type,
      mesh,
      pos: new THREE.Vector3(origin.x, origin.y, origin.z),
      vel: new THREE.Vector3(dir.x * 16.5, dir.y * 16.5 + 3.2, dir.z * 16.5),
      fuse: type === 'flash' ? 1.15 : 1.35,
    });
    return true;
  }

  detonate(p) {
    const cols = typeof this.colliders === 'function' ? this.colliders() : (this.colliders || []);
    const pos = p.pos;
    if (p.type === 'smoke') {
      const cloud = { x: pos.x, y: pos.y, z: pos.z, radius: SMOKE_RADIUS, life: SMOKE_DURATION };
      ACTIVE_SMOKE_CLOUDS.push(cloud);
      if (this.scene) {
        const group = new THREE.Group();
        group.position.set(pos.x, pos.y + 1.0, pos.z);
        const mat = new THREE.MeshLambertMaterial({ color: 0xc9d0d6, transparent: true, opacity: 0.78, depthWrite: false });
        const geo = new THREE.SphereGeometry(1.9, 10, 8);
        for (const [ox, oy, oz, s] of [[0, 0.2, 0, 1.3], [-1.3, -0.1, 0.8, 1.0], [1.2, 0.0, -0.9, 1.05], [0.2, 0.9, 0.3, 0.9]]) {
          const puff = new THREE.Mesh(geo, mat);
          puff.position.set(ox, oy, oz);
          puff.scale.setScalar(s);
          group.add(puff);
        }
        this.scene.add(group);
        this.smokeVisuals.push({ group, cloud, geo, mat });
      }
      this.onSmokePop?.(pos);
      return;
    }

    // Flashbang detonation
    const list = typeof this.enemies === 'function' ? this.enemies() : (this.enemies || []);
    const now = this.getElapsed();
    for (const enemy of list) {
      if (!enemy || enemy.alive === false) continue;
      const ep = enemy.group?.position;
      if (!ep) continue;
      const yaw = enemy.group.rotation?.y || 0;
      const intensity = computeFlashIntensity(pos, { x: ep.x, y: ep.y + 1.5, z: ep.z }, { x: Math.sin(yaw), z: Math.cos(yaw) }, cols);
      if (intensity > 0.15) {
        enemy.flashedUntil = Math.max(enemy.flashedUntil || 0, now + 1.2 + intensity * 2.4);
      }
    }
    if (this.camera?.position && this.player?.alive !== false) {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const hit = computeFlashIntensity(pos, this.camera.position, fwd, cols);
      if (hit > 0.1) this.flashAlpha = Math.max(this.flashAlpha, Math.min(1, hit * 1.1));
    }
    if (this.scene) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.65, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })
      );
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.flashBursts.push({ mesh, life: 0.28 });
    }
    this.onFlashPop?.(pos);
  }

  update(dt) {
    this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);
    this.throwCooldown = Math.max(0, this.throwCooldown - dt);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 0.48);

    const cols = typeof this.colliders === 'function' ? this.colliders() : (this.colliders || []);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.vel.y -= 16 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const fy = floorHeightAt(p.pos.x, p.pos.z, p.pos.y, cols);
      if (p.pos.y < fy + 0.08) {
        p.pos.y = fy + 0.08;
        p.vel.y = Math.abs(p.vel.y) * 0.32;
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
      }
      if (p.mesh) {
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.x += dt * 7;
      }
      p.fuse -= dt;
      if (p.fuse <= 0) {
        this.scene?.remove(p.mesh);
        p.mesh?.geometry?.dispose?.();
        p.mesh?.material?.dispose?.();
        this.projectiles.splice(i, 1);
        this.detonate(p);
      }
    }

    for (let i = ACTIVE_SMOKE_CLOUDS.length - 1; i >= 0; i--) {
      ACTIVE_SMOKE_CLOUDS[i].life -= dt;
      if (ACTIVE_SMOKE_CLOUDS[i].life <= 0) ACTIVE_SMOKE_CLOUDS.splice(i, 1);
    }
    for (let i = this.smokeVisuals.length - 1; i >= 0; i--) {
      const sv = this.smokeVisuals[i];
      if (sv.cloud.life <= 0) {
        this.scene?.remove(sv.group);
        sv.geo.dispose();
        sv.mat.dispose();
        this.smokeVisuals.splice(i, 1);
      } else {
        const fade = Math.min(1, sv.cloud.life / 1.5);
        const bloom = Math.min(1.15, 0.55 + (SMOKE_DURATION - sv.cloud.life) * 0.45);
        sv.group.scale.setScalar(bloom);
        sv.mat.opacity = 0.76 * fade;
      }
    }
    for (let i = this.flashBursts.length - 1; i >= 0; i--) {
      const fb = this.flashBursts[i];
      fb.life -= dt;
      if (fb.life <= 0) {
        this.scene?.remove(fb.mesh);
        fb.mesh.geometry.dispose();
        fb.mesh.material.dispose();
        this.flashBursts.splice(i, 1);
      } else {
        fb.mesh.scale.setScalar(1 + (0.28 - fb.life) * 8);
        fb.mesh.material.opacity = Math.max(0, fb.life / 0.28);
      }
    }
  }
}
